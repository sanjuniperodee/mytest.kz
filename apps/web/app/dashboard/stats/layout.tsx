import type { ReactNode } from "react"
import { ProgressTabs } from "@/components/dashboard/progress-tabs"

export default function ProgressLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ProgressTabs />
      {children}
    </>
  )
}
