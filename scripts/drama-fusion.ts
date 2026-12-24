import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { homedir } from "node:os"
import { z } from "zod"

import { createHash } from "node:crypto"
import { novelSkill } from "../src/lib/drama/pilot"

// Snapshot all writing instructions once per job. Never mix cached drafts from different revisions.
export async function loadQiaoSkill(home = join(homedir(), ".codex", "skills")) {
  const files = [
    "SKILL.md",
    "references/writing.md",
    "references/review.md",
    "references/delivery.md",
    "references/fine-edit.md",
    "references/overseas.md",
  ]
  const parts = await Promise.all(files.map((file) => readFile(join(home, novelSkill.id, file), "utf8")))
  const header = parts[0].replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? ""
  const name = header.match(/^name: *([\w-]+) *$/m)?.[1]
  const version = header.match(/^metadata:\n +version: *["']?([\d.]+)["']? *$/m)?.[1]
  if (
    name !== novelSkill.id ||
    version !== novelSkill.version ||
    parts.some((s) => !s.trim()) ||
    !parts[0].slice(header.length + 9).trim()
  )
    throw Error("技能内容缺失或版本不符")
  const prompt = parts.map((text, i) => "【" + files[i] + "】\n" + text).join("\n")
  const revision = createHash("sha256").update(prompt).digest("hex").slice(0, 12)
  return { prompt, revision, cacheKey: "qiao-" + version + "-" + revision }
}

const hook = z.object({
  episode: z.number().int().positive(),
  payoff: z.string().trim().min(2),
  cut: z.string().trim().min(2),
  next: z.string().trim().min(2),
})
export function validateHooks(raw: string, count: number) {
  const { hooks } = z.object({ hooks: z.array(hook).length(count) }).parse(JSON.parse(raw))
  if (hooks.some((row, i) => row.episode !== i + 1) || new Set(hooks.map((h) => h.cut)).size !== count)
    throw Error("逐集钩子缺失或重复")
  return hooks
}

// One complete line per tag, optionally including its speaker.
export function missingQuote(script: string, brief: string) {
  const lines = script.split(/\r?\n/).map((line) => line.trim())
  for (const match of brief.matchAll(/^\s*【保留原句】([^\r\n]+)/gm)) {
    const quote = match[1].trim()
    if (quote && !lines.some((line) => line === quote || line.replace(/^[^：:]+[：:]/, "") === quote))
      return "请逐字保留指定台词、标点和断句，独占一行：" + quote
  }
  return ""
}

// Check for a previously intact speech split into adjacent lines by the same character.
export function dialogueIssue(before: string, after: string, brief: string) {
  const protectedLines = [...brief.matchAll(/^\s*【保留原句】([^\r\n]+)/gm)]
    .map((m) => m[1].trim())
    .filter(Boolean)
  const anchors = (s: string) =>
    s.split(/(?=^第\s*\d+\s*集)/m).map((ep) =>
      ep
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => protectedLines.includes(l) || protectedLines.includes(l.replace(/^[^：:]+[：:]/, ""))),
    )
  if (JSON.stringify(anchors(before)) !== JSON.stringify(anchors(after)))
    return "锁定台词的原集、原句或顺序被改变"
  const norm = (s: string) => s.replace(/[\p{P}\s]/gu, "")
  const speech = (line: string) => /^(?!△|人物[：:])([^：:]{1,36})[：:](.+)$/.exec(line.trim())
  const intact = new Set(
    before
      .split("\n")
      .map(speech)
      .flatMap((m) => (m ? [m[1] + "：" + norm(m[2])] : [])),
  )
  const max = Math.max(0, ...Array.from(intact, (s) => s.length))
  const lines = after
    .split("\n")
    .filter((l) => l.trim())
    .map(speech)
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]
    if (!m) continue
    let joined = norm(m[2])
    for (let j = i + 1; j < lines.length && lines[j]?.[1] === m[1]; j++) {
      joined += norm(lines[j]![2])
      if (joined.length > max) break
      if (
        intact.has(m[1] + "：" + joined) &&
        !before.includes(
          lines
            .slice(i, j + 1)
            .map((l) => l![0])
            .join("\n"),
        )
      )
        return "保留自然对白，不能把同一句机械拆成多行"
    }
  }
  return ""
}
