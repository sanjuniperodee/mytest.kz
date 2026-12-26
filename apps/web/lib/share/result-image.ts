import { ENT_TOTAL_MAX } from "@bilimland/shared"

export const WIDTH = 1080
export const HEIGHT = 1350
const MARGIN = 80
const CONTENT = WIDTH - MARGIN * 2
const THRESHOLD = 50

/**
 * The light theme of app/globals.css. Not read from the page: the picture stays cream when the student
 * uses the dark theme. result-image.test.mjs keeps the two in step.
 */
export const PALETTE = {
  background: "oklch(0.965 0.012 82)",
  foreground: "oklch(0.18 0.012 60)",
  "muted-foreground": "oklch(0.45 0.015 65)",
  secondary: "oklch(0.93 0.012 82)",
  border: "oklch(0.88 0.014 80)",
  accent: "oklch(0.65 0.18 35)",
  "accent-strong": "oklch(0.52 0.175 35)",
}

export interface ResultImage {
  lang: "ru" | "kk"
  score: number
  maxScore: number
  /** The score is an estimate from the express test. */
  estimated: boolean
  goal: { score: number; label: string | null } | null
  subjects: { title: string; points: number; maxPoints: number }[]
}

export function imageCopy({ lang, score, maxScore, estimated, goal }: ResultImage) {
  const t = (ru: string, kk: string) => (lang === "kk" ? kk : ru)
  // Только балл из 140 — это балл ЕНТ: у части теста свой максимум.
  const onScale = maxScore === ENT_TOTAL_MAX
  return {
    onScale,
    title: estimated
      ? t("Мой балл ЕНТ — примерно", "Менің ҰБТ балым — шамамен")
      : onScale
        ? t("Мой пробный ЕНТ", "Менің ҰБТ сынағым")
        : t("Мой результат", "Менің нәтижем"),
    // Узкий пробел: на кегле 280 обычный выглядит дырой.
    score: estimated ? `≈\u2009${score}` : String(score),
    suffix: t(`из ${maxScore}`, `/ ${maxScore}`),
    goal: goal ? `${goal.label ?? t("цель", "мақсат")} ${goal.score}` : null,
    threshold: `${t("порог", "шек")} ${THRESHOLD}`,
    footer: t("Пробный ЕНТ — бесплатно", "ҰБТ сынағы — тегін"),
  }
}

/** Horizontal position of a score on the 0–140 scale. */
export function scaleX(points: number) {
  return MARGIN + (Math.min(ENT_TOTAL_MAX, Math.max(0, points)) / ENT_TOTAL_MAX) * CONTENT
}

/** The goal label grows from its mark towards the longer side of the scale, so it stays on the picture. */
export function goalPlacement(goal: number) {
  const x = scaleX(goal)
  return goal > ENT_TOTAL_MAX / 2
    ? { x, align: "right" as const, maxWidth: x - MARGIN }
    : { x, align: "left" as const, maxWidth: WIDTH - MARGIN - x }
}

/** Vertical centres of the subject rows; without the scale they start higher. */
export function subjectRows(count: number, onScale: boolean) {
  const top = onScale ? 710 : 560
  const height = Math.min(104, (1200 - top) / Math.max(1, count))
  return Array.from({ length: count }, (_, i) => ({ y: top + height * (i + 0.5), height }))
}

type Measure = (text: string, size: number) => number

/** The largest size at which the text wraps into `maxLines`; at `minSize` the rest is cut with «…». */
export function fitText(
  text: string,
  { maxWidth, maxSize, minSize, maxLines }: { maxWidth: number; maxSize: number; minSize: number; maxLines: number },
  measure: Measure,
) {
  const words = text.split(/\s+/).filter(Boolean)
  const wrap = (size: number) =>
    words.reduce<string[]>((lines, word) => {
      const last = lines.at(-1)
      if (last !== undefined && measure(`${last} ${word}`, size) <= maxWidth) lines[lines.length - 1] = `${last} ${word}`
      else lines.push(word)
      return lines
    }, [])

  for (let size = maxSize; size >= minSize; size -= 2) {
    const lines = wrap(size)
    if (lines.length <= maxLines && lines.every((line) => measure(line, size) <= maxWidth)) return { size, lines }
  }

  const all = wrap(minSize)
  const lines = all.slice(0, maxLines).map((line, i) => {
    const cut = i === maxLines - 1 && all.length > maxLines
    if (!cut && measure(line, minSize) <= maxWidth) return line
    let head = line
    while (head && measure(`${head}…`, minSize) > maxWidth) head = head.slice(0, -1)
    return `${head.trimEnd()}…`
  })
  return { size: minSize, lines }
}

