type Line = { start: number; end: number; text: string }
export async function transcribeLocally(audio: AudioBuffer, signal: AbortSignal): Promise<Line[]> {
  signal.throwIfAborted()
  const samples = audio.getChannelData(0).slice()
  if (!samples.some((x) => Math.abs(x) > 0.0001)) return []
  const worker = new Worker("/drama/transcribe-worker.js", { type: "module" })
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>
    function dispose() {
      clearTimeout(timer)
      signal.removeEventListener("abort", abort)
      worker.terminate()
    }
    function fail() {
      dispose()
      reject(Error("浏览器本地转写未完成"))
    }
    function abort() {
      dispose()
      reject(signal.reason)
    }
    function arm(ms: number) {
      clearTimeout(timer)
      timer = setTimeout(fail, ms)
    }
    worker.onerror = fail
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        arm(300000)
        return
      }
      if (!Array.isArray(data.lines)) {
        fail()
        return
      }
      dispose()
      resolve(data.lines)
    }
    signal.addEventListener("abort", abort, { once: true })
    arm(180000)
    worker.postMessage({ samples }, [samples.buffer])
  })
}
