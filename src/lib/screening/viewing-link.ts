/** Accept a plain URL or the sharing message copied from a video host. */
export function extractViewingUrl(value: string): string | null {
  const candidate = value.match(/https?:\/\/[^\s\u4e00-\u9fff，。；、,;<>]+/i)?.[0]
    ?.replace(/[.。，；;:：!！?？、）)]+$/g, '')
  if (!candidate) return null
  try {
    const url = new URL(candidate)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}
