"use client"

import { ScoreCheck } from "@/components/seo/grant/score-check"
import { GRANT_ROUTES } from "@/lib/seo/grant-routes"
import { useUiI18n } from "@/lib/i18n/ui"

export interface GrantCheckProgram {
  slug: string
  code: string
  name: { ru: string; kk: string }
  min: number
  grants: number
}

/** Главная одна на два языка, поэтому язык виджета берём из интерфейса, а не из адреса страницы. */
export function GrantCheck({ programs, latestYear }: { programs: GrantCheckProgram[]; latestYear: number }) {
  const { locale } = useUiI18n()
  const lang = locale === "kk" ? "kk" : "ru"
  return (
    <ScoreCheck
      items={programs.map((program) => ({
        key: program.code,
        label: program.name[lang],
        href: GRANT_ROUTES[lang].program(program.slug),
        min: program.min,
        grants: program.grants,
      }))}
      kind="program"
      lang={lang}
      source="landing"
      latestYear={latestYear}
    />
  )
}
