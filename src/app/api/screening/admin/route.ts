import { randomInt } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { serviceClient } from '@/lib/supabase/service'
import { EXPERT_LABELS, scoreRound } from '@/lib/screening/rules'
import { errorResponse, newInvite, noStore, ownedRound, requireScreeningOwner } from '@/lib/screening/server'
import { extractViewingUrl } from '@/lib/screening/viewing-link'

export const dynamic='force-dynamic'
const uuid=z.string().uuid()
const gateSchema=z.object({compliance:z.enum(['通过','不通过']),delivery:z.enum(['通过','不通过']),market:z.enum(['通过','不通过'])})
const shuffle=<T,>(items:T[])=>{const a=[...items];for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}

export async function GET(){
  try{
    const {ownerId,response}=await requireScreeningOwner();if(response||!ownerId)return response??errorResponse('请先登录',401)
    const [{data:rounds,error:rErr},{data:pool,error:pErr}]=await Promise.all([
      serviceClient.from('screening_rounds').select('*').eq('owner_id',ownerId).order('created_at',{ascending:false}),
      serviceClient.from('screening_audience_pool').select('*').eq('owner_id',ownerId).order('created_at',{ascending:true})
    ])
    if(rErr||pErr)throw rErr||pErr
    const ids=(rounds||[]).map(r=>r.id)
    const {data:invitations,error:iErr}=ids.length?await serviceClient.from('screening_invitations').select('*').in('round_id',ids).order('seat',{ascending:true}):{data:[],error:null}
    if(iErr)throw iErr
    return NextResponse.json({pool,rounds:(rounds||[]).map(r=>({ ...r, invitations:(invitations||[]).filter(i=>i.round_id===r.id), result:scoreRound((invitations||[]).filter(i=>i.round_id===r.id),r.gates) }))},{headers:noStore})
  }catch(e){return errorResponse(e instanceof Error?e.message:'读取失败',500)}
}

