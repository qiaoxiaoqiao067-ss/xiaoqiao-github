import test from "node:test"
import assert from "node:assert/strict"
import { checkEpisodes, spec, selectedText } from "../src/lib/drama/local"
import { blank } from "../src/lib/drama/model"
import { revise } from "../scripts/drama-adapt"
import { makeWord } from "../src/lib/drama/word"
import JSZip from "jszip"
const episode = (n: number) =>
  "第" +
  n +
  "集　风起\n" +
  [1, 2]
    .map(
      (i) =>
        "第" +
        i +
        "场 小屋 日 内\n人物：明月、李华\n△明月走到门前。\n明月：还有多久？\n李华：快到了。\n" +
        "△雨水顺着窗台落下。\n".repeat(15),
    )
    .join("\n")
test("numbering, missing scenes and unchecked lines block export", () => {
  const text = episode(1) + episode(2)
  assert.equal(checkEpisodes(text, 1, 2), "")
  assert.ok(checkEpisodes(text, 1, 3))
  assert.ok(checkEpisodes(text.replace("第2集", "第3集"), 1, 2))
  assert.ok(checkEpisodes(text.replace("第2场", "第3场"), 1, 2))
  assert.ok(checkEpisodes(text + "△待核", 1, 2))
})
test("range constrained and no archived, video or final", () => {
  const o = spec.parse({ count: 20, start: 2, end: 5, seconds: 90, genre: "都市" })
  const p = { ...blank(), channel: "novel" as const, source: "这是一段小说" }
  assert.equal(selectedText(p, o), "是一段小")
  for (const prop of [{ final: true }, { archived: true }, { channel: "video" as const }])
    assert.equal(selectedText({ ...p, ...prop }, o), "")
  for (const bad of [{ count: 0 }, { count: 31 }, { end: 60002 }, { start: 12 }])
    assert.equal(spec.safeParse({ ...o, ...bad }).success, false)
})
test("review uses only unique exact edits and blocks failed review", () => {
  const rpt = {
    business: "PASS",
    compliance: "PASS",
    notes: "",
    changes: [{ before: "一片月光", after: "一束月光" }],
  }
  assert.equal(revise("一片月光", JSON.stringify(rpt)), "一束月光")
  for (const s of ["一片月光一片月光", "不是原句"]) assert.throws(() => revise(s, JSON.stringify(rpt)))
  assert.throws(() => revise("一片月光", JSON.stringify({ ...rpt, business: "FAIL" })))
})
test("twenty episodes retained in DOCX", async () => {
  const text = Array.from({ length: 20 }, (_, i) => episode(i + 1)).join("\n")
  const xml = await (await JSZip.loadAsync(await makeWord("测试", text)))
    .file("word/document.xml")!
    .async("string")
  assert.equal(xml.match(/第\d+集/g)?.length, 20)
  assert.equal(xml.match(/w:pageBreakBefore/g)?.length, 19)
})
test("long reviews can retain all exact edits and use studio scene headings", () => {
  const changes = Array.from({ length: 88 }, (_, i) => ({
    before: "△原动作" + i + "。",
    after: "△新动作" + i + "。",
  }))
  const raw = JSON.stringify({ business: "PASS", compliance: "PASS", notes: "", changes })
  const input = "第1场 江城 暮 外\n" + changes.map((c) => c.before).join("\n") + "\n【卡黑】"
  const result = revise(input, raw)
  assert.equal(result.match(/新动作/g)?.length, 88)
  assert.ok(result.startsWith("第1场 江城 黄昏 外"))
  assert.ok(result.endsWith("△画面切黑。"))
})

import { applyEdits } from "../scripts/drama-adapt"
import { loadQiaoSkill, validateHooks } from "../scripts/drama-fusion"

