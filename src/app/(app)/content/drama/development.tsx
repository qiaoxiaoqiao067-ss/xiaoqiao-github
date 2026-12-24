"use client"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowLeft, Check, ChevronRight, Download, X } from "lucide-react"
import { blank, type Project } from "@/lib/drama/model"
import {
  currentEdition,
  checkAdaptation,
  channels,
  offlineSteps,
  original,
  progress,
  routes,
  sourceChanged,
  splitEpisodes,
  stages,
  statuses,
  type Edition,
  type Route,
} from "@/lib/drama/development"
import { extractDoc, request } from "@/lib/drama/media"
import { mergedText } from "@/lib/drama/teardown"
import { download } from "@/lib/drama/word"

type Channel = Project["channel"]
const materials = Object.keys(channels) as Channel[]
const routeOptions = Object.keys(routes) as Route[]
const describe = {
  video: "短剧成片 · 按原集还原",
  novel: "文档、正文或小说阅读录屏",
  script: "上传分场稿或粘贴正文",
  "": "先存入选题储备",
}
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "操作失败，请重试。")
async function saveProject(project: Project) {
  return (await request<{ project: Project }>({ job: "save", project })).project
}
export function NewProject({ close, created }: { close: () => void; created: (p: Project) => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const [title, setTitle] = useState(""),
    [market, setMarket] = useState(""),
    [kind, choose] = useState<Channel>("video"),
    [busy, setBusy] = useState(false),
    [error, problem] = useState("")
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="ds-panel ds-new"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        className="ds-block"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || !title.trim()) return
          setBusy(true)
          try {
            const p = {
              ...blank(),
              title: title.trim(),
              intel: kind ? channels[kind] : "待补选题依据",
              channel: kind,
              market: kind === "novel" || kind === "video" ? market.trim() : "",
              teardown: kind === "video" ? [] : undefined,
            }
            created(await saveProject(p))
          } catch (err) {
            problem(errorMessage(err))
            setBusy(false)
          }
        }}
      >
        <div className="ds-row">
          <h2>新建项目</h2>
          <button aria-label="关闭" type="button" disabled={busy} onClick={close}>
            <X />
          </button>
        </div>
        <label>
          剧名
          <input
            autoFocus
            required
            placeholder="输入剧名或暂定名"
            maxLength={100}
            disabled={busy}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="ds-paths">
          {materials.map((key) => (
            <button
              type="button"
              key={key}
              disabled={busy}
              className={kind === key ? "chosen" : ""}
              aria-pressed={kind === key}
              onClick={() => choose(key)}
            >
              <span>
                <strong>
                  {key === "video" ? "视频转剧本" : key === "novel" ? "小说转剧本" : channels[key]}
                </strong>
                <small>{describe[key]}</small>
              </span>
              {kind === key && <Check />}
            </button>
          ))}
        </div>
        {(kind === "novel" || kind === "video") && (
          <>
            <p className="ds-small">
              {kind === "novel"
                ? "按海外 9:16 AI 仿真人短剧改编。可跨章分集，保留自然对白，输出中文分场稿。"
                : "按时间码还原对白、动作和集尾，保留疑点。需要本地化时，再进入海外开发。"}
            </p>
            <label>
              目标市场（选填）
              <input
                value={market}
                disabled={busy}
                maxLength={80}
                onChange={(e) => setMarket(e.target.value)}
                placeholder={kind === "novel" ? "如 北美英语区" : "只用于后续海外开发"}
              />
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="ds-error">
            {error}
          </p>
        )}
        <button className="ds-primary" disabled={busy || !title.trim()}>
          {busy ? "正在创建" : kind ? "创建并导入素材" : "保存选题"}
        </button>
      </form>
    </dialog>
  )
}
export type SourceProps = {
  initial: Project
  edit: boolean
  onSaved: (p: Project) => void
  lock: (blocked: boolean) => void
}
type Props = {
  initial: Project
  edit: boolean
  onSaved: (p: Project) => void
  close: () => void
  children: (props: SourceProps) => ReactNode
}

