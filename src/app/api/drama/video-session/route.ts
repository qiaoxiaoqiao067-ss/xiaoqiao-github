import { createHmac } from "node:crypto"
import { z } from "zod"
import { requireUser } from "@/lib/supabase/require-user"
import { requireWorkspaceAccess } from "@/lib/supabase/workspace-access"
import { readProject } from "@/lib/drama/store"
import { ticket } from "@/lib/drama/local"

const job = ticket.extend({
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  number: z.number().int().min(1).max(9999),
})
export async function POST(req: Request) {
  const fail = (error: string, status = 403) => Response.json({ error }, { status })
  const { user, response } = await requireUser()
  if (response) return response
  const access = await requireWorkspaceAccess(user.id, "content", "edit")
  if (
    !access ||
    access.role !== "owner" ||
    access.ownerId !== user.id ||
    !req.headers.get("origin") ||
    new URL(req.headers.get("origin")!).host !== req.headers.get("host")
  )
    return fail("仅工作区所有者可以启动本机视频处理。")
  if (
    !req.headers.get("content-type")?.includes("application/json") ||
    Number(req.headers.get("content-length")) > 2048
  )
    return fail("无效请求。", 400)
  const input = job.safeParse(await req.json().catch(() => null))
  if (!input.success) return fail("请先保存项目。", 400)
  const { id, version, digest, number } = input.data
  const p = await readProject(access.workspaceId, id, version)
  if (p.archived || p.final || p.channel !== "video" || p.teardown?.some((e) => e.number === number))
    return fail("该项目或集号不可用。")
  const payload = [access.workspaceId, id, version, number, digest, Date.now()].join(".")
  const key = createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
    .update("drama/local-video/v1")
    .digest()
  const token = payload + "." + createHmac("sha256", key).update(payload).digest("hex")
  return Response.json({ token }, { headers: { "Cache-Control": "private, no-store" } })
}
