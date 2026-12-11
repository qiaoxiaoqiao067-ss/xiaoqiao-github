"use client"

import { useState } from "react"
import { TASK_PRIORITIES, TASK_PRIORITY_ORDER } from "@/lib/task-priorities"
import { notifyTasksChanged } from "@/lib/task-sync"
import { Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"

type Task = { action: "create" | "update"; target_task_id?: string | null; title: string; description?: string | null; category?: string | null; status: string; priority: number; due_date?: string | null; next_action?: string | null; waiting_for?: string | null }
type Row = { id: string; raw_text: string; parsed_result: Task; matches: {id:string;title:string}[]; selected: boolean; saved?: boolean; error?: string }
const statuses: Record<string,string> = {todo:"待处理",in_progress:"进行中",waiting:"等待跟进",blocked:"受阻",completed:"已完成",cancelled:"已取消"}
const field = "w-full rounded-lg border border-[#cbd8c3] bg-white px-3 py-2 text-sm"
async function request(body: unknown) {
  const response = await fetch("/api/tasks/inbox", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
  const data = await response.json().catch(()=>null)
  if (!response.ok || !data) throw new Error(data?.error || "服务暂时不可用，原始输入已保留，请稍后重试。")
  return data
}
export function AiTaskInbox({onApplied,compact=false}:{onApplied?:()=>void;compact?:boolean}) {
  const [text,setText]=useState("")
  const [rows,setRows]=useState<Row[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const [message,setMessage]=useState("")
  const edit=(id:string,patch:Partial<Task>)=>setRows(current=>current.map(row=>row.id===id?{...row,parsed_result:{...row.parsed_result,...patch}}:row))
  async function preview() {
    setBusy(true);setError("");setMessage("")
    try {
      const data=await request({mode:"preview",text:text.trim()})
      setRows(data.inboxes.map((row:Row)=>({...row,selected:true})))
    } catch(e) {setError(e instanceof Error?e.message:"整理失败，请重试。")} finally {setBusy(false)}
  }
  async function apply() {
    setBusy(true);setError("");setMessage("")
    let count=0
    for (const row of rows.filter(row=>row.selected&&!row.saved)) {
      try {
        await request({mode:"apply",inboxId:row.id,rawText:row.raw_text,parsedResult:row.parsed_result})
        count++
        setRows(current=>current.map(item=>item.id===row.id?{...item,saved:true,error:undefined}:item))
      } catch(e) {
        setRows(current=>current.map(item=>item.id===row.id?{...item,error:e instanceof Error?e.message:"保存失败"}:item))
      }
    }
    setMessage(`已保存 ${count} 条。未成功的条目保留，可修改后重试。`)
    setBusy(false)
    if(count) { notifyTasksChanged(); onApplied?.() }
  }
  const pending=rows.filter(row=>row.selected&&!row.saved)
  return <Card className="border-[#b8d0b2] bg-[#f4f8ef] shadow-none"><CardContent className={compact?"p-3":"p-5"}>
    <p className="font-semibold text-[#173f31]">AI 工作任务整理</p>
    <p className="mt-1 text-xs text-muted-foreground">一次粘贴多条零散工作，整理后逐条修改、勾选并确认保存。未提供的日期不会自动补写。</p>
    {!rows.length ? <>
      <Textarea aria-label="零散工作任务" value={text} maxLength={6000} onChange={e=>setText(e.target.value)} rows={compact?3:5} className="mt-3 bg-white" placeholder={"例如：明天审核新剧本\n跟进黑帮女王合同，等对方回复\n周五前整理本周市场数据"}/>
      <div className="mt-2 flex justify-end"><Button disabled={busy||text.trim().length<2} onClick={()=>void preview()}>{busy?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Sparkles className="mr-2 h-4 w-4"/>}{busy?"正在整理":"整理任务"}</Button></div>
    </> : <>
      <p className="my-3 text-sm">共整理 {rows.length} 条任务，请核对后保存。</p>
      <div className="max-h-[65vh] space-y-3 overflow-y-auto">
        {rows.map((row,index)=><fieldset key={row.id} disabled={busy||row.saved} className="space-y-3 rounded-xl border border-[#cbd8c3] bg-white/70 p-3 disabled:opacity-70">
          <div className="flex items-center gap-2"><input type="checkbox" aria-label={`选择第${index+1}条任务`} checked={row.selected} onChange={e=>setRows(current=>current.map(item=>item.id===row.id?{...item,selected:e.target.checked}:item))}/><span className="text-xs">{index+1}.</span><input aria-label="任务标题" className={field} value={row.parsed_result.title} maxLength={120} onChange={e=>edit(row.id,{title:e.target.value})}/>{row.saved&&<span className="shrink-0 text-xs text-green-800">已保存</span>}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="text-xs">状态<select className={field} value={row.parsed_result.status} onChange={e=>edit(row.id,{status:e.target.value})}>{Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
            <label className="text-xs">优先级<select className={field} value={row.parsed_result.priority} onChange={e=>edit(row.id,{priority:Number(e.target.value)})}>{TASK_PRIORITY_ORDER.map(value=><option key={value} value={value}>{TASK_PRIORITIES[value].label}</option>)}</select></label>
            <label className="text-xs">截止日期（可选）<input type="date" className={field} value={row.parsed_result.due_date?.slice(0,10)||""} onChange={e=>edit(row.id,{due_date:e.target.value||null})}/></label>
            <label className="text-xs">分类<input className={field} value={row.parsed_result.category||""} onChange={e=>edit(row.id,{category:e.target.value})}/></label>
          </div>
          <label className="block text-xs">工作内容<Textarea className="mt-1 bg-white" value={row.parsed_result.description||""} onChange={e=>edit(row.id,{description:e.target.value})}/></label>
          <label className="block text-xs">下一步（可选）<input className={field} value={row.parsed_result.next_action||""} onChange={e=>edit(row.id,{next_action:e.target.value})}/></label>
          <label className="block text-xs">等待条件（可选）<input className={field} value={row.parsed_result.waiting_for||""} onChange={e=>edit(row.id,{waiting_for:e.target.value})}/></label>
          {!!row.matches?.length&&<label className="block text-xs">发现相似任务，请自行选择<select className={field} value={row.parsed_result.target_task_id||""} onChange={e=>edit(row.id,{action:e.target.value?"update":"create",target_task_id:e.target.value||null})}><option value="">作为新任务保存</option>{row.matches.map(match=><option key={match.id} value={match.id}>更新：{match.title}</option>)}</select></label>}
          {row.error&&<p role="alert" className="text-xs text-destructive">{row.error}</p>}
        </fieldset>)}
      </div>
      <div className="mt-3 flex justify-end gap-2"><Button variant="ghost" disabled={busy} onClick={()=>setRows([])}>返回原文</Button><Button disabled={busy||!pending.length||pending.some(row=>!row.parsed_result.title.trim())} onClick={()=>void apply()}>{busy?"保存中":`确认保存 ${pending.length} 条`}</Button></div>
    </>}
    {error&&<p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    {message&&<p role="status" className="mt-2 text-xs text-green-800">{message}</p>}
  </CardContent></Card>
}
