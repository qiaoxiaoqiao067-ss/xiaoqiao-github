import { serviceClient } from "../supabase/service"
import { jobSchema, taskId, type Job, type RunState } from "./local"
// The queue contains only references to immutable, workspace-scoped project revisions.
export function queue(space: string) {
  const bucket = serviceClient.storage.from("drama-studio-v1")
  const path = (name: string) => space + "/local/" + name
  async function list(dir: string, search?: string) {
    const { data, error } = await bucket.list(path(dir), {
      limit: 100,
      search,
      sortBy: { column: "created_at", order: "asc" },
    })
    if (error) throw error
    return data
  }
  async function write(name: string, value: unknown, replace = false) {
    const { error } = await bucket.upload(path(name), Buffer.from(JSON.stringify(value)), {
      contentType: "text/plain",
      cacheControl: "0",
      upsert: replace,
    })
    if (error && (!/duplicate|already exists|conflict/i.test(error.message) || replace)) throw error
    return !error
  }
  async function read(name: string) {
    const { data, error } = await bucket.download(path(name))
    if (error) throw error
    return JSON.parse(await data.text())
  }
  async function has(dir: string, id: string) {
    return (await list(dir, id + ".txt")).find((row) => row.name === id + ".txt")
  }
  async function state(id: string): Promise<RunState | null> {
    if (await has("state", id)) return await read("state/" + id + ".txt")
    if (await has("pending", id)) {
      const j = await job(id)
      return { phase: "waiting", label: "等待本机接单", done: 0, total: j.options.count, updated: j.created }
    }
    return null
  }
  async function job(id: string) {
    const j = jobSchema.parse(await read("pending/" + id + ".txt"))
    if (taskId(j) !== id) throw Error("Invalid job")
    return j
  }
  return {
    job,
    state,
    async online() {
      const r = await has("worker", "mac")
      return !!r && Date.now() - Date.parse(r.updated_at || "") < 150000
    },
    pulse: () => write("worker/mac.txt", { at: Date.now() }, true),
    async submit(j: Job) {
      return write("pending/" + taskId(j) + ".txt", jobSchema.parse(j))
    },
    stop: (id: string) => write("stop/" + id + ".txt", {}),
    stopped: async (id: string) => !!(await has("stop", id)),
    async pending() {
      return (await list("pending"))
        .map((r) => r.name)
        .filter((n) => /^[a-f0-9-]{36}-\d+\.txt$/.test(n))
        .map((n) => n.slice(0, -4))
    },
    async report(id: string, s: RunState) {
      await write("state/" + id + ".txt", s, true)
    },
    async finish(id: string) {
      const { error } = await bucket.remove(["pending", "stop"].map((d) => path(d + "/" + id + ".txt")))
      if (error) throw error
    },
  }
}
