import test from 'node:test'
import assert from 'node:assert/strict'
import { AUDIENCE_QUESTIONS, SCREENING_DIMENSIONS, gradeForDimension, scoreRound, validateAnswers, type ExpertAnswer } from '../src/lib/screening/rules'
import { routeAccess } from '../src/lib/supabase/route-access'
import { extractViewingUrl } from '../src/lib/screening/viewing-link'

const expert=(seat:number,score:number,na=false)=>({role:'expert' as const,seat,submitted_at:'2026-12-11T00:00:00Z',answers:SCREENING_DIMENSIONS.map(d=>na?{grade:'NA',score:null,evidence:''}:{grade:gradeForDimension(Math.min(score,d.max),d.max),score:Math.min(score,d.max),evidence:'01:12 画面证据'})})
const audience=(seat:number,answers:string[])=>({role:'audience' as const,seat,submitted_at:'2026-12-11T00:00:00Z',answers})
const pass={compliance:'通过',delivery:'通过',market:'通过'}

test('21 分维度 A 档从 17 分开始，专业每维独立去极值',()=>{
  assert.equal(gradeForDimension(16,21),'B')
  assert.equal(gradeForDimension(17,21),'A')
  const expertScores=[1,17,18,18,19,21]
  const votes=expertScores.map((n,i)=>expert(i+1,n))
  const result=scoreRound(votes,pass)
  assert.equal(result.rows[0].score,18)
  assert.equal(result.rows[0].valid,6)
  assert.equal(result.professional,result.rows.reduce((sum,row)=>sum+row.score!,0))
})

test('6 位观众限制评级上限，任一题四人最差触发复盘，否决优先',()=>{
  const votes=[...Array.from({length:6},(_,i)=>expert(i+1,21)),...Array.from({length:6},(_,i)=>audience(i+1,AUDIENCE_QUESTIONS.map((q,j)=>i<4&&j===0?q.options.at(-1)!.label:q.options[0].label)))]
  const result=scoreRound(votes,pass)
  assert.equal(result.professional,100)
  assert.equal(result.audienceScore,87)
  assert.equal(result.cap,'S')
  assert.equal(result.final,'S')
  assert.equal(result.review,true)
  assert.equal(scoreRound(votes,{...pass,market:'待检查'}).final,null)
  assert.equal(scoreRound(votes,{...pass,market:'不通过'}).final,'D')
})

test('缺席与 NA 不产生正式评级，提交时拒绝小数和空证据',()=>{
  const votes=[...Array.from({length:3},(_,i)=>expert(i+1,18)),expert(4,18,true)]
  const result=scoreRound(votes,pass)
  assert.equal(result.rows[0].valid,3)
  assert.equal(result.professional,null)
  const invalid:ExpertAnswer[]=SCREENING_DIMENSIONS.map(d=>({grade:gradeForDimension(d.max,d.max),score:d.max,evidence:'01:10 画面证据'}))
  invalid[0]={grade:'A',score:16.5,evidence:''}
  assert.match(validateAnswers('expert',invalid)??'',/整数分/)
  invalid[0]={grade:'A',score:17,evidence:''}
  assert.match(validateAnswers('expert',invalid)??'',/证据句/)
})

test('邀请公开，管理路由必须经过工作台所有者权限',()=>{
  assert.equal(routeAccess('/screening/invite/abc'),'public')
  assert.equal(routeAccess('/api/screening/invite/abc'),'public')
  assert.equal(routeAccess('/screening/admin'),'owner')
  assert.equal(routeAccess('/api/screening/admin'),'owner')
})

test('观看分享文案可提取链接，同时保留口令文本',()=>{
  assert.equal(extractViewingUrl('请点击链接，审阅新建分享链接: https://mdl.ink/029mi6 密码: 8921'),'https://mdl.ink/029mi6')
  assert.equal(extractViewingUrl('https://mdl.ink/029mi6'),'https://mdl.ink/029mi6')
  assert.equal(extractViewingUrl('只有密码 8921'),null)
  assert.equal(extractViewingUrl('javascript:alert(1)'),null)
})
