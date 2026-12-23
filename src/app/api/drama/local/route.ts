import { z } from "zod"
import { requireUser } from "@/lib/supabase/require-user"
import { requireWorkspaceAccess } from "@/lib/supabase/workspace-access"
import { readProject } from "@/lib/drama/store"
import { queue } from "@/lib/drama/queue"
import { submission, ticket, taskId, selectedText } from "@/lib/drama/local"
const send = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } })
const fail = (error: string, status = 400) => send({ error }, status)
export async function POST(req: Request) {
  try {
    const { user, response } = await requireUser()
    if (response) return response
    const access = await requireWorkspaceAccess(user.id, "content", "edit")
    if (!access || access.role !== "owner" || access.ownerId !== user.id)
      return fail("仅工作区所有者可以使用本机 Codex。", 403)
    if (!req.headers.get("origin") || new URL(req.headers.get("origin")!).host !== req.headers.get("host"))
      return fail("来源无效。", 403)
    if (
      !req.headers.get("content-type")?.includes("application/json") ||
      Number(req.headers.get("content-length")) > 4096
    )
      return fail("请求无效。")
    const data = await req.json()
    const who = ticket.parse(data),
      id = taskId(who),
      space = access.workspaceId,
      q = queue(space)
    if (data.action === "status") {
      const [online, state] = await Promise.all([q.online(), q.state(id)])
      return send({ online, state })
    }
    if (data.action === "stop") {
      const s = await q.state(id)
      if (s && ["waiting", "running"].includes(s.phase)) await q.stop(id)
      return send({ ok: true })
    }
    if (data.action !== "start") return fail("未知操作。")
    const job = submission.parse(data)
    if (!(await q.online())) return fail("本机改编服务离线，请唤醒 Mac 并启动短剧改编服务。", 503)
    const project = await readProject(space, job.id, job.version)
    if (!selectedText(project, job.options)) return fail("请选择可编辑的小说项目及有效正文。")
    if (await q.state(id)) return fail("这一版已提交，请刷新项目查看。", 409)
    const added = await q.submit({ ...job, owner: user.id, created: Date.now() })
    return added ? send({ ok: true }) : fail("任务已经提交。", 409)
  } catch (e) {
    return e instanceof z.ZodError || e instanceof SyntaxError
      ? fail("请检查集数、时长和选区。")
      : fail("本机任务队列暂时不可用，请稍后再试。", 503)
  }
}
