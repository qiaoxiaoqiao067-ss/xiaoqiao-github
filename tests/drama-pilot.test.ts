import test from "node:test"
import assert from "node:assert/strict"
import { measure, parsePilot, pilotText } from "../src/lib/drama/pilot"
import { blank, projectSchema, summary } from "../src/lib/drama/model"
const ep = (i: number) =>
  "第" +
  i +
  "集　敲门\n第1场 客厅 日 内\n人物：小齐\n△门外传来脚步声。\n\n小齐：谁？\n△门开了。\n第2场 门口 夜 外\n人物：爸爸\n爸爸（VO）：是我。\n△他递来一把钥匙。"
const script = Array.from({ length: 20 }, (_, i) => ep(i + 1)).join("\n\n")
const clips = Array.from({ length: 5 }, (_, i) => ({
  episode: i + 1,
  start: 4,
  end: 6,
  angle: "冲突" + i,
  reason: "突发开门",
}))
const report = {
  opening: "开场有脚步声",
  payoff: "第三集知道是谁",
  clips,
  costs: [{ episode: 19, risk: "群戏", saving: "保留声音" }],
}
test("V2 counts spoken copy, not cues, speaker names or episode numbers", () => {
  const rows = measure(script, 90)
  assert.equal(rows.length, 20)
  assert.equal(rows[0].spoken, 3)
  assert.equal(rows[0].scenes, 2)
  assert.equal(rows[0].cues, 3)
  assert.match(measure(ep(1) + "\n小齐：" + "我".repeat(200), 60)[0].risks, /对白偏长/)
})
test("only real, distinct early episodes and valid cut points can be exported", () => {
  const parse = (data: object) => parsePilot(JSON.stringify({ ...report, ...data }), script, 90)
  for (const invalid of [
    { episode: 11 },
    { episode: 2 },
    { start: 1 },
    { start: 3 },
    { start: 6 },
    { end: 99 },
    { end: 7 },
  ]) {
    assert.throws(() => parse({ clips: [{ ...clips[0], ...invalid }, ...clips.slice(1)] }))
  }
  assert.throws(() => parse({ clips: clips.slice(1) }))
  assert.throws(() => parse({ costs: [{ ...report.costs[0], episode: 21 }] }))
  const doc = pilotText(script, parse({}))
  assert.match(doc, /起　△门外传来脚步声。/)
  assert.match(doc, /止　△门开了。/)
})
test("single-episode projects and pre-V2 projects still work", () => {
  const pilot = parsePilot(
    JSON.stringify({ ...report, clips: clips.slice(0, 1), costs: [{ ...report.costs[0], episode: 1 }] }),
    ep(1),
    60,
  )
  const project = { ...blank(), title: "门", intel: "一封信", script: ep(1) }
  assert.equal(projectSchema.parse(project).pilot, undefined)
  assert.equal("pilot" in summary({ ...project, pilot }), false)
  assert.equal(projectSchema.parse({ ...project, pilot }).pilot?.clips.length, 1)
})

import { missingQuote } from "../scripts/drama-fusion"
test("V2.1 protects complete spoken lines and punctuation without imposing a word limit", () => {
  const line = "小齐：你看，我把那封信给你带来了。"
  const brief = "保持原意\n【保留原句】" + line + "\n【保留原句】爸爸：等一下。"
  const check = (s: string) => missingQuote("△下雨。\n" + s + "\n爸爸：等一下。", brief)
  assert.equal(check(line), "")
  for (const s of [
    line.replace("你看，", ""),
    line.replace("，", "。\n小齐："),
    line.replace("小齐", "阿九"),
    line + "好。",
  ])
    assert.ok(check(s))
  assert.equal(missingQuote(script, "自然口语"), "")
})
test("V2.1 reports independent payoff and cliffhanger with every transition in order", () => {
  const checks = Array.from({ length: 20 }, (_, i) => ({
    episode: i + 1,
    reward: "强",
    result: "旧信归还",
    hook: "弱",
    cut: "两人握手",
    bridge: "下集开场才看信",
  }))
  const parse = (a: unknown) => parsePilot(JSON.stringify({ ...report, checks: a }), script, 90, true)
  for (const invalid of [
    undefined,
    checks.slice(1),
    checks.slice().reverse(),
    [checks[0], ...checks.slice(0, -1)],
    [{ ...checks[0], reward: "" }, ...checks.slice(1)],
  ])
    assert.throws(() => parse(invalid))
  const text = pilotText(script, parse(checks))
  assert.match(text, /第20集 · 爽点强 \/ 钩子弱/)
  assert.match(text, /下集开场才看信/)
  assert.doesNotMatch(pilotText(script, parsePilot(JSON.stringify(report), script, 90)), /05　逐集/)
})
