import { z } from "zod"

const index = z.number().int().positive().max(30)
const note = z.string().trim().min(2).max(220)
const clip = z.object({
  episode: index,
  start: z.number().int().positive(),
  end: z.number().int().positive(),
  angle: note,
  reason: note,
})
const grade = z.enum(["强", "中", "弱"])
const episodeCheck = z.object({
  episode: index,
  reward: grade,
  result: note,
  hook: grade,
  cut: note,
  bridge: note,
})
const findings = z.object({
  opening: note,
  checks: z.array(episodeCheck).min(1).max(30).optional(),
  payoff: note,
  clips: z.array(clip).min(1).max(10),
  costs: z
    .array(z.object({ episode: index, risk: note, saving: note }))
    .min(1)
    .max(6),
})
export const novelSkill = { id: "qiao-novel-to-script", version: "2.1.2" } as const
export const rhythmRow = z.object({
  episode: index,
  payoff: z.number().int().nonnegative(),
  reply: z.number().int().nonnegative(),
  issues: z.array(z.enum(["兑现", "时长", "钩子", "集名", "对白"])).max(5),
  note: note,
})
export type RhythmRow = z.infer<typeof rhythmRow>
export const pilotSchema = findings.extend({
  rhythm: z.array(rhythmRow).min(1).max(30).optional(),
  refinement: z
    .object({
      changed: z.array(index).max(30),
      adopted: z.number().int().nonnegative(),
      rejected: z.number().int().nonnegative(),
    })
    .optional(),
  skill: z
    .object({
      id: z.literal(novelSkill.id),
      version: z.string().regex(/^\d+\.\d+\.\d+$/),
      revision: z.string().regex(/^[a-f0-9]{12}$/),
    })
    .optional(),
  seconds: z.union([z.literal(60), z.literal(90), z.literal(120)]),
})
export type Pilot = z.infer<typeof pilotSchema>