import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
test("Qiao loads all references, isolates revisions and rejects incomplete or mismatched skills", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "qiao-test-"))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, "qiao-novel-to-script")
  await mkdir(join(root, "references"), { recursive: true })
  const manifest = (v: string) =>
    writeFile(
      join(root, "SKILL.md"),
      '---\nname: qiao-novel-to-script\nmetadata:\n  version: "' + v + '"\n---\n流程',
    )
  await manifest("2.2.0")
  await assert.rejects(loadQiaoSkill(home))
  for (const key of ["writing", "review", "delivery", "fine-edit"])
    await writeFile(join(root, "references", key + ".md"), key + "-rule")
  await assert.rejects(loadQiaoSkill(home))
  await writeFile(join(root, "references", "overseas.md"), "overseas-rule")
  const loaded = await loadQiaoSkill(home)
  assert.match(loaded.prompt, /overseas-rule/)
  assert.match(
    loaded.prompt,
    /流程[\s\S]*writing-rule[\s\S]*review-rule[\s\S]*delivery-rule[\s\S]*fine-edit-rule/,
  )
  await writeFile(join(root, "references", "review.md"), "new")
  assert.notEqual((await loadQiaoSkill(home)).cacheKey, loaded.cacheKey)
  await manifest("2.1.1")
  await assert.rejects(loadQiaoSkill(home))
})
test("fusion rejects missing, repeated or out-of-order hook reviews", () => {
  const one = { episode: 1, payoff: "反击", cut: "亮出协议", next: "父亲拒签" }
  const two = { episode: 2, payoff: "签字", cut: "灯亮", next: "手术开始" }
  const check = (...hooks: unknown[]) => validateHooks(JSON.stringify({ hooks }), 2)
  assert.equal(check(one, two).length, 2)
  assert.throws(() => check(one))
  assert.throws(() => check(two, one))
  assert.throws(() => check(one, { ...two, cut: one.cut }))
  assert.throws(() => check(one, { ...two, next: " " }))
})
test("polish applies edits to original positions and rejects overlap", () => {
  assert.equal(
    applyEdits("林渊：甲。\n林昊：乙。", [
      { before: "林渊：甲。", after: "林昊：乙。" },
      { before: "林昊：乙。", after: "林渊：看我。" },
    ]),
    "林昊：乙。\n林渊：看我。",
  )
  assert.throws(() =>
    applyEdits("甲乙丙丁", [
      { before: "甲乙丙", after: "戊" },
      { before: "乙丙丁", after: "己" },
    ]),
  )
})
test("screen captions and sound effects stay outside character dialogue", () => {
  const input = "屏幕字（文件标题）：断亲协议\nSFX：门响了。\n字幕：三天后\n林渊：她说，字幕：三天后。"
  const expected = "△【文件标题】断亲协议\n△【音效】门响了。\n△【字幕】三天后\n林渊：她说，字幕：三天后。"
  assert.equal(applyEdits(input, []), expected)
  assert.equal(applyEdits(expected, []), expected)
})

test("an unchanged suggestion cannot invalidate other exact edits", () => {
  const noop = { before: "system（VO）：阶段任务开启。", after: "system（VO）：阶段任务开启。" }
  const input = "系统（VO）：阶段任务开启。\n林渊：你念完。"
  assert.equal(
    applyEdits(input, [noop, { before: "林渊：你念完。", after: "林渊：念完。" }]),
    "系统（VO）：阶段任务开启。\n林渊：念完。",
  )
  assert.throws(() => applyEdits(input, [{ ...noop, after: "系统（VO）：任务开始。" }]))
})

