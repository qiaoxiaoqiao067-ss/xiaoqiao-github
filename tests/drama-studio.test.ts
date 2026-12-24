import test from "node:test"
import assert from "node:assert/strict"
import { blank, flaws, mergeReading, projectSchema, summary, template } from "../src/lib/drama/model"
import { checkAdaptation, currentEdition, sourceChanged, splitEpisodes } from "../src/lib/drama/development"
import { makeWord } from "../src/lib/drama/word"
import { parseSubs } from "../src/lib/drama/media"
import { routeAccess } from "../src/lib/supabase/route-access"
import mammoth from "mammoth"

test("manual choice, source, editable screenplay, approved screenplay", () => {
  const p = blank()
  assert.equal(routeAccess("/content/drama"), "/content")
  assert.equal(projectSchema.safeParse(p).success, false)
  p.title = "测试"
  p.intel = "人工录入的选题依据"
  assert.equal(summary(p).step, 0)
  p.channel = "novel"
  assert.equal(summary(p).step, 1)
  p.source = "原文"
  assert.equal(summary(p).step, 1) // 校对原文仍属于素材成稿
  p.script = template
  assert.equal(summary(p).step, 3)
  p.final = true
  assert.equal(summary(p).step, 4)
  assert(!("source" in summary(p)))
})
test("manual review guards and per-episode scene numbering", () => {
  assert.equal(flaws(template), "")
  assert.equal(flaws(template + "\n" + template.replace("第1集", "第2集")), "")
  for (const s of [
    "",
    template + "\n" + template,
    template.replace("人物：", "出场："),
    template.replace("△", ""),
    template.replace("林夏：", "待核："),
    template.replace("日 内", ""),
  ])
    assert.ok(flaws(s))
})
test("OCR overlap and SRT/VTT timestamps", () => {
  assert.equal(
    mergeReading("走过小巷，看见了老房子。", "看见了老房子。\n门开了。"),
    "走过小巷，看见了老房子。\n门开了。",
  )
  assert.equal(parseSubs("1\r\n00:00:01,250 --> 00:00:02,700\r\n你好")[0].start, 1.25)
  assert.equal(parseSubs("WEBVTT\n\n00:01.000 --> 00:02.100\n你好")[0].end, 2.1)
  assert.throws(() => parseSubs("无效文件"))
})
test("Word roundtrip preserves Chinese, OS, VO and XML-sensitive characters", async () => {
  const input = template + "\n旁白（VO）：<雨夜> & 归人"
  const doc = await makeWord("短剧", input)
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(doc) })
  for (const line of input.split("\n")) assert.ok(value.includes(line))
})

test("editions and offline records survive reload without exposing the script in the project table", () => {
  const raw = {
    ...blank(),
    title: "甲",
    intel: "选题",
    channel: "script",
    version: 6,
    script: template,
    activeRoute: "A",
    editions: { A: { text: template, origin: 2, review: "检查结尾" } },
    handoff: { 送翻: { owner: "甲", status: "进行中", date: "2026-12-23" } },
  }
  const p = projectSchema.parse(raw)
  assert.equal(summary(p).step, 3)
  assert.ok(!("editions" in summary(p)) && !("handoff" in summary(p)))
  assert.equal(summary({ ...p, delivered: { route: "A", version: 5 } }).step, 4)
  assert.equal(summary({ ...p, activeRoute: "B" }).step, 2)
  const changed = sourceChanged({ ...p, script: template + "\n△门关上。" })
  assert.equal(currentEdition(changed, "A")?.origin, 2)
  assert.equal(currentEdition(changed, "base")?.origin, 7)
  assert.equal(changed.handoff?.送翻?.owner, "甲")
  assert.equal(changed.activeRoute, undefined)
  assert.equal(projectSchema.safeParse({ ...p, deadline: "2026-02-31" }).success, false)
})

test("localization preserves episode IDs and A preserves scene order", () => {
  const extraScene = template + "\n第2场 餐厅 日 内"
  const second = template.replace("第1集", "第2集")
  assert.throws(() => checkAdaptation(template, extraScene, "A"))
  assert.doesNotThrow(() => checkAdaptation(template, extraScene, "B"))
  assert.throws(() => checkAdaptation(template, second, "B"))
  assert.throws(() => splitEpisodes(template + "\n" + template))
  assert.equal(splitEpisodes("剧名\n" + template + "\n" + second).length, 2)
})

import { instruction } from "../src/lib/drama/engine"
test("keep novel adaptation, reading OCR, timed video restoration and localization distinct", () => {
  const base = { job: "write" as const, title: "剧名", text: "正文", brief: "", market: "北美英语区" }
  const novel = instruction({ ...base, channel: "novel" })
  assert.match(novel, /北美英语区/)
  assert.match(novel, /9:16 AI 仿真人/)
  assert.match(novel, /跨章分集/)
  assert.match(novel, /自然整句/)
  const video = instruction({ ...base, channel: "video" })
  assert.doesNotMatch(video, /北美英语区|跨章分集/)
  assert.match(video, /保留全部对白/)
  const ocr = instruction({ job: "ocr", images: [] })
  assert.match(ocr, /不得续写、改写或总结/)
  const timed = instruction({ job: "restore", duration: 10, images: [], context: "", evidence: "" })
  assert.match(timed, /集尾未定格不得补出结果/)
  assert.match(timed, /画外/)
  const localized = instruction({
    job: "develop",
    task: "localize",
    route: "A",
    market: base.market,
    brief: "",
    text: base.text,
    context: "",
  })
  assert.match(localized, /9:16 AI 仿真人/)
  assert.match(localized, /北美英语区/)
  assert.match(localized, /保持集号和集数/)
})
