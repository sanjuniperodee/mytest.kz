import { ArrowRight } from "lucide-react"
import { loginHref, START_ENT_PATH } from "@/lib/api/login-return"
import { ConversionLink } from "./conversion-link"
import { LandingProofLine } from "./proof-line"
import { LiveQuestion, type LiveQuestionData } from "./live-question"

export function Hero({ questions }: { questions: LiveQuestionData[] }) {
  return (
    <section className="border-b border-border/60">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:py-20">
        <div>
          <h1 className="text-[clamp(2.4rem,5.4vw,4.25rem)] leading-[1.03] font-semibold tracking-tight">
            Пробный ЕНТ, который показывает, <span className="text-accent-strong">где взять баллы</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted-foreground">
            32 задания за 50 минут — и ты видишь свой балл из 140. Дальше каждый день короткая тренировка по твоим
            ошибкам.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
            <ConversionLink
              href={loginHref(START_ENT_PATH, "hero")}
              placement="hero_primary"
              className="press inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-foreground px-8 text-lg font-semibold text-background hover:opacity-90"
            >
              Узнать свой балл
              <ArrowRight aria-hidden className="size-5" />
            </ConversionLink>
            <p className="text-sm text-muted-foreground">Бесплатно, без карты</p>
          </div>
          <LandingProofLine />
        </div>
        <div id="diagnostic" className="scroll-mt-24">
          <LiveQuestion questions={questions} />
        </div>
      </div>
    </section>
  )
}
