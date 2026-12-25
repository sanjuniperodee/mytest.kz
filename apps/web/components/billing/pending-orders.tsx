"use client"

import Link from "next/link"
import { useState } from "react"
import { useSWRConfig } from "swr"
import { ArrowRight, Loader2, XCircle } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/api/client"
import { getFormatLocale } from "@/lib/i18n/locale"

export interface KaspiOrder {
    invoiceId: string
    providerOrderId: string
    status: string
    amount: number
    currency: string
    planCode: string
    planName: string
    paymentType?: "invoice" | "qr" | string
    checkoutUrl: string | null
    receiptUrl: string | null
    qrToken?: string | null
    expiresAt?: string | null
    orderNumber?: string | null
    createdAt: string
    paidAt?: string | null
}

export function getString(value: unknown): string | null {
    if (typeof value === "string" && value.trim()) {
        const normalized = value.trim()
        const lower = normalized.toLowerCase()
        if (lower === "undefined" || lower === "null" || lower === "unknown") return null
        return normalized
    }
    if (typeof value === "number" && Number.isFinite(value)) return String(value)
    return null
}

function parseTimestamp(value: string | null | undefined): number | null {
    if (!value) return null
    const raw = value.trim()
    if (!raw) return null

    const direct = Date.parse(raw)
    if (!Number.isNaN(direct)) return direct

    const withUtc = /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw) ? raw : `${raw}Z`
    const asUtc = Date.parse(withUtc)
    if (!Number.isNaN(asUtc)) return asUtc

    return null
}

export function resolveOrderInvoiceId(order: KaspiOrder): string | null {
    return getString(order.invoiceId) || getString(order.providerOrderId)
}

export function isPendingKaspiOrder(order: KaspiOrder) {
    const expiresMs = parseTimestamp(order.expiresAt)
    if (expiresMs != null && expiresMs <= Date.now()) {
        const normalized = String(order.status || "").trim().toLowerCase()
        return !(normalized === "" || normalized === "pending" || normalized === "created")
    }
    const normalized = String(order.status || "").trim().toLowerCase()
    return normalized === "" || normalized === "pending" || normalized === "created"
}

/** Счёт Kaspi живёт без срока: старше получаса не «продолжаем», а выставляем новый (сервер закроет старый). */
const FRESH_INVOICE_MS = 30 * 60 * 1000
/** QR, которому осталось меньше минуты, открывать бессмысленно — оплатить не успеть. */
const FRESH_QR_MIN_LEFT_MS = 60 * 1000

/**
 * Платёж, к которому есть смысл вернуться по кнопке тарифа. Раньше сюда попадал любой
 * незавершённый заказ — в том числе недельной давности, и кнопка вела на мёртвый счёт.
 */
export function isFreshPendingKaspiOrder(order: KaspiOrder) {
    if (!isPendingKaspiOrder(order) || !resolveOrderInvoiceId(order)) return false
    const now = Date.now()
    if (String(order.paymentType || "").toLowerCase() === "qr") {
        const expiresMs = parseTimestamp(order.expiresAt)
        return expiresMs != null && expiresMs - now > FRESH_QR_MIN_LEFT_MS
    }
    const createdMs = parseTimestamp(order.createdAt)
    return createdMs != null && now - createdMs < FRESH_INVOICE_MS
}

export function PendingKaspiOrders({ orders }: { orders?: KaspiOrder[] }) {
    const visibleOrders = (orders ?? []).filter((order) => {
        return isPendingKaspiOrder(order)
    })

    if (!visibleOrders.length) return null

    return (
        <Card className="border-warning/40 bg-warning/10">
            <CardContent className="flex flex-col gap-3 p-5">
                <div className="flex flex-col gap-1">
                    <p className="font-semibold text-foreground">Ожидает оплаты в Kaspi</p>
                    <p className="text-sm text-muted-foreground">
                        Открой счёт или Kaspi QR и заверши оплату. После подтверждения доступ включится автоматически.
                    </p>
                </div>
                {visibleOrders.map((order) => {
                    const invoiceId = resolveOrderInvoiceId(order)
                    const canCancel = order.paymentType !== "qr"
                    return (
                        <div key={invoiceId || order.createdAt} className="flex flex-col gap-3 rounded-md border border-warning/25 bg-card/70 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="text-sm">
                                <p className="font-medium">
                                    {order.planName}
                                    {order.paymentType === "qr" ? " · Kaspi QR" : ""}
                                </p>
                                <p className="text-muted-foreground">
                                    {order.amount.toLocaleString(getFormatLocale())} {order.currency}
                                </p>
                                {order.paymentType === "qr" && order.expiresAt ? (
                                    <p className="text-xs text-muted-foreground">
                                        Активен до {new Date(order.expiresAt).toLocaleString(getFormatLocale(), {
                                            day: "2-digit",
                                            month: "short",
                                            hour: "2-digit",
                                            minute: "2-digit",
                                        })}
                                    </p>
                                ) : null}
                            </div>
                            {invoiceId ? (
                              <div className="flex flex-col gap-2 sm:flex-row">
                                <Button size="sm" asChild>
                                    <Link href={`/dashboard/billing/kaspi/${encodeURIComponent(invoiceId)}`}>
                                        Продолжить оплату
                                        <ArrowRight className="size-4" />
                                    </Link>
                                </Button>
                                {canCancel ? <CancelKaspiOrderButton invoiceId={invoiceId} /> : null}
                              </div>
                            ) : null}
                        </div>
                    )
                })}
            </CardContent>
        </Card>
    )
}

function CancelKaspiOrderButton({ invoiceId }: { invoiceId: string }) {
    const { mutate } = useSWRConfig()
    const [loading, setLoading] = useState(false)

    const cancelOrder = async () => {
        if (!window.confirm("Отменить этот счёт Kaspi? После отмены можно будет выставить новый.")) {
            return
        }
        setLoading(true)
        try {
            await api(`/billing/kaspi/orders/${encodeURIComponent(invoiceId)}/cancel`, {
                method: "POST",
            })
            await mutate("/billing/kaspi/orders/active")
        } finally {
            setLoading(false)
        }
    }

    return (
        <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={cancelOrder}
            disabled={loading}
            className="border-warning/40 bg-card text-foreground hover:bg-warning/10"
        >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
            Отменить
        </Button>
    )
}
