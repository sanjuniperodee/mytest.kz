import { CircleAlert, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import type { SessionListItem } from "@/lib/api/types"

/** Compact labelled value used inside cards (optionally with a leading icon). */
export function MiniMetric({
  label,
  value,
  icon: Icon,
}: {
  label: string
  value: string | number
  icon?: React.ElementType
}) {
  return (
    <div className="rounded-md border border-border bg-secondary/30 px-3 py-2">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {Icon && <Icon className="size-3.5" />}
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-1 truncate text-sm font-semibold tabular-nums">{value}</p>
    </div>
  )
}

/** Labelled horizontal progress bar with an accessible meter role. */
export function ProgressLine({
  label,
  value,
  suffix = "",
}: {
  label: string
  value: number
  suffix?: string
}) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {value}
          {suffix}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-secondary"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div className="bar-w h-full bg-foreground" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** Centered empty/zero state used inside dashboard cards. */
export function DashboardEmpty({
  icon: Icon,
  title,
  text,
}: {
  icon: React.ElementType
  title: string
  text: string
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-6 text-center">
      <div
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-full bg-secondary"
      >
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="max-w-sm text-xs text-muted-foreground">{text}</p>
      </div>
    </div>
  )
}

/** Failed request inside a dashboard card: an error must not look like an empty list. */
export function DashboardError({ title, retrying, onRetry }: { title: string; retrying?: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <CircleAlert className="size-6 text-destructive" aria-hidden="true" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">Проверь интернет и попробуй ещё раз.</p>
      </div>
      <Button variant="outline" onClick={onRetry} disabled={retrying}>
        <RefreshCw className={cn("size-4", retrying && "animate-spin")} aria-hidden="true" />
        Повторить
      </Button>
    </div>
  )
}

const SESSION_STATUS: Record<
  SessionListItem["status"],
  { label: string; cls: string }
> = {
  in_progress: {
    label: "В процессе",
    cls: "bg-warning/10 text-warning border-warning/25",
  },
  completed: {
    label: "Завершён",
    cls: "bg-success/10 text-success border-success/25",
  },
  timed_out: {
    label: "Время вышло",
    cls: "bg-destructive/10 text-destructive border-destructive/25",
  },
  abandoned: {
    label: "Отменён",
    cls: "bg-muted text-muted-foreground border-border",
  },
}

/** Colour-coded badge for a test session's lifecycle status. */
export function SessionStatusBadge({ status }: { status: SessionListItem["status"] }) {
  const v = SESSION_STATUS[status] ?? SESSION_STATUS.abandoned
  return (
    <Badge variant="outline" className={v.cls}>
      {v.label}
    </Badge>
  )
}
