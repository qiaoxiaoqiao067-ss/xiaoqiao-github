import { z } from "zod"
import { checkEpisodes } from "../src/lib/drama/local"
import { measure } from "../src/lib/drama/pilot"
import { missingQuote } from "./drama-fusion"

const n = z.number().int().positive()
const patch = z.object({
  episode: n,
  start: n,
  end: n,
  anchor: z.string().trim().min(2),
  after: z.string(),
})
const proposal = z.object({
  groups: z.array(z.object({ reason: z.string().trim().min(2), edits: z.array(patch).min(1) })),
})
type Groups = z.infer<typeof proposal>["groups"]
const verdict = z.object({
  decisions: z.array(z.object({ group: n, keep: z.boolean(), why: z.string().trim().min(2) })),
  continuous: z.boolean(),
})
export class EditIssue extends Error {}

// Use coordinates in the immutable baseline. A rejected group never shifts another group's ranges.
export function applyGroups(base: string, brief: string, count: number, groups: Groups) {
  const lines = base.split("\n")
  const positions: number[][] = []
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue
    if (/^第\s*\d+\s*集/.test(line.trim())) positions.push([])
    positions.at(-1)?.push(i)
  }
  const edits = groups
    .flatMap((g) => g.edits)
    .map((e) => {
      const pos = positions[e.episode - 1]
      const start = pos?.[e.start - 1],
        end = pos?.[e.end - 1]
      if (
        start === undefined ||
        end === undefined ||
        start > end ||
        !lines[start].trim().startsWith(e.anchor)
      )
        throw new EditIssue("范围或行首不符，第" + e.episode + "集第" + e.start + "行")
      const replacement = e.after.trim() ? e.after.trim().split(/\r?\n/) : []
      if (
        (e.start === 1 && !replacement[0]?.startsWith("第" + e.episode + "集")) ||
        replacement.slice(e.start === 1 ? 1 : 0).some((l) => /^第\s*\d+\s*集/.test(l.trim()))
      )
        throw new EditIssue("不得增删或移动集号")
      return { start, end, replacement }
    })
    .sort((a, b) => b.start - a.start)
  let limit = lines.length
  for (const e of edits) {
    if (e.end >= limit) throw new EditIssue("修改范围重叠")
    lines.splice(e.start, e.end - e.start + 1, ...e.replacement)
    limit = e.start
  }
  const out = lines.join("\n")
  const issue = checkEpisodes(out, 1, count) || missingQuote(out, brief)
  if (issue || out.length > 150000) throw new EditIssue(issue || "篇幅超限")
  const protectedLines = [...brief.matchAll(/^\s*【保留原句】([^\r\n]+)/gm)]
    .map((m) => m[1].trim())
    .filter(Boolean)
  function anchors(s: string) {
    return s
      .split(/(?=^第\s*\d+\s*集)/m)
      .map((ep) =>
        ep
          .split("\n")
          .filter(
            (l) =>
              protectedLines.includes(l.trim()) ||
              protectedLines.includes(l.trim().replace(/^[^：:]+[：:]/, "")),
          ),
      )
  }
  if (JSON.stringify(anchors(base)) !== JSON.stringify(anchors(out)))
    throw new EditIssue("锁定台词的原集、原句或顺序被改变")
  return out
}
type Ask = (task: string, data: object) => Promise<string>
type Cache = (key: string, work: () => Promise<string>) => Promise<string>
const editTask =
  '执行定稿前精修。先通读已审校的底稿，只改影响观众的具体问题。核对开头三集反击与证据、中段手续是否挤掉本集小胜、人物见证后有没有行动、每个切点能否被下集第一场接住、最后是否只剩到站字幕。能前移的胜利要连同相邻集一起调整，勿漏人、重复或提前揭晓。用原文支持的动作回扣关系和未竟目标。用替换代替扩写。按90秒850字符同比折算参考上限，底稿每集给了实际字符数，接近上限的先删冗余再补戏，优先解决已有偏长和中段兑现拖延。保留自然对白、已成立的戏和保护行。每一组必须能独立撤销，相互依赖的修改归同一组。只输出 JSON {"groups":[{"reason":"具体缺口和改法","edits":[{"episode":1,"start":4,"end":5,"anchor":"原起始行前几个字","after":"替换后的完整行，多行用换行符"}]}]}。每集独立编号，start和end是底稿非空行号，含两端。anchor逐字复制原起始行开头约8个字，不含编号，短行取全行。after不带行号，整段删除用空字符串，插入则连同原行替换。不得重叠。所有集均无改进可用空数组。'
