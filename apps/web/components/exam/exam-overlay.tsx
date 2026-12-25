"use client"

import type { LucideIcon } from "lucide-react"
import { useEffect, useId, useRef, type ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"

/** Covers the questions completely: on pause and when the time is up. */
export function ExamOverlay({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon
  title: string
  text: string
  children?: ReactNode
}) {
  const titleId = useId()
  const textId = useId()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => panel.current?.focus(), [])

  return (
    <div
      ref={panel}
      data-no-translate
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={textId}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center bg-background p-6 outline-none"
    >
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col items-center gap-5 py-10 text-center">
          <div className="flex size-14 items-center justify-center rounded-full bg-secondary">
            <Icon aria-hidden className="size-7 text-foreground" />
          </div>
          <div>
            <h2 id={titleId} className="text-xl font-semibold tracking-tight">
              {title}
            </h2>
            <p id={textId} role="status" className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {text}
            </p>
          </div>
          {children}
        </CardContent>
      </Card>
    </div>
  )
}
