"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useId, useEffect, useRef, useState, type ReactNode } from "react"
import { useSWRConfig } from "swr"
import { ArrowRight, Check, ExternalLink, Loader2, QrCode, Smartphone } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ParentPayShare } from "@/components/billing/parent-pay-share"
import type { BillingReason } from "@/components/billing/billing-pitch"
import { getString, isFreshPendingKaspiOrder, resolveOrderInvoiceId, type KaspiOrder } from "@/components/billing/pending-orders"
import { api } from "@/lib/api/client"
import { recordFunnelEvent } from "@/lib/api/analytics"
import { localize, type Locale } from "@/lib/api/i18n"
import { getFormatLocale } from "@/lib/i18n/locale"
import { useUiI18n } from "@/lib/i18n/ui"
import { cn } from "@/lib/utils"
import type { BillingPlan, CheckoutResponse, User } from "@/lib/api/types"

export interface NormalizedPlan {
    id: string
    code: string
    name: string
    description: string
    price: number | null
    oldPrice: number | null
    currency: string
    durationDays: number | null
    badge: string | null
    features: string[]
    raw: BillingPlan
}

interface KaspiCheckoutResponse {
    invoiceId?: string | number | null
    providerOrderId?: string | number | null
    orderId?: string | number | null
    receiptUrl?: string | null
    checkoutUrl?: string | null
    data?: KaspiCheckoutResponse
    Data?: {
        Id?: string | number | null
        ReceiptUrl?: string | null
    }
}

type PaymentMethod = "kaspi" | "freedom"
type KaspiMethod = "invoice" | "qr"

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function isAllowedFreedomCheckoutUrl(value: string): boolean {
    try {
        const url = new URL(value)
        if (url.protocol !== "https:") return false
        const host = url.hostname.toLowerCase()
        return host === "freedompay.kz" || host === "freedompay.money" || host.endsWith(".freedompay.kz")
    } catch {
        return false
    }
}

function normalizeKaspiCheckoutResponse(value: unknown): {
    invoiceId: string | null
    receiptUrl: string | null
} {
    if (!isRecord(value)) return { invoiceId: null, receiptUrl: null }

    const nested = isRecord(value.data) ? value.data : isRecord(value.Data) ? value.Data : null
    const invoiceId =
        getString(value.invoiceId) ||
        getString(value.providerOrderId) ||
        getString(value.orderId) ||
        getString(nested?.invoiceId) ||
        getString(nested?.providerOrderId) ||
        getString(nested?.orderId) ||
        getString(nested?.Id)
    const receiptUrl =
        getString(value.receiptUrl) ||
        getString(value.checkoutUrl) ||
        getString(nested?.receiptUrl) ||
        getString(nested?.checkoutUrl) ||
        getString(nested?.ReceiptUrl)

    return { invoiceId, receiptUrl }
}

function pickNumber(...values: unknown[]): number | null {
    for (const v of values) {
        if (typeof v === "number" && Number.isFinite(v)) return v
        if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) {
            return Number(v)
        }
    }
    return null
}

export function normalizePlan(plan: BillingPlan, locale: Locale): NormalizedPlan {
    // Backend uses priceKzt; legacy types support priceCents/price
    const priceFromCents =
        typeof plan.priceCents === "number" ? plan.priceCents / 100 : null
    const price = pickNumber(plan.priceKzt, priceFromCents, plan.price)
    const oldPrice = pickNumber(plan.originalPriceKzt, plan.oldPrice)

    return {
        id: plan.id,
        code: plan.code || plan.id,
        name: localize(plan.name, locale, "Тариф"),
        description: localize(plan.description, locale),
        price,
        oldPrice,
        currency: plan.currency || "₸",
        durationDays: typeof plan.durationDays === "number" ? plan.durationDays : null,
        badge: plan.highlight || plan.badge || null,
        features: (plan.features || []).map((f) => localize(f, locale)).filter(Boolean),
        raw: plan,
    }
}

function formatPrice(plan: NormalizedPlan): string {
    if (plan.price == null) return "—"
    return `${plan.price.toLocaleString(getFormatLocale())} ${plan.currency}`
}

function formatOldPrice(plan: NormalizedPlan): string | null {
    if (plan.oldPrice == null || plan.oldPrice <= 0) return null
    return `${plan.oldPrice.toLocaleString(getFormatLocale())} ${plan.currency}`
}

