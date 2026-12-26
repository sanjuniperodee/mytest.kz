import type { BillingPlanDto, ParentReportDto, ParentReportLang, PublicMonetizationConfig } from "@bilimland/shared"

/**
 * Отчёт для родителей — только для серверных компонентов. Токен из ссылки уходит в API
 * как есть (подпись проверяет API); кэша нет — отчёт приватный и всегда свежий.
 */

import { apiInternalOrigin } from "@/lib/api-origin"

const TOKEN_RE = /^[A-Za-z0-9_-]{50}$/

export type ParentReportResult =
  | { status: "ok"; report: ParentReportDto }
  | { status: "not_found" }
  | { status: "unavailable" }

export async function fetchParentReport(
  token: string,
  lang: ParentReportLang,
  clientIp: string | null,
): Promise<ParentReportResult> {
  if (!TOKEN_RE.test(token)) return { status: "not_found" }
  const headers: Record<string, string> = { Accept: "application/json", "Accept-Language": lang }
  // Лимит запросов в API считается по IP родителя, а не по IP сервера Next.
  if (clientIp) headers["X-Forwarded-For"] = clientIp
  try {
    const res = await fetch(
      `${apiInternalOrigin()}/api/v1/public/parent-report/${encodeURIComponent(token)}?lang=${lang}`,
      { cache: "no-store", headers, signal: AbortSignal.timeout(6000) },
    )
    if (res.status === 404 || res.status === 400) return { status: "not_found" }
    if (!res.ok) return { status: "unavailable" }
    return { status: "ok", report: (await res.json()) as ParentReportDto }
  } catch {
    return { status: "unavailable" }
  }
}

/** Тарифы и бесплатный доступ. Поля необязательны: API перезапускается отдельно от веба. */
export type ParentOffer = Partial<Pick<PublicMonetizationConfig, "freeTier" | "dailyPractice" | "premiumFeatures">> & {
  plans: BillingPlanDto[]
}

/** Условия на языке отчёта; без тарифов и лимитов, если API недоступен. */
export async function fetchOfferForParents(lang: ParentReportLang): Promise<ParentOffer> {
  try {
    const res = await fetch(`${apiInternalOrigin()}/api/v1/public/monetization?lang=${lang}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return { plans: [] }
    const data = (await res.json()) as Partial<ParentOffer>
    return { ...data, plans: Array.isArray(data.plans) ? data.plans.filter((p) => p && p.priceKzt > 0) : [] }
  } catch {
    return { plans: [] }
  }
}

/** Только тарифы — для страницы оплаты по ссылке. */
export async function fetchPlansForParents(lang: ParentReportLang): Promise<BillingPlanDto[]> {
  return (await fetchOfferForParents(lang)).plans
}
