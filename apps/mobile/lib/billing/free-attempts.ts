import type { AccessByExamItem, FreeAttempts } from "../api/types"

type Locale = "ru" | "kk"

/** 1 — a day, 7 — a calendar week, null — the settings are not loaded. */
export type FreePeriodDays = 1 | 7 | null

export type AttemptsLeft =
  | { kind: "unlimited" }
  /** What can be started now: a plan may also limit attempts per day. */
  | { kind: "paid"; remaining: number }
  | { kind: "free"; free: FreeAttempts }
  | { kind: "none" }

/** Paid attempts are spent before the free one, so while there are any, they are what is left. */
export function attemptsLeft(
  access: Pick<AccessByExamItem, "total" | "daily" | "free"> | undefined,
): AttemptsLeft | null {
  if (!access) return null
  const { total, daily } = access
  if (total.isUnlimited || total.remaining) {
    const limits = [total, daily].flatMap((limit) => (limit.isUnlimited || limit.remaining == null ? [] : [limit.remaining]))
    return limits.length > 0 ? { kind: "paid", remaining: Math.min(...limits) } : { kind: "unlimited" }
  }
  return access.free ? { kind: "free", free: access.free } : { kind: "none" }
}

// Spelled out: the case endings cannot be had from Intl, and Hermes on Android may lack Kazakh.
const RU_WEEKDAYS = ["в воскресенье", "в понедельник", "во вторник", "в среду", "в четверг", "в пятницу", "в субботу"]
const KK_WEEKDAYS = ["жексенбіде", "дүйсенбіде", "сейсенбіде", "сәрсенбіде", "бейсенбіде", "жұмада", "сенбіде"]
const RU_MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
]
const KK_MONTHS = [
  "қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым",
  "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан",
]

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
const pad = (value: number) => String(value).padStart(2, "0")

/** «в понедельник, 28 декабря» by the clock of the device; null when the moment is unknown or past. */
export function formatNextFree(iso: string | null | undefined, locale: Locale, nowMs = Date.now()): string | null {
  const at = new Date(iso ?? NaN)
  if (!(at.getTime() > nowMs)) return null
  const isKk = locale === "kk"
  const days = Math.round((startOfDay(at) - startOfDay(new Date(nowMs))) / 86_400_000)
  const isMidnight = at.getHours() === 0 && at.getMinutes() === 0
  const clock = `${pad(at.getHours())}:${pad(at.getMinutes())}`

  if (days < 2) {
    const day = days === 0 ? (isKk ? "бүгін" : "сегодня") : isKk ? "ертең" : "завтра"
    if (isMidnight) return day
    return isKk ? `${day}, сағат ${clock}` : `${day} в ${clock}`
  }
  const date = isKk
    ? `${KK_WEEKDAYS[at.getDay()]}, ${at.getDate()} ${KK_MONTHS[at.getMonth()]}`
    : `${RU_WEEKDAYS[at.getDay()]}, ${at.getDate()} ${RU_MONTHS[at.getMonth()]}`
  if (isMidnight) return date
  return isKk ? `${date}, сағат ${clock}` : `${date}, в ${clock}`
}

export function freePeriodLabel(period: FreePeriodDays, locale: Locale): string {
  if (locale === "kk") return period === 7 ? "Осы аптада тегін" : period === 1 ? "Бүгін тегін" : "Тегін әрекеттер"
  return period === 7 ? "Бесплатно на этой неделе" : period === 1 ? "Бесплатно сегодня" : "Бесплатных попыток"
}

/** The title when the server refuses a start until a later date. */
export function limitTitle(left: AttemptsLeft | null, period: FreePeriodDays, locale: Locale): string {
  if (left?.kind !== "paid" && left?.kind !== "unlimited") return freeUsedTitle(period, locale)
  return locale === "kk" ? "Бүгінгі сынақтар лимиті таусылды" : "Лимит пробных на сегодня исчерпан"
}

export function freeUsedTitle(period: FreePeriodDays, locale: Locale): string {
  if (locale === "kk") {
    const when = period === 7 ? "Осы аптадағы тегін" : period === 1 ? "Бүгінгі тегін" : "Тегін"
    return `${when} ҰБТ пайдаланылды`
  }
  const when = period === 7 ? " на этой неделе" : period === 1 ? " на сегодня" : ""
  return `Бесплатный ЕНТ${when} уже использован`
}

export function nextFreeSentence(iso: string | null | undefined, locale: Locale, nowMs = Date.now()): string | null {
  const next = formatNextFree(iso, locale, nowMs)
  if (!next) return null
  return locale === "kk" ? `Келесісі — ${next}.` : `Следующий — ${next}.`
}

export function freeAttemptText(free: FreeAttempts, period: FreePeriodDays, locale: Locale, nowMs = Date.now()): string {
  if (free.remainingToday > 0) {
    const count = locale === "kk" ? `${free.remainingToday} / ${free.dailyLimit}` : `${free.remainingToday} из ${free.dailyLimit}`
    return `${freePeriodLabel(period, locale)}: ${count}.`
  }
  return [`${freeUsedTitle(period, locale)}.`, nextFreeSentence(free.nextResetAt, locale, nowMs)].filter(Boolean).join(" ")
}
