"use client"

import FineTeardown from "./fine-teardown"
import NovelLocal from "./novel-local"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  ArrowLeft,
  ArrowRight,
  Archive,
  BookOpen,
  Check,
  ChevronRight,
  Clapperboard,
  Download,
  FileText,
  Film,
  LoaderCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react"
import { blank, flaws, stages, summary, template, type Project, type Summary } from "@/lib/drama/model"
import { extractDoc, request, scan } from "@/lib/drama/media"
import { measure, pilotText, type Pilot } from "@/lib/drama/pilot"
import { download } from "@/lib/drama/word"
import { selectedText, spec, type RunState } from "@/lib/drama/local"
import "./studio.css"

const captions = ["人工录入情报", "确认素材来源", "核对原文或逐句稿", "调整分场与对白", "下载 Word 剧本"]
const next = ["选择来源", "导入素材", "校对素材", "审校剧本", "查看定稿"]
const errorText = (e: unknown) => (e instanceof Error ? e.message : "操作失败，请重试。")
const field = (value: string) => value.trim() || "未填写"
function Icon({ type }: { type: Project["channel"] }) {
  const Glyph = type === "novel" ? BookOpen : type === "video" ? Film : FileText
  return (
    <span className={"ds-icon " + (type || "pending")}>
      <Glyph size={21} strokeWidth={1.7} />
    </span>
  )
}

function PilotPanel({ script, info, saveReport }: { script: string; info: Pilot; saveReport: () => void }) {
  const rows = measure(script, info.seconds)
  const flags = rows.filter((r) => r.risks)
  return (
    <details className="ds-pilot">
      <summary>
        {info.skill ? "乔版 " + info.skill.version : info.checks ? "V2.1" : "V2"} 短测报告 ·{" "}
        {info.clips.length} 条投流素材 · {info.costs.length} 项制作建议
      </summary>
      <div>
        {info.refinement && (
          <p>
            定稿精修 · 采纳 {info.refinement.adopted} 组，退回 {info.refinement.rejected} 组。
            {info.refinement.changed.length
              ? "调整第 " + info.refinement.changed.join("、") + " 集。"
              : "保留原审校稿。"}
          </p>
        )}
        <strong>开场与前三集</strong>
        <p>{info.opening}</p>
        <p>{info.payoff}</p>
      </div>
      {info.checks && (
        <details>
          <summary>逐集爽点与钩子 · {info.checks.length} 集</summary>
          <small>两项独立评级，末集评收束和余味。评级为文本判断。</small>
          {info.checks.map((c) => (
            <div key={c.episode}>
              <strong>
                第{c.episode}集 · 爽点{c.reward} / 钩子{c.hook}
              </strong>
              <p>{c.result}</p>
              <p>集尾　{c.cut}</p>
              <small>{c.bridge}</small>
            </div>
          ))}
        </details>
      )}
      <details>
        <summary>查看剪辑起止与卖点</summary>
        {info.clips.map((c) => {
          const lines = rows[c.episode - 1]?.lines
          return (
            <div key={c.episode}>
              <strong>
                第{c.episode}集 · {c.angle}
              </strong>
              <p>起　{lines?.[c.start - 1]}</p>
              <p>止　{lines?.[c.end - 1]}</p>
              <small>{c.reason}</small>
            </div>
          )
        })}
      </details>
      <details>
        <summary>节奏与制作成本</summary>
        {info.costs.map((c, i) => (
          <div key={i}>
            <strong>
              第{c.episode}集 · {c.risk}
            </strong>
            <p>{c.saving}</p>
          </div>
        ))}
        <div>
          <strong>优先试读</strong>
          <p>
            {flags.map((r) => "第" + r.episode + "集（" + r.risks + "）").join("、") ||
              "第1至" + Math.min(3, rows.length) + "集"}
          </p>
          <small>按每秒 3 个口播字筛查。画面提示含字幕与音效。时长和制作成本以试拍为准。</small>
        </div>
      </details>
      <button onClick={saveReport}>
        <Download />
        下载短测报告
      </button>
    </details>
  )
}

