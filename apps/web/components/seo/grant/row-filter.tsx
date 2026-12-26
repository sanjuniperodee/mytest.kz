"use client"

import { useId, useRef, useState, type ReactNode } from "react"
import { Search } from "lucide-react"
import { matchesRow, type SubjectPairOption } from "@/lib/seo/subject-pairs"

/**
 * Поиск по готовому списку на SEO-странице: строки остаются в HTML для поисковика и работают без
 * JS, а здесь только прячутся. Строка для поиска — в `data-filter`, пары предметов — в
 * `data-pairs` через `|`.
 */
export function RowFilter({
  label,
  emptyText,
  foundLabel,
  subjects,
  children,
}: {
  label: string
  emptyText: string
  foundLabel: string
  subjects?: { label: string; anyLabel: string; options: SubjectPairOption[] }
  children: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const select = useRef<HTMLSelectElement>(null)
  const selectId = useId()
  /** Сколько строк найдено; `null` — фильтр не задан. */
  const [found, setFound] = useState<number | null>(null)

  const filter = () => {
    const query = search.current?.value ?? ""
    const pair = select.current?.value ?? ""
    let visible = 0
    for (const row of list.current?.querySelectorAll<HTMLElement>("[data-filter]") ?? []) {
      const { filter: text = "", pairs = "" } = row.dataset
      row.hidden = !matchesRow({ text, pairs: pairs.split("|") }, query, pair)
      if (!row.hidden) visible++
    }
    setFound(query.trim() || pair ? visible : null)
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex h-12 w-full max-w-md items-center gap-3 rounded-lg border border-border bg-background px-4 focus-within:ring-[3px] focus-within:ring-ring/50">
          <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={search}
            type="search"
            aria-label={label}
            placeholder={label}
            onChange={filter}
            className="w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
        </label>
        {subjects && subjects.options.length > 0 && (
          <div className="flex w-full max-w-md flex-col gap-1">
            <label htmlFor={selectId} className="text-sm font-medium">
              {subjects.label}
            </label>
            <select
              ref={select}
              id={selectId}
              onChange={filter}
              className="h-12 w-full rounded-lg border border-border bg-background px-3 text-base text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <option value="">{subjects.anyLabel}</option>
              {subjects.options.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div ref={list}>{children}</div>
      <p role="status" className="mt-4 text-muted-foreground">
        {found === 0 ? emptyText : found !== null && `${foundLabel}: ${found}`}
      </p>
    </div>
  )
}