export function PlanRow({
                      plan,
                      highlighted,
                      current,
                      user,
                      pendingOrder,
                      sourceReason,
                      sourceSessionId,
                      autoOpen,
                  }: {
    plan: NormalizedPlan
    highlighted?: boolean
    current?: boolean
    user: User | null
    pendingOrder?: KaspiOrder
    sourceReason: BillingReason
    sourceSessionId?: string
    autoOpen?: boolean
}) {
    const router = useRouter()
    const { locale } = useUiI18n()
    const t = (ru: string, kk: string) => (locale === "kk" ? kk : ru)
    const { mutate } = useSWRConfig()
    const [showModal, setShowModal] = useState(false)
    const titleId = useId()
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("kaspi")
    const [kaspiMethod, setKaspiMethod] = useState<KaspiMethod>("invoice")
    const [phone, setPhone] = useState("")
    // У многих школьников нет своего Kaspi: счёт можно выставить на номер родителя.
    const [payer, setPayer] = useState<"me" | "parent">("me")
    const userPhoneValue = typeof user?.phone === "string" ? user.phone.trim() : ""
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<ReactNode | null>(null)

    const onCheckout = async () => {
        void recordFunnelEvent("plan_selected", {
            planCode: plan.code,
            planId: plan.id,
            price: plan.price,
            reason: sourceReason,
            sessionId: sourceSessionId,
        })
        // Возвращаем только к свежему платежу (проверяем в момент клика: страница могла быть открыта давно).
        // Иначе открываем оформление заново — сервер сам закроет устаревший счёт.
        const invoiceId = pendingOrder && isFreshPendingKaspiOrder(pendingOrder) ? resolveOrderInvoiceId(pendingOrder) : null
        if (invoiceId) {
            router.push(`/dashboard/billing/kaspi/${encodeURIComponent(invoiceId)}`)
            return
        }
        const userPhone = typeof user?.phone === "string" ? user.phone.trim() : ""
        setPhone(userPhone)
        setPayer("me")
        setPaymentMethod("kaspi")
        setKaspiMethod("invoice")
        setShowModal(true)
        setError(null)
    }

    const autoOpened = useRef(false)
    useEffect(() => {
        if (!autoOpen || autoOpened.current || current) return
        autoOpened.current = true
        void onCheckout()
        // onCheckout читает актуальные props; запускаем один раз на тариф из ?plan=.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [autoOpen, current])

    useEffect(() => {
        if (!showModal || loading) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setShowModal(false)
        }
        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [showModal, loading])

    const handleKaspiCheckout = async () => {
        const digits = phone.replace(/\D/g, "")
        if (kaspiMethod === "invoice" && digits.length < 10) {
            void recordFunnelEvent("checkout_error", { provider: "kaspi", reason: "invalid_phone", planCode: plan.code }, sourceSessionId || undefined)
            setError("Введи корректный номер телефона")
            return
        }
        setLoading(true)
        setError(null)
        void recordFunnelEvent("checkout_attempted", { provider: "kaspi", paymentType: kaspiMethod, planCode: plan.code, payer }, sourceSessionId || undefined)
        try {
            const rawResult = await api<KaspiCheckoutResponse>("/billing/kaspi/checkout", {
                method: "POST",
                body: {
                    planId: plan.id,
                    phoneNumber: kaspiMethod === "invoice" ? digits : "",
                    method: kaspiMethod,
                },
            })
            const result = normalizeKaspiCheckoutResponse(rawResult)
            await mutate("/billing/kaspi/orders/active")
            void recordFunnelEvent("checkout_created", {
                provider: "kaspi",
                planCode: plan.code,
                planId: plan.id,
                paymentType: kaspiMethod,
                payer,
                reason: sourceReason,
                sessionId: sourceSessionId,
            })
            if (!result.invoiceId) {
                void recordFunnelEvent("checkout_error", { provider: "kaspi", reason: "missing_invoice", planCode: plan.code }, sourceSessionId || undefined)
                setError("Платёж создан, но сервер не вернул номер. Обнови страницу и открой его из блока активных оплат.")
                return
            }
            setShowModal(false)
            try {
                if (payer === "parent") sessionStorage.setItem(`mytest-kaspi-payer-${result.invoiceId}`, "parent")
            } catch {
                // ignore
            }
            router.push(`/dashboard/billing/kaspi/${encodeURIComponent(result.invoiceId)}`)
        } catch (err: unknown) {
            const msg = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : String(err)
            if (msg.includes("KASPI_NOT_AUTHENTICATED")) {
                void recordFunnelEvent("checkout_error", { provider: "kaspi", reason: "provider_unavailable", planCode: plan.code }, sourceSessionId || undefined)
                setError(
                    <>
                        Оплата через Kaspi временно недоступна.{" "}
                        <Link href="/support" className="font-medium underline underline-offset-2">
                            Связаться с поддержкой
                        </Link>
                    </>,
                )
            } else if (msg.includes("PENDING_ORDER_EXISTS")) {
                void recordFunnelEvent("checkout_error", { provider: "kaspi", reason: "pending_order", planCode: plan.code }, sourceSessionId || undefined)
                setError("Активная оплата уже существует. Обнови страницу и продолжи её из блока активных оплат.")
            } else {
                void recordFunnelEvent("checkout_error", { provider: "kaspi", reason: "request_failed", planCode: plan.code }, sourceSessionId || undefined)
                setError(kaspiMethod === "qr" ? "Ошибка при создании Kaspi QR. Попробуй ещё раз." : "Ошибка при создании счёта. Попробуй ещё раз.")
            }
        } finally {
            setLoading(false)
        }
    }

    const handleFreedomCheckout = async () => {
        void recordFunnelEvent("checkout_attempted", { provider: "freedompay", planCode: plan.code }, sourceSessionId || undefined)
        setLoading(true)
        setError(null)
        try {
            const result = await api<CheckoutResponse>("/billing/checkout", {
                method: "POST",
                body: { planId: plan.id },
            })
            const checkoutUrl = result.checkoutUrl || result.paymentUrl
            if (!checkoutUrl) {
                void recordFunnelEvent("checkout_error", { provider: "freedompay", reason: "missing_url", planCode: plan.code }, sourceSessionId || undefined)
                setError("Платёж создан, но ссылка на оплату не пришла. Попробуй ещё раз.")
                return
            }
            if (!isAllowedFreedomCheckoutUrl(checkoutUrl)) {
                void recordFunnelEvent("checkout_error", { provider: "freedompay", reason: "invalid_url", planCode: plan.code }, sourceSessionId || undefined)
                setError("Платёжная ссылка не прошла проверку безопасности. Обратись в поддержку.")
                return
            }
            void recordFunnelEvent("checkout_created", {
                provider: "freedompay",
                planCode: plan.code,
                planId: plan.id,
                reason: sourceReason,
                sessionId: sourceSessionId,
            })
            setShowModal(false)
            window.location.assign(checkoutUrl)
        } catch (err: unknown) {
            const msg = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : String(err)
            if (msg.includes("FREEDOMPAY_NOT_CONFIGURED")) {
                void recordFunnelEvent("checkout_error", { provider: "freedompay", reason: "provider_unavailable", planCode: plan.code }, sourceSessionId || undefined)
                setError("Freedom Pay пока недоступен. Попробуй Kaspi или обратись в поддержку.")
            } else {
                setError("Ошибка при переходе к оплате картой. Попробуй ещё раз.")
                void recordFunnelEvent("checkout_error", { provider: "freedompay", reason: "request_failed", planCode: plan.code }, sourceSessionId || undefined)
            }
        } finally {
            setLoading(false)
        }
    }
    const perDay =
        plan.price != null && plan.durationDays ? Math.round(plan.price / plan.durationDays).toLocaleString(getFormatLocale()) : null
    const oldPriceLabel = formatOldPrice(plan)
    const muted = highlighted ? "text-background/75" : "text-muted-foreground"

    return (
        <>
            <button
                type="button"
                onClick={onCheckout}
                disabled={current}
                className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors sm:p-5",
                    highlighted ? "border-foreground bg-foreground text-background" : "border-border bg-card",
                    !current && !highlighted && "hover:border-foreground/50",
                )}
            >
                <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-lg font-semibold">{plan.name}</span>
                        {current ? (
                            <span className="rounded-full bg-success px-2 py-0.5 text-xs font-medium text-success-foreground">
                                Твой тариф
                            </span>
                        ) : highlighted ? (
                            <span className="rounded-full bg-background px-2 py-0.5 text-xs font-medium text-foreground">
                                Рекомендуем
                            </span>
                        ) : null}
                    </span>
                    {perDay && (
                        <span className={cn("block text-sm", muted)} data-no-translate>
                            {t(`≈ ${perDay} ${plan.currency} в день`, `күніне ≈ ${perDay} ${plan.currency}`)}
                        </span>
                    )}
                    {pendingOrder && !current && <span className="block text-sm font-medium">Продолжить оплату</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                    <span className="flex flex-col items-end whitespace-nowrap">
                        {oldPriceLabel && <span className={cn("text-sm line-through tabular-nums", muted)}>{oldPriceLabel}</span>}
                        <span className="text-2xl font-semibold tracking-tight">{formatPrice(plan)}</span>
                    </span>
                    {current ? <Check aria-hidden className="size-5" /> : <ArrowRight aria-hidden className="size-5" />}
                </span>
            </button>

            {/* z-[60]: выше нижнего меню (z-40) и листа «Ещё» (z-50), иначе кнопка перекрывает текст окна. */}
            {showModal && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50"
                >
                    <Card className="mx-4 max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto overscroll-contain py-0">
                        <CardContent className="flex flex-col gap-4 p-6">
                            <p id={titleId} className="text-lg font-semibold">Оформление оплаты</p>
                            <p className="text-sm text-muted-foreground">
                                Выбери, как удобнее оплатить этот тариф.
                            </p>
                            <div className="rounded-md bg-secondary/60 p-3 text-sm">
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-muted-foreground">Тариф</span>
                                    <span className="font-medium">{plan.name}</span>
                                </div>
                                <div className="mt-1 flex items-center justify-between gap-3">
                                    <span className="text-muted-foreground">Сумма</span>
                                    <span className="font-medium">{formatPrice(plan)}</span>
                                </div>
                            </div>

                            <div className="grid gap-2">
                                <button
                                    type="button"
                                    onClick={() => setPaymentMethod("kaspi")}
                                    className={cn(
                                        "rounded-xl border p-3 text-left transition-colors",
                                        paymentMethod === "kaspi"
                                            ? "border-foreground bg-secondary"
                                            : "border-border hover:bg-secondary/70",
                                    )}
                                >
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="font-medium">Kaspi</p>
                                            <p className="text-sm text-muted-foreground">
                                                Счёт на оплату или Kaspi QR
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                "size-4 rounded-full border",
                                                paymentMethod === "kaspi" ? "border-foreground bg-foreground" : "border-muted-foreground/40",
                                            )}
                                        />
                                    </div>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setPaymentMethod("freedom")}
                                    className={cn(
                                        "rounded-xl border p-3 text-left transition-colors",
                                        paymentMethod === "freedom"
                                            ? "border-foreground bg-secondary"
                                            : "border-border hover:bg-secondary/70",
                                    )}
                                >
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="font-medium">Freedom Pay</p>
                                            <p className="text-sm text-muted-foreground">
                                                Оплата картой Visa / Mastercard
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                "size-4 rounded-full border",
                                                paymentMethod === "freedom" ? "border-foreground bg-foreground" : "border-muted-foreground/40",
                                            )}
                                        />
                                    </div>
                                </button>
                            </div>

                            {paymentMethod === "kaspi" ? (
                                <>
                                    <div className="grid gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setKaspiMethod("invoice")}
                                            className={cn(
                                                "rounded-xl border p-3 text-left transition-colors",
                                                kaspiMethod === "invoice"
                                                    ? "border-foreground bg-secondary"
                                                    : "border-border hover:bg-secondary/70",
                                            )}
                                        >
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="flex items-start gap-3">
                                                    <Smartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                                    <div>
                                                        <p className="font-medium">Счёт на оплату</p>
                                                        <p className="text-sm text-muted-foreground">
                                                            Счёт придёт в Kaspi — на твой номер или номер родителя
                                                        </p>
                                                    </div>
                                                </div>
                                                <span
                                                    className={cn(
                                                        "size-4 rounded-full border",
                                                        kaspiMethod === "invoice" ? "border-foreground bg-foreground" : "border-muted-foreground/40",
                                                    )}
                                                />
                                            </div>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setKaspiMethod("qr")}
                                            className={cn(
                                                "rounded-xl border p-3 text-left transition-colors",
                                                kaspiMethod === "qr"
                                                    ? "border-foreground bg-secondary"
                                                    : "border-border hover:bg-secondary/70",
                                            )}
                                        >
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="flex items-start gap-3">
                                                    <QrCode className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                                    <div>
                                                        <p className="font-medium">Kaspi QR</p>
                                                        <p className="text-sm text-muted-foreground">
                                                            Сразу откроем экран с QR-кодом для оплаты
                                                        </p>
                                                    </div>
                                                </div>
                                                <span
                                                    className={cn(
                                                        "size-4 rounded-full border",
                                                        kaspiMethod === "qr" ? "border-foreground bg-foreground" : "border-muted-foreground/40",
                                                    )}
                                                />
                                            </div>
                                        </button>
                                    </div>

                                    {kaspiMethod === "invoice" ? (
                                        <div className="flex flex-col gap-2">
                                            <p className="text-sm font-medium">Кто платит?</p>
                                            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Кто платит">
                                                {([
                                                    ["me", "Я сам(а)"],
                                                    ["parent", "Родитель"],
                                                ] as const).map(([value, label]) => (
                                                    <button
                                                        key={value}
                                                        type="button"
                                                        role="radio"
                                                        aria-checked={payer === value}
                                                        onClick={() => {
                                                            setPayer(value)
                                                            setPhone(value === "me" ? userPhoneValue : "")
                                                            setError(null)
                                                        }}
                                                        className={cn(
                                                            "rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                                                            payer === value
                                                                ? "border-foreground bg-secondary"
                                                                : "border-border hover:bg-secondary/70",
                                                        )}
                                                    >
                                                        {label}
                                                    </button>
                                                ))}
                                            </div>
                                            {payer === "parent" && (
                                                <div className="mt-1 rounded-xl border border-border bg-secondary/40 p-3">
                                                    <p className="text-sm font-medium">Проще всего — отправь родителю ссылку</p>
                                                    <p className="mt-1 text-xs text-muted-foreground">
                                                        Он откроет её без входа и оплатит со своего Kaspi, доступ откроется в твоём аккаунте.
                                                        Ссылка действует 30 дней.
                                                    </p>
                                                    <ParentPayShare
                                                        planId={plan.id}
                                                        planName={plan.name}
                                                        amountLabel={formatPrice(plan)}
                                                        placement="billing_modal"
                                                        className="mt-3"
                                                    />
                                                </div>
                                            )}
                                            <label className="mt-1 text-sm font-medium" htmlFor={`kaspi-phone-${plan.id}`}>
                                                {payer === "parent" ? "Или выставь счёт на номер родителя в Kaspi" : "Номер телефона в Kaspi"}
                                            </label>
                                            <Input
                                                id={`kaspi-phone-${plan.id}`}
                                                type="tel"
                                                placeholder="+7 (700) 123-45-67"
                                                value={phone}
                                                onChange={(e) => setPhone(e.target.value)}
                                                className={cn(error && "border-destructive")}
                                            />
                                            <p className="text-xs text-muted-foreground">
                                                {payer === "parent"
                                                    ? "Счёт придёт родителю в приложение Kaspi: «Платежи» → «Счета на оплату». На следующем экране можно отправить ему сообщение с суммой и ссылкой."
                                                    : "На этот номер мы выставим счёт и откроем отдельный экран оплаты. Нет своего Kaspi — выбери «Родитель»."}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="rounded-xl border border-border bg-secondary/40 p-3 text-sm text-muted-foreground">
                                            Мы сразу создадим Kaspi QR и откроем отдельный экран, где можно отсканировать код
                                            или открыть ссылку оплаты, если она доступна.
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className="rounded-xl border border-border bg-secondary/40 p-3 text-sm text-muted-foreground">
                                    После нажатия откроется защищённая страница Freedom Pay для оплаты
                                    банковской картой.
                                </div>
                            )}

                            {error && <p className="text-xs text-destructive">{error}</p>}
                            <div className="flex gap-2">
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        setShowModal(false)
                                        setError(null)
                                    }}
                                    disabled={loading}
                                >
                                    Отмена
                                </Button>
                                <Button
                                    onClick={paymentMethod === "kaspi" ? handleKaspiCheckout : handleFreedomCheckout}
                                    disabled={loading}
                                    className="flex-1"
                                >
                                    {loading ? (
                                        <Loader2 className="size-4 animate-spin" />
                                    ) : paymentMethod === "freedom" ? (
                                        "Перейти к оплате"
                                    ) : kaspiMethod === "qr" ? (
                                        "Показать Kaspi QR"
                                    ) : (
                                        "Выставить счёт"
                                    )}
                                    {!loading && <ExternalLink className="size-4" />}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}
        </>
    )
}
