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
const findings = z.object({
  opening: note,
  payoff: note,
  clips: z.array(clip).min(1).max(10),
  costs: z
    .array(z.object({ episode: index, risk: note, saving: note }))
    .min(1)
    .max(6),
})
export const pilotSchema = findings.extend({
  seconds: z.union([z.literal(60), z.literal(90), z.literal(120)]),
})
export type Pilot = z.infer<typeof pilotSchema>

// Positions refer to nonempty, trimmed lines, including headings and cast lists.
export function measure(script: string, seconds: number) {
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
        spoken > seconds * 3 && "对白偏长",
        size > Math.round((850 * seconds) / 90) && "篇幅偏长",
        cues > Math.ceil(seconds / 4) && "动作或提示密集",
        spoken < seconds / 2 && cues > seconds / 5 && "主要靠画面推进",
      ]
        .filter(Boolean)
        .join("、")
      return { episode: i + 1, lines, spoken, cues, size, scenes, risks }
    })
}
export function parsePilot(raw: string, script: string, seconds: 60 | 90 | 120) {
  const info = pilotSchema.parse({ ...findings.parse(JSON.parse(raw)), seconds })
  const rows = measure(script, seconds)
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
export function pilotText(script: string, info: Pilot) {
  const rows = measure(script, info.seconds)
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
    "01　开场与前三集",
    info.opening,
    info.payoff,
    "02　前十集可剪素材",
    ...clips,
    "03　制作成本与替代拍法",
    ...info.costs.map((c) => "第" + c.episode + "集　" + c.risk + "\n" + c.saving),
    "04　分集节奏检查 · 目标每集" + info.seconds + "秒",
    "口播含对白、OS、VO，按每秒3字筛查。△行包括画面、字幕与音效，不能等同镜头数。建议优先试读" +
      (flags.length ? flags.map((r) => "第" + r.episode + "集").join("、") : "前三集") +
      "。未实测时长、投流或成本。",
    ...rows.map(
      (r) => r.lines[0] + "　" + r.scenes + "场　口播" + r.spoken + "字　△" + r.cues + "行　" + r.risks,
    ),
  ].join("\n\n")
}
