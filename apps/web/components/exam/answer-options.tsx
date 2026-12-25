"use client"

import { useId, useRef, type KeyboardEvent } from "react"
import { Check, ZoomIn } from "lucide-react"
import { RichText, getEmbeddedImageUrls } from "@/components/exam/rich-text"
import type { ZoomedImage } from "@/components/exam/question-media"
import { resolveMediaUrl } from "@/lib/api/client"
import type { FlatSessionQuestion } from "@/lib/api/test-session"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

const letterOf = (index: number) => String.fromCharCode(65 + index)

export function AnswerOptions({
  question,
  selectedIds,
  limitReached,
  onSelect,
  onZoom,
}: {
  question: FlatSessionQuestion
  selectedIds: readonly string[]
  /** The student has just tried to pick more options than allowed. */
  limitReached: boolean
  onSelect: (optionId: string) => void
  onZoom: (image: ZoomedImage) => void
}) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const hintId = useId()
  const group = useRef<HTMLDivElement>(null)
  const { answerOptions: options, multiSelect, maxSelections } = question
  // A radio group is one Tab stop; the arrows below reach the other options.
  const tabStop = multiSelect ? null : (options.find((option) => selectedIds.includes(option.id)) ?? options[0])?.id

  const moveFocus = (event: KeyboardEvent) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
    const items = [...(group.current?.querySelectorAll<HTMLElement>("[data-option]") ?? [])]
    const index = items.findIndex((item) => item === document.activeElement)
    if (index < 0) return
    event.preventDefault()
    items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus()
  }

  return (
    <div data-no-translate className="flex flex-col gap-2">
      {multiSelect && (
        <p id={hintId} className="text-sm font-medium text-info">
          {maxSelections
            ? t(`Можно выбрать несколько — до ${maxSelections}`, `Бірнешеуін таңдауға болады — ең көбі ${maxSelections}`)
            : t("Можно выбрать несколько", "Бірнешеуін таңдауға болады")}
        </p>
      )}
      <div
        ref={group}
        role={multiSelect ? "group" : "radiogroup"}
        aria-label={t("Варианты ответа", "Жауап нұсқалары")}
        aria-describedby={multiSelect ? hintId : undefined}
        onKeyDown={moveFocus}
        className="flex flex-col gap-2"
      >
        {options.map((option, index) => {
          const checked = selectedIds.includes(option.id)
          const content = option.content ?? option.text
          const [zoomSrc] = [
            ...(option.imageUrl ? [option.imageUrl] : []),
            ...getEmbeddedImageUrls(content, locale, question.imageUrls),
          ]
          return (
            <div key={option.id} className="relative">
              <button
                type="button"
                data-option
                role={multiSelect ? "checkbox" : "radio"}
                aria-checked={checked}
                tabIndex={tabStop && tabStop !== option.id ? -1 : 0}
                onClick={() => onSelect(option.id)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-md border px-4 py-3 text-left outline-none transition-[color,background-color,border-color,transform] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.99]",
                  zoomSrc && "pr-14",
                  checked
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card hover:border-foreground/40 hover:bg-secondary/40",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center border text-xs font-semibold",
                    multiSelect ? "rounded-sm" : "rounded-full",
                    checked
                      ? "border-background bg-background text-foreground"
                      : "border-border bg-secondary text-muted-foreground",
                  )}
                >
                  {letterOf(index)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-2">
                  <RichText
                    value={content}
                    locale={locale}
                    imageUrls={question.imageUrls}
                    className="text-sm leading-relaxed"
                  />
                  {option.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={resolveMediaUrl(option.imageUrl)}
                      alt={t(`Вариант ${letterOf(index)}`, `${letterOf(index)} нұсқасы`)}
                      className="max-h-72 w-full rounded-md border border-border bg-card object-contain"
                    />
                  )}
                </span>
                {checked && <Check aria-hidden className="mt-1 size-4 shrink-0" />}
              </button>
              {zoomSrc && (
                <button
                  type="button"
                  onClick={() => onZoom({ src: zoomSrc })}
                  aria-label={t(
                    `Увеличить изображение варианта ${letterOf(index)}`,
                    `${letterOf(index)} нұсқасының суретін үлкейту`,
                  )}
                  className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-md border border-border bg-background text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <ZoomIn aria-hidden className="size-4" />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <p role="status" className="text-sm font-medium text-warning">
        {limitReached &&
          t(
            `Больше ${maxSelections} выбрать нельзя. Сними отметку с одного варианта, чтобы выбрать другой.`,
            `${maxSelections} нұсқадан артық таңдауға болмайды. Басқасын таңдау үшін бір белгіні алып таста.`,
          )}
      </p>
    </div>
  )
}
