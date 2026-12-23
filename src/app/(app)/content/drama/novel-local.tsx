"use client"

import { useEffect, useRef, useState } from "react"
import styles from "./novel-local.module.css"

type Status = { busy:boolean; message:string; record:string; files:string[]; ready:boolean }
type Chapter = { title:string; paragraphs:string[] }

async function call(code:string, action:string, args:object = {}) {
  const res = await fetch("http://127.0.0.1:18746/"+action, {
    method:"POST", credentials:"omit", redirect:"error", headers:{"X-Pair":code.trim()},
    body:args instanceof File ? args : JSON.stringify(args)
  }).catch(()=>{throw Error("未连接。请在 Mac 运行「启动小说服务.command」，并允许浏览器访问本地网络。")})
  if (!res.ok) throw Error(await res.json())
  return res
}

export default function NovelLocal({title,apply}:{title:string;apply:(source:string)=>void}) {
  const [url,setUrl]=useState(""), [code,setCode]=useState("")
  const [status,setStatus]=useState<Status>(), [error,setError]=useState("")
  const [pending,setPending]=useState(false), [file,setFile]=useState("")
  const [windows,setWindows]=useState<string[]>([]), [id,setId]=useState("")
  const [key,setKey]=useState("pagedown"), [step,setStep]=useState("1.5"), [limit,setLimit]=useState("2")
  const [start,setStart]=useState("0"), [box,setBox]=useState("")
  const canvas=useRef<HTMLCanvasElement>(null), anchor=useRef<number[]>([])
  const [shown,show]=useState(false)
  const [size,setSize]=useState([1,1])
  const busy=pending || status?.busy
  function reset(f:string){setFile(f);show(false);setBox("")}
  async function refresh(){
    const s:Status=await (await call(code,"status")).json()
    setStatus(s)
    if(s.record&&!s.busy&&s.files.includes(s.record))reset(s.record)
  }
  useEffect(()=>{
    if(!status?.busy)return
    let live=true
    const timer=setInterval(async()=>{
      try{
        const s:Status=await (await call(code,"status")).json()
        if(live){setStatus(s);if(!s.busy&&s.record&&s.files.includes(s.record))reset(s.record)}
      }catch{if(live){setError("连接中断，请重新连接并查看本机任务。");clearInterval(timer)}}
    },2500)
    return ()=>{live=false;clearInterval(timer)}
  },[code,status?.busy])
  async function run(fn:()=>Promise<void>){
    setError("");setPending(true)
    try{await fn()}catch(e){setError(String(e))}finally{setPending(false)}
  }
  async function preview(){
    const img=await createImageBitmap(await (await call(code,"preview",{file,start})).blob())
    const c=canvas.current
    if(c){
      c.width=img.width;c.height=img.height
      c.getContext("2d")?.drawImage(img,0,0)
      setBox([0,0,c.width,c.height].join(","));setSize([c.width,c.height]);show(true)
    }
    img.close()
  }
  async function download(kind:string,name:string){
    const a=document.createElement("a")
    a.href=URL.createObjectURL(await (await call(code,kind)).blob())
    a.download=(title||"小说")+name;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  const [x,y,w,h]=box.split(",").map(Number)
  return <details className={styles.panel}>
    <summary>Mac 本地提取 · 窗口录制 / 录屏转 Word</summary>
    <p>仅处理有权使用的素材。录屏和识别结果保存在本机，手动导入后进入项目。</p>
    <div className={styles.line}>
      <input aria-label="阅读链接" placeholder="粘贴 https 阅读链接" value={url} onChange={e=>setUrl(e.target.value)}/>
      <button type="button" onClick={()=>{
        try{
          const u=new URL(url.trim())
          if(u.protocol!=="https:"||u.username||u.password)throw Error()
          window.open(u.href,"_blank","noopener,noreferrer,popup,width=780,height=900")
          setError("")
        }catch{setError("请填写有效的 HTTPS 阅读网址")}
      }}>打开阅读窗口</button>
    </div>
    <p>双击「小说工作台」里的「启动小说服务.command」，输入终端显示的本次配对码。</p>
    <div className={styles.line}>
      <input type="password" autoComplete="off" aria-label="配对码" placeholder="本次配对码" value={code}
        onChange={e=>{setCode(e.target.value);setStatus(undefined);setWindows([]);setId("");reset("")}}/>
      <button disabled={!code||pending} onClick={()=>run(refresh)}>{status?"刷新任务":"连接 Mac"}</button>
    </div>
    {status&&<>
      <p role="status">{status.message}</p>
      {status.busy&&status.record&&<button onClick={()=>run(async()=>{await call(code,"stop")})}>停止录制</button>}
      <fieldset disabled={busy}>
        <legend>01　录制新窗口 · 已有录屏可跳过</legend>
        <button onClick={()=>run(async()=>{setId("");setWindows(await (await call(code,"windows")).json())})}>读取可录窗口</button>
        {!!windows.length&&<>
          <select aria-label="阅读窗口" value={id} onChange={e=>setId(e.target.value)}>
            <option value="">指定独立阅读窗口</option>
            {windows.map(v=><option key={v} value={v.split(" ")[0]}>{v}</option>)}
          </select>
          <div className={styles.line}>
            <select aria-label="翻页模式" value={key} onChange={e=>setKey(e.target.value)}>
              <option value="pagedown">向下翻屏</option><option value="right">向右翻页</option><option value="manual">手动翻页</option>
            </select>
            {key!=="manual"&&<><label>间隔秒<input type="number" step=".1" min=".5" max="30" value={step} onChange={e=>setStep(e.target.value)}/></label>
            <label>翻页次数<input type="number" min="1" max="10000" value={limit} onChange={e=>setLimit(e.target.value)}/></label></>}
          </div>
          <p>启动后 5 秒内切到目标窗口，切走停止。先试翻两次。连续滚动可能出现重叠，请优先使用单栏分页。</p>
          <button disabled={!id} onClick={()=>run(async()=>{await call(code,"record",{id,key,step,limit:Number(limit)+1});await refresh()})}>开始单窗口录制</button>
        </>}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>02　选择录屏与正文区域</legend>
        <input aria-label="导入本地录屏" type="file" accept="video/*" onChange={e=>{
          const f=e.target.files?.[0];e.target.value=""
          if(f) run(async()=>{const name=await (await call(code,"upload",f)).json();await refresh();reset(name)})
        }}/>
        <select aria-label="待处理录屏" value={file} onChange={e=>reset(e.target.value)}>
          <option value="">从「待处理录屏」选择</option>
          {status.files.map(f=><option key={f}>{f}</option>)}
        </select>
        <div className={styles.line}>
          <label>起始秒<input type="number" min="0" value={start} onChange={e=>{setStart(e.target.value);reset(file)}}/></label>
          <button disabled={!file} onClick={()=>run(preview)}>查看画面</button>
        </div>
        <div hidden={!shown}>
          <p>从左上拖到右下框选正文，保留章名和末行。重新查看可恢复全画面。</p>
          <div className={styles.crop}>
            <canvas ref={canvas} onPointerDown={e=>{
              const c=e.currentTarget;c.setPointerCapture(e.pointerId)
              anchor.current=[e.nativeEvent.offsetX/c.clientWidth,e.nativeEvent.offsetY/c.clientHeight]
            }} onPointerMove={e=>{
              const c=e.currentTarget
              if(!c.hasPointerCapture(e.pointerId)||!anchor.current.length)return
              const [a,b]=anchor.current
              const r=Math.max(0,Math.min(1,e.nativeEvent.offsetX/c.clientWidth)),s=Math.max(0,Math.min(1,e.nativeEvent.offsetY/c.clientHeight))
              setBox([Math.min(a,r)*c.width,Math.min(b,s)*c.height,Math.abs(r-a)*c.width,Math.abs(s-b)*c.height].map(Math.floor).join(","))
            }}/>
            {shown&&<span style={{left:x/size[0]*100+"%",top:y/size[1]*100+"%",width:w/size[0]*100+"%",height:h/size[1]*100+"%"}}/>}
          </div>
          <div className={styles.line}>
            {[true,false].map(trial=><button key={String(trial)} disabled={!shown||w<50||h<50} className={trial?"":"ds-primary"} onClick={()=>run(async()=>{
              await call(code,"extract",{file,start,box,title,trial});await refresh()
            })}>{trial?"试读 3 页":"提取全文 / 续跑"}</button>)}
          </div>
        </div>
      </fieldset>
      {status.ready&&<div className={styles.line}>
        <button onClick={()=>run(()=>download("word","_正文.docx"))}>下载本机 Word</button>
        <button onClick={()=>run(()=>download("review","_复核.tsv"))}>复核清单</button>
        <button onClick={()=>run(async()=>{
          const items:Chapter[]=await (await call(code,"chapters")).json()
          if(items.length&&confirm("将本机上次结果写入当前项目，替换素材编辑框内容，之后可保存到项目。继续吗？"))
            apply(items.map(c=>[c.title,...c.paragraphs].join("\n")).join("\n\n"))
        })}>导入上次结果到编辑框</button>
      </div>}
    </>}
    {pending&&<p>正在处理，请稍候…</p>}
    {error&&<p role="alert">{error}</p>}
  </details>
}
