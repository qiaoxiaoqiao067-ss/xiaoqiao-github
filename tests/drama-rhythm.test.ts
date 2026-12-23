import test from "node:test"
import assert from "node:assert/strict"
import { dialogueIssue } from "../scripts/drama-fusion"
import { parseRhythm, screenRhythm, ScreeningError } from "../scripts/drama-rhythm"
import { measure, speechBudget, reportRows, pilotText, type Pilot } from "../src/lib/drama/pilot"

const script =
  "第1集　我自己签字\n第1场 办公室 日 内\n人物：周岚\n△周岚拿起笔。\n周岚：爸，这次我自己签字。\n第2集　送行\n第1场 家里 日 内\n人物：周父\n△周父把笔抽走。\n第2场 学校 日 外\n人物：周岚\n△【字幕】城北中学"
const rows = measure(script, 90)
const checks = [
  { episode: 1, payoff: 5, reply: 4, issues: [], note: "反击后父亲夺笔" },
  { episode: 2, payoff: 0, reply: 0, issues: [], note: "地点收束" },
]
const valid = JSON.stringify({ checks })
test("screening uses real lines, checks both sides and handles the last cut separately", () => {
  const result = parseRhythm(valid, rows)
  assert.deepEqual(result[0].issues, ["集名"])
  assert.deepEqual(result[1].issues, ["兑现", "钩子"])
  assert.match(result[1].note, /末镜/)
  const parse = (r: object) =>
    parseRhythm(JSON.stringify({ checks: [{ ...checks[0], ...r }, checks[1]] }), rows)
  for (const r of [{ episode: 2 }, { payoff: 3 }, { payoff: 6 }, { reply: 1 }, { reply: 7 }, { reply: 9 }])
    assert.throws(() => parse(r))
  assert.ok(parse({ reply: 0 })[0].issues.includes("钩子"))
  assert.throws(() => parseRhythm(JSON.stringify({ checks: [checks[0], { ...checks[1], reply: 4 }] }), rows))
})
test("the time warning never cuts dialogue and historical reports retain their budgets", () => {
  const info: Pilot = { seconds: 90, opening: "开场", payoff: "结果", clips: [], costs: [] }
  for (const s of [60, 90, 120]) {
    const budget = speechBudget(s)
    assert.equal(budget, ({ 60: 153, 90: 230, 120: 307 } as Record<number, number>)[s])
    const at = "第1集　出门\n周岚（VO）：" + "好".repeat(budget) + "！"
    assert.equal(measure(at, s)[0].risks, "")
    const over = measure(at + "呀", s)[0]
    assert.match(over.risks, /对白偏长/)
    assert.equal(over.lines.join("\n"), at + "呀")
  }
  const old = "第1集　登记\n周岚：" + "好".repeat(231)
  assert.equal(reportRows(old, info)[0].risks, "")
  assert.match(pilotText(old, { ...info, rhythm: checks.slice(0, 1) }), /230字提醒试读/)
})
test("natural sentences cannot be mechanically split, even when punctuation changes", () => {
  const before = "姐姐：下午三点，护士会来接你。"
  assert.ok(dialogueIssue(before, "姐姐：下午三点。\n姐姐：护士会来接你。", ""))
  assert.equal(dialogueIssue(before, before, ""), "")
  assert.equal(dialogueIssue(before, "姐姐：下午三点。\n弟弟：我不去。", ""), "")
  assert.ok(dialogueIssue(script, script.replace("爸，", ""), "【保留原句】周岚：爸，这次我自己签字。"))
})
test("retry malformed evidence once and never accept an unchecked script", async () => {
  const cache = async (_: string, f: () => Promise<string>) => f()
  let calls = 0
  const result = await screenRhythm(
    script,
    90,
    "计划",
    "preflight",
    async () => (++calls === 1 ? "{}" : valid),
    cache,
  )
  assert.equal(result.length, 2)
  assert.equal(calls, 2)
  await assert.rejects(
    screenRhythm(script, 90, "计划", "postflight", async () => "{}", cache),
    ScreeningError,
  )
})

test("a final reveal on a document is not a location announcement", () => {
  const rows = measure(script.replace("城北中学", "断亲协议"), 90)
  assert.ok(!parseRhythm(valid, rows)[1].issues.includes("钩子"))
})
