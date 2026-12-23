import { z } from "zod"
import { requireUser } from "@/lib/supabase/require-user"
import { requireWorkspaceAccess } from "@/lib/supabase/workspace-access"
import { listProjects, readProject, saveProject } from "@/lib/drama/store"
import { projectSchema, flaws } from "@/lib/drama/model"
import { generate, aiInput } from "@/lib/drama/engine"
import { extractScript } from "@/lib/content/extract-script"
export const maxDuration = 240
const fail = (error: string, status = 400) => Response.json({ error }, { status })
const ok = (value: unknown) => Response.json(value, { headers: { "Cache-Control": "private, no-store" } })
async function handle(req: Request) {
  try {
    const { user, response } = await requireUser()
    if (response) return response
    const read = req.method === "GET"
    const access = await requireWorkspaceAccess(user.id, "content", read ? "view" : "edit")
    if (!access) return fail("当前账号没有相应操作权限。", 403)
    const space = access.workspaceId
    if (read) {
      const params = new URL(req.url).searchParams
      if (!params.has("id"))
        return ok({
          projects: await listProjects(space),
          editable: access.canEdit,
          localOwner: access.role === "owner" && access.ownerId === user.id,
        })
      const id = z.string().uuid().parse(params.get("id"))
      const version = z.coerce.number().int().positive().parse(params.get("version"))
      return ok({ project: await readProject(space, id, version) })
    }
    if (req.headers.get("origin") && new URL(req.headers.get("origin")!).host !== req.headers.get("host"))
      return fail("来源无效。", 403)
    if (Number(req.headers.get("content-length")) > 4100000) return fail("本次内容过大，请分段处理。", 413)
    if (req.headers.get("content-type")?.includes("multipart/form-data")) {
      const file = (await req.formData()).get("file")
      if (!(file instanceof File) || file.size > 4000000 || !/\.(docx?|pdf|txt|md)$/i.test(file.name))
        return fail("请上传 4 MB 以内的 DOCX、DOC、PDF 或文本文件。")
      const result = await extractScript(
        Buffer.from(await file.arrayBuffer()),
        file.name.split(".").pop()!.toLowerCase(),
      )
      if (!result.text) return fail("未能提取正文，请检查文档是否加密、仅含图片或正文不足 80 字。")
      return ok({ text: result.text })
    }
    if (!req.headers.get("content-type")?.includes("application/json")) return fail("请求格式错误。")
    const payload = await req.json()
    if (payload.job === "save") {
      const p = projectSchema.parse(payload.project)
      if ((p.script || p.source) && !p.channel) return fail("请先确认选题和来源。")
      if (p.final) {
        const issue = flaws(p.script)
        if (issue) return fail(issue)
      }
      const project = await saveProject(space, p)
      return project ? ok({ project }) : fail("已有更新版本，请复制尚未保存的文字，再刷新打开最新版本。", 409)
    }
    const q = aiInput.parse(payload)
    try {
      return ok(await generate(q))
    } catch (e) {
      return fail(
        e instanceof Error && /^(AI |逐句|逐场|输出超过)/.test(e.message)
          ? e.message
          : "识别超时或服务不可用，请稍后重试。",
        502,
      )
    }
  } catch (e) {
    if (e instanceof z.ZodError || e instanceof SyntaxError) return fail("请检查输入内容及文件长度。")
    return fail("工作台读写失败，请检查网络并重试。", 503)
  }
}
export { handle as GET, handle as POST }

// Platform probe. No user, workspace or credential details in its response.
export function HEAD() {
  const ready =
    (process.env.DRAMA_API_KEY || process.env.OPENAI_API_KEY) &&
    (process.env.DRAMA_BASE_URL || process.env.OPENAI_BASE_URL)
  return new Response(null, { status: ready ? 204 : 503, headers: { "Cache-Control": "no-store" } })
}
