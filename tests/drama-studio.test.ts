import test from "node:test"
import assert from "node:assert/strict"
import { blank, flaws, mergeReading, projectSchema, summary, template } from "../src/lib/drama/model"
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
  assert.equal(summary(p).step, 2)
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