export default function Development({ initial, edit, onSaved, close, children }: Props) {
  const [saved, setSaved] = useState(initial),
    [p, set] = useState(initial)
  const [step, go] = useState(() => progress(initial).step)
  const [locked, lock] = useState(false),
    [busy, working] = useState(""),
    [error, problem] = useState(""),
    [note, notify] = useState("")
  const [route, choose] = useState<Route>(initial.activeRoute || initial.delivered?.route || "base")
  const [revision, change] = useState<string | null>(null)
  const [advice, feedback] = useState("")
  const [selected, select] = useState<number[] | null>(null)
  const [kind, setKind] = useState<Channel>(p.channel)
  const dirty = JSON.stringify(p) !== JSON.stringify(saved) || revision !== null
  const disabled = locked || !!busy
  const can = edit && !p.archived && !disabled
  const source = original(saved)
  const version = currentEdition(p, route)
  const text = revision ?? version?.text ?? ""
  const active = version && version.origin !== (p.sourceVersion ?? version.origin)
  const order = [...(p.teardown || [])].sort((a, b) => a.number - b.number)
  const available = routeOptions.filter((r) => currentEdition(saved, r))
  const stageReady = () => !!source
  const split = () => {
    try {
      return splitEpisodes(text)
    } catch {
      return [text]
    }
  }
  const parts = step === 4 && text ? split() : []
  const chosen = selected ?? parts.map((_, i) => i)
  const entryName = routes[route]
  useEffect(() => {
    if (!dirty && !busy && !locked) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty, busy, locked])
  function accept(value: Project) {
    set(value)
    setSaved(value)
    onSaved(value)
    setKind(value.channel)
    if (!value.activeRoute) choose("base")
    change(null)
  }
  function reset() {
    set(saved)
    change(null)
    problem("")
    notify("")
    select(null)
    setKind(saved.channel)
    feedback("")
  }
  function leave() {
    return !disabled && (!dirty || confirm("放弃本页尚未保存的修改？"))
  }
  function move(i: number, base = false) {
    if (!leave()) return
    reset()
    if (base) choose("base")
    go(i)
    window.scrollTo(0, 0)
  }
  async function run(message: string, fn: () => Promise<void>) {
    if (disabled) return
    problem("")
    notify("")
    working(message)
    try {
      await fn()
    } catch (e) {
      problem(errorMessage(e))
    } finally {
      working("")
    }
  }
  async function save(value: Project, target = step, message = "已保存") {
    const result = await saveProject(value)
    accept(result)
    go(target)
    notify(message)
  }
  function saveEdition(key: Route, item: Edition, target = 3) {
    const value = { ...p, activeRoute: key, delivered: undefined, editions: { ...p.editions, [key]: item } }
    return save(value, target)
  }
  function patch(change: Partial<Project>) {
    set({ ...p, ...change })
    notify("")
    problem("")
  }
  async function process(task: "localize" | "review" | "revise") {
    if (dirty || !can) return
    if (task === "localize" && route === "base") return
    if (task === "localize" && version && !confirm("将根据原底稿重新生成并替换当前路线的母稿，继续吗？"))
      return
    const ask = async (body: string, context: string) => {
      const { text } = await request<{ text: string }>({
        job: "develop",
        task,
        route,
        text: body,
        context,
        market: p.market,
        brief: p.brief,
      })
      return text
    }
    await run("正在处理", async () => {
      if (task === "review" && version) {
        if (text.length > 150000) throw Error("审稿单次最多 15 万字，请按集分批导入。")
        working("正在审阅全文与跨集衔接")
        const review = await ask(text, (version.review || version.previousReview || "").slice(0, 16000))
        await saveEdition(route, {
          ...version,
          previousReview: version.review || version.previousReview,
          review,
          approved: false,
        })
        return
      }
      const input = splitEpisodes(task === "localize" ? source : text)
      const result: string[] = []
      for (let i = 0; i < input.length; i++) {
        working((task === "localize" ? "改编" : "返修") + "中 · " + (i + 1) + " / " + input.length + " 集")
        const context =
          (task === "revise" ? "返修要求：" + advice + "\n" + (version?.review || "").slice(0, 9000) : "") +
          "\n首集人物参考：" +
          (result[0] || "").slice(0, 1600) +
          "\n上一集结尾：" +
          (result.at(-1) || "").slice(-2500) +
          "\n下集原稿开头：" +
          (input[i + 1] || "").slice(0, 1200)
        const next = await ask(input[i], context)
        checkAdaptation(input[i], next, route)
        result.push(next)
      }
      const output = result.join("\n\n")
      if (task === "revise") {
        change(output)
        notify("已生成修改建议，核对后保存并复审。")
        return
      }
      await saveEdition(route, { text: output, origin: p.sourceVersion ?? p.version })
    })
  }
  function exportFile() {
    void run("正在排版", async () => {
      if (!text.trim()) throw Error("请先保存分场稿。")
      const subset = parts.filter((_, i) => chosen.includes(i))
      const byNumber = new Map(order.map((e) => [e.number, e]))
      const annotated = subset.flatMap((part) => {
        const header = part.match(/^第\s*(\d+)\s*集[ \t　]*\r?\n/)
        const entry = header && byNumber.get(Number(header[1]))
        return entry ? [{ ...entry, script: part.slice(header[0].length).trim() }] : []
      })
      const fine = route === "base" && annotated.length === subset.length && text.trimStart().startsWith("第")
      const content = fine
        ? mergedText(annotated)
        : chosen.length === parts.length
          ? text
          : subset.join("\n\n")
      const title = p.title + "_" + entryName + (version?.approved ? "_定稿" : "") + "_v" + p.version
      await download(title, content, false, false, fine)
      if (can && chosen.length === parts.length && (!p.delivered || p.delivered.route !== route))
        await save({ ...p, activeRoute: route, delivered: { route, version: p.version } }, 4, "Word 已导出")
      else notify("Word 已导出")
    })
  }
  const routePicker = (
    <div className="ds-buttons">
      {available.map((r) => (
        <button
          key={r}
          disabled={disabled || dirty}
          className={r === route ? "chosen" : ""}
          aria-pressed={r === route}
          onClick={() => {
            choose(r)
            select(null)
            feedback("")
            notify("")
            problem("")
          }}
        >
          {routes[r]}
        </button>
      ))}
    </div>
  )
  const ready = source && step === 1 && !disabled && !dirty
  return (
    <>
      <div className="ds-row ds-sub">
        <button
          disabled={disabled && !locked}
          onClick={() => {
            if (locked) {
              if (confirm("有操作进行中或修改未保存，确定返回吗？")) close()
            } else if (leave()) close()
          }}
        >
          <ArrowLeft />
          项目总览
        </button>
        {edit && (
          <button
            disabled={dirty || disabled}
            onClick={() => run("正在保存", () => save({ ...p, archived: !p.archived }))}
          >
            {p.archived ? "恢复项目" : "归档"}
          </button>
        )}
      </div>
      <div className="ds-head ds-row">
        <div>
          <h1>{saved.title}</h1>
          <p>
            {channels[saved.channel]}　{saved.owner || "待分配"}
            {saved.deadline && " · " + saved.deadline + " 交付"}
          </p>
        </div>
        {ready && (
          <div className="ds-buttons">
            <button onClick={() => move(4, true)}>直接交付 Word</button>
            <button onClick={() => move(3, true)}>只做审稿</button>
            <button className="ds-primary" onClick={() => move(2)}>
              继续海外开发
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      <div className="ds-flow ds-nav" aria-label="项目进度">
        {stages.map((name, i) => (
          <button
            key={name}
            aria-pressed={step === i}
            className={step === i ? "active" : ""}
            disabled={disabled || (i === 1 && !p.channel) || (i >= 2 && !stageReady())}
            onClick={() => move(i)}
          >
            <span className="ds-dot">{i + 1}</span>
            {name}
            {i < 4 && <ChevronRight className="ds-chevron" />}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="ds-error">
          {error}
        </p>
      )}
      {(busy || note) && (
        <p className="ds-message" role="status">
          {busy || note}
        </p>
      )}
      {step === 0 && (
        <div className="ds-panel ds-block">
          <h2>选题资料</h2>
          <fieldset disabled={!can} className="ds-fields">
            {(["title", "owner", "deadline", "market", "reference"] as const).map((key, i) => (
              <label key={key}>
                {["剧名", "负责人", "交付日期", "目标市场", "原作或对标链接"][i]}
                <input
                  type={key === "deadline" ? "date" : "text"}
                  maxLength={[100, 60, 10, 80, 1000][i]}
                  value={p[key] || ""}
                  onChange={(e) => patch({ [key]: e.target.value })}
                />
              </label>
            ))}
            <label>
              选题依据
              <textarea
                rows={2}
                maxLength={5000}
                value={p.intel}
                onChange={(e) => patch({ intel: e.target.value })}
              />
            </label>
          </fieldset>
          {can && (
            <div className="ds-buttons">
              <button onClick={() => run("保存资料", () => save(p))}>保存资料</button>
              {!source && !p.source && (
                <>
                  <select
                    aria-label="立项来源"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as Channel)}
                  >
                    {materials.map((k) => (
                      <option key={k} value={k}>
                        {channels[k]}
                      </option>
                    ))}
                  </select>
                  <button
                    className="ds-primary"
                    disabled={!kind}
                    onClick={() =>
                      run("立项", () =>
                        save({ ...p, channel: kind, teardown: kind === "video" ? [] : undefined }, 1),
                      )
                    }
                  >
                    确认立项
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {step === 1 &&
        (p.channel === "script" ? (
          <div className="ds-panel ds-block">
            <h2>已有剧本</h2>
            {can && (
              <label>
                导入文件
                <input
                  type="file"
                  accept=".doc,.docx,.pdf,.txt,.md"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    e.target.value = ""
                    void run("读取文档", async () => {
                      const script = await extractDoc(f, new AbortController().signal)
                      if (!script.trim()) throw Error("文件中未读到正文。")
                      patch({ script, file: f.name })
                    })
                  }}
                />
              </label>
            )}
            <label>
              中文分场正文
              <textarea
                readOnly={!can}
                rows={14}
                className="ds-paper"
                placeholder="粘贴分集剧本，或导入文件。"
                value={p.script}
                onChange={(e) => patch({ script: e.target.value })}
              />
            </label>
            {can && (
              <button
                className="ds-primary"
                disabled={!p.script.trim() || !dirty}
                onClick={() => run("保存底稿", () => save(sourceChanged(p)))}
              >
                保存底稿
              </button>
            )}
          </div>
        ) : (
          children({
            initial: saved,
            edit,
            onSaved: (value) => {
              accept(value)
              choose(value.activeRoute || "base")
            },
            lock,
          })
        ))}
      {step === 2 && (
        <div className="ds-panel ds-block">
          <h2>选择海外路线</h2>
          <p>以中文底稿为起点，A、B 两版独立保存。选择后将正文交给工作台云端模型处理。</p>
          <div className="ds-paths">
            {(["A", "B"] as const).map((r) => (
              <button
                key={r}
                disabled={disabled}
                aria-pressed={route === r}
                className={route === r ? "chosen" : ""}
                onClick={() => {
                  choose(r)
                  notify("")
                  problem("")
                }}
              >
                <span>
                  <strong>{routes[r]}</strong>
                  <small>
                    {r === "A"
                      ? "保留剧情和反转，调整人名、环境、习俗和对白。"
                      : "保留核心爽点，重写人物动机、冲突规则和反击方式。"}
                  </small>
                </span>
                {route === r && <Check />}
              </button>
            ))}
          </div>
          <label>
            目标市场
            <input
              disabled={!can}
              placeholder="默认北美"
              maxLength={80}
              value={p.market}
              onChange={(e) => patch({ market: e.target.value })}
            />
          </label>
          <label>
            保护项与改编要求
            <textarea
              rows={3}
              readOnly={!can}
              maxLength={2000}
              value={p.brief}
              onChange={(e) => patch({ brief: e.target.value })}
            />
          </label>
          <div className="ds-buttons">
            {can && (
              <>
                <button
                  disabled={route === "base"}
                  onClick={() =>
                    run("保存路线", () => save({ ...p, activeRoute: route, delivered: undefined }))
                  }
                >
                  保存路线与要求
                </button>
                <button
                  className="ds-primary"
                  disabled={dirty || route === "base"}
                  onClick={() => process("localize")}
                >
                  {version && route !== "base" ? "重新生成母稿" : "生成海外中文母稿"}
                </button>
              </>
            )}
            {version && route !== "base" && <button onClick={() => move(3)}>打开已有母稿</button>}
          </div>
          {dirty && <small>请先保存路线与要求。</small>}
        </div>
      )}
      {step === 3 && (
        <div className="ds-panel ds-block">
          <div className="ds-row">
            <h2>审稿定稿</h2>
            {routePicker}
          </div>
          {active && <p className="ds-warning">中文底稿已更新，本版基于较早的稿件。</p>}
          {version ? (
            <>
              <label>
                分场正文
                <textarea
                  className="ds-paper"
                  rows={12}
                  value={text}
                  readOnly={!can || version.approved}
                  onChange={(e) => change(e.target.value)}
                />
              </label>
              {revision !== null && (
                <details>
                  <summary>对照修改前正文</summary>
                  <pre>{version.text}</pre>
                </details>
              )}
              {version.previousReview && (
                <details>
                  <summary>上次审稿</summary>
                  <pre>{version.previousReview}</pre>
                </details>
              )}
              {version.review && (
                <details open>
                  <summary>审稿意见</summary>
                  <pre>{version.review}</pre>
                </details>
              )}
              {can && !version.approved && (
                <>
                  <small>审稿与返修会将所选版本发送到工作台云端模型。修改正文后需重新审稿。</small>
                  {version.review && (
                    <label>
                      返修要求
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={advice}
                        onChange={(e) => feedback(e.target.value)}
                      />
                    </label>
                  )}
                  <div className="ds-buttons">
                    {dirty ? (
                      <>
                        <button onClick={reset}>放弃修改</button>
                        <button
                          className="ds-primary"
                          disabled={!text.trim()}
                          onClick={() =>
                            run("保存修改", () =>
                              saveEdition(route, {
                                text,
                                origin: version.origin,
                                previousReview: version.review || version.previousReview,
                              }),
                            )
                          }
                        >
                          保存修改
                        </button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => process("review")}>
                          {version.review || version.previousReview ? "重新审稿" : "开始审稿"}
                        </button>
                        {version.review && <button onClick={() => process("revise")}>按意见返修</button>}
                        <button
                          className="ds-primary"
                          disabled={!!version.previousReview && !version.review}
                          onClick={() => {
                            if (confirm("确认已人工核对当前版本并定稿？"))
                              void run("保存定稿", () =>
                                saveEdition(route, { ...version, approved: true }, 4),
                              )
                          }}
                        >
                          主编确认定稿
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
              {version.approved && can && (
                <button
                  onClick={() => run("重新编辑", () => saveEdition(route, { ...version, approved: false }))}
                >
                  重新编辑此版
                </button>
              )}
              <button disabled={dirty || disabled} onClick={() => move(4)}>
                进入交付
              </button>
            </>
          ) : (
            <button onClick={() => move(2)}>生成所选路线的母稿</button>
          )}
        </div>
      )}
      {step === 4 && (
        <>
          <div className="ds-panel ds-block">
            <div className="ds-row">
              <h2>中文 Word 交付</h2>
              {routePicker}
            </div>
            {version ? (
              <>
                <p>
                  {entryName} · {version.approved ? "已定稿" : "工作稿"} · 已选 {chosen.length} /{" "}
                  {parts.length} 集
                </p>
                {active && <p className="ds-warning">中文底稿已更新，本版基于较早的稿件。</p>}
                {parts.length > 1 && (
                  <details>
                    <summary>选择导出集数</summary>
                    <div className="ds-buttons">
                      <button onClick={() => select(null)}>全部</button>
                      {parts.map((part, i) => (
                        <button
                          key={i}
                          className={chosen.includes(i) ? "chosen" : ""}
                          aria-pressed={chosen.includes(i)}
                          onClick={() =>
                            select(chosen.includes(i) ? chosen.filter((n) => n !== i) : [...chosen, i])
                          }
                        >
                          {part.match(/^第.+?集/)?.[0] || "第" + (i + 1) + "集"}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                <button
                  className="ds-primary"
                  disabled={disabled || dirty || chosen.length === 0}
                  onClick={exportFile}
                >
                  <Download />
                  合并下载 Word
                </button>
              </>
            ) : (
              <button onClick={() => move(2)}>生成所选路线的母稿</button>
            )}
          </div>
          <details className="ds-panel ds-block">
            <summary>线下交接登记</summary>
            {offlineSteps.map((name) => {
              const item = p.handoff?.[name] || { owner: "", date: "", status: "未开始" }
              const update = (delta: Partial<typeof item>) =>
                patch({ handoff: { ...p.handoff, [name]: { ...item, ...delta } } })
              return (
                <fieldset className="ds-track" key={name} disabled={!can}>
                  <strong>{name}</strong>
                  <label>
                    负责人
                    <input
                      maxLength={60}
                      value={item.owner}
                      onChange={(e) => update({ owner: e.target.value })}
                    />
                  </label>
                  <label>
                    状态
                    <select
                      value={item.status}
                      onChange={(e) => update({ status: e.target.value as typeof item.status })}
                    >
                      {statuses.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    日期
                    <input type="date" value={item.date} onChange={(e) => update({ date: e.target.value })} />
                  </label>
                </fieldset>
              )
            })}
            {edit && !p.archived && (
              <button
                disabled={!dirty || disabled}
                onClick={() => run("保存线下记录", () => save(p, 4, "线下记录已保存"))}
              >
                保存登记
              </button>
            )}
          </details>
        </>
      )}
    </>
  )
}
