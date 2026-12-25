"use client"

import { useRef, useState, type ReactNode } from "react"
import { Search } from "lucide-react"

const normalize = (text: string) => text.toLocaleLowerCase("ru").replaceAll("ё", "е")

/**
 * Поиск по готовому списку на SEO-странице: строки остаются в HTML для поисковика и работают без
 * JS, а здесь только прячутся. Строка для поиска — в `data-filter`.
 */
export function RowFilter({
  label,
  emptyText,
  children,
}: {
  label: string
  emptyText: string
  children: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  const [isEmpty, setIsEmpty] = useState(false)

  const filter = (query: string) => {
    const words = normalize(query).split(/\s+/).filter(Boolean)
    let visible = 0
    for (const row of list.current?.querySelectorAll<HTMLElement>("[data-filter]") ?? []) {
      const text = normalize(row.dataset.filter ?? "")
      row.hidden = !words.every((word) => text.includes(word))
      if (!row.hidden) visible++
    }
    setIsEmpty(visible === 0)
  }

  return (
    <div>
      <label className="flex h-12 max-w-md items-center gap-3 rounded-lg border border-border bg-background px-4 focus-within:ring-[3px] focus-within:ring-ring/50">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          onChange={(event) => filter(event.target.value)}
          className="w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div ref={list}>{children}</div>
      <p role="status" className="mt-4 text-muted-foreground">
        {isEmpty && emptyText}
      </p>
    </div>
  )
}
