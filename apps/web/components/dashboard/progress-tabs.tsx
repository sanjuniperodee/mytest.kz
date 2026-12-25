"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

/** «Прогресс» — один раздел меню: графики, попытки и рейтинг. */
export function ProgressTabs() {
  const pathname = usePathname()
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const tabs = [
    { href: "/dashboard/stats", label: t("Графики", "Графиктер") },
    { href: "/dashboard/history", label: t("Мои тесты", "Тесттерім") },
    { href: "/dashboard/leaderboard", label: t("Рейтинг", "Рейтинг") },
  ]
  return (
    <nav data-no-translate aria-label={t("Прогресс", "Прогресс")} className="mb-6 flex gap-6 overflow-x-auto border-b border-border">
      {tabs.map((tab) => {
        const active = pathname.startsWith(tab.href)
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex min-h-11 items-center border-b-2 text-sm font-medium whitespace-nowrap",
              active ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
