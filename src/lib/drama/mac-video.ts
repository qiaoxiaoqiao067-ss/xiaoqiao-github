import type { Project } from "./model"
import { savedEpisode } from "./teardown"

const host = "http://127.0.0.1:48672"
export async function macVideo(
  f: File,
  base: Project,
  number: number,
  status: (label: string) => void,
  signal: AbortSignal,
) {
  status("校验视频")
  const sha = await crypto.subtle.digest("SHA-256", await f.arrayBuffer())
  const digest = Array.from(new Uint8Array(sha), (x) => x.toString(16).padStart(2, "0")).join("")
  const { id, version } = base
  async function sign() {
    const res = await fetch("/api/drama/video-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ digest, id, version, number }),
      signal,
    })
    const data = await res.json()
    if (!res.ok || !data.token) throw Error(data.error || "无法授权本机任务，请刷新。")
    return data.token as string
  }
  let token = await sign(),
    issued = Date.now()
  async function call(method: string) {
    if (Date.now() - issued > 240000) {
      token = await sign()
      issued = Date.now()
    }
    const res = await fetch(host + "/episode", {
      method,
      headers: { Authorization: "Bearer " + token },
      body: method === "POST" ? f : undefined,
      signal,
      credentials: "omit",
      cache: "no-store",
    }).catch(() => {
      throw Error("无法连接本机视频服务。请在已启动服务的 Mac 打开页面，允许浏览器访问本地网络后重试。")
    })
    const data = await res.json()
    if (!res.ok || data.error) throw Error(data.error || "本机处理异常，请重新选择同一文件续跑。")
    return data
  }
  const cancel = () => {
    void fetch(host + "/episode", {
      method: "DELETE",
      headers: { Authorization: "Bearer " + token },
      credentials: "omit",
    }).catch(() => {})
  }
  signal.throwIfAborted()
  signal.addEventListener("abort", cancel, { once: true })
  try {
    status("连接本机视频服务")
    let data = await call("POST")
    let lost = 0
    while (!data.result) {
      status(data.label || "读取视频")
      await new Promise((resolve) => setTimeout(resolve, 2500))
      signal.throwIfAborted()
      try {
        data = await call("GET")
        lost = 0
      } catch (e) {
        if (signal.aborted || ++lost >= 3) throw e
        status("正在重新连接")
      }
    }
    return savedEpisode.parse({ ...data.result, number, source: f.name.slice(0, 300) })
  } finally {
    signal.removeEventListener("abort", cancel)
  }
}
