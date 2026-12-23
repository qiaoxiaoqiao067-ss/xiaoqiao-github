import { z } from "zod"
import { measure, rhythmRow, speechBudget, type RhythmRow } from "../src/lib/drama/pilot"

type Rows = ReturnType<typeof measure>
export function parseRhythm(raw: string, rows: Rows): RhythmRow[] {
  const { checks } = z.object({ checks: z.array(rhythmRow).length(rows.length) }).parse(JSON.parse(raw))
  return checks.map((c, i) => {
    const row = rows[i],
      next = rows[i + 1]
    const isBeat = (r: Rows[number], n: number) =>
      !!r.lines[n - 1] && !/^第\s*\d+\s*[集场]|^人物[：:]/.test(r.lines[n - 1])
    const issues = new Set(c.issues)
    if (c.episode !== i + 1 || (c.payoff && !isBeat(row, c.payoff))) throw Error("兑现行号或集号错误")
    if (
      c.reply &&
      (!next || !isBeat(next, c.reply) || next.lines.slice(0, c.reply).some((l) => /^第\s*2\s*场/.test(l)))
    )
      throw Error("回应须取下一集第一场，末集填0")
    if (!c.payoff) issues.add("兑现")
    if (next && !c.reply) issues.add("钩子")
    if (/对白偏长|篇幅偏长/.test(row.risks)) issues.add("时长")
    const reminders: string[] = []
    const title = row.lines[0].replace(/^第\s*\d+\s*集/, "").replace(/[\p{P}\s]/gu, "")
    if (title.length >= 5 && row.lines.slice(-3).some((l) => l.replace(/[\p{P}\s]/gu, "").includes(title))) {
      if (!issues.has("集名")) reminders.push("集名与结尾重合，检查是否提前揭底。")
      issues.add("集名")
    }
    const lastLine = row.lines.at(-1) ?? ""
    if (
      !next &&
      /^△【地点】|^△【字幕】.{0,36}(?:大学|学院|医院|中学|公司|集团|车站|机场|大厦|酒店|城|市|村|镇|码头|广场)[。！ ]*$/.test(
        lastLine,
      )
    ) {
      if (!issues.has("钩子")) reminders.push("末镜为字幕，若仅报地点，试将未竟动作后置。指定切点优先。")
      issues.add("钩子")
    }
    return { ...c, issues: [...issues], note: [...reminders, c.note].join("").slice(0, 220) }
  })
}

export class ScreeningError extends Error {}
export async function screenRhythm(
  script: string,
  seconds: number,
  plan: string,
  key: string,
  ask: (task: string, data: object) => Promise<string>,
  get: (key: string, work: () => Promise<string>) => Promise<string>,
) {
  const rows = measure(script, seconds)
  const data = {
    分集计划: plan,
    口播试读提醒: speechBudget(seconds),
    每集秒数: seconds,
    逐集: rows.map((r) => ({
      集: r.episode,
      口播: r.spoken,
      口播粗估秒: Math.ceil(r.spoken / 3),
      提示: r.risks,
      正文: r.lines.map((l, i) => i + 1 + " " + l),
    })),
  }
  const prompt =
    '只复核实际剧本，不改稿。对照分集计划，逐集查三项。①本集实质结果的证据行，准备不算赢。看下集能否提前一次小胜，连续拖延要标明。②考虑不可并行的动作和沉默，超参考时找能整段删掉的重复说明；必要的自然台词注明保留试读，禁止拆句。③对读每集最后三行和下集开头三行，查约10秒内是否回应、标题是否泄底、末集是否只剩报幕。返回纯 JSON {"checks":[{"episode":1,"payoff":8,"reply":4,"issues":[],"note":"举证回报与下集回应，若有问题写具体改法，限60字"}]}。按集号每集一条。payoff取本集结果证据的行号，reply取下一集第一场实际回应行号，不得选人物或标题场头。没有对应行填0，末集reply必填0。issues仅可包含应复核的“兑现”“时长”“钩子”“集名”“对白”，无问题为空数组。'
  for (let i = 1; i <= 2; i++) {
    const raw = await get(key + "-" + i, () =>
      ask(prompt + (i === 2 ? "请重新逐行核对，行号取每集正文左侧数字。" : ""), data),
    )
    try {
      return parseRhythm(raw, rows)
    } catch {
      if (i === 2) throw new ScreeningError("逐集复核未能定位正文，请核对行号。")
    }
  }
  throw Error("缺少逐集复核")
}
