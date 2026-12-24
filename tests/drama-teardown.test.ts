import test from "node:test"
import assert from "node:assert/strict"
import { EpisodeDraft, checkpoint, mergedText, savedEpisode } from "../src/lib/drama/teardown"
import { publicUrl, pageVideo } from "../src/lib/drama/video-link"
import { makeWord } from "../src/lib/drama/word"
import { projectSchema, blank } from "../src/lib/drama/model"
import JSZip from "jszip"

test("continues the same scene across windows, preserves sound, notes and merged Word order", async () => {
  const draft = new EpisodeDraft()
  const a = { at: 0, heading: "门口 夜 外", cast: ["来客"], lines: ["△来客转身。"], continues: false }
  draft.add({ characters: ["来客（红衣）"], notes: [], scenes: [a] }, 0, 8)
  draft.add(
    {
      characters: [],
      notes: ["声音待核"],
      scenes: [
        { ...a, continues: true, lines: ["【音效】门响。"] },
        { ...a, at: 3 },
      ],
    },
    8,
    16,
  )
  const e = savedEpisode.parse({
    number: 2,
    source: "第二集.mp4",
    duration: 16,
    script: draft.script(),
    cast: [...draft.cast].join("、"),
    notes: [...draft.notes].join("\n"),
  })
  assert.match(e.script, /00:00–00:11/)
  assert.match(e.script, /00:11–00:16/)
  const doc = await JSZip.loadAsync(
    await makeWord("样片", mergedText([e, { ...e, number: 1 }]), false, false, true),
  )
  const xml = await doc.file("word/document.xml")!.async("string")
  for (const str of ["分集索引", "人物表", "校注", "门响", "声音待核", "footerReference"])
    assert.ok(xml.includes(str))
  assert.ok(xml.indexOf("第1集") < xml.indexOf("第2集"))
  assert.ok(doc.file("word/footer.xml"))
  assert.throws(() => checkpoint({ characters: [], notes: [], scenes: [{ ...a, at: 9 }] }, 8))
  assert.ok(!projectSchema.safeParse({ ...blank(), title: "样片", intel: "扒剧", teardown: [e, e] }).success)
})
test("reads a public video source from a share page", () => {
  assert.equal(
    pageVideo('<video><source src="/clip.mp4?a=1&amp;b=2"></video>', new URL("https://example.org/p")).href,
    "https://example.org/clip.mp4?a=1&b=2",
  )
  assert.throws(() => publicUrl("file:///tmp/a.mp4"))
  assert.throws(() => pageVideo("<p>登录</p>", new URL("https://example.org")))
})
test("absolute window times, spurious continuation and duplicated boundary speech", async () => {
  const { windowReport } = await import("../src/lib/drama/teardown")
  const a = {
    at: 0,
    heading: "内 夜 门厅",
    cast: ["客人"],
    lines: ["客人：明天我们一起走。"],
    continues: false,
  }
  const draft = new EpisodeDraft()
  draft.add({ characters: [], notes: [], scenes: [a] }, 0, 8)
  const result = windowReport(
    {
      characters: [],
      notes: [],
      scenes: [
        { ...a, at: 8, lines: [...a.lines, "△客人回头。"] },
        { ...a, at: 12, continues: true, heading: "外 夜 院子", lines: ["客人：走。", "客人：走。"] },
      ],
    },
    8,
    8,
  )
  draft.add(result, 8, 16)
  assert.equal(draft.sections.length, 2)
  assert.equal(draft.sections[0].end, 12)
  assert.equal(draft.sections[0].lines.length, 2)
  assert.equal(draft.sections[1].lines.length, 2)
  assert.throws(() => windowReport({ ...result, scenes: [a, { ...a, at: 19 }] }, 8, 8))
})