import { applyGroups, refine, EditIssue } from "../scripts/drama-refine"
const baseText = episode(1) + episode(2)
const door = { episode: 1, start: 4, end: 4, anchor: "△明月", after: "△明月拉开门，门外空无一人。" }
const meet = { ...door, episode: 2, after: "△明月握着门把，李华从门后走出来。" }
const linked = { reason: "动作承接", edits: [door, meet] }
const noCache = async (_: string, work: () => Promise<string>) => work()
const silent = async () => {}
test("independent review accepts or rolls back both ends and preserves untouched lines", async () => {
  const title = { episode: 2, start: 1, end: 1, anchor: "第2集", after: "第2集　门后" }
  const changes = { groups: [linked, { reason: "集名", edits: [title] }] }
  for (const keep of [true, false]) {
    const replies = [
      changes,
      {
        continuous: true,
        decisions: [
          { group: 1, keep, why: "测试对读" },
          { group: 2, keep: false, why: "提前揭晓" },
        ],
      },
      { groups: [] },
    ]
    const { script, summary } = await refine(
      baseText,
      "",
      "原文",
      2,
      90,
      async () => JSON.stringify(replies.shift()),
      noCache,
      silent,
    )
    assert.deepEqual(summary.changed, keep ? [1, 2] : [])
    assert.equal(summary.rejected, keep ? 1 : 2)
    assert.equal(script, keep ? applyGroups(baseText, "", 2, [linked]) : baseText)
    assert.equal(script.includes(door.after), keep)
    assert.equal(script.includes(meet.after), keep)
    assert.ok(!script.includes("集　门后"))
  }
})
test("protected lines may not be moved, duplicated or removed even when another occurrence remains", () => {
  const brief = "【保留原句】明月：还有多久？"
  for (const after of ["明月：还要多久？", "明月：还有多久？\n明月：还有多久？", ""]) {
    assert.throws(
      () =>
        applyGroups(baseText, brief, 2, [
          { reason: "测试", edits: [{ episode: 1, start: 5, end: 5, anchor: "明月：", after }] },
        ]),
      EditIssue,
    )
  }
})
test("invalid anchors, overlap and changed numbering are blocked", () => {
  for (const change of [
    { ...door, anchor: "△错行" },
    { ...door, start: 100, end: 101 },
    { ...door, after: "第1集　风起" },
    { ...door, start: 1, anchor: "第1集" },
  ]) {
    assert.throws(() => applyGroups(baseText, "", 2, [{ reason: "测试", edits: [change] }]), EditIssue)
  }
  assert.throws(() => applyGroups(baseText, "", 2, [linked, linked]), EditIssue)
})
test("invalid verdicts retry once, never silently accepting an unchecked draft", async () => {
  let calls = 0
  const ask = async () =>
    JSON.stringify(++calls % 2 ? { groups: [linked] } : { decisions: [], continuous: true })
  await assert.rejects(refine(baseText, "", "原文", 2, 90, ask, noCache, silent), EditIssue)
  assert.equal(calls, 4)
  const replies = [{ groups: [] }, { decisions: [], continuous: true }]
  const r = await refine(
    baseText,
    "",
    "原文",
    2,
    90,
    async () => JSON.stringify(replies.shift()),
    noCache,
    silent,
  )
  assert.equal(r.script, baseText)
  assert.deepEqual(r.summary.changed, [])
})
test("a single correction may only touch rejected episodes, requires a fresh review and cannot overwrite prior edits", async () => {
  const baseGroups = [
    { reason: "开门", edits: [door] },
    { reason: "接话", edits: [meet] },
  ]
  for (const mode of ["accept", "reject", "outside", "overlap"]) {
    const fix = {
      ...meet,
      after: "△明月走进屋里。",
      ...(mode === "outside" ? { episode: 1, start: 5, end: 5, anchor: "明月：" } : {}),
    }
    const replies = [
      { groups: baseGroups },
      {
        continuous: true,
        decisions: [
          { group: 1, keep: true, why: "好看" },
          { group: 2, keep: false, why: "不通" },
        ],
      },
      { groups: [{ reason: "修复位置", edits: mode === "overlap" ? [fix, fix] : [fix] }] },
      { continuous: true, decisions: [{ group: 1, keep: mode === "accept", why: "复核" }] },
    ]
    const r = await refine(
      baseText,
      "",
      "原文",
      2,
      90,
      async () => JSON.stringify(replies.shift()),
      noCache,
      silent,
    )
    assert.equal(r.script.includes(fix.after), mode === "accept")
    assert.ok(r.script.includes(door.after) && !r.script.includes(meet.after))
    assert.equal(r.summary.adopted, mode === "accept" ? 2 : 1)
    assert.equal(replies.length, ["outside", "overlap"].includes(mode) ? 1 : 0)
  }
})
