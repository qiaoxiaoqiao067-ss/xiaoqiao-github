export const SCREENING_DIMENSIONS = [
  { name: '画面质感与风格', max: 21 },
  { name: '角色一致性', max: 19 },
  { name: '镜头语言与剪辑', max: 16 },
  { name: 'AI 瑕疵控制', max: 12 },
  { name: '视觉叙事', max: 9 },
  { name: '故事钩子与节奏', max: 10 },
  { name: '商业与发行', max: 8 },
  { name: '人物与情感', max: 5 },
] as const

export const AUDIENCE_QUESTIONS = [
  { title: '前 30 秒，你会继续看吗？', options: [{ label: '继续', points: 20 }, { label: '犹豫', points: 10 }, { label: '划走', points: 0 }] },
  { title: '你想看下一集吗？', options: [{ label: '非常想', points: 20 }, { label: '想', points: 14 }, { label: '无所谓', points: 7 }, { label: '不想', points: 0 }] },
  { title: '面对付费或广告，你会？', options: [{ label: '愿意付费', points: 25 }, { label: '能接受广告', points: 17 }, { label: '只看免费', points: 8 }, { label: '会跳过', points: 0 }] },
  { title: '你会向别人推荐吗？', options: [{ label: '主动推荐', points: 20 }, { label: '会说还行', points: 13 }, { label: '不会提', points: 6 }, { label: '会劝退', points: 0 }] },
  { title: '画面里的 AI 瑕疵影响观看吗？', options: [{ label: '无瑕疵很舒服', points: 15 }, { label: '有点出戏', points: 8 }, { label: '明显出戏', points: 0 }] },
] as const

export const EXPERT_LABELS = ['内容-1', '内容-2', '制作-1', '制作-2', '商务-1', '商务-2'] as const
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D'
export type ExpertAnswer = { grade: Grade | 'NA'; score: number | null; evidence: string }
export type Invitation = { role: 'expert' | 'audience'; seat: number; submitted_at?: string | null; revoked_at?: string | null; answers?: unknown }
const grades: Grade[] = ['S', 'A', 'B', 'C', 'D']
const excelRound = (n: number) => Math.floor(n + 0.5)

export function gradeForPercent(percent: number): Grade {
  return percent >= 90 ? 'S' : percent >= 80 ? 'A' : percent >= 70 ? 'B' : percent >= 60 ? 'C' : 'D'
}
export function gradeForDimension(score: number, max: number): Grade { return gradeForPercent(score / max * 100) }
export function validateAnswers(role: 'expert' | 'audience', value: unknown, draft = false): string | null {
  if (!Array.isArray(value) || value.length !== (role === 'expert' ? 8 : 5)) return '答卷题数不正确'
  if (role === 'audience') {
    for (let i = 0; i < 5; i++) {
      if (draft && (value[i] === null || value[i] === '')) continue
      if (!AUDIENCE_QUESTIONS[i].options.some(o => o.label === value[i])) return `第 ${i + 1} 题选项无效`
    }
    return null
  }
  for (let i = 0; i < 8; i++) {
    const a = value[i] as Partial<ExpertAnswer> | null
    if (draft && (!a || !a.grade)) continue
    if (!a || typeof a !== 'object') return `第 ${i + 1} 维缺失`
    if (a.grade === 'NA') continue
    if (!grades.includes(a.grade as Grade) || !Number.isInteger(a.score) || a.score! < 0 || a.score! > SCREENING_DIMENSIONS[i].max || gradeForDimension(a.score!, SCREENING_DIMENSIONS[i].max) !== a.grade) return `第 ${i + 1} 维档位与整数分不匹配`
    if (!draft && (typeof a.evidence !== 'string' || a.evidence.trim().length < 5)) return `第 ${i + 1} 维需填写证据句`
  }
  return null
}

export function scoreRound(invitations: Invitation[], gates: Record<string, string>) {
  const active = invitations.filter(i => !i.revoked_at)
  const experts = active.filter(i => i.role === 'expert')
  const audience = active.filter(i => i.role === 'audience')
  const rows = SCREENING_DIMENSIONS.map((d, index) => {
    const values = experts.filter(i => i.submitted_at).map(i => (i.answers as ExpertAnswer[] | undefined)?.[index]).filter((a): a is ExpertAnswer => !!a && a.grade !== 'NA' && Number.isInteger(a.score)).map(a => a.score as number).sort((a,b) => a-b)
    const used = values.length === 4 ? values : values.slice(1,-1)
    const score = values.length >= 4 ? excelRound(used.reduce((a,b) => a+b, 0)/used.length) : null
    return { name: d.name, max: d.max, valid: values.length, score }
  })
  const expertReady = experts.length === 6 && experts.every(i => !!i.submitted_at) && rows.every(r => r.score !== null)
  const professional = expertReady ? rows.reduce((s,r) => s + r.score!, 0) : null
  const completedAudience = audience.filter(i => i.submitted_at && Array.isArray(i.answers))
  const audienceReady = audience.length === 6 && completedAudience.length === 6
  const audienceScores = completedAudience.map(i => (i.answers as string[]).reduce((sum,answer,index) => sum + (AUDIENCE_QUESTIONS[index].options.find(o => o.label === answer)?.points ?? 0), 0))
  const audienceScore = audienceReady ? excelRound(audienceScores.reduce((a,b) => a+b,0)/6) : null
  const worst = AUDIENCE_QUESTIONS.map((q,index) => completedAudience.filter(i => (i.answers as string[])[index] === q.options[q.options.length-1].label).length)
  const cap: Grade | null = audienceScore === null ? null : audienceScore >= 75 ? 'S' : audienceScore >= 60 ? 'A' : audienceScore >= 50 ? 'B' : 'C'
  const gatesReady = ['compliance','delivery','market'].every(k => gates[k] === '通过' || gates[k] === '不通过')
  const veto = ['compliance','delivery','market'].some(k => gates[k] === '不通过')
  const final = professional === null || cap === null || !gatesReady ? null : veto ? 'D' : grades[Math.max(grades.indexOf(gradeForPercent(professional)), grades.indexOf(cap))]
  return { rows, expertSubmitted: experts.filter(i => i.submitted_at).length, audienceSubmitted: completedAudience.length,
    professional, professionalGrade: professional === null ? null : gradeForPercent(professional), audienceScore, cap, worst,
    review: audienceScore !== null && (audienceScore < 50 || worst.some(n => n >= 4)), gatesReady, veto, final }
}
