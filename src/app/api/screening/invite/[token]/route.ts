import { NextRequest, NextResponse } from 'next/server'
import { serviceClient } from '@/lib/supabase/service'
import { AUDIENCE_QUESTIONS, SCREENING_DIMENSIONS, validateAnswers } from '@/lib/screening/rules'
import { codesEqual, errorResponse, noStore } from '@/lib/screening/server'

export const dynamic='force-dynamic'
export async function POST(request:NextRequest,{params}:{params:Promise<{token:string}>}){
  const {token}=await params
  if(!/^[a-f0-9]{48}$/.test(token))return errorResponse('邀请无效',404)
  const body=await request.json().catch(()=>null)
  if(!body||typeof body.code!=='string'||!/^[0-9]{8}$/.test(body.code))return errorResponse('请输入 8 位邀请码')
  const {data:invite,error}=await serviceClient.from('screening_invitations').select('*').eq('token',token).maybeSingle()
  if(error)return errorResponse('邀请验证失败',500)
  if(!invite||invite.revoked_at)return errorResponse('邀请已失效',404)
  if(invite.attempts>=5)return errorResponse('邀请码已锁定，请联系管理员更换邀请',423)
  if(!codesEqual(invite.invite_code,body.code)){
    await serviceClient.from('screening_invitations').update({attempts:invite.attempts+1}).eq('id',invite.id)
    return errorResponse('邀请码错误',403)
  }
  const {data:round,error:rErr}=await serviceClient.from('screening_rounds').select('id,title,stage,episode_range,video_url,deadline,status').eq('id',invite.round_id).single()
  if(rErr||!round)return errorResponse('轮次不存在',404)
  if(round.status!=='open'||(round.deadline&&new Date(round.deadline).getTime()<Date.now()))return errorResponse('本轮评分已截止',410)
  if(body.action==='draft'||body.action==='submit'){
    if(invite.submitted_at)return errorResponse('此邀请已提交，不能重复提交',409)
    const issue=validateAnswers(invite.role,body.answers,body.action==='draft')
    if(issue)return errorResponse(issue)
    const updates=body.action==='draft'?{draft:body.answers}:{answers:body.answers,draft:null,submitted_at:new Date().toISOString()}
    const {data:written,error:wErr}=await serviceClient.from('screening_invitations').update(updates).eq('id',invite.id).is('submitted_at',null).is('revoked_at',null).select('id').maybeSingle()
    if(wErr)return errorResponse('保存失败',500)
    if(!written)return errorResponse('答卷已提交或邀请已失效',409)
  }else if(body.action!=='verify')return errorResponse('操作无效')
  return NextResponse.json({round,role:invite.role,label:invite.label,submitted:!!invite.submitted_at||body.action==='submit',draft:body.action==='draft'?body.answers:invite.draft,
    dimensions:invite.role==='expert'?SCREENING_DIMENSIONS:undefined,questions:invite.role==='audience'?AUDIENCE_QUESTIONS:undefined},{headers:noStore})
}
