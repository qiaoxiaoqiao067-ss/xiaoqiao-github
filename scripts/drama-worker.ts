import { sourceChanged } from "../src/lib/drama/development"
import { pilotText } from "../src/lib/drama/pilot"
import { makeWord } from "../src/lib/drama/word"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { z } from "zod"
import { queue } from "../src/lib/drama/queue"
import { readProject, saveProject } from "../src/lib/drama/store"
import { requireWorkspaceAccess } from "../src/lib/supabase/workspace-access"
import { adapt, StudioError } from "./drama-adapt"
import { type RunState } from "../src/lib/drama/local"

async function main() {
  const space = z
    .string()
    .uuid()
    .parse((await readFile(".local/drama-space", "utf8")).trim())
  const q = queue(space)
  const base = resolve(".local/drama-jobs")
  await mkdir(base, { recursive: true, mode: 0o700 })
  let shutdown = false
  let active: AbortController | undefined
  function stop() {
    shutdown = true
    active?.abort()
  }
  process.on("SIGTERM", stop)
  process.on("SIGINT", stop)
  const attempts = new Map<string, number>()
  async function work(id: string) {
    const job = await q.job(id)
    const prev = await q.state(id)
    if (prev && ["done", "stopped", "error"].includes(prev.phase)) {
      await q.finish(id)
      return
    }
    const control = new AbortController()
    active = control
    const total = job.options.count
    let done = 0
    const report = async (phase: RunState["phase"], label: string, version?: number) => {
      console.log(new Date().toISOString(), phase, done + "/" + total, label)
      await q.report(id, { phase, label, done, total, updated: Date.now(), version })
    }
    async function check() {
      if (await q.stopped(id)) control.abort()
      control.signal.throwIfAborted()
      const a = await requireWorkspaceAccess(job.owner, "content", "edit")
      if (a?.workspaceId !== space || a.role !== "owner") throw new StudioError("工作区权限已变更，已停止。")
    }
    const watch = setInterval(() => {
      void q
        .stopped(id)
        .then((cancel) => {
          if (cancel) control.abort()
        })
        .catch(() => {})
    }, 8000)
    try {
      await check()
      const p = await readProject(space, job.id, job.version)
      const { script, pilot } = await adapt(p, job, base, control.signal, async (label, n) => {
        done = n
        await check()
        await report("running", label)
      })
      await check()
      await report("running", "保存审校稿")
      const out = await saveProject(space, sourceChanged({ ...p, script, pilot, final: false }))
      if (!out) {
        const other = await readProject(space, p.id, p.version + 1)
        if (other.script !== script)
          throw new StudioError("项目在生成时被修改，未覆盖新版本。改编稿保留在本机。")
      }
      if (process.env.DRAMA_WORD_DIR) {
        try {
          const folder = resolve(process.env.DRAMA_WORD_DIR)
          await mkdir(folder, { recursive: true, mode: 0o700 })
          const safe = Array.from(p.title.replace(/[^\p{L}\p{N}（）_-]/gu, "_"))
            .slice(0, 52)
            .join("")
          const name = safe + "_" + total + "集_" + id.slice(0, 8) + "_v" + (p.version + 1) + ".docx"
          await writeFile(resolve(folder, name), await makeWord(p.title, script), { mode: 0o600, flag: "wx" })
          await writeFile(
            resolve(folder, name.slice(0, -5) + "_短测报告.docx"),
            await makeWord(p.title + " · 短测报告", pilotText(script, pilot), false, true),
            { mode: 0o600, flag: "wx" },
          )
          console.log("剧本与短测报告 Word 已保存至", folder)
        } catch {
          console.warn("本地备份未写入，仍可从工作台下载。")
        }
      }
      await report("done", "剧本已保存", p.version + 1)
    } catch (err) {
      if (shutdown) return
      if (control.signal.aborted) await report("stopped", "已停止生成。")
      else if (err instanceof StudioError) {
        const n = attempts.get(id) || 0
        if ((err.message.startsWith("Codex 未完成") || err.message.startsWith("本机生成超时")) && n < 2) {
          attempts.set(id, n + 1)
          await report("running", "连接中断，准备从上一批继续")
          return
        }
        await report("error", err.message)
      } else throw err // transient network or storage error; resume at last completed checkpoint
    } finally {
      clearInterval(watch)
      active = undefined
    }
    attempts.delete(id)
    await q.finish(id)
  }
  await q.pulse()
  console.log("短剧改编服务已启动")
  const timer = setInterval(() => void q.pulse().catch(() => console.warn("等待网络恢复")), 60000)
  while (!shutdown) {
    try {
      for (const id of await q.pending()) {
        if (!shutdown) await work(id)
      }
    } catch (err) {
      console.warn("等待连接或任务恢复", err instanceof Error ? err.name : "storage")
    }
    if (!shutdown) await sleep(12000)
  }
  clearInterval(timer)
}
void main().catch(() => {
  console.error("短剧改编服务启动失败，请检查工作区配置与网络。")
  process.exitCode = 1
})