export async function POST(request:NextRequest){
  try{
    const {ownerId,response}=await requireScreeningOwner();if(response||!ownerId)return response??errorResponse('请先登录',401)
    const body=await request.json().catch(()=>null)
    if(!body||typeof body!=='object')return errorResponse('请求数据无效')
    if(body.action==='pool'){
      const parsed=z.array(z.string().trim().min(1).max(80)).min(1).max(100).safeParse(body.names)
      if(!parsed.success)return errorResponse('观众名单无效')
      const rows=[...new Set(parsed.data)].map(label=>({owner_id:ownerId,label,eligible:true,conflict:false}))
      const {error}=await serviceClient.from('screening_audience_pool').upsert(rows,{onConflict:'owner_id,label',ignoreDuplicates:true})
      if(error)throw error
      return NextResponse.json({ok:true},{headers:noStore})
    }
    if(body.action==='poolStatus'){
      const parsed=z.object({id:uuid,eligible:z.boolean(),conflict:z.boolean()}).safeParse(body)
      if(!parsed.success)return errorResponse('观众状态无效')
      const {error}=await serviceClient.from('screening_audience_pool').update({eligible:parsed.data.eligible,conflict:parsed.data.conflict}).eq('id',parsed.data.id).eq('owner_id',ownerId)
      if(error)throw error
      return NextResponse.json({ok:true},{headers:noStore})
    }
    if(body.action==='create'){
      const parsed=z.object({title:z.string().trim().min(1).max(160),stage:z.string().trim().min(1).max(80),episode_range:z.string().max(80),video_url:z.string().trim().max(1000),deadline:z.union([z.literal(''),z.iso.datetime({offset:true})])}).safeParse(body)
      if(!parsed.success){
        const field=parsed.error.issues[0]?.path[0]
        const messages:Record<string,string>={title:'请填写作品名称（最多 160 字）',stage:'请填写阶段（最多 80 字）',episode_range:'集数范围不能超过 80 字',video_url:'观看分享信息不能超过 1000 字',deadline:'截止时间格式无效'}
        return errorResponse(messages[String(field)]??'作品或轮次信息无效')
      }
      if(parsed.data.video_url&&!extractViewingUrl(parsed.data.video_url))return errorResponse('观看分享信息中没有有效的 http(s) 链接')
      if(parsed.data.deadline&&new Date(parsed.data.deadline).getTime()<=Date.now())return errorResponse('截止时间已过去，请选择未来时间或留空')
      const {data:round,error}=await serviceClient.from('screening_rounds').insert({owner_id:ownerId,title:parsed.data.title,stage:parsed.data.stage,episode_range:parsed.data.episode_range,video_url:parsed.data.video_url,deadline:parsed.data.deadline||null}).select('id').single()
      if(error)throw error
      const {error:inviteError}=await serviceClient.from('screening_invitations').insert(EXPERT_LABELS.map((label,i)=>newInvite(round.id,'expert',i+1,label)))
      if(inviteError)throw inviteError
      return NextResponse.json({ok:true,id:round.id},{headers:noStore})
    }
    const roundId=uuid.safeParse(body.roundId);if(!roundId.success)return errorResponse('轮次编号无效')
    const round=await ownedRound(roundId.data,ownerId);if(!round)return errorResponse('轮次不存在',404)
    if(body.action==='draw'){
      if(round.status!=='open')return errorResponse('轮次已关闭')
      const {data:existing,error:eErr}=await serviceClient.from('screening_invitations').select('id').eq('round_id',round.id).eq('role','audience').is('revoked_at',null).limit(1)
      if(eErr)throw eErr;if(existing?.length)return errorResponse('本轮已经抽取观众')
      const {data:pool,error:pErr}=await serviceClient.from('screening_audience_pool').select('*').eq('owner_id',ownerId).eq('eligible',true).eq('conflict',false)
      if(pErr)throw pErr
      const freshAfter=new Date(Date.now()-30*86400000).toISOString()
      const eligible=shuffle((pool||[]).filter(p=>!p.last_drawn_at||p.last_drawn_at<freshAfter))
      if(eligible.length<6)return errorResponse(`合格观众只有 ${eligible.length} 人，至少需要 6 人`)
      const selected=eligible.slice(0,6),alternates=eligible.slice(6,9)
      const {error:iErr}=await serviceClient.from('screening_invitations').insert(selected.map((p,i)=>newInvite(round.id,'audience',i+1,p.label,p.id)))
      if(iErr)throw iErr
      const {error:rErr}=await serviceClient.from('screening_rounds').update({alternate_ids:alternates.map(p=>p.id)}).eq('id',round.id).eq('owner_id',ownerId)
      if(rErr)throw rErr
      const {error:uErr}=await serviceClient.from('screening_audience_pool').update({last_drawn_at:new Date().toISOString()}).in('id',selected.map(p=>p.id)).eq('owner_id',ownerId)
      if(uErr)throw uErr
      return NextResponse.json({ok:true},{headers:noStore})
    }
    if(body.action==='replace'){
      if(round.status!=='open')return errorResponse('轮次已关闭')
      const seat=z.number().int().min(1).max(6).safeParse(body.seat);if(!seat.success)return errorResponse('席位无效')
      const nextId=(round.alternate_ids as string[])[0];if(!nextId)return errorResponse('没有可用候补')
      const {data:old,error:oErr}=await serviceClient.from('screening_invitations').select('*').eq('round_id',round.id).eq('role','audience').eq('seat',seat.data).is('revoked_at',null).single()
      if(oErr||!old)throw oErr||Error('原邀请不存在')
      if(old.submitted_at)return errorResponse('已提交的席位不能替换')
      const {data:person,error:pErr}=await serviceClient.from('screening_audience_pool').select('*').eq('id',nextId).eq('owner_id',ownerId).single()
      if(pErr||!person)throw pErr||Error('候补不存在')
      const {error:revokeErr}=await serviceClient.from('screening_invitations').update({revoked_at:new Date().toISOString()}).eq('id',old.id).is('revoked_at',null)
      if(revokeErr)throw revokeErr
      const {error:iErr}=await serviceClient.from('screening_invitations').insert(newInvite(round.id,'audience',seat.data,person.label,person.id))
      if(iErr)throw iErr
      await serviceClient.from('screening_rounds').update({alternate_ids:(round.alternate_ids as string[]).slice(1)}).eq('id',round.id).eq('owner_id',ownerId)
      await serviceClient.from('screening_audience_pool').update({last_drawn_at:new Date().toISOString()}).eq('id',person.id).eq('owner_id',ownerId)
      return NextResponse.json({ok:true},{headers:noStore})
    }
    if(body.action==='gates'){
      const gates=gateSchema.safeParse(body.gates)
      const reasons=z.record(z.string(),z.string().max(500)).safeParse(body.reasons)
      if(!gates.success||!reasons.success)return errorResponse('闸门信息无效')
      if(Object.entries(gates.data).some(([k,v])=>v==='不通过'&&!reasons.data[k]?.trim()))return errorResponse('不通过的闸门必须填写理由')
      const {error}=await serviceClient.from('screening_rounds').update({gates:gates.data,gate_reasons:reasons.data}).eq('id',round.id).eq('owner_id',ownerId)
      if(error)throw error
      return NextResponse.json({ok:true},{headers:noStore})
    }
    if(body.action==='close'){
      const {error}=await serviceClient.from('screening_rounds').update({status:'closed'}).eq('id',round.id).eq('owner_id',ownerId)
      if(error)throw error
      return NextResponse.json({ok:true},{headers:noStore})
    }
    return errorResponse('操作无效')
  }catch(e){return errorResponse(e instanceof Error?e.message:'保存失败',500)}
}
