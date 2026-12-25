"use client"

import { useState } from "react"
import type { FormEvent } from "react"
import { CheckCircle2, CircleAlert } from "lucide-react"
import { api, ApiError } from "@/lib/api/client"
import { recordPublicFunnelEvent } from "@/lib/api/analytics"

type LeadStatus = "idle" | "success" | "error"

/** Родители и школы: им нужен не тест, а отчёт или разговор. */
export function FamiliesAndSchools() {
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [message, setMessage] = useState("")
  const [status, setStatus] = useState<LeadStatus>("idle")
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return

    const trimmedName = name.trim()
    const trimmedPhone = phone.trim()
    const trimmedMessage = message.trim()

    if (trimmedName.length < 2 || trimmedPhone.length < 5) {
      setStatus("error")
      setError("Укажи имя и корректный номер телефона.")
      return
    }

    setSubmitting(true)
    setStatus("idle")
    setError("")
    try {
      await api<{ ok: true }>("/leads", {
        method: "POST",
        auth: false,
        body: {
          name: trimmedName,
          phone: trimmedPhone,
          message: trimmedMessage || undefined,
          source: "mytest-v2-landing",
        },
      })
      setName("")
      setPhone("")
      setMessage("")
      setStatus("success")
      void recordPublicFunnelEvent("lead_submitted", {
        placement: "landing_lead_form",
      })
    } catch (err) {
      setStatus("error")
      setError(err instanceof ApiError ? err.message : "Не удалось отправить заявку.")
    } finally {
      setSubmitting(false)
    }
  }

  const fieldClass =
    "w-full rounded-lg border border-border bg-background px-4 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"

  return (
    <section id="lead" className="scroll-mt-20 border-b border-border/60">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2 lg:gap-20">
        <div className="flex flex-col gap-10">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Родителям</h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              Ребёнок присылает ссылку на отчёт: баллы пробных, динамика и предметы, где нужна помощь. Регистрироваться не
              нужно. По другой ссылке можно оплатить тариф со своего Kaspi.
            </p>
          </div>
          <div>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Школам и учителям</h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              Весь класс сдаёт один и тот же формат, и сразу видно общие пробелы. Оставь заявку, расскажем об условиях.
            </p>
          </div>
        </div>
        <form className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-7" onSubmit={handleSubmit}>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Имя
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              minLength={2}
              maxLength={100}
              autoComplete="name"
              className={`h-12 ${fieldClass}`}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Телефон
            <input
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
              minLength={5}
              maxLength={30}
              autoComplete="tel"
              placeholder="+7 700 000 00 00"
              className={`h-12 ${fieldClass}`}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Вопрос
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Например: хочу подключить класс"
              className={`min-h-24 resize-none py-3 ${fieldClass}`}
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-foreground px-6 font-semibold text-background hover:opacity-90 disabled:opacity-60"
          >
            {submitting ? "Отправляем..." : "Оставить заявку"}
          </button>
          {status === "success" && (
            <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
              <CheckCircle2 aria-hidden className="size-4 shrink-0" />
              Заявка отправлена. Мы скоро свяжемся с тобой.
            </p>
          )}
          {status === "error" && (
            <p role="alert" className="flex items-center gap-2 text-sm font-medium text-destructive">
              <CircleAlert aria-hidden className="size-4 shrink-0" />
              {error || "Не удалось отправить заявку."}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            Отправляя заявку, ты соглашаешься с{" "}
            <a href="/terms" className="underline underline-offset-4">
              условиями
            </a>{" "}
            и{" "}
            <a href="/privacy" className="underline underline-offset-4">
              политикой конфиденциальности
            </a>
            .
          </p>
        </form>
      </div>
    </section>
  )
}
