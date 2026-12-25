"use client"

import useSWR from "swr"
import { useEffect, useState } from "react"
import { Check } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { PaymentBrandStrip } from "@/components/legal/payment-brand-strip"
import { getBillingPitch, normalizeBillingReason, type BillingReason } from "@/components/billing/billing-pitch"
import { FreeResetIn } from "@/components/billing/free-reset"
import { PendingKaspiOrders, isFreshPendingKaspiOrder, isPendingKaspiOrder, type KaspiOrder } from "@/components/billing/pending-orders"
import { PlanRow, normalizePlan } from "@/components/billing/plan-checkout"
import { useAuth } from "@/lib/api/auth-context"
import { api } from "@/lib/api/client"
import { recordFunnelEvent } from "@/lib/api/analytics"
import { localize } from "@/lib/api/i18n"
import { usePublicMonetization } from "@/lib/api/monetization"
import { getFormatLocale } from "@/lib/i18n/locale"
import { useUiI18n } from "@/lib/i18n/ui"
import type { BillingPlan, CurrentTariff, TrialStatusItem } from "@/lib/api/types"

/** Строки «Доступ 7 дней» / «7 күн қолжетімділік» различают тарифы только сроком — в общий список не идут. */
const DURATION_FEATURE = /^(Доступ\s+\d|\d+\s+\S+\s+қолжетімділік)/i

const fallbackFeatures = [
    "Безлимитные пробники",
    "Разбор каждого вопроса",
    "Аналитика по предметам",
    "Лидерборд ЕНТ",
]

function isPollVisible() {
    return typeof document === "undefined" || document.visibilityState === "visible"
}

