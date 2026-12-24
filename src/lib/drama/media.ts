import { transcribeLocally } from "./browser-asr"
import { EpisodeDraft, maxBytes, stamp, type Observations } from "./teardown"
import { mergeReading } from "./model"

export async function request<T>(data?: object, query = "", signal?: AbortSignal): Promise<T> {
  const form = data instanceof FormData
  const res = await fetch("/api/drama" + query, {
    method: data ? "POST" : "GET",
    cache: "no-store",
    signal,
    headers: form || !data ? {} : { "Content-Type": "application/json" },
    body: form ? data : data ? JSON.stringify(data) : undefined,
  })
  const result = await res.json().catch(() => null)
  if (!res.ok || !result)
    throw Error(
      res.status === 401
        ? "登录已过期，请先复制未保存的内容再重新登录。"
        : result?.error || "请求失败，请检查文件大小或网络。",
    )
  return result
}
export async function extractDoc(file: File, signal: AbortSignal) {
  if (/\.(txt|md)$/i.test(file.name)) {
    const buf = await file.arrayBuffer()
    const text = new TextDecoder().decode(buf)
    return (text.includes("�") ? new TextDecoder("gb18030").decode(buf) : text).trim()
  }
  if (file.size > 4000000) throw Error("文档超过 4 MB，请另存为 TXT 或拆分后上传。")
  const form = new FormData()
  form.append("file", file)
  return (await request<{ text: string }>(form, "", signal)).text
}
function canvas(w: number, h: number) {
  const c = document.createElement("canvas")
  c.width = Math.round(w)
  c.height = Math.round(h)
  const ctx = c.getContext("2d")
  if (!ctx) throw Error("浏览器无法读取画面。")
  return ctx
}
function wait(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const end = (error?: string) => {
      clearTimeout(timer)
      video.removeEventListener(event, done)
      video.removeEventListener("error", fail)
      signal.removeEventListener("abort", fail)
      if (error) reject(Error(error))
      else resolve()
    }
    const done = () => end(),
      fail = () => end("无法解码视频，请用 H.264 编码的 MP4 重试。")
    const timer = setTimeout(fail, 18000)
    video.addEventListener(event, done)
    video.addEventListener("error", fail)
    signal.addEventListener("abort", fail)
  })
}
function wav(data: AudioBuffer, start: number, end: number) {
  const rate = 16000,
    n = Math.floor((end - start) * rate),
    bytes = new Uint8Array(44 + 2 * n),
    view = new DataView(bytes.buffer)
  const tag = (i: number, s: string) => bytes.set(new TextEncoder().encode(s), i)
  tag(0, "RIFF")
  view.setUint32(4, 36 + 2 * n, true)
  tag(8, "WAVEfmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, "data")
  view.setUint32(40, 2 * n, true)
  const channels = Array.from({ length: data.numberOfChannels }, (_, i) => data.getChannelData(i))
  for (let i = 0; i < n; i++) {
    const idx = Math.floor((start + i / rate) * data.sampleRate)
    const sample = channels.reduce((s, c) => s + (c[idx] || 0), 0) / channels.length
    view.setInt16(44 + 2 * i, Math.min(1, Math.max(-1, sample)) * 32767, true)
  }
  let binary = ""
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}
type Line = { start: number; end: number; text: string }
export function parseSubs(text: string) {
  const seconds = (t: string) =>
    t
      .replace(",", ".")
      .split(":")
      .reduce((n, i) => n * 60 + Number(i), 0)
  const lines: Line[] = []
  for (const block of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const match = block.match(/([\d:.，,]+)\s*-->\s*([\d:.，,]+)[^\n]*\n([\s\S]+)/)
    if (!match) continue
    const start = seconds(match[1]),
      end = seconds(match[2]),
      body = match[3].replace(/<[^>]+>/g, "").trim()
    if (end > start && start >= 0 && body) lines.push({ start, end, text: body })
  }
  if (!lines.length) throw Error("没有读到有效的 SRT 或 VTT 时间码。")
  return lines
}
type Tick = (status: string, partial?: string) => void
export async function scan(
  file: File,
  drama: boolean,
  interval: number,
  tick: Tick,
  signal: AbortSignal,
  subtitle?: File,
  fine?: { draft: EpisodeDraft; previous: string; duration: number },
) {
  const url = URL.createObjectURL(file),
    video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"
  try {
    const ready = wait(video, "loadeddata", signal)
    video.src = url
    await ready
    const w = video.videoWidth,
      h = video.videoHeight,
      d = video.duration
    if (!w || !h || !Number.isFinite(d) || d <= 0) throw Error("视频缺少有效时长或画面。")
    async function seek(time: number) {
      signal.throwIfAborted()
      const t = Math.max(0, Math.min(d - 0.025, time))
      if (Math.abs(video.currentTime - t) < 0.002 && video.readyState >= 2) return
      const next = wait(video, "seeked", signal)
      video.currentTime = t
      await next
      if (video.readyState < 2) await wait(video, "loadeddata", signal)
      if (Math.abs(video.currentTime - t) > 0.25) throw Error("画面定位失败，请检查视频时间轴。")
    }
    async function frame(t: number, size: number, quality = 0.78) {
      await seek(t)
      const ratio = Math.min(1, size / Math.max(w, h))
      const ctx = canvas(w * ratio, h * ratio)
      ctx.drawImage(video, 0, 0, ctx.canvas.width, ctx.canvas.height)
      const image = ctx.canvas.toDataURL("image/jpeg", quality)
      if (!image.startsWith("data:image/jpeg") || image.length > 630000)
        throw Error("抽帧失败或画面太大，请换用清晰的压缩视频。")
      return image
    }
    let visualOnly = false
    async function ask(q: object) {
      if (JSON.stringify(q).length > 3850000) throw Error("单批素材太大，请降低视频分辨率后重试。")
      const result = await request<{ text: string; visualOnly?: boolean }>(q, "", signal)
      if (result.visualOnly) visualOnly = true
      return result.text
    }
    let output = ""
    if (!drama) {
      let images: string[] = [],
        last = ""
      const total = Math.ceil(d / interval)
      for (let i = 0; i < total; i++) {
        const img = await frame(i * interval, 1680, 0.8)
        if (img !== last) images.push(img)
        last = img
        if (images.length && (images.length === 6 || i === total - 1)) {
          tick("录屏识字 · " + (i + 1) + " / " + total + " 帧")
          const page = await ask({ job: "ocr", images })
          if (page !== "【无正文】") output = mergeReading(output, page)
          tick("拼接小说原文", output)
          images = []
        }
      }
      if (!output) throw Error("没有识别到小说正文，请检查录屏清晰度。")
      return output
    }
    if (file.size > maxBytes || d > 1200) throw Error("请按单集上传，每集不超过 20 分钟、360 MB。")
    if (fine) {
      fine.duration = d
      const { draft } = fine
      tick("读取第一段画面与原声")
      let audio: AudioBuffer | null = null
      try {
        audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await file.arrayBuffer())
      } catch {
        /* Preserve a readable picture-only source and record the missing audio evidence. */
      }
      if (!audio || audio.duration + 0.3 < d)
        draft.notes.add("音轨缺失、较短或浏览器无法完整解码。无可核原声的区间按画面及字幕整理。")
      const sheet = async (times: number[], crop: boolean, base = 0) => {
        const cx = crop ? 360 : Math.min(480, Math.round((420 * w) / h)),
          cy = crop ? 150 : Math.round((cx * h) / w)
        const ctx = canvas(cx * 2, (cy + 22) * Math.ceil(times.length / 2))
        for (const [i, t] of times.entries()) {
          await seek(t)
          const x = (i % 2) * cx,
            y = Math.floor(i / 2) * (cy + 22)
          ctx.fillStyle = "#fff"
          ctx.font = "16px sans-serif"
          ctx.fillText((t - base).toFixed(2) + "s", x + 4, y + 17)
          const top = crop ? h * 0.54 : 0
          ctx.drawImage(video, 0, top, w, h - top, x, y + 22, cx, cy)
        }
        return ctx.canvas.toDataURL("image/jpeg", 0.72)
      }
      let cloudAudio = true
      let localLines: Line[] | undefined
      for (let start = 0; start < d; start += 8) {
        const end = Math.min(start + 8, d),
          duration = end - start,
          label = stamp(start) + "–" + stamp(end)
        let sound = cloudAudio && audio && end <= audio.duration + 0.05 ? wav(audio, start, end) : undefined
        tick("核对原声与字幕 · " + label)
        const times = Array.from({ length: Math.ceil(duration * 4) }, (_, i) => start + i / 4)
        const crops: string[] = []
        for (let i = 0; i < times.length; i += 8) crops.push(await sheet(times.slice(i, i + 8), true, start))
        const first = await request<{ lines: Line[]; visualOnly?: boolean }>(
          {
            job: "transcribe",
            images: crops,
            audio: sound,
            duration,
          },
          "",
          signal,
        )
        if (first.visualOnly && sound && audio) {
          sound = undefined
          cloudAudio = false
          tick("云端音频不可用，正在浏览器内转写原声音轨…")
          try {
            localLines = await transcribeLocally(audio, signal)
          } catch {
            signal.throwIfAborted()
            draft.notes.add("浏览器本地转写未完成，本集原声需人工核对。")
          }
        }
        const spoken = localLines?.filter((l) => l.start < end && l.end > start)
        const transcriptEvidence =
          JSON.stringify(first.lines) +
          (spoken
            ? "。本机识别原声（本集绝对秒，可能含同音字和误识别，结合字幕核对；跨窗延续的话只在首次出现处记录）：" +
              JSON.stringify(spoken)
            : "")
        // Keep continuous silent-action coverage and revisit each utterance before, during and after it.
        const visualTimes = times.filter((_, i) => i % 2 === 0)
        visualTimes.push(Math.max(start, end - 0.04))
        const speechTimes = [
          ...first.lines,
          ...(spoken || []).map((l) => ({ start: l.start - start, end: l.end - start })),
        ]
        for (const l of speechTimes)
          for (const rel of [l.start - 0.12, (l.start + l.end) / 2, l.end + 0.12])
            visualTimes.push(Math.max(start, Math.min(end - 0.025, start + rel)))
        const ordered = [...new Set(visualTimes.map((t) => Math.round(t * 100) / 100))].sort((a, b) => a - b)
        const stills: string[] = []
        for (let i = 0; i < ordered.length; i += 6) stills.push(await sheet(ordered.slice(i, i + 6), false))
        tick("复看动作、反应与发声方式 · " + label)
        const input = {
          job: "restore",
          start,
          duration,
          audio: sound,
          images: stills,
          context:
            fine.previous.slice(-2500) +
            "\n" +
            [...draft.cast].join("；").slice(-3500) +
            "\n" +
            draft.script().slice(-2200),
          evidence:
            "本集 " +
            label +
            "，原声" +
            (sound ? "可核" : "待核") +
            "。逐句起止为本窗相对秒数：" +
            transcriptEvidence,
        }
        if (JSON.stringify(input).length > 3850000) throw Error("本段画面数据过大，请上传压缩后的视频。")
        const second = await request<{ report: Observations; visualOnly?: boolean }>(input, "", signal)
        draft.add(second.report, start, end)
        if (!sound || second.visualOnly)
          draft.notes.add(
            label +
              (spoken
                ? " 已在本机检查音轨并自动转写，声源、音效及疑句待复听。"
                : " 原声待核，本段仅据画面与字幕整理。"),
          )
      }
      return draft.script()
    }
    tick("读取音轨并建立人物表")
    const subs = subtitle ? parseSubs(await subtitle.text()) : null
    if (subs?.some((l) => l.start >= d || l.end > d + 1))
      throw Error("字幕超出视频时长，请确认是否为同一集。")
    const audio = subs
      ? null
      : await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await file.arrayBuffer()).catch(() => null)
    visualOnly = !audio
    const overview = []
    for (let i = 0; i < Math.min(12, Math.ceil(d / 3)); i++)
      overview.push(await frame(((i + 0.5) * d) / Math.min(12, Math.ceil(d / 3)), 540))
    const cast = await ask({
      job: "bind",
      images: overview,
      context: "仅做人物预览，按全片顺序的多张画面。",
      lines: "本次只输出唯一人物视觉档案，不输出对白。",
    })
    const result = () =>
      (visualOnly
        ? "【待核】未校验音轨。本集依据" +
          (subs ? "外挂字幕" : "画面字幕") +
          "与逐句画面整理，请核实遗漏、人物和画外音。\n"
        : "") + output
    output = cast
    for (let start = 0; start < d; start += 18) {
      const end = Math.min(d, start + 18),
        duration = end - start
      const label = Math.floor(start / 18) + 1 + " / " + Math.ceil(d / 18)
      tick("提取原声与字幕 · " + label)
      const images: string[] = []
      const count = Math.ceil(duration * 4)
      for (let i = 0; !subs && i < count; i += 12) {
        const sheet = canvas(1080, 640)
        for (let k = 0; k < 12 && i + k < count; k++) {
          await seek(Math.min(end - 0.02, start + (i + k + 0.5) / 4))
          sheet.drawImage(video, 0, h * 0.54, w, h * 0.46, (k % 3) * 360, Math.floor(k / 3) * 160, 360, 160)
        }
        images.push(sheet.canvas.toDataURL("image/jpeg", 0.84))
      }
      const sound = audio && !visualOnly ? wav(audio, start, end) : undefined
      const transcript = subs
        ? { lines: subs.filter((l) => l.start >= start && l.start < end), visualOnly: true }
        : await request<{ lines: Line[]; visualOnly?: boolean }>(
            { job: "transcribe", images, audio: sound, duration },
            "",
            signal,
          )
      if (transcript.visualOnly) visualOnly = true
      const points = transcript.lines.map((l) => ({
        t: subs ? (l.start + Math.min(l.end, d)) / 2 : start + (l.start + Math.min(l.end, duration)) / 2,
        note: l.text,
      }))
      if (!points.length && visualOnly)
        output += "\n【待核】" + start + " 至 " + end.toFixed(1) + " 秒没有可识别字幕，请确认是否有对白。"
      for (let t = start; t < end; t += 2.5)
        if (!points.some((p) => Math.abs(t - p.t) < 0.8)) points.push({ t, note: "动作补帧" })
      points.sort((a, b) => a.t - b.t)
      for (let i = 0; i < points.length; i += 16) {
        const batch = points.slice(i, i + 16),
          stills = []
        tick("逐句核对画面与人物 · " + label)
        for (const p of batch) stills.push(await frame(p.t, 650))
        const part = await ask({
          job: "bind",
          images: stills,
          audio: visualOnly ? undefined : sound,
          context: cast.slice(0, 3000) + "\n" + output.slice(-1900),
          lines:
            "当前音轨起点 " +
            start +
            " 秒。仅还原下列画面范围：\n" +
            batch.map((p) => p.t.toFixed(2) + "s " + p.note).join("\n"),
        })
        output += "\n" + part
        tick("整理逐句稿 · " + label, result())
      }
    }
    return result()
  } finally {
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(url)
  }
}
