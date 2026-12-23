import { episodesSchema } from "./teardown"
import { pilotSchema } from "./pilot"
import { z } from "zod"
import { developmentFields, progress } from "./development"
export const projectSchema = z.object({
  ...developmentFields,
  id: z.string().uuid(),
  version: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(100),
  intel: z.string().trim().min(1).max(5000),
  owner: z.string().max(60),
  market: z.string().max(80),
  reference: z.string().max(1000),
  channel: z.enum(["", "video", "novel", "script"]),
  source: z.string().max(1000000),
  file: z.string().max(1200),
  brief: z.string().max(2000),
  pilot: pilotSchema.optional(),
  teardown: episodesSchema.optional(),
  script: z.string().max(150000),
  final: z.boolean(),
  archived: z.boolean(),
  updated: z.string().max(50),
})
export type Project = z.infer<typeof projectSchema>
export type Summary = Omit<
  Project,
  "source" | "script" | "brief" | "file" | "pilot" | "teardown" | "editions" | "handoff"
> & {
  action: string
  step: number
}
export function blank(): Project {
  return {
    id: crypto.randomUUID(),
    version: 0,
    title: "",
    intel: "",
    owner: "",
    market: "",
    reference: "",
    channel: "",
    source: "",
    file: "",
    brief: "",
    script: "",
    final: false,
    archived: false,
    updated: "",
  }
}
export function summary(p: Project): Summary {
  const { id, version, title, intel, owner, market, reference, channel, updated, final, archived } = p
  return {
    id,
    version,
    title,
    intel: intel.slice(0, 160),
    owner,
    market,
    reference,
    channel,
    updated,
    final,
    archived,
    deadline: p.deadline,
    activeRoute: p.activeRoute,
    ...progress(p),
  }
}
export const episode = /^第\s*[\d零〇一二三四五六七八九十百两]+\s*集/
export const scene = /^第\s*[\d一二三四五六七八九十百]+\s*场/
export const template =
  "第1集\n第1场 客厅 日 内\n人物：林夏、周远\n△林夏推开门，把信封放在桌上。\n林夏：你看过这封信吗？\n周远（OS）：她知道了。"
export function flaws(script: string) {
  const lines = script
    .trim()
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length || !episode.test(lines[0])) return "请以“第1集”开头，按集整理分场。"
  if (/待核|待确认|待补|听不清|无法辨认|\x60{3}/.test(script))
    return "还有待核内容或格式标记，请校对后再定稿。"
  const ids = new Set<string>()
  let number = "",
    label = "",
    cast = false,
    action = false
  function issue() {
    if (!number) return ""
    if (!label) return number + "缺少场次。"
    return !cast ? label + "缺少“人物：”行。" : !action ? label + "缺少以 △ 开头的动作。" : ""
  }
  for (const line of lines) {
    const ep = line.match(episode)?.[0],
      sc = line.match(scene)?.[0]
    if (ep || sc) {
      if (ep || label) {
        const error = issue()
        if (error) return error
      }
      if (ep) {
        number = ep
        label = ""
      }
      if (sc) {
        label = number + sc
        const rest = line.slice(sc.length)
        if (
          !/[日夜晨晚昏昼午]/.test(rest) ||
          !/[内外]/.test(rest) ||
          rest.replace(/[\s，、.·/|（）()日夜内外-]/g, "").length < 1
        )
          return label + "请补全地点、日夜及内外景。"
        cast = false
        action = false
      }
      const id = (label || number).replace(/\s/g, "")
      if (ids.has(id)) return id + "编号重复，请检查。"
      ids.add(id)
    } else if (/^人物[：:]\s*\S/.test(line) && label) cast = true
    else if (/^△\s*\S/.test(line) && label) action = true
    else if (!label || !/^.{1,36}[：:]\s*\S/.test(line))
      return "请按场次、人物、△动作或角色：对白排版。请检查「" + line.slice(0, 16) + "」。"
  }
  return issue()
}
export function mergeReading(previous: string, part: string) {
  const next = part.trim()
  if (!previous || !next) return previous || next
  const clean = (s: string) => s.replace(/[\s，。！？、“”‘’；,.：]/g, "")
  const tail = clean(previous.slice(-3500)),
    head = clean(next)
  for (let k = Math.min(tail.length, head.length); k >= 6; k--) {
    if (!tail.endsWith(head.slice(0, k))) continue
    let i = 0,
      n = 0
    while (i < next.length && n < k) {
      n += clean(next[i]).length
      i++
    }
    const rest = next.slice(i).replace(/^[\s，。！？、；,.：]+/, "")
    return rest ? previous + "\n" + rest : previous
  }
  return previous + "\n" + next
}