function draw(ctx: CanvasRenderingContext2D, image: ResultImage, family: string) {
  const copy = imageCopy(image)
  const font = (weight: number, size: number) => `${weight} ${size}px ${family}`
  const measure = (weight: number): Measure => (text, size) => {
    ctx.font = font(weight, size)
    return ctx.measureText(text).width
  }
  const text = (
    value: string,
    x: number,
    y: number,
    { size, weight = 500, color = PALETTE.foreground, align = "left" }: { size: number; weight?: number; color?: string; align?: CanvasTextAlign },
  ) => {
    ctx.font = font(weight, size)
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(value, x, y)
  }
  const box = (x: number, y: number, width: number, height: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, y, width, height, Math.min(width, height) / 2)
    ctx.fill()
  }
  const muted = PALETTE["muted-foreground"]

  ctx.fillStyle = PALETTE.background
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  box(MARGIN, 80, 96, 12, PALETTE.accent)
  text(copy.title, MARGIN, 170, { size: 48, weight: 600 })

  text(copy.score, MARGIN, 450, { size: 280, weight: 700 })
  const scoreWidth = measure(700)(copy.score, 280)
  text(copy.suffix, MARGIN + scoreWidth + 28, 450, { size: 64, color: muted })

  if (copy.onScale) {
    const barY = 566
    const barHeight = 36
    const mark = (points: number, color: string) => box(scaleX(points) - 3, barY - 12, 6, barHeight + 24, color)

    box(MARGIN, barY, CONTENT, barHeight, PALETTE.secondary)
    if (image.goal && image.goal.score > image.score) {
      ctx.globalAlpha = 0.3
      ctx.fillStyle = PALETTE.accent
      ctx.fillRect(scaleX(image.score), barY, scaleX(image.goal.score) - scaleX(image.score), barHeight)
      ctx.globalAlpha = 1
    }
    if (image.score > 0) box(MARGIN, barY, scaleX(image.score) - MARGIN, barHeight, PALETTE.foreground)
    mark(THRESHOLD, muted)
    if (image.goal && copy.goal) {
      mark(image.goal.score, PALETTE.accent)
      const { x, align, maxWidth } = goalPlacement(image.goal.score)
      const { size, lines } = fitText(copy.goal, { maxWidth, maxSize: 34, minSize: 24, maxLines: 1 }, measure(600))
      text(lines[0], x, barY - 26, { size, weight: 600, color: PALETTE["accent-strong"], align })
    }
    text("0", MARGIN, 656, { size: 30, color: muted })
    text(copy.threshold, scaleX(THRESHOLD), 656, { size: 30, color: muted, align: "center" })
    text(String(ENT_TOTAL_MAX), WIDTH - MARGIN, 656, { size: 30, color: muted, align: "right" })
  }

  subjectRows(image.subjects.length, copy.onScale).forEach(({ y, height }, i) => {
    const subject = image.subjects[i]
    ctx.fillStyle = PALETTE.border
    ctx.fillRect(MARGIN, y - height / 2, CONTENT, 2)
    const { size, lines } = fitText(subject.title, { maxWidth: CONTENT - 220, maxSize: 36, minSize: 28, maxLines: 2 }, measure(500))
    ctx.textBaseline = "middle"
    lines.forEach((line, n) => text(line, MARGIN, y + (n - (lines.length - 1) / 2) * size * 1.2, { size }))
    text(`/${subject.maxPoints}`, WIDTH - MARGIN, y, { size: 32, color: muted, align: "right" })
    const maxWidth = measure(500)(`/${subject.maxPoints}`, 32)
    text(String(subject.points), WIDTH - MARGIN - maxWidth - 4, y, { size: 48, weight: 700, align: "right" })
    ctx.textBaseline = "alphabetic"
  })

  ctx.fillStyle = PALETTE.foreground
  ctx.fillRect(MARGIN, 1214, CONTENT, 3)
  text("my-test.kz", MARGIN, 1290, { size: 56, weight: 700 })
  text(copy.footer, WIDTH - MARGIN, 1290, { size: 32, color: muted, align: "right" })
}

/** Browser only. */
export async function renderResultImage(image: ResultImage): Promise<File> {
  // next/font gives the family a generated name, known only through its CSS variable.
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-onest").trim() || "sans-serif"
  // The Kazakh letters are a separate font file, fetched only when asked for by these very characters.
  const characters = [...Object.values(imageCopy(image)).filter((v) => typeof v === "string"), ...image.subjects.map((s) => s.title), "my-test.kz 0123456789/…"].join(" ")
  await Promise.all([500, 600, 700].map((weight) => document.fonts.load(`${weight} 48px ${family}`, characters)))

  const canvas = document.createElement("canvas")
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D is not available")
  draw(ctx, image, family)

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
  if (!blob) throw new Error("The canvas could not be encoded as PNG")
  return new File([blob], "my-test-result.png", { type: "image/png" })
}