export function speechBudget(seconds: number) {
  return Math.round((230 * seconds) / 90)
}
export function rhythmNote(info: Pilot) {
  return info.rhythm
    ? "口播超过约" + speechBudget(info.seconds) + "字提醒试读。优先删重复解释和过场，保留自然台词。"
    : "按每秒 3 个口播字筛查。"
}
export function rhythmSummary(row: RhythmRow, last: boolean) {
  return [
    row.payoff ? "兑现第" + row.payoff + "行" : "未见明确兑现",
    last ? "末集仅评收束" : row.reply ? "下集第" + row.reply + "行回应" : "下集首场未回应",
    row.issues.length ? "建议复核" + row.issues.join("、") : "",
    row.note,
  ]
    .filter(Boolean)
    .join(" · ")
}
// Positions refer to nonempty, trimmed lines, including headings and cast lists.
export function measure(script: string, seconds: number, budget = speechBudget(seconds)) {
  return script
    .trim()
    .split(/(?=^第\s*\d+\s*集)/m)
    .map((part, i) => {
      const lines = part
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
      const dialogue = lines.filter((l) => !/^第\s*\d+\s*[集场]|^人物[：:]|^△/.test(l))
      const spoken = dialogue.reduce(
        (n, l) => n + l.replace(/^[^：:]+[：:]/, "").replace(/[^\p{L}\p{N}]/gu, "").length,
        0,
      )
      const cues = lines.filter((l) => l.startsWith("△")).length
      const size = lines.join("").length
      const scenes = lines.filter((l) => /^第\s*\d+\s*场/.test(l)).length
      const risks = [
        spoken > budget && "对白偏长",
        size > Math.round((850 * seconds) / 90) && "篇幅偏长",
        cues > Math.ceil(seconds / 4) && "动作或提示密集",
        spoken < seconds / 2 && cues > seconds / 5 && "主要靠画面推进",
      ]
        .filter(Boolean)
        .join("、")
      return { episode: i + 1, lines, spoken, cues, size, scenes, risks }
    })
}
export function parsePilot(raw: string, script: string, seconds: 60 | 90 | 120, requireChecks = false) {
  const info = pilotSchema.parse({ ...findings.parse(JSON.parse(raw)), seconds })
  const rows = measure(script, seconds)
  if (
    (requireChecks || info.checks) &&
    (info.checks?.length !== rows.length || info.checks.some((r, i) => r.episode !== i + 1))
  )
    throw Error("爽点与钩子需要逐集核对")
  const limit = Math.min(10, rows.length)
  const used = new Set<number>()
  for (const c of info.clips) {
    const lines = rows[c.episode - 1]?.lines
    if (
      !lines ||
      c.episode > limit ||
      used.has(c.episode) ||
      c.end <= c.start ||
      c.end > lines.length ||
      [lines[c.start - 1], lines[c.end - 1]].some((l) => !l || /^第\s*\d+\s*[集场]|^人物[：:]/.test(l))
    )
      throw Error("素材集号或起止行错误")
    used.add(c.episode)
  }
  if (used.size < Math.min(5, limit) || info.costs.some((c) => c.episode > rows.length))
    throw Error("缺少素材或成本集号有误")
  return info
}
export function reportRows(script: string, info: Pilot) {
  // Historical reports retain the screening threshold used when they were issued.
  return measure(script, info.seconds, info.rhythm ? speechBudget(info.seconds) : info.seconds * 3)
}
export function pilotText(script: string, info: Pilot) {
  const rows = reportRows(script, info)
  const flags = rows.filter((r) => r.risks)
  const clips = info.clips.map((c) => {
    const lines = rows[c.episode - 1].lines
    return [
      "第" + c.episode + "集 · " + c.angle,
      "起　" + lines[c.start - 1],
      "止　" + lines[c.end - 1],
      c.reason,
    ].join("\n")
  })
  return [
    ...(info.skill ? ["乔-小说转剧本跑量短测版 · " + info.skill.version + " · " + info.skill.revision] : []),
    ...(info.refinement
      ? [
          "定稿精修 · 采纳 " +
            info.refinement.adopted +
            " 组，退回 " +
            info.refinement.rejected +
            " 组。" +
            (info.refinement.changed.length
              ? "调整第 " + info.refinement.changed.join("、") + " 集。"
              : "保留原审校稿。"),
        ]
      : []),
    "01　开场与前三集",
    info.opening,
    info.payoff,
    "02　前十集可剪素材",
    ...clips,
    "03　制作成本与替代拍法",
    ...info.costs.map((c) => "第" + c.episode + "集　" + c.risk + "\n" + c.saving),
    "04　分集节奏检查 · 目标每集" + info.seconds + "秒",
    "口播含对白、OS、VO。" +
      rhythmNote(info) +
      "△行包括画面、字幕与音效，不能等同镜头数。建议优先试读" +
      (flags.length ? flags.map((r) => "第" + r.episode + "集").join("、") : "前三集") +
      "。未实测时长、投流或成本。",
    ...rows.map(
      (r) => r.lines[0] + "　" + r.scenes + "场　口播" + r.spoken + "字　△" + r.cues + "行　" + r.risks,
    ),
    ...(info.checks
      ? [
          "05　逐集爽点与追看钩子",
          "两项独立评级，末集评收束和余味，尚无下集验证。评级为文本判断。" +
            (info.rhythm ? "行号从每集集名起算，含场头与人物，跳过空行。" : ""),
          ...info.checks.map(
            (c) =>
              "第" +
              c.episode +
              "集 · 爽点" +
              c.reward +
              " / 钩子" +
              c.hook +
              "\n" +
              c.result +
              "\n集尾　" +
              c.cut +
              "\n" +
              c.bridge +
              (info.rhythm?.[c.episode - 1]
                ? "\n复核　" + rhythmSummary(info.rhythm[c.episode - 1], c.episode === rows.length)
                : ""),
          ),
        ]
      : []),
  ].join("\n\n")
}
