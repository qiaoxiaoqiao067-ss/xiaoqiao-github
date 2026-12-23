import { z } from "zod"
import { flaws, type Project } from "./model"
export const spec = z
  .object({
    count: z.number().int().min(1).max(30),
    seconds: z.union([z.literal(60), z.literal(90), z.literal(120)]),
    genre: z.string().trim().max(60),
    start: z.number().int().min(1),
    end: z.number().int().max(1000000),
  })
  .refine((x) => x.end >= x.start && x.end - x.start < 60000)
export const ticket = z.object({ id: z.string().uuid(), version: z.number().int().positive() })
export const submission = ticket.extend({ options: spec })
export const jobSchema = submission.extend({ owner: z.string().uuid(), created: z.number().int() })
export type Job = z.infer<typeof jobSchema>
export type Options = z.infer<typeof spec>
export type RunState = {
  phase: "waiting" | "running" | "error" | "done" | "stopped"
  label: string
  done: number
  total: number
  updated: number
  version?: number
}
export const taskId = (x: z.infer<typeof ticket>) => x.id + "-" + x.version
export function selectedText(p: Project, o: Options) {
  if (p.archived || p.final || p.channel !== "novel" || o.end > p.source.length) return ""
  return p.source.slice(o.start - 1, o.end).trim()
}
export function checkEpisodes(s: string, from: number, through: number) {
  const issue = flaws(s)
  if (issue) return issue
  const parts = s.trim().split(/(?=^第\s*\d+\s*集)/m)
  if (parts.length !== through - from + 1) return "集数不符，请补全全部集。"
  for (const [index, part] of parts.entries()) {
    const n = from + index
    if (Number(part.match(/^第\s*(\d+)\s*集/)?.[1]) !== n) return "集号应当为第" + n + "集。"
    const scenes = part.split(/(?=^第\s*\d+\s*场)/m).slice(1)
    if (
      scenes.length < 2 ||
      scenes.length > 3 ||
      scenes.some((sc, i) => Number(sc.match(/^第\s*(\d+)/)?.[1]) !== i + 1)
    )
      return "第" + n + "集需要连续编号的2至3场。"
    if (
      part.length < 330 ||
      !part.split("\n").some((l) => /^[^△：]{1,30}：./.test(l) && !l.startsWith("人物"))
    )
      return "第" + n + "集正文过短或缺少对白。"
  }
  return ""
}
