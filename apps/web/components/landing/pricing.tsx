"use client"

import { ArrowRight, Check } from "lucide-react"
import { DEFAULT_MONETIZATION_CONFIG, SEASON_PLAN_CODE, toPublicMonetizationConfig, type BillingPlanDto } from "@bilimland/shared"
import { loginHref, START_ENT_PATH } from "@/lib/api/login-return"
import { usePublicMonetization } from "@/lib/api/monetization"
import { cn } from "@/lib/utils"
import { ConversionLink } from "./conversion-link"

/** До ответа API — каталог по умолчанию, чтобы цены были и в HTML страницы. */
const fallbackPlans = toPublicMonetizationConfig(DEFAULT_MONETIZATION_CONFIG, "ru").plans

const paidFeatures = [
  "Объяснение к каждой ошибке",
  "Тренировка по темам без дневного лимита",
  "AI-разбор и план до цели",
  "Пробные ЕНТ и повтор без ожидания",
  "Без рекламы",
]

const formatPrice = (price: number) => `${price.toLocaleString("ru-RU")} ₸`
const perDay = (plan: BillingPlanDto) => `${formatPrice(Math.round(plan.priceKzt / plan.durationDays))} в день`

export function Pricing() {
  const { data } = usePublicMonetization()
  const plans = [...(data?.plans?.length ? data.plans : fallbackPlans)].sort((a, b) => a.priceKzt - b.priceKzt)

  return (
    <section id="pricing" className="border-b border-border/60 bg-secondary/40">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24">
        <h2 className="max-w-3xl text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
          Тест бесплатный. Платный — разбор без ограничений
        </h2>
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:gap-16">
          <div>
            <h3 className="font-semibold">Бесплатно</h3>
            <p className="mt-2 leading-relaxed text-muted-foreground">
              Экспресс и полный пробный ЕНТ, балл по предметам, свои ошибки с верными ответами и короткая тренировка каждый
              день.
            </p>
            <h3 className="mt-8 font-semibold">Любой тариф добавляет</h3>
            <ul className="mt-3 flex flex-col gap-2.5">
              {paidFeatures.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
                  {feature}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <ul className="flex flex-col gap-3">
              {plans.map((plan) => {
                const isSeason = plan.id === SEASON_PLAN_CODE
                return (
                  <li key={plan.id}>
                    <ConversionLink
                      href={loginHref(`/dashboard/billing?plan=${plan.id}`, `pricing-${plan.id}`)}
                      placement={`pricing_${plan.id}`}
                      className={cn(
                        "flex items-center justify-between gap-4 rounded-xl border p-5 transition-colors",
                        isSeason ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-foreground/50",
                      )}
                    >
                      <span>
                        <span className="block text-lg font-semibold">{plan.name}</span>
                        <span className={cn("text-sm", isSeason ? "text-background/75" : "text-muted-foreground")}>{perDay(plan)}</span>
                      </span>
                      <span className="flex items-center gap-3 text-2xl font-semibold tracking-tight whitespace-nowrap">
                        {formatPrice(plan.priceKzt)}
                        <ArrowRight aria-hidden className="size-5" />
                      </span>
                    </ConversionLink>
                  </li>
                )
              })}
            </ul>
            <p className="mt-4 text-sm text-muted-foreground">
              Один платёж через Kaspi или картой, без автопродления. Оплатить может и родитель по ссылке.
            </p>
            <ConversionLink
              href={loginHref(START_ENT_PATH, "pricing-free")}
              placement="pricing_free"
              className="mt-4 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
            >
              Начать с бесплатного теста
            </ConversionLink>
          </div>
        </div>
      </div>
    </section>
  )
}