const judgeTask =
  '独立复审定稿前精修。先读候选稿，再与底稿、原著和出稿要求核对。按组从1顺序逐项决策。判断回报时机、结尾追问和下集实际回应、对白语气和连续性，末集看收束。改善明确才keep为true，纯换词、压碎台词、泄底、越界、制造矛盾、移除有效回扣的整组退回。检查只合并保留组后的完整故事，核查改动集及相邻集的时间、人物、场头、事件、数量、道具，确认原文边界和业务合规。只输出 JSON {"decisions":[{"group":1,"keep":true,"why":"具体依据"}],"continuous":true}。没有提案时决策为空。合并后仍有硬伤则continuous为false。'
export async function refine(
  base: string,
  brief: string,
  text: string,
  count: number,
  seconds: number,
  ask: Ask,
  get: Cache,
  progress: (label: string, done: number) => Promise<void>,
) {
  const rows = measure(base, seconds)
  const numbered = rows.map((r) => ({
    集: r.episode,
    字符: r.size,
    口播: r.spoken,
    画面提示: r.cues,
    风险: r.risks,
    正文: r.lines.map((l, i) => i + 1 + " " + l),
  }))
  async function compare(key: string, groups: Groups, prior: Groups) {
    const before = applyGroups(base, brief, count, prior)
    const previous = measure(before, seconds)
    const candidate = applyGroups(base, brief, count, [...prior, ...groups])
    await progress("改前改后对读 · 退回削弱原稿的修改", count)
    const choice = await get(key, () =>
      ask(judgeTask, {
        候选稿: candidate,
        底稿: before,
        原著: text,
        各组: groups,
        节奏: measure(candidate, seconds).map((r, i) => ({
          集: r.episode,
          原字符: previous[i].size,
          改后字符: r.size,
          改后口播: r.spoken,
          试读风险: r.risks,
        })),
      }),
    )
    const { decisions, continuous } = verdict.parse(JSON.parse(choice))
    if (!continuous || decisions.length !== groups.length || decisions.some((d, i) => d.group !== i + 1))
      throw new EditIssue("合并后仍有硬伤或缺少逐组决策，请复查相邻集，精简改动")
    const kept = groups.filter((_, i) => decisions[i].keep)

    const declined = groups.flatMap((g, i) => (decisions[i].keep ? [] : [{ ...g, why: decisions[i].why }]))
    return { kept, declined, script: applyGroups(base, brief, count, [...prior, ...kept]) }
  }
  function isInvalid(e: unknown) {
    return e instanceof SyntaxError || e instanceof z.ZodError || e instanceof EditIssue
  }
  let feedback = ""
  for (let round = 1; round <= 2; round++) {
    await progress("定稿精修 · 提前兑现、强化反击与跨集承接", count)
    const raw = await get("fine-" + round, () =>
      ask(editTask, { 底稿: numbered, 原著: text, 上轮校验: feedback }),
    )
    try {
      const { groups } = proposal.parse(JSON.parse(raw))

      const first = await compare("compare-" + round, groups, [])
      let { script } = first
      let adopted = first.kept.length,
        rejected = first.declined.length
      // A single correction pass, limited to declined episodes. Keep the verified merge on invalid edits.
      if (first.declined.length) {
        const allowed = new Set(first.declined.flatMap((g) => g.edits.map((e) => e.episode)))
        await progress("退回项复修 · 核对时间、道具和原文依据", count)
        const retry = await get("repair-" + round, () =>
          ask(
            editTask +
              " 本次只修复退回的具体问题。按原底稿行号给出全新的替换，绝不能复用被否决的错误或改动已通过的段落。保留有价值的动作，修正时间指代、人物知情、道具和前置证据。能删掉重复信息就不要加长。若只是无效换词或无法改善，跳过。不得引入无关改动。",
            {
              原著: text,
              底稿: numbered,
              退回项: first.declined,
              已通过: first.kept,
              允许集号: [...allowed],
            },
          ),
        )
        try {
          const fix = proposal.parse(JSON.parse(retry)).groups
          if (fix.length && fix.every((g) => g.edits.every((e) => allowed.has(e.episode)))) {
            const last = await compare("recheck-" + round, fix, first.kept)
            script = last.script
            adopted += last.kept.length
            rejected += last.declined.length
          }
        } catch (e) {
          if (!isInvalid(e)) throw e
        }
      }
      const final = measure(script, seconds)
      const changed = rows
        .filter((r, i) => r.lines.join("\n") !== final[i].lines.join("\n"))
        .map((r) => r.episode)
      return { script, summary: { changed, adopted, rejected } }
    } catch (e) {
      if (!isInvalid(e)) throw e
      feedback = e instanceof EditIssue ? e.message : "仅使用约定的 JSON 格式，检查字段、转义和行号。"
    }
  }
  throw new EditIssue("定稿精修未通过，已在本机保留审校稿。" + feedback)
}