export default function Studio() {
  const [localOwner, setLocalOwner] = useState(false)
  const [items, setItems] = useState<Summary[]>([]),
    [edit, setEdit] = useState(false)
  const [selected, setSelected] = useState<Project | null>(null),
    [status, setStatus] = useState("加载中…")
  const [problem, setProblem] = useState(""),
    [search, setSearch] = useState(""),
    [stage, setStage] = useState(-1)
  const [archive, setArchive] = useState(false)
  const load = useCallback(async () => {
    setStatus("正在读取项目…")
    setProblem("")
    try {
      const data = await request<{ projects: Summary[]; editable: boolean; localOwner?: boolean }>()
      setItems(data.projects)
      setEdit(data.editable)
      setLocalOwner(!!data.localOwner)
    } catch (e) {
      setProblem(errorText(e))
    } finally {
      setStatus("")
    }
  }, [])
  useEffect(() => {
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])
  async function open(i: Summary) {
    setStatus("正在打开…")
    setProblem("")
    try {
      setSelected(
        (await request<{ project: Project }>(undefined, "?id=" + i.id + "&version=" + i.version)).project,
      )
    } catch (e) {
      setProblem(errorText(e))
    } finally {
      setStatus("")
    }
  }
  const all = items.filter((p) => p.archived === archive)
  const visible = all.filter(
    (p) =>
      (stage === -1 || p.step === stage) &&
      [p.title, p.owner, p.market, p.intel].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  )
  function reset() {
    setStage(-1)
    setSearch("")
  }
  return (
    <div className="ds">
      <header>
        <div className="ds-wrap ds-row">
          <div className="ds-brand">
            <Clapperboard size={21} />
            云霞内容台<span>/</span>短剧开发
          </div>
          <span className="ds-small">{edit ? "编辑模式" : status || problem ? "" : "只读模式"}</span>
        </div>
      </header>
      <main className="ds-wrap">
        {selected?.teardown ? (
          <FineTeardown
            key={selected.id}
            initial={selected}
            edit={edit}
            close={() => {
              setSelected(null)
              void load()
            }}
            onSaved={(p) => setItems((old) => [summary(p), ...old.filter((i) => i.id !== p.id)])}
          />
        ) : selected ? (
          <Editor
            initial={selected}
            localOwner={localOwner}
            edit={edit}
            onSaved={(p) => setItems((old) => [summary(p), ...old.filter((i) => i.id !== p.id)])}
            close={() => {
              setSelected(null)
              reset()
              void load()
            }}
          />
        ) : (
          <>
            <div className="ds-row ds-head">
              <div>
                <h1>短剧开发工作台</h1>
                <p>人工确定选题，按素材来源生成分场剧本。</p>
              </div>
              {edit && (
                <div className="ds-buttons">
                  <button
                    className="ds-primary"
                    disabled={!!status}
                    onClick={() =>
                      setSelected({ ...blank(), channel: "video", intel: "团队精细拉片版 1.0", teardown: [] })
                    }
                  >
                    <Film />
                    精细扒剧
                  </button>
                  <button disabled={!!status} onClick={() => setSelected(blank())}>
                    <Plus />
                    录入选题
                  </button>
                </div>
              )}
            </div>
            <section aria-label="按开发阶段筛选" className="ds-flow">
              {stages.map((name, i) => (
                <button
                  key={name}
                  className={stage === i ? "active" : ""}
                  aria-pressed={stage === i}
                  onClick={() => setStage(stage === i ? -1 : i)}
                >
                  <span className="ds-dot">{i + 1}</span>
                  <span>
                    {name}
                    <small>{captions[i]}</small>
                  </span>
                  <b>{all.filter((p) => p.step === i).length}</b>
                  {i < 4 && <ChevronRight className="ds-chevron" />}
                </button>
              ))}
            </section>
            <div className="ds-row ds-tools">
              <div className="ds-buttons">
                <button
                  className={!archive ? "ds-tab selected" : "ds-tab"}
                  onClick={() => {
                    setArchive(false)
                    reset()
                  }}
                >
                  全部项目
                </button>
                <button
                  className={archive ? "ds-tab selected" : "ds-tab"}
                  onClick={() => {
                    setArchive(true)
                    reset()
                  }}
                >
                  已归档
                </button>
                {stage !== -1 && (
                  <button className="ds-chip" onClick={() => setStage(-1)}>
                    {stages[stage]}
                    <X />
                  </button>
                )}
              </div>
              <div className="ds-buttons">
                <label className="ds-search">
                  <Search />
                  <input
                    aria-label="搜索项目"
                    placeholder="搜索剧名或负责人"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <button aria-label="刷新项目" disabled={!!status} onClick={load}>
                  <RefreshCw />
                </button>
              </div>
            </div>
            {problem ? (
              <p className="ds-error" role="alert">
                {problem} <button onClick={load}>重新加载</button>
              </p>
            ) : status ? (
              <div className="ds-panel ds-center">{status}</div>
            ) : visible.length ? (
              <section className="ds-panel ds-list">
                <div className="ds-grid ds-small">
                  <span>剧名与来源</span>
                  <span>负责人</span>
                  <span>开发进度</span>
                  <span>更新日期</span>
                  <span>下一步</span>
                </div>
                {visible.map((p) => (
                  <button key={p.id} className="ds-grid" onClick={() => open(p)}>
                    <span className="ds-ident">
                      <Icon type={p.channel} />
                      <span>
                        <strong>{p.title}</strong>
                        <small>
                          {p.channel === "video" ? "短剧视频" : p.channel ? "小说" : "待选来源"}
                          {p.market && " · " + p.market}
                        </small>
                      </span>
                    </span>
                    <span>{p.owner || "未指定"}</span>
                    <span className="ds-step">
                      {stages[p.step]}
                      <span>
                        {stages.map((s, i) => (
                          <i key={s} className={p.step >= i ? "filled" : ""} />
                        ))}
                      </span>
                    </span>
                    <span className="ds-small">{new Date(p.updated).toLocaleDateString("zh-CN")}</span>
                    <span className="ds-link">
                      {edit && !archive ? next[p.step] : "查看"}
                      <ChevronRight />
                    </span>
                  </button>
                ))}
              </section>
            ) : !archive && !items.some((p) => !p.archived) && stage === -1 && !search ? (
              <section className="ds-panel ds-empty">
                <h2>{edit ? "从第一条选题情报开始" : "暂无开发项目"}</h2>
                <p>立项后，根据已有素材选择一条开发路径。</p>
                <div className="ds-paths">
                  <div>
                    <Icon type="video" />
                    <div>
                      <h3>短剧视频还原</h3>
                      <p>上传视频，按台词核对画面、人物和动作，整理为分场剧本。</p>
                    </div>
                  </div>
                  <div>
                    <Icon type="novel" />
                    <div>
                      <h3>小说改编</h3>
                      <p>上传小说文档或阅读录屏，校对并下载原文，再改编为剧本。</p>
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <section className="ds-panel ds-center">
                暂无匹配项目{" "}
                <button
                  onClick={() => {
                    setArchive(false)
                    reset()
                  }}
                >
                  查看全部项目
                </button>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}

function Editor({
  initial,
  localOwner,
  edit,
  onSaved,
  close,
}: {
  localOwner: boolean
  initial: Project
  edit: boolean
  onSaved: (p: Project) => void
  close: () => void
}) {
  const [p, set] = useState(initial),
    [saved, setSaved] = useState(initial)
  const [busy, setBusy] = useState(""),
    [problem, setProblem] = useState(""),
    [note, setNote] = useState("")
  const [interval, setIntervalValue] = useState(1),
    [files, choose] = useState<File[]>([])
  const [subs, setSubs] = useState<File | null>(null)
  const [range, setRange] = useState([1, 60000]),
    ctrl = useRef<AbortController | null>(null)
  const [showMeta, meta] = useState(!initial.version),
    [view, tab] = useState(initial.script ? "script" : "source")
  const dirty = JSON.stringify(saved) !== JSON.stringify(p),
    step = summary(p).step
  const [amount, amountSet] = useState(20),
    [seconds, setSeconds] = useState(90),
    [genre, setGenre] = useState("")
  const [job, setJob] = useState<RunState | null>(null),
    [online, setOnline] = useState<boolean | null>(null)
  const [stopping, setStopping] = useState(false)
  const active = job?.phase === "running" || job?.phase === "waiting"
  const can = edit && !busy && !active && !p.archived && !p.final
  const video = p.channel === "video"
  const issue = flaws(p.script)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = ""
    }
    if (dirty || busy) window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty, busy])
  const local = localOwner && p.channel === "novel" && !!p.version && !!p.source && !p.archived && !p.final
  const auto = useRef("")
  const onUpdate = useRef(onSaved)
  useEffect(() => {
    onUpdate.current = onSaved
  }, [onSaved])
  useEffect(() => {
    if (!local) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    let pending: AbortController | undefined
    let finished = false
    const poll = async () => {
      if (!live || finished) return
      const controller = new AbortController()
      pending = controller
      const timeout = setTimeout(() => controller.abort(), 25000)
      try {
        const { state, online } = await request<{ state: RunState | null; online: boolean }>(
          { action: "status", id: p.id, version: p.version },
          "/local",
          controller.signal,
        )
        if (!live || controller !== pending) return
        setOnline(online)
        if (auto.current) setNote("")
        if (state?.phase === "done" && state.version) {
          const { project } = await request<{ project: Project }>(
            undefined,
            "?id=" + p.id + "&version=" + state.version,
            controller.signal,
          )
          if (!live || controller !== pending) return
          finished = true
          if (auto.current && auto.current !== p.id + "-" + p.version) return
          const shouldDownload = auto.current === p.id + "-" + p.version
          auto.current = ""
          setJob(null)
          setStopping(false)
          onUpdate.current(project)
          if (dirty) {
            setProblem("生成已保存。请先复制未保存的编辑，再回总览打开新稿。")
            return
          }
          set(project)
          setSaved(project)
          tab("script")
          setNote(
            shouldDownload ? "审校稿已保存。若浏览器未下载，请点击「下载 Word 剧本」。" : "审校稿已保存",
          )
          if (shouldDownload)
            try {
              await download(project.title, project.script)
            } catch {
              setProblem("请点击下载 Word 剧本。")
            }
          return
        }
        if (state) {
          setJob(state)
          if (state.phase === "error" || state.phase === "stopped") {
            finished = true
            auto.current = ""
            setStopping(false)
            return
          }
        }
        timer = setTimeout(poll, state ? 6000 : 30000)
      } catch (e) {
        if (!live || controller !== pending) return
        setOnline(null)
        if (auto.current)
          setNote(
            errorText(e).includes("登录已过期") ? errorText(e) : "进度暂时无法同步，正在重连，请勿重复提交。",
          )
        timer = setTimeout(poll, 10000)
      } finally {
        clearTimeout(timeout)
        if (pending === controller) pending = undefined
      }
    }
    const resume = () => {
      if (!live || finished || document.hidden) return
      clearTimeout(timer)
      pending?.abort()
      pending = undefined
      timer = setTimeout(poll, 100)
    }
    timer = setTimeout(poll, 100)
    window.addEventListener("online", resume)
    window.addEventListener("pageshow", resume)
    document.addEventListener("visibilitychange", resume)
    return () => {
      live = false
      clearTimeout(timer)
      pending?.abort()
      window.removeEventListener("online", resume)
      window.removeEventListener("pageshow", resume)
      document.removeEventListener("visibilitychange", resume)
    }
  }, [local, p.id, p.version, dirty, job?.phase])
  function patch(part: Partial<Project>) {
    set((prev) => ({ ...prev, ...part }))
    setNote("")
    setProblem("")
  }
  async function run(label: string, fn: (signal: AbortSignal) => Promise<unknown>) {
    if (ctrl.current) return
    const c = new AbortController()
    ctrl.current = c
    setBusy(label)
    setProblem("")
    setNote("")
    try {
      await fn(c.signal)
    } catch (e) {
      setProblem(c.signal.aborted ? "处理已停止。请检查并保存已提取的部分。" : errorText(e))
    } finally {
      ctrl.current = null
      setBusy("")
    }
  }
  async function persist(value: Project) {
    if (!value.title.trim() || !value.intel.trim()) {
      meta(true)
      throw Error("请填写剧名和选题情报。")
    }
    if (value.script !== saved.script || value.source !== saved.source || value.id !== saved.id)
      value = { ...value, pilot: undefined }
    const { project } = await request<{ project: Project }>({ job: "save", project: value })
    set(project)
    setSaved(project)
    onSaved(project)
    meta(false)
    setNote("已保存")
    return project
  }
  const save = (change: Partial<Project> = {}) => run("正在保存", () => persist({ ...p, ...change }))
  const leave = () => {
    if (!dirty || confirm("离开会丢失尚未保存的修改，确定返回吗？")) close()
  }
  function pick(channel: Project["channel"]) {
    if (channel === p.channel) return
    if (p.channel && !confirm("切换来源将清空当前素材和剧本，确定切换吗？")) return
    choose([])
    setSubs(null)
    tab("source")
    void save({ channel, file: "", source: "", script: "", brief: "" })
  }
  function importFiles() {
    if (!files.length) return
    if ((p.source || p.script) && !confirm("导入后会替换原素材并清空现有剧本。确定继续吗？")) return
    void run("正在提取素材", async (signal) => {
      let text = ""
      const file = files.map((f) => f.name).join("、")
      const reflect = (value: string) => set((prev) => ({ ...prev, source: value, file, script: "" }))
      for (const [i, f] of files.entries()) {
        signal.throwIfAborted()
        const prefix = text + (text ? "\n\n" : "") + (video ? "第" + (i + 1) + "集\n" : "")
        const isVideo = /\.(mov|mp4|m4v|webm)$/i.test(f.name) || f.type.startsWith("video/")
        if (video && !isVideo) throw Error("请上传可播放的视频文件。")
        const result = isVideo
          ? await scan(
              f,
              video,
              interval,
              (msg, partial) => {
                setBusy((video ? "第 " + (i + 1) + " 集 · " : "") + msg)
                if (partial) reflect(prefix + partial)
              },
              signal,
              video && files.length === 1 && subs ? subs : undefined,
            )
          : await extractDoc(f, signal)
        signal.throwIfAborted()
        if (!result.trim()) throw Error("素材为空，请更换文件。")
        text = prefix + result
        reflect(text)
      }
      if (text.length > 1000000) throw Error("原文超过 100 万字，请分卷保存。")
      await persist({ ...p, source: text, file, script: "" })
      choose([])
      setSubs(null)
      setRange([1, 60000])
    })
  }
  const start = Math.max(1, range[0]),
    end = Math.min(p.source.length, range[1])
  const sample = p.source.length <= 60000 ? p.source : p.source.slice(start - 1, end)
  function write() {
    if (!sample.trim() || sample.length > 60000) {
      setProblem("请选取 1 至 60000 字的有效范围。")
      return
    }
    if (p.script && !confirm("生成成功后将替换当前剧本。确定继续吗？")) return
    void run(video ? "正在还原分场剧本" : "正在改编小说", async (signal) => {
      const { text } = await request<{ text: string }>(
        { job: "write", title: p.title, market: p.market, brief: p.brief, text: sample, channel: p.channel },
        "",
        signal,
      )
      signal.throwIfAborted()
      const needsCheck = sample.includes("【待核】") && !text.includes("待核")
      const project = {
        ...p,
        pilot: undefined,
        script:
          text + (needsCheck ? "\n【待核】原素材有未确认的内容，请核对逐句稿或小说原文，再移除此行。" : ""),
      }
      set(project)
      tab("script")
      await persist(project)
    })
  }
  function copyNovel() {
    void run("正在保存", async () => {
      const clone = {
        ...p,
        id: crypto.randomUUID(),
        title: p.title.slice(0, 88) + " · 本机改编",
        version: 0,
        final: false,
        script: "",
        brief: "",
        updated: "",
      }
      await persist(clone)
      tab("source")
      setRange([1, 60000])
      setJob(null)
    })
  }
  function localWrite() {
    const parsed = spec.safeParse({
      count: amount,
      seconds,
      genre,
      start: p.source.length <= 60000 ? 1 : start,
      end,
    })
    if (!parsed.success || !selectedText(p, parsed.data)) {
      setProblem("请选择 1–30 集及不超过 6 万字的原文。")
      return
    }
    if (p.script && !confirm("生成成功后会在本项目保存新版剧本。要继续吗？")) return
    void run("提交本机改编", async () => {
      const project = await persist(p)
      await request(
        { action: "start", id: project.id, version: project.version, options: parsed.data },
        "/local",
      )
      auto.current = project.id + "-" + project.version
      setJob({ phase: "waiting", label: "等待本机接单", total: amount, done: 0, updated: Date.now() })
      setNote("")
      setStopping(false)
    })
  }
  async function stopLocal() {
    setStopping(true)
    try {
      await request({ action: "stop", id: p.id, version: p.version }, "/local")
    } catch (e) {
      setStopping(false)
      setProblem(errorText(e))
    }
  }
  const exportWord = (novel: boolean) =>
    run("正在排版", () => download(p.title, novel ? p.source : p.script, novel))
  function input(
    name: "title" | "owner" | "market" | "reference",
    label: string,
    placeholder: string,
    limit: number,
  ) {
    return (
      <label>
        {label}
        <input
          maxLength={limit}
          disabled={!can}
          value={p[name]}
          placeholder={placeholder}
          onChange={(e) => patch({ [name]: e.target.value })}
        />
      </label>
    )
  }
  return (
    <>
      <div className="ds-row ds-sub">
        <button onClick={leave} disabled={!!busy}>
          <ArrowLeft />
          项目总览
        </button>
        <div className="ds-buttons">
          {!busy && <span className="ds-small">{dirty ? "尚未保存" : note}</span>}
          {edit && p.version > 0 && (
            <button
              disabled={!!busy || active}
              onClick={() => {
                if (confirm(p.archived ? "将项目恢复到总览？" : "归档后可在“已归档”中恢复。"))
                  void save({ archived: !p.archived })
              }}
            >
              {p.archived ? <RotateCcw /> : <Archive />}
              {p.archived ? "恢复" : "归档"}
            </button>
          )}
          {can && p.version > 0 && (
            <button onClick={() => save()}>
              <Save />
              保存修改
            </button>
          )}
        </div>
      </div>
      <div className="ds-head ds-row">
        <h1>{p.title || "录入选题"}</h1>
        <span className="ds-chip">{p.archived ? "已归档" : stages[step]}</span>
      </div>
      <div className="ds-work">
        <aside className="ds-panel">
          <h3>项目进度</h3>
          {stages.map((s, i) => (
            <div key={s} className={"ds-rail " + (step >= i ? "on" : "")}>
              <span className="ds-dot">{i < step ? <Check /> : i + 1}</span>
              {s}
            </div>
          ))}
          {p.version > 0 && (
            <div className="ds-info">
              <small>负责人</small>
              {field(p.owner)}
              <small>目标市场</small>
              {field(p.market)}
              <small>选题情报</small>
              <p>{p.intel}</p>
              <button onClick={() => meta(!showMeta)}>{showMeta ? "收起" : "查看选题资料"}</button>
            </div>
          )}
        </aside>
        <article>
          {showMeta && (
            <section className="ds-panel ds-block">
              <h2>选题情报</h2>
              <p>由团队填写，保存后再人工确认立项。</p>
              <div className="ds-fields">
                {input("title", "剧名 *", "输入暂定剧名", 100)}
                {input("owner", "负责人", "姓名", 60)}
                {input("market", "目标市场", "如 北美", 80)}
                {input("reference", "原作或对标链接", "链接或资料位置", 1000)}
              </div>
              <label>
                选题情报 *
                <textarea
                  rows={5}
                  maxLength={5000}
                  placeholder="记录榜单、日期、排名变化、核心冲突和想验证的看点…"
                  disabled={!can}
                  value={p.intel}
                  onChange={(e) => patch({ intel: e.target.value })}
                />
              </label>
              {can && (
                <button className="ds-primary" onClick={() => save()}>
                  <Save />
                  {p.version ? "保存资料" : "保存到选题储备"}
                </button>
              )}
            </section>
          )}
          {p.version > 0 && (
            <section className="ds-panel ds-block">
              <h2>{p.channel ? "开发来源" : "确认选题并立项"}</h2>
              {!p.channel && <p>选定这部剧后，点击一种来源开始开发。</p>}
              <div className="ds-paths">
                {(["video", "novel"] as const).map((c) => (
                  <button
                    key={c}
                    aria-pressed={p.channel === c}
                    disabled={!can}
                    className={p.channel === c ? "chosen" : ""}
                    onClick={() => pick(c)}
                  >
                    <Icon type={c} />
                    <span>
                      <strong>{c === "video" ? "短剧视频还原" : "小说改编"}</strong>
                      <small>{c === "video" ? "视频转逐句稿和分场剧本" : "文档或录屏转小说、剧本"}</small>
                    </span>
                    {p.channel === c ? <Check /> : <ChevronRight />}
                  </button>
                ))}
              </div>
            </section>
          )}
          {p.channel && (
            <section className="ds-panel ds-block">
              <div className="ds-buttons">
                <button
                  className={"ds-tab " + (view === "source" ? "selected" : "")}
                  onClick={() => tab("source")}
                >
                  {video ? "视频与逐句稿" : "小说原文"}
                </button>
                {p.script && (
                  <button
                    className={"ds-tab " + (view === "script" ? "selected" : "")}
                    onClick={() => tab("script")}
                  >
                    分场剧本
                  </button>
                )}
              </div>
              {view === "source" ? (
                <>
                  {!video && can && (
                    <NovelLocal key={p.id} title={p.title} apply={(source) => patch({ source })} />
                  )}
                  {!p.final && !p.archived && edit && !active && (
                    <details open={!p.source || (!!busy && !!files.length)}>
                      <summary>
                        {p.source ? "重新导入素材" : video ? "导入短剧视频" : "导入小说文档或阅读录屏"}
                      </summary>
                      <label className="ds-upload">
                        <UploadCloud size={26} />
                        <strong>
                          {files.length ? files.map((f) => f.name).join("、") : "点击选择本地文件"}
                        </strong>
                        <small>
                          {video
                            ? "MP4、MOV、WebM，可多选，每集限 20 分钟、360 MB，按文件名排序"
                            : "DOCX、DOC、文字 PDF（4 MB 内）、TXT、MD，或 MP4、MOV、WebM"}
                        </small>
                        <input
                          disabled={!can}
                          type="file"
                          multiple={video}
                          key={p.channel}
                          accept={video ? "video/*" : ".txt,.md,.doc,.docx,.pdf,video/*"}
                          onChange={(e) => {
                            setSubs(null)
                            choose(
                              Array.from(e.target.files || []).sort((x, y) =>
                                x.name.localeCompare(y.name, "zh", { numeric: true }),
                              ),
                            )
                            e.target.value = ""
                          }}
                        />
                      </label>
                      {video && files.length === 1 && (
                        <label>
                          匹配字幕（选填 SRT / VTT，提供后按字幕时间逐句核对画面）
                          <input
                            type="file"
                            key={files[0].name}
                            accept=".srt,.vtt"
                            disabled={!can}
                            onChange={(e) => setSubs(e.target.files?.[0] || null)}
                          />
                        </label>
                      )}
                      {!video && files[0] && /\.(mov|mp4|m4v|webm)$/i.test(files[0].name) && (
                        <label>
                          录屏取帧间隔
                          <select value={interval} onChange={(e) => setIntervalValue(Number(e.target.value))}>
                            <option value={0.5}>0.5 秒，快速滚动</option>
                            <option value={1}>1 秒，常规阅读</option>
                            <option value={2}>2 秒，缓慢翻页</option>
                          </select>
                        </label>
                      )}
                      <p>
                        {video
                          ? "按扒剧 Skill v4.0.1 的逐句核对流程处理。音轨不可用时改用字幕，建议提供同集字幕文件。"
                          : "录屏会逐段识字并拼接，转剧本前请检查错字和漏页。"}
                        视频在浏览器解码，相关画面和短剧音轨分批发给
                        AI。请仅使用有权处理的素材。识别和改编使用外部模型，运行时请保持页面打开。
                      </p>
                      <button className="ds-primary" disabled={!files.length || !can} onClick={importFiles}>
                        <Sparkles />
                        {video ? "开始扒剧" : "提取小说原文"}
                      </button>
                    </details>
                  )}
                  {p.source.includes("【待核】") && (
                    <p className="ds-warning">
                      素材含待核标记，请对照原件核实。音轨不可用时，仅依据字幕和画面整理。
                    </p>
                  )}
                  <label>
                    {video ? "逐句稿与人物表" : "小说正文"}
                    <small>
                      {p.file}　{p.source.length.toLocaleString()} 字
                    </small>
                    <textarea
                      ref={area}
                      className="ds-paper"
                      rows={p.source ? 14 : 4}
                      readOnly={!can}
                      value={p.source}
                      placeholder={
                        video
                          ? "识别结果会出现在这里，也可粘贴已校对的逐句稿。"
                          : "提取后可以修改，也可直接粘贴小说正文。"
                      }
                      onChange={(e) => patch({ source: e.target.value })}
                    />
                  </label>
                  {p.source && (
                    <div className="ds-buttons">
                      {!video && (
                        <button disabled={!!busy} onClick={() => exportWord(true)}>
                          <Download />
                          下载小说 Word
                        </button>
                      )}
                      {can && (
                        <button onClick={() => save()}>
                          <Save />
                          保存素材
                        </button>
                      )}
                    </div>
                  )}
                  {p.source && can && (
                    <>
                      {p.source.length > 60000 && (
                        <div>
                          <p>长篇按选定字数范围生成单份剧本，每次最多 6 万字。可在上方选中文字。</p>
                          <div className="ds-buttons">
                            <label>
                              起始字
                              <input
                                type="number"
                                min={1}
                                value={range[0]}
                                onChange={(e) => setRange([Number(e.target.value), range[1]])}
                              />
                            </label>
                            <label>
                              结束字
                              <input
                                type="number"
                                min={1}
                                value={range[1]}
                                onChange={(e) => setRange([range[0], Number(e.target.value)])}
                              />
                            </label>
                            <button
                              onClick={() => {
                                const el = area.current
                                if (el && el.selectionEnd > el.selectionStart)
                                  setRange([el.selectionStart + 1, el.selectionEnd])
                              }}
                            >
                              使用选区
                            </button>
                          </div>
                        </div>
                      )}
                      <label>
                        出稿要求
                        <textarea
                          rows={2}
                          placeholder={
                            video
                              ? "如 统一人物姓名，保留原集数与对白"
                              : "如 保留原著关键数据，结尾停在抵达京都。"
                          }
                          maxLength={2000}
                          value={p.brief}
                          onChange={(e) => patch({ brief: e.target.value })}
                        />
                      </label>
                      {local && (
                        <div className="ds-local">
                          <div className="ds-row">
                            <h3>乔-小说转剧本跑量短测版</h3>
                            <span className="ds-small">
                              {online === null ? "检测服务中" : online ? "Mac 在线" : "Mac 离线"}
                            </span>
                          </div>
                          <p>默认 V2.1.1 · 逐集审校 → 局部精修 → 改前改后对读，保留自然对白</p>
                          <p className="ds-small">
                            如需固定台词，在出稿要求中另起一行写「【保留原句】角色名：完整台词」。每句一行，保留原标点。
                          </p>
                          <div className="ds-fields">
                            <label>
                              集数（1–30）
                              <input
                                type="number"
                                min={1}
                                max={30}
                                value={amount || ""}
                                onChange={(e) => amountSet(Number(e.target.value))}
                              />
                            </label>
                            <label>
                              单集目标时长
                              <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
                                {[60, 90, 120].map((n) => (
                                  <option key={n} value={n}>
                                    {n} 秒
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <label>
                            题材
                            <input
                              value={genre}
                              maxLength={60}
                              onChange={(e) => setGenre(e.target.value)}
                              placeholder="默认根据原文判断"
                            />
                          </label>
                          <p>
                            使用所有者 Mac 上的 Codex 额度。所选原文和编剧要求会发送给
                            Codex。完成后自动保存审校稿和短测报告。留在此页将自动下载 Word 剧本。
                          </p>
                          {online === false && (
                            <p className="ds-warning">
                              请在 Mac 双击「启动短剧改编服务.command」并保持窗口打开。
                            </p>
                          )}
                          <button className="ds-primary" onClick={localWrite}>
                            <Sparkles />
                            一键生成并下载 Word
                          </button>
                        </div>
                      )}
                      {local ? (
                        <details>
                          <summary>其他方式 · 云端单次生成</summary>
                          <p>使用云端 API 额度，默认写第 1 集。请在出稿要求中指定集数。</p>
                          <button onClick={write}>将小说改编为剧本</button>
                        </details>
                      ) : (
                        <>
                          <p>将所选原文和要求发给外部 AI 模型。</p>
                          <button className="ds-primary" onClick={write}>
                            <Sparkles />
                            {video ? "还原分场剧本" : "将小说改编为剧本"}
                            <ArrowRight />
                          </button>
                        </>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  <div className="ds-row">
                    <h2>{p.final ? "剧本定稿" : "剧本审校"}</h2>
                    {p.script && !issue && (
                      <button className="ds-primary" disabled={!!busy} onClick={() => exportWord(false)}>
                        <Download />
                        下载 Word 剧本
                      </button>
                    )}
                  </div>
                  {p.pilot && p.script && p.script === saved.script && p.source === saved.source && (
                    <PilotPanel
                      script={p.script}
                      info={p.pilot}
                      saveReport={() => {
                        const report = p.pilot
                        if (report)
                          void run("正在导出短测报告", () =>
                            download(p.title, pilotText(p.script, report), false, true),
                          )
                      }}
                    />
                  )}
                  {p.pilot && (p.script !== saved.script || p.source !== saved.source) && (
                    <small>正文已变动，保存后原稿的剪辑定位将失效。</small>
                  )}
                  {!p.final && (
                    <>
                      <p>请核对每场的人物、动作、对白及 OS / VO。定稿时会检查分集、场次和待核标记。</p>
                      <details>
                        <summary>查看格式示例</summary>
                        <pre>{template}</pre>
                      </details>
                    </>
                  )}
                  <textarea
                    aria-label="剧本正文"
                    rows={20}
                    className="ds-paper"
                    readOnly={!can}
                    value={p.script}
                    onChange={(e) => patch({ script: e.target.value })}
                  />
                  {can && (
                    <>
                      <p className={issue ? "ds-warning" : ""}>
                        {issue || "分场格式检查通过，请人工确认内容。"}
                      </p>
                      <div className="ds-buttons">
                        <button onClick={() => save()}>
                          <Save />
                          保存草稿
                        </button>
                        <button
                          className="ds-primary"
                          disabled={!!issue}
                          onClick={() => save({ final: true })}
                        >
                          <Check />
                          确认定稿
                        </button>
                      </div>
                    </>
                  )}
                  {p.final && localOwner && !video && !p.archived && p.source && (
                    <button disabled={!!busy} onClick={copyNovel}>
                      复制原文另建改编项目
                    </button>
                  )}
                  {p.final && edit && !p.archived && (
                    <button disabled={!!busy} onClick={() => save({ final: false })}>
                      重新编辑
                    </button>
                  )}
                </>
              )}
            </section>
          )}
          {local &&
            job &&
            (active ? (
              <div className="ds-tracking" role="status">
                <div className="ds-row">
                  <strong>{stopping ? "正在请求停止" : job.label}</strong>
                  <span>
                    {job.done} / {job.total} 集
                  </span>
                </div>
                <progress max={job.total} value={job.done} />
                <div className="ds-row">
                  <span>
                    {online === false
                      ? "Mac 离线，重新启动服务后继续。"
                      : note || "完成后自动下载，也可稍后回来下载。"}
                  </span>
                  <button disabled={stopping} onClick={stopLocal}>
                    停止改编
                  </button>
                </div>
              </div>
            ) : (
              <p role="alert" className="ds-warning">
                {job.label}
              </p>
            ))}
          {busy && (
            <div className="ds-progress" role="status">
              <LoaderCircle className="animate-spin" />
              {busy}
              {!["正在保存", "正在排版", "提交本机改编"].includes(busy) && (
                <button onClick={() => ctrl.current?.abort()}>停止</button>
              )}
            </div>
          )}
          {problem && (
            <p className="ds-error" role="alert">
              {problem}
            </p>
          )}
        </article>
      </div>
    </>
  )
}
