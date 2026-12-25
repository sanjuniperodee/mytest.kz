"use client"

import { Suspense, useEffect } from "react"
import { loginDestination, rememberLoginNext } from '@/lib/api/login-return'
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowRight, Check, ChevronDown, Gift, LockKeyhole, Route, Sparkles } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { PhoneForm } from "@/components/auth/phone-form"
import { GoogleButton } from "@/components/auth/google-button"
import { EmailCodeLogin } from "@/components/auth/email-code-form"
import { useAuth } from "@/lib/api/auth-context"
import { getTelegramBotLink, getTelegramBotUsername } from "@/lib/telegram"

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginLoadingState />}>
      <LoginContent />
    </Suspense>
  )
}

function LoginContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { isAuthenticated, isLoading } = useAuth()
  const botUsername = getTelegramBotUsername()
  const botLink = getTelegramBotLink("web")
  const source = searchParams.get("source")
  const currentScore = parseScore(searchParams.get("score"))
  const targetScore = parseScore(searchParams.get("target"))
  const profile = searchParams.get("profile")
  const fromDiagnostic = source === "diagnostic" && currentScore !== null && targetScore !== null
  const hasGoogle = Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID)

  const nextParam = searchParams.get("next")
  useEffect(() => {
    rememberLoginNext(nextParam)
  }, [nextParam])

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      rememberLoginNext(nextParam)
      router.replace(loginDestination())
    }
  }, [isAuthenticated, isLoading, nextParam, router])

  if (isLoading) {
    return <LoginLoadingState />
  }

  return (
    <div className="grid w-full max-w-5xl grid-cols-1 gap-8 md:grid-cols-[0.95fr_1.05fr] md:items-center lg:gap-14">
      <div className="stagger flex flex-col gap-4 md:pr-4">
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-accent/20 bg-accent/8 px-3 py-1.5 text-xs font-semibold text-accent-strong">
          <Gift className="size-3.5" />
          Пробный ЕНТ бесплатно · без карты
        </span>
        <h1 className="text-balance text-3xl font-semibold leading-[1.05] tracking-tight sm:text-4xl lg:text-5xl">
          {fromDiagnostic ? (
            <>
              Маршрут готов. Осталось проверить{" "}
              <span className="text-accent-strong">точку A.</span>
            </>
          ) : (
            <>
              Начни с бесплатного пробного{" "}
              <span className="text-accent-strong">ЕНТ 2027.</span>
            </>
          )}
        </h1>
        <p className="text-pretty text-base text-muted-foreground leading-relaxed">
          Один аккаунт сохраняет результаты, слабые темы и прогресс. Пробный ЕНТ
          откроется сразу после входа — покупать тариф заранее не нужно.
        </p>

        {fromDiagnostic && (
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-accent-strong">
              <Route className="size-4" />
              Твой маршрут сохранён
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <JourneyMetric label="Сейчас" value={currentScore} />
              <JourneyMetric
                label="До цели"
                value={Math.max(0, targetScore - currentScore)}
                accent
              />
              <JourneyMetric label="Цель" value={targetScore} />
            </div>
            {profile && (
              <p className="mt-3 truncate text-xs text-muted-foreground">{profile}</p>
            )}
          </div>
        )}

        <ul className="mt-1 grid gap-2 text-sm text-muted-foreground sm:grid-cols-3 md:grid-cols-1">
          <li className="flex items-center gap-2">
            <Check className="size-4 shrink-0 text-accent" /> 120 заданий и реальный таймер
          </li>
          <li className="flex items-center gap-2">
            <Check className="size-4 shrink-0 text-accent" /> Балл, слабые темы и шанс на грант сразу
          </li>
          <li className="flex items-center gap-2">
            <Check className="size-4 shrink-0 text-accent" /> Без карты и скрытой подписки
          </li>
        </ul>
      </div>

      <Card className="enter w-full [--enter-delay:120ms] overflow-hidden border-border/80 shadow-[0_30px_90px_-45px_oklch(0.18_0.012_60_/_0.4)]">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/45 px-5 py-3 text-xs sm:px-6">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <Sparkles className="size-3.5 text-accent" />
            Займёт около минуты
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <LockKeyhole className="size-3.5" />
            Данные защищены
          </span>
        </div>
        <CardHeader className="space-y-1 px-5 pb-4 pt-6 sm:px-6">
          <CardTitle className="text-2xl">
            {fromDiagnostic ? "Сохрани результат" : "Войти или создать аккаунт"}
          </CardTitle>
          {hasGoogle && (
            <p className="text-sm text-muted-foreground">
              Через Google — без кода и пароля. Новый аккаунт создастся автоматически
            </p>
          )}
        </CardHeader>
        <CardContent className="px-5 pb-6 sm:px-6">
          {hasGoogle && <GoogleButton />}

          {/* The API sends codes only to numbers already linked in the bot: a phone is a way back, not a sign-up. */}
          <Collapsible defaultOpen={!hasGoogle} className={hasGoogle ? "mt-6 border-t border-border pt-4" : undefined}>
            <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-3 rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span>
                <span className="block font-medium">Войти по номеру телефона</span>
                <span className="block text-xs text-muted-foreground">Если уже входил через Telegram</span>
              </span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-5 pt-4">
              <PhoneForm />
              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                Код придёт в Telegram. Если номер ещё не привязан, сначала{" "}
                <a
                  href={botLink}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  открой @{botUsername}
                </a>
                .
              </p>
            </CollapsibleContent>
          </Collapsible>

          <EmailCodeLogin />

          <p className="mt-6 flex items-center justify-center gap-1.5 border-t border-border pt-4 text-center text-xs text-muted-foreground">
            После входа сразу откроем выбор профильных предметов
            <ArrowRight className="size-3.5" />
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

function JourneyMetric({
  label,
  value,
  accent = false,
}: {
  label: string
  value: number
  accent?: boolean
}) {
  return (
    <div className={`rounded-xl p-3 ${accent ? "bg-accent/10" : "bg-secondary/70"}`}>
      <div className={`text-xl font-semibold tabular-nums ${accent ? "text-accent-strong" : ""}`}>
        {value}
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

function LoginLoadingState() {
  return (
    <div
      className="grid w-full max-w-5xl animate-pulse grid-cols-1 gap-8 md:grid-cols-[0.95fr_1.05fr] md:items-center lg:gap-14"
      aria-label="Загружаем вход"
      role="status"
    >
      <div className="space-y-4">
        <div className="h-7 w-52 rounded-full bg-muted" />
        <div className="h-12 w-full max-w-md rounded-xl bg-muted" />
        <div className="h-12 w-4/5 max-w-sm rounded-xl bg-muted" />
        <div className="h-16 w-full max-w-md rounded-xl bg-muted/70" />
      </div>
      <div className="h-[25rem] rounded-2xl border border-border bg-card shadow-sm">
        <div className="h-11 border-b border-border bg-muted/50" />
        <div className="space-y-5 p-6">
          <div className="h-8 w-44 rounded-lg bg-muted" />
          <div className="h-10 w-full rounded-xl bg-muted" />
          <div className="h-11 w-full rounded-xl bg-muted" />
          <div className="h-11 w-full rounded-xl bg-muted" />
        </div>
      </div>
      <span className="sr-only">Загружаем форму входа…</span>
    </div>
  )
}

function parseScore(value: string | null) {
  if (value === null) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 140 ? Math.round(parsed) : null
}
