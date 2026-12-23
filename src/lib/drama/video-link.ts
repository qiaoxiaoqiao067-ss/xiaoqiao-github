import { lookup } from "node:dns/promises"
import { get } from "node:https"
import { isIP } from "node:net"
import type { IncomingMessage } from "node:http"
import ipaddr from "ipaddr.js"
import { parse } from "node-html-parser"
import { maxBytes } from "./teardown"

export function publicUrl(input: string, base?: URL) {
  const url = new URL(input, base)
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443"))
    throw Error("请提供公开的 HTTPS 视频链接。")
  return url
}
export function pageVideo(html: string, base: URL) {
  const dom = parse(html)
  const source =
    dom.querySelector("video[src], video source[src]")?.getAttribute("src") ||
    dom
      .querySelector(
        'meta[property="og:video:secure_url"], meta[property="og:video:url"], meta[property="og:video"], meta[name="twitter:player:stream"]',
      )
      ?.getAttribute("content")
  if (!source) throw Error("该页面没有公开的视频源。请粘贴视频文件直链，或上传本地视频。")
  return publicUrl(source, base)
}
async function openPublic(url: URL, signal: AbortSignal) {
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const records = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true, verbatim: false })
  if (!records.length || records.some((r) => ipaddr.process(r.address).range() !== "unicast"))
    throw Error("仅支持公网视频地址。")
  const target = records[0]
  // Connect only to the validated address. Preserve the original TLS name and Host header.
  return new Promise<IncomingMessage>((resolve, reject) => {
    const req = get(
      {
        hostname: target.address,
        family: target.family,
        path: url.pathname + url.search,
        servername: isIP(host) ? undefined : host,
        headers: {
          host: url.host,
          accept: "video/*,text/html;q=0.8,*/*;q=0.5",
          "accept-encoding": "identity",
        },
        agent: false,
        signal,
      },
      resolve,
    )
    req.on("error", reject)
  })
}
export async function resolveVideo(input: string, signal: AbortSignal) {
  let url = publicUrl(input),
    readPage = false
  for (let hop = 0; hop < 6; hop++) {
    const response = await openPublic(url, signal)
    const code = response.statusCode || 0,
      type = (response.headers["content-type"] || "").split(";")[0].toLowerCase()
    if ([301, 302, 303, 307, 308].includes(code) && response.headers.location) {
      response.destroy()
      url = publicUrl(response.headers.location, url)
      continue
    }
    if (code !== 200) {
      response.destroy()
      throw Error("链接未返回可访问的正片，请检查分享权限或上传视频。")
    }
    if (type === "text/html" && !readPage) {
      readPage = true
      const pieces: Buffer[] = []
      let n = 0
      for await (const part of response) {
        n += part.length
        if (n > 1500000) {
          response.destroy()
          throw Error("分享页面过大，请使用视频直链。")
        }
        pieces.push(part)
      }
      url = pageVideo(Buffer.concat(pieces).toString("utf8"), url)
      continue
    }
    if (
      !type.startsWith("video/") &&
      !(
        ["application/octet-stream", "binary/octet-stream", ""].includes(type) &&
        /\.(mp4|mov|m4v|webm)$/i.test(url.pathname)
      )
    ) {
      response.destroy()
      throw Error("此链接需要专用播放器或登录，请上传可播放的视频文件。")
    }
    if (Number(response.headers["content-length"]) > maxBytes) {
      response.destroy()
      throw Error("单集视频超过 360 MB。")
    }
    let bytes = 0
    const iterator = response[Symbol.asyncIterator]()
    const stream = new ReadableStream<Uint8Array>({
      async pull(ctrl) {
        try {
          const item = await iterator.next()
          if (item.done) {
            ctrl.close()
            return
          }
          bytes += item.value.length
          if (bytes > maxBytes) throw Error("单集视频超过 360 MB。")
          ctrl.enqueue(new Uint8Array(item.value))
        } catch (e) {
          response.destroy()
          ctrl.error(e)
        }
      },
      cancel() {
        response.destroy()
      },
    })
    return new Response(stream, {
      headers: {
        "Content-Type": type.startsWith("video/") ? type : "video/mp4",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment",
      },
    })
  }
  throw Error("链接跳转过多，请改用视频直链。")
}
