export const TASKS_CHANGED = "workbench:tasks-changed"

export function notifyTasksChanged() {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(TASKS_CHANGED))
  // Only an invalidation token crosses tabs, never task contents.
  try { localStorage.setItem(TASKS_CHANGED, crypto.randomUUID()) } catch { /* Focus refresh remains available. */ }
}
