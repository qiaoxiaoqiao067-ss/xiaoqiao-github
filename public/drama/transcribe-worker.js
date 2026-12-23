// Dedicated, short-lived worker. Only model assets are fetched; samples stay in this worker.
const assets = "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/"
self.onmessage = async ({ data }) => {
  try {
    const response = await fetch(assets + "transformers.min.js", {
      integrity: "sha384-Vcjc/igTnNpWsiZipZ+UkMn/2IRLqYYjMGBKd4hAHA+NXZE47u8DF0PpTmE4aW7U",
      credentials: "omit",
    })
    if (!response.ok) throw Error()
    const url = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: "text/javascript" }))
    let tools
    try {
      tools = await import(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    tools.env.allowLocalModels = false
    tools.env.backends.onnx.wasm.numThreads = 1
    tools.env.backends.onnx.wasm.wasmPaths = assets
    const model = await tools.pipeline("automatic-speech-recognition", "Xenova/whisper-tiny", {
      revision: "5332fcc35e32a33b86612b9a57a89be7906102b1",
      quantized: true,
      progress_callback: (e) => {
        if (e.status === "progress" || e.status === "ready") self.postMessage({ progress: true })
      },
    })
    const result = await model(data.samples, {
      task: "transcribe",
      return_timestamps: true,
      chunk_length_s: 28,
      stride_length_s: 4,
    })
    const end = data.samples.length / 16000
    self.postMessage({
      lines: (result.chunks || [])
        .map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? end, text: c.text.trim() }))
        .filter((c) => c.text && c.end > c.start),
    })
  } catch {
    self.postMessage({ failed: true })
  }
}
