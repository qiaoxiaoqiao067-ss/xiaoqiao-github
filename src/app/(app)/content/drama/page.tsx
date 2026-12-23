import type { Metadata } from "next"
import Studio from "./studio"

export const metadata: Metadata = { title: "短剧开发工作台", robots: { index: false, follow: false } }
export default function Page() {
  return <Studio />
}
