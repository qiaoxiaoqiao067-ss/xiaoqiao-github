import { z } from "zod"

export const edition = "团队精细拉片版 1.0"
export const maxBytes = 360 * 1024 * 1024
const lines = z.array(z.string().trim().min(1).max(2000)).max(200)
export const observations = z.object({
  characters: lines,
  notes: lines,
  scenes: z
    .array(
      z.object({
        at: z.number().nonnegative(),
        continues: z.boolean(),
        heading: z.string().trim().min(1).max(200),
        cast: lines,
        lines: lines.min(1),
      }),
    )
    .min(1)
    .max(60),
})
export type Observations = z.infer<typeof observations>
export const savedEpisode = z.object({
  number: z.number().int().min(1).max(9999),
  source: z.string().min(1).max(300),
  duration: z.number().positive().max(1200.1),
  cast: z.string().max(20000),
  script: z.string().trim().min(1).max(150000),
  notes: z.string().max(40000),
})
export type SavedEpisode = z.infer<typeof savedEpisode>
export const episodesSchema = z
  .array(savedEpisode)
  .max(999)
  .refine((items) => new Set(items.map((e) => e.number)).size === items.length, "集号重复")
export function stamp(seconds: number) {
  const n = Math.floor(seconds)
  return (
    Math.floor(n / 60)
      .toString()
      .padStart(2, "0") +
    ":" +
    (n % 60).toString().padStart(2, "0")
  )
}
export function checkpoint(report: Observations, span: number) {
  if (
    report.scenes[0].at !== 0 ||
    report.scenes.some((s, i, a) => s.at >= span || (i > 0 && (s.continues || s.at <= a[i - 1].at)))
  )
    throw Error("逐场时间码异常，请重试本集。")
  return report
}
// Convert a uniform absolute clock only with a known origin. Never clamp or reorder cuts.
export function windowReport(input: Observations, start: number, span: number) {
  const offset = input.scenes[0].at === start ? start : 0
  const scenes = input.scenes.map((s, i) => ({
    ...s,
    at: Number((s.at - offset).toFixed(4)),
    continues: i === 0 && s.continues,
  }))
  return checkpoint({ ...input, scenes }, span)
}
function overlap(a: string[], b: string[]) {
  const key = (s: string) => s.replace(/[，。！？、…\s]/g, "")
  for (let n = Math.min(a.length, b.length); n > 0; n--) {
    const head = b.slice(0, n)
    if (
      head.some((l) => /^[^△【]{1,24}：.{6}/.test(l)) &&
      head.every((l, i) => key(l) === key(a[a.length - n + i]))
    )
      return n
  }
  return 0
}
export class EpisodeDraft {
  sections: { start: number; end: number; heading: string; cast: Set<string>; lines: string[] }[] = []
  cast = new Set<string>()
  notes = new Set<string>()
  add(report: Observations, start: number, end: number) {
    checkpoint(report, end - start)
    for (const c of report.characters) this.cast.add(c)
    for (const n of report.notes) this.notes.add(stamp(start) + "–" + stamp(end) + "　" + n)
    report.scenes.forEach((s, i, a) => {
      let section = this.sections.at(-1)
      const join = i === 0 && section?.end === start && (s.continues || section.heading === s.heading)
      if (!section || !join) {
        section = { start: start + s.at, end, heading: s.heading, cast: new Set(), lines: [] }
        this.sections.push(section)
      }
      section.end = a[i + 1] ? start + a[i + 1].at : end
      s.cast.forEach((c) => section.cast.add(c))
      section.lines.push(...s.lines.slice(join ? overlap(section.lines, s.lines) : 0))
    })
  }
  script() {
    return this.sections
      .map((s, i) =>
        [
          "第" + (i + 1) + "场　" + s.heading + "　" + stamp(s.start) + "–" + stamp(s.end),
          "人物：" + ([...s.cast].join("、") || "无"),
          ...s.lines,
        ].join("\n"),
      )
      .join("\n\n")
  }
}
export function mergedText(items: SavedEpisode[]) {
  const sorted = [...items].sort((a, b) => a.number - b.number)
  return [
    "分集索引",
    ...sorted.map((e) => "第 " + e.number + " 集　" + e.source + "　" + stamp(Math.round(e.duration))),
    "人物表",
    ...sorted.map((e) => "第 " + e.number + " 集　" + (e.cast || "未辨识到具名人物")),
    ...sorted.map((e) => "第" + e.number + "集\n" + e.script),
    "校注",
    ...sorted.map((e) => "第 " + e.number + " 集　" + (e.notes || "无记录")),
  ].join("\n")
}
