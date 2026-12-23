import { z } from "zod"
import type { Project } from "./model"

export const stages = ["选题立项", "素材成稿", "海外开发", "审稿定稿", "交付"]
export const channels = { video: "短剧视频", novel: "小说原文", script: "已有剧本", "": "仅录入选题" }
export const routes = { base: "中文底稿", A: "A 版 · 直接本地化", B: "B 版 · 文化叙事改编" }
export type Route = keyof typeof routes
export const offlineSteps = ["送翻", "译审", "制作签收"] as const
export const statuses = ["未开始", "进行中", "已完成", "待返修"] as const
const date = z.union([z.literal(""), z.iso.date()])
const record = z.object({ owner: z.string().max(60), status: z.enum(statuses), date })
const edition = z.object({
  text: z.string().trim().min(1).max(300000),
  review: z.string().max(45000).optional(),
  previousReview: z.string().max(45000).optional(),
  approved: z.boolean().optional(),
  origin: z.number().int().nonnegative(),
})
export type Edition = z.infer<typeof edition>
export const developmentFields = {
  deadline: date.optional(),
  activeRoute: z.enum(["base", "A", "B"]).optional(),
  editions: z.object({ base: edition.optional(), A: edition.optional(), B: edition.optional() }).optional(),
  sourceVersion: z.number().int().nonnegative().optional(),
  handoff: z.partialRecord(z.enum(offlineSteps), record).optional(),
  delivered: z.object({ route: z.enum(["base", "A", "B"]), version: z.number().int().positive() }).optional(),
}
export function original(p: Project) {
  if (!p.teardown) return p.script.trim()
  return [...p.teardown]
    .sort((a, b) => a.number - b.number)
    .map((e) => "第" + e.number + "集\n" + e.script)
    .join("\n\n")
}
export function currentEdition(p: Project, route: Route): Edition | undefined {
  const stored = p.editions?.[route]
  if (stored) return stored
  if (route !== "base") return
  const text = original(p)
  if (text) return { text, origin: p.sourceVersion ?? p.version, approved: p.final }
}
export function sourceChanged(p: Project): Project {
  return {
    ...p,
    sourceVersion: p.version + 1,
    activeRoute: undefined,
    delivered: undefined,
    editions: p.editions ? { ...p.editions, base: undefined } : undefined,
  }
}
export function progress(p: Project) {
  if (!p.channel) return { step: 0, action: "确认立项" }
  if (p.delivered) return { step: 4, action: "查看交付" }
  const edition = p.activeRoute && p.editions?.[p.activeRoute]
  if (edition?.approved || (!p.activeRoute && p.final)) return { step: 4, action: "下载 Word" }
  if (edition)
    return {
      step: 3,
      action: edition.review ? "查看审稿意见" : edition.previousReview ? "复审改稿" : "审阅母稿",
    }
  if (p.activeRoute && p.activeRoute !== "base") return { step: 2, action: "继续海外开发" }
  if (p.teardown?.length) return { step: 1, action: "核对分集" }
  if (p.script.trim()) return { step: 3, action: "审校剧本" }
  return { step: 1, action: p.source ? "校对素材" : "导入素材" }
}

export function splitEpisodes(text: string) {
  const parts = text.trim().split(/(?=^第\s*[\d零〇一二三四五六七八九十百两]+\s*集)/m)
  const ids = parts.map((p) =>
    p.match(/^第\s*[\d零〇一二三四五六七八九十百两]+\s*集/)?.[0].replace(/\s/g, ""),
  )
  if (ids.length > 1 && !ids[0]) {
    parts.shift()
    ids.shift()
  }
  if (!ids[0]) throw Error("请先在正文中补上集号，例如“第1集”。")
  if (new Set(ids).size !== ids.length) throw Error("分集编号重复，请先核对底稿。")
  return parts
}

export function checkAdaptation(before: string, after: string, route: Route) {
  const signature = (value: string) =>
    Array.from(value.matchAll(/^第\s*[\d零〇一二三四五六七八九十百两]+\s*[集场]/gm), (m) =>
      m[0].replace(/\s/g, ""),
    )
  const ids = (value: string) => signature(value).filter((n) => n.endsWith("集"))
  if (ids(before).join() !== ids(after).join() || !/^第.+场/m.test(after))
    throw Error("生成结果缺少集号或场次，请重试。")
  if (route === "A" && signature(before).join() !== signature(after).join())
    throw Error("A 版场次与底稿不一致，请重新生成。")
}
