import { AppLayout } from "@/components/layout/app-layout"
import type { Metadata } from "next"
import Studio from "./studio"

export const metadata: Metadata = { title: "内容开发", robots: { index: false, follow: false } }
export default function Page() {
  return (
    <AppLayout>
      <Studio />
    </AppLayout>
  )
}