export default function BillingPage() {
    const { user } = useAuth()
    const { locale } = useUiI18n()
    const [billingContext, setBillingContext] = useState<{
        reason: BillingReason
        sourceSessionId?: string
        planCode?: string
        ready: boolean
    }>({ reason: "default", ready: false })
    const reason = billingContext.reason
    const sourceSessionId = billingContext.sourceSessionId
    const { data, isLoading } = useSWR<BillingPlan[] | { items: BillingPlan[] }>("/billing/plans")
    const { data: orders } = useSWR<KaspiOrder[]>(
        '/billing/kaspi/orders/active',
        (url) => api(url),
        {
            refreshInterval: (current) =>
                isPollVisible() && (current?.some((order) => isPendingKaspiOrder(order)) ?? false)
                    ? 10000
                    : 0,
        },
    )

    const rawPlans: BillingPlan[] = Array.isArray(data) ? data : data?.items ?? []
    const plans = rawPlans.map((p) => normalizePlan(p, locale))
    const sorted = [...plans].sort((a, b) => (a.price ?? 0) - (b.price ?? 0))
    const currentTariff = user?.currentTariff ?? null
    const entTrial = user?.trialStatus?.ent
    const hasPaidSubscription = Boolean(user?.hasActiveSubscription)
    const pitch = getBillingPitch(reason)

    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        setBillingContext({
            reason: normalizeBillingReason(params.get("reason")),
            sourceSessionId: params.get("sessionId") || undefined,
            planCode: params.get("plan") || undefined,
            ready: true,
        })
    }, [])

    useEffect(() => {
        if (!billingContext.ready) return
        void recordFunnelEvent("billing_opened", {
            reason,
            sessionId: sourceSessionId,
            trialRemaining: entTrial?.remaining,
            freeRemaining: entTrial?.freeRemaining,
            hasPaidSubscription,
            planCode: billingContext.planCode,
        })
    }, [billingContext.ready, billingContext.planCode, entTrial?.freeRemaining, entTrial?.remaining, hasPaidSubscription, reason, sourceSessionId])

    // Выделяем запрошенный тариф, иначе рекомендованный по причине, иначе с бейджем или средний.
    // Тариф, выбранный на лендинге (?plan=), — сразу открываем его оплату.
    const requestedPlan = billingContext.planCode
        ? sorted.find((p) => p.code === billingContext.planCode || p.id === billingContext.planCode)
        : undefined
    const highlightedIdx = (() => {
        if (requestedPlan) return sorted.indexOf(requestedPlan)
        const byReason = sorted.findIndex((p) => p.code === pitch.recommendedPlan || p.id === pitch.recommendedPlan)
        if (byReason >= 0) return byReason
        const byBadge = sorted.findIndex((p) => p.badge)
        if (byBadge >= 0) return byBadge
        if (sorted.length >= 3) return Math.floor(sorted.length / 2)
        return -1
    })()

    const union = [...new Set(sorted.flatMap((plan) => plan.features))].filter((f) => !DURATION_FEATURE.test(f))
    const features = union.length > 0 ? union : fallbackFeatures

    return (
        <div className="flex flex-col gap-6">
            <div className="flex max-w-3xl flex-col gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-4xl">{pitch.title}</h1>
                <p className="text-muted-foreground">{pitch.text}</p>
            </div>

            <PendingKaspiOrders orders={orders} />

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:gap-12">
                <div>
                    {isLoading ? (
                        <div className="flex flex-col gap-3">
                            {Array.from({ length: 3 }).map((_, i) => (
                                <Skeleton key={i} className="h-20 rounded-xl" />
                            ))}
                        </div>
                    ) : sorted.length === 0 ? (
                        <Card>
                            <CardContent className="py-10 text-center text-muted-foreground">
                                Тарифы временно недоступны
                            </CardContent>
                        </Card>
                    ) : (
                        <ul className="flex flex-col gap-3">
                            {sorted.map((plan, idx) => (
                                <li key={plan.id}>
                                    <PlanRow
                                        plan={plan}
                                        highlighted={idx === highlightedIdx}
                                        current={currentTariff?.isActive === true && currentTariff.code === plan.code}
                                        user={user}
                                        pendingOrder={orders?.find((o) => o.planCode === plan.id && isFreshPendingKaspiOrder(o))}
                                        sourceReason={reason}
                                        sourceSessionId={sourceSessionId}
                                        autoOpen={requestedPlan?.id === plan.id}
                                    />
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="flex flex-col gap-6 lg:order-first">
                    <div>
                        <h2 className="font-semibold">Любой тариф открывает</h2>
                        <ul className="mt-3 flex flex-col gap-2.5">
                            {features.map((feature) => (
                                <li key={feature} className="flex items-start gap-3">
                                    <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
                                    {feature}
                                </li>
                            ))}
                        </ul>
                    </div>

                    {hasPaidSubscription ? (
                        <PaidStatus tariff={currentTariff} />
                    ) : (
                        <FreeStatus trial={entTrial} />
                    )}

                    <div className="flex flex-col gap-3">
                        <PaymentBrandStrip compact />
                        <p className="text-sm text-muted-foreground">Без автопродления; оплатить может родитель.</p>
                    </div>
                </div>
            </div>
        </div>
    )
}

function PaidStatus({ tariff }: { tariff: CurrentTariff | null }) {
    const { locale } = useUiI18n()
    const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
    const title = localize(tariff?.name, locale, "Premium")
    const until = tariff?.expiresAt ? formatDate(tariff.expiresAt) : null

    return (
        <p className="text-sm font-medium" data-no-translate>
            {t("Твой тариф", "Тарифің")}: {title}
            {until && <span className="text-muted-foreground"> · {t(`до ${until}`, `мерзімі: ${until}`)}</span>}
        </p>
    )
}

function FreeStatus({ trial }: { trial?: TrialStatusItem }) {
    const { locale } = useUiI18n()
    const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
    const { data: config } = usePublicMonetization()
    const weekly = config?.freeTier.periodDays === 7
    if (!trial) return null

    const resetAt = nextFreeResetAt(trial)
    const count = formatFreeToday(trial)

    if (count === "Нужен Premium") {
        return <p className="text-sm text-muted-foreground">Нужен Premium</p>
    }

    return (
        <p className="text-sm text-muted-foreground" data-no-translate>
            {resetAt ? (
                <>
                    {weekly
                        ? t("Бесплатный ЕНТ на этой неделе использован. Следующий —", "Осы аптадағы тегін ҰБТ пайдаланылды. Келесісі —")
                        : t("Бесплатный ЕНТ на сегодня использован. Следующий —", "Бүгінгі тегін ҰБТ пайдаланылды. Келесісі —")}{" "}
                    <span className="font-medium text-foreground tabular-nums">
                        <FreeResetIn at={resetAt} locale={locale} />
                    </span>
                </>
            ) : (
                <>
                    {weekly ? t("Бесплатных ЕНТ на этой неделе:", "Осы аптадағы тегін ҰБТ:") : t("Бесплатных ЕНТ сегодня:", "Бүгінгі тегін ҰБТ:")}{" "}
                    <span className="font-medium text-foreground tabular-nums">{count}</span>
                </>
            )}
        </p>
    )
}

function formatDate(value: string) {
    return new Date(value).toLocaleDateString(getFormatLocale(), {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
    })
}

function formatFreeToday(trial: TrialStatusItem | undefined): string {
    if (!trial) return "—"
    const remaining = trial.freeRemaining ?? trial.remaining ?? 0
    const limit = trial.freeDailyLimit ?? trial.freeLimit ?? trial.limit ?? 0
    if (limit <= 0) return "Нужен Premium"
    return `${remaining}/${limit}`
}

/** Когда откроется следующая бесплатная попытка — только если на сегодня они кончились. */
function nextFreeResetAt(trial: TrialStatusItem | undefined): string | null {
    if (!trial?.nextFreeAt) return null
    const limit = trial.freeDailyLimit ?? trial.freeLimit ?? trial.limit ?? 0
    const remaining = trial.freeRemaining ?? trial.remaining ?? 0
    return limit > 0 && remaining <= 0 ? trial.nextFreeAt : null
}
