import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { homedir } from "node:os"
import { z } from "zod"

const skillHome = join(homedir(), ".codex", "skills")
const team = "novel-to-script-team/"
const short = "short-drama-scriptwriter/"
type Rule = [string, ...string[]]
// Only load writing methods here. Project management, deliverables and access stay in the workbench.
const conflict: Rule = ["sw-character-conflict/SKILL.md", "## 五、冲突的类型与运动", "## 八、诊断清单"]
const craft: Rule = [short + "SKILL.md", "## 核心目标"]
const beats: Rule = [
  short + "references/12-单集写作协议.md",
  "## 二、关键集先做",
  "## 五、每场都要",
  "## 六、正文层的硬规则",
]
const dialogue: Rule = [
  "dialogue-polisher/SKILL.md",
  "## How the Assistant Approaches",
  "## Quality Criteria",
]
const show: Rule = [team + "skills/show-dont-tell-skill/SKILL.md", "## 核心任务", "### 步骤3：动作化翻译"]
const action: Rule = [
  team + "references/10a-action-dialogue-scenes.md",
  "### 1.4 节奏控制",
  "### 2.1 对话场景核心原则",
]
const visual: Rule = [
  team + "references/13-show-dont-tell-methodology.md",
  "## 核心原则",
  "## 五、实战检查清单",
]
const commercial: Rule = [short + "references/24-卡点设计.md", "## 五、跨模式通用准则", "## 七、卡点常见错误"]
const stages = {
  plan: [commercial, craft, beats, conflict],
  write: [beats, conflict, show, dialogue, action],
  polish: [dialogue, show, visual, action],
  review: [commercial, craft, [team + "skills/script-review-skill/SKILL.md", "### 业务审核清单"] as Rule],
}
export function section(raw: string, heading: string) {
  const lines = raw.split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith(heading))
  if (start < 0) throw Error("Missing section " + heading)
  const depth = heading.indexOf(" ")
  let i = start + 1
  while (i < lines.length && !new RegExp("^#{1," + depth + "} ").test(lines[i])) i++
  return lines.slice(start, i).join("\n")
}
export async function fusionRules(stage: keyof typeof stages, home = skillHome) {
  const parts = await Promise.all(
    stages[stage].map(async ([file, ...headings]) => {
      const raw = await readFile(join(home, file), "utf8")
      return "【" + file + "】\n" + headings.map((h) => section(raw, h)).join("\n")
    }),
  )
  return "\n【融合版 V2.1 跑量短测】\n" + standard + "\n" + parts.join("\n")
}
export const standard = [
  "首句直指损失或选择，争取前3秒起冲突，10秒内讲清谁对谁、为什么。前30秒可独立剪出冲突与转折，少身份卡。前3集内兑现题材最大的反转，短于3集则在选区内完成。可跨章压缩，因果清楚。",
  "每15–20秒用动作或关系推动一次，前十集规划至少五个不同集的独立投流片段，短项目每集一个。主角变强必须及时让对手或亲近者看到后果，避免连续多集重复战斗。每次冲突都有因果，避免旁人反复问同一问题。",
  "制作节制：每集2–3场，场景、服化道、角色能复用就复用。减少人群、群怪、特效连招、面板报数。用局部画面、音效和人物反应表现规模，重要对比只亮决定胜负的数字。",
  "开场第一画面或第一句直接进入主角的困境。背景和身份从道具、动作或短字幕自然交代。",
  "压力逐级加码。对手有合理动机。让主角抓住对方的逻辑或行为漏洞，用自己的决定完成一次有代价的反击。每集兑现一个具体回报，允许代价和失落。",
  "对白自然，按人物意图和正常语气换行，保留完整称谓、动词、语气和呼吸。禁止为卡秒删词、强行压缩或将连贯台词拆成碎句。时长不足优先删旁白、重复说明和空镜。用对方的反应、随手的小动作和道具表现潜台词，不堆形容词或重复口号。",
  "动作戏先交代双方位置、实力差和限制，再写应对、受阻、变招及后果。让观众看清输赢原因。关键数字用短画面呈现，少播报。",
  "优先在反转已被看见、后果还没落地时切断。让观众能说出还想知道什么。下一集开场就承接，不复播。交替使用情感、选择、真相、危机，避免靠空问句、泛泛预告、机械卡黑撑悬念。末集守住原文边界。",
  "独立设计两个问题。一、本集主角赢得什么或完成哪次主动选择？危机、战力播报和重复惊讶不算兑现。围攻拉长时，可前移一次有因果的小胜并同步修改下集。二、集尾哪个具体动作或选择让观众追看？下集尽量在开头10秒回应。让观众先看到证据，再在反转处揭晓真相，不提前用旁白、系统、字幕或集名泄底。",
  "首集主动反击、次集兑现题材承诺、第三集完成反转，按实际集数及原作调整。用人物对结果的不同反应加强情绪。阶段末集用已有道具、未解能力或人物目标留下期待，不能编造后续。若选区到全书结局，完整收束。",
  "以上方法按题材取用，不照搬示例或额外输出技能说明、笔记、分镜。",
].join("\n")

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
