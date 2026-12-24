"use client"

import { useEffect, useRef, useState } from "react"
import { Download, Film, UploadCloud } from "lucide-react"
import { macVideo } from "@/lib/drama/mac-video"
import { request, scan } from "@/lib/drama/media"
import { sourceChanged } from "@/lib/drama/development"
import type { SourceProps } from "./development"
import { type Project } from "@/lib/drama/model"
import {
  edition,
  EpisodeDraft,
  maxBytes,
  mergedText,
  savedEpisode,
  stamp,
  type SavedEpisode,
} from "@/lib/drama/teardown"
import { download } from "@/lib/drama/word"

async function linkedFile(url: string, signal: AbortSignal) {
  const res = await fetch("/api/drama/video-link", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal,
  })
  if (!res.ok) throw Error((await res.json().catch(() => null))?.error || "无法读取链接，请上传视频。")
  const blob = await res.blob()
  if (!blob.size || !blob.type.startsWith("video/")) throw Error("没有读到视频，请检查链接。")
  return new File([blob], new URL(url).hostname + " 视频", { type: blob.type })
}
export default function FineTeardown({
  initial,
  edit,
  onSaved,
  lock,
  localOwner,
}: SourceProps & { localOwner: boolean }) {
  const [mac, setMac] = useState(localOwner)
  const [project, setProject] = useState(initial),
    title = initial.title
  const episodes = project.teardown || []
  const next = (items: SavedEpisode[]) => Math.max(0, ...items.map((e) => e.number)) + 1
  const [number, setNumber] = useState(next(episodes)),
    [files, setFiles] = useState<File[]>([])
  const [link, setLink] = useState(""),
    [tab, setTab] = useState<"file" | "link">("file")
  const [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [scanning, setScanning] = useState(false)
  const [pending, setPending] = useState<SavedEpisode | null>(null),
    [focus, setFocus] = useState(episodes.at(-1)?.number)
  const fileInput = useRef<HTMLInputElement>(null),
    control = useRef<AbortController | null>(null)
  const current = episodes.find((e) => e.number === focus),
    canEdit = edit && !project.archived && !project.final
  const unsaved = !!pending || title !== project.title
  useEffect(() => {
    lock(unsaved || busy)
    return () => lock(false)
  }, [lock, unsaved, busy])
  useEffect(() => {
    if (!busy && !unsaved) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [busy, unsaved])
  async function persist(base: Project, entry: SavedEpisode) {
    const entries = [
      ...(base.teardown || []).filter((e) => e.number !== entry.number),
      savedEpisode.parse(entry),
    ].sort((a, b) => a.number - b.number)
    const result = await request<{ project: Project }>({
      job: "save",
      project: sourceChanged({ ...base, title: title.trim(), teardown: entries }),
    })
    setProject(result.project)
    onSaved(result.project)
    setFocus(entry.number)
    setPending(null)
    return result.project
  }
  async function start() {
    if (control.current || pending || !canEdit) return
    setError("")
    const count = tab === "file" ? files.length : 1
    if (!title.trim() || !count || (!link.trim() && tab === "link")) {
      setError("请填写剧名并选择视频或粘贴链接。")
      return
    }
    if (
      !Number.isInteger(number) ||
      number < 1 ||
      number + count - 1 > 9999 ||
      episodes.some((e) => e.number >= number && e.number < number + count)
    ) {
      setError("请输入尚未使用的起始集号，避免覆盖已有集。")
      return
    }
    const ctrl = new AbortController()
    control.current = ctrl
    setScanning(true)
    setBusy(true)
    try {
      let base = project
      for (let i = 0; i < count; i++) {
        const n = number + i
        setStatus("第" + n + "集 · 读取视频")
        const f = tab === "file" ? files[i] : await linkedFile(link.trim(), ctrl.signal)
        if (f.size > maxBytes) throw Error("单集视频超过 360 MB。")
        const previous = base.teardown?.find((e) => e.number === n - 1)
        const options = {
          duration: 0,
          draft: new EpisodeDraft(),
          previous: previous ? previous.cast + "\n上集结尾：" + previous.script.slice(-1500) : "",
        }
        const entry =
          localOwner && mac
            ? await macVideo(f, base, n, (msg) => setStatus("第" + n + "集 · " + msg), ctrl.signal)
            : await (async () => {
                const script = await scan(
                  f,
                  true,
                  1,
                  (msg) => setStatus("第" + n + "集 · " + msg),
                  ctrl.signal,
                  undefined,
                  options,
                )
                ctrl.signal.throwIfAborted()
                return {
                  number: n,
                  source: f.name.slice(0, 300),
                  duration: options.duration,
                  script,
                  cast: [...options.draft.cast].join("\n"),
                  notes: [...options.draft.notes].join("\n"),
                }
              })()
        ctrl.signal.throwIfAborted()
        setPending(entry)
        setStatus("正在保存第" + n + "集")
        base = await persist(base, entry)
        setNumber(n + 1)
        if (tab === "file") setFiles(files.slice(i + 1))
        else setLink("")
        setStatus("第" + n + "集已保存")
      }
      if (fileInput.current) fileInput.current.value = ""
    } catch (e) {
      setError(
        ctrl.signal.aborted
          ? "已停止，之前完成的集数可在下方查看。"
          : e instanceof Error
            ? e.message
            : "处理失败，请重试。",
      )
    } finally {
      control.current = null
      setScanning(false)
      setBusy(false)
    }
  }
  async function saveEdit() {
    const entry = pending || current
    if (!entry || busy || !title.trim()) return
    setBusy(true)
    setError("")
    try {
      const added = !episodes.some((e) => e.number === entry.number)
      await persist(project, entry)
      if (added) {
        setNumber(entry.number + 1)
        if (tab === "file") setFiles(files.slice(1))
        else setLink("")
      }
      setStatus("已保存第" + entry.number + "集")
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败")
    } finally {
      setBusy(false)
    }
  }
  const entry = pending || current
  async function exportAll() {
    setError("")
    try {
      await download(title.trim() || project.title, mergedText(episodes), false, false, true)
    } catch {
      setError("Word 导出失败，请重试。")
    }
  }
  return (
    <section className="ds-work">
      <div className="ds-panel ds-block">
        <div className="ds-row">
          <h2>视频转剧本 · 精细扒剧</h2>
          <small>{edition}</small>
        </div>
        <p className="ds-small">
          按原片核对声源、动作、画面文字和集尾最后一帧。人物或读数存疑时标记待核，保留原集顺序。小说阅读录屏请用「小说转剧本」。
        </p>
        {canEdit && (
          <fieldset disabled={busy || !!pending} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="ds-buttons">
              <button aria-pressed={tab === "file"} onClick={() => setTab("file")}>
                <UploadCloud />
                上传视频
              </button>
              <button aria-pressed={tab === "link"} onClick={() => setTab("link")}>
                粘贴链接
              </button>
            </div>
            {tab === "file" ? (
              <label className="ds-upload">
                <Film />
                <strong>{files.length ? files.map((f) => f.name).join("、") : "选择单集或多集视频"}</strong>
                <small>MP4、MOV、WebM。多选按文件名自然排序。</small>
                <input
                  ref={fileInput}
                  type="file"
                  accept="video/*,.mp4,.mov,.m4v,.webm"
                  multiple
                  onChange={(e) =>
                    setFiles(
                      Array.from(e.target.files || []).sort((a, b) =>
                        a.name.localeCompare(b.name, "zh", { numeric: true }),
                      ),
                    )
                  }
                />
              </label>
            ) : (
              <label>
                视频链接
                <input
                  type="url"
                  placeholder="https://"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                />
                <small>
                  支持公开视频文件和含公开视频源的分享页。需要登录、专用播放器或解锁的内容可上传视频。
                </small>
              </label>
            )}
            <label>
              起始集号
              <input
                type="number"
                min="1"
                max="9999"
                value={number || ""}
                onChange={(e) => setNumber(Number(e.target.value))}
              />
            </label>
            {localOwner && (
              <label>
                处理方式
                <select value={mac ? "mac" : "cloud"} onChange={(e) => setMac(e.target.value === "mac")}>
                  <option value="mac">本机精细拉片 · Mac + Codex</option>
                  <option value="cloud">云端分段处理</option>
                </select>
              </label>
            )}
            <p>
              每集最多 20 分钟、360 MB。
              {mac && localOwner
                ? "本机解码，画面和语音识别结果交给 Codex 核对。中断后重选同一文件续跑。"
                : "分段发送画面和音轨给云端模型，必要时在浏览器转写。"}
              请保持页面打开，完成后自动保存。
            </p>
            <button className="ds-primary" onClick={start}>
              开始逐集扒剧
            </button>
          </fieldset>
        )}
        {scanning && <button onClick={() => control.current?.abort()}>停止处理</button>}
        {status && <p role="status">{status}</p>}
        {error && (
          <p className="ds-error" role="alert">
            {error}
          </p>
        )}
      </div>
      {(episodes.length > 0 || pending) && (
        <div className="ds-panel ds-block">
          <div className="ds-row">
            <h2>分集底稿</h2>
            <button
              className="ds-primary"
              disabled={!episodes.length || busy || !!pending}
              onClick={exportAll}
            >
              <Download />
              合并下载 Word
            </button>
          </div>
          <div className="ds-buttons">
            {episodes.map((e) => (
              <button
                key={e.number}
                disabled={busy || !!pending}
                aria-pressed={focus === e.number}
                onClick={() => setFocus(e.number)}
              >
                第{e.number}集
              </button>
            ))}
          </div>
          {entry && (
            <>
              <small>
                第{entry.number}集 · {stamp(entry.duration)} · {entry.source}
              </small>
              {(["cast", "script", "notes"] as const).map((key, i) => (
                <label key={key}>
                  {["人物表", "分场正文", "校注"][i]}
                  <textarea
                    rows={key === "script" ? 14 : 3}
                    value={entry[key]}
                    readOnly={!canEdit || busy}
                    onChange={(e) => setPending({ ...entry, [key]: e.target.value })}
                  />
                </label>
              ))}
              {canEdit && (pending || title !== project.title) && (
                <button disabled={busy || !title.trim()} onClick={saveEdit}>
                  {" "}
                  {pending ? "保存本集底稿" : "保存剧名"}{" "}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}
