export const TASK_PRIORITIES: Record<number, { label: string; variant: "default" | "warning" | "destructive" }> = {
  0: { label: "P3 长期", variant: "default" },
  1: { label: "P2 本周", variant: "default" },
  2: { label: "P1 近期", variant: "warning" },
  3: { label: "P0 立即", variant: "destructive" },
}

export const TASK_PRIORITY_ORDER = [3, 2, 1, 0] as const
