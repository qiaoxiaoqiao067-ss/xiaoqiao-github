import { requireUser } from "@/lib/supabase/require-user"
import { requireWorkspaceAccess } from "@/lib/supabase/workspace-access"
import { resolveVideo } from "@/lib/drama/video-link"
export const runtime = "nodejs"
export const maxDuration = 240
export async function POST(req: Request) {
  const { user, response } = await requireUser()
  if (response) return response
  if (
    !(await requireWorkspaceAccess(user.id, "content", "edit")) ||
    req.headers.get("origin") !== new URL(req.url).origin
  )
    return Response.json({ error: "当前请求无权读取视频。" }, { status: 403 })
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length")) > 12000
  )
    return Response.json({ error: "请提交一个视频链接。" }, { status: 400 })
  try {
    const { url } = await req.json()
    if (typeof url !== "string" || url.length > 8000) throw Error()
    return await resolveVideo(url, AbortSignal.any([req.signal, AbortSignal.timeout(225000)]))
  } catch (e) {
    const text =
      e instanceof Error && /^(请|该页|仅支|链接|此链接|分享页面|单集)/.test(e.message)
        ? e.message
        : "无法读取链接中的视频，请检查地址或上传文件。"
    return Response.json({ error: text }, { status: 422 })
  }
}
