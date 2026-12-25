"use client"

import { useState } from "react"
import { ZoomIn } from "lucide-react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { resolveMediaUrl } from "@/lib/api/client"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"

export interface ZoomedImage {
  src: string
  alt?: string
}

/** One image over the page. A tap switches between «fits the screen» and double size with scrolling. */
export function ImageZoomDialog({ image, onClose }: { image: ZoomedImage | null; onClose: () => void }) {
  const { locale } = useUiI18n()
  const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
  const [isLarge, setIsLarge] = useState(false)

  return (
    <Dialog
      open={image !== null}
      onOpenChange={(open) => {
        if (open) return
        setIsLarge(false)
        onClose()
      }}
    >
      <DialogContent data-no-translate aria-describedby={undefined} className="md:max-w-5xl">
        <DialogTitle className="pr-8 text-base">{t("Изображение к вопросу", "Сұраққа берілген сурет")}</DialogTitle>
        {image && (
          <div className="max-h-[80dvh] overflow-auto rounded-md bg-white">
            <button
              type="button"
              onClick={() => setIsLarge((value) => !value)}
              aria-label={isLarge ? t("Уменьшить", "Кішірейту") : t("Увеличить", "Үлкейту")}
              className={cn("block", isLarge ? "w-[200%] cursor-zoom-out" : "w-full cursor-zoom-in")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveMediaUrl(image.src)}
                alt={image.alt ?? ""}
                className={cn("w-full object-contain", !isLarge && "max-h-[78dvh]")}
              />
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function QuestionMedia({ src, alt }: { src?: string | null; alt?: string }) {
  const { locale } = useUiI18n()
  const [isOpen, setIsOpen] = useState(false)
  if (!src) return null
  const label = locale === "kk" ? "Суретті үлкейту" : "Увеличить изображение"
  return (
    <>
      <button
        type="button"
        data-no-translate
        onClick={() => setIsOpen(true)}
        aria-label={alt ? `${label}: ${alt}` : label}
        className="relative block w-full cursor-zoom-in overflow-hidden rounded-md border border-border bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={resolveMediaUrl(src)} alt="" className="max-h-72 w-full object-contain" />
        <span
          aria-hidden
          className="absolute right-2 bottom-2 flex size-7 items-center justify-center rounded-md border border-border bg-background/90 text-foreground"
        >
          <ZoomIn className="size-4" />
        </span>
      </button>
      <ImageZoomDialog image={isOpen ? { src, alt } : null} onClose={() => setIsOpen(false)} />
    </>
  )
}
