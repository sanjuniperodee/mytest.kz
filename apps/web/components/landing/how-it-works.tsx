import { ScoreScale } from "@/components/score/score-scale"

const steps = [
  {
    title: "Сдаёшь экспресс-ЕНТ",
    text: "Выбираешь свою пару предметов, и тест готов. Можно поставить на паузу и вернуться: ответы сохраняются.",
  },
  {
    title: "Видишь, где остались баллы",
    text: "Балл из 140, порог, цель твоего вуза и предметы, в которых потеряно больше всего. Полный пробный на 120 заданий покажет точный результат.",
  },
  {
    title: "Тренируешься по ошибкам",
    text: "Каждый день короткая подборка с разбором сразу. Вопрос, где ты ошибся, вернётся завтра, потом через 3 и 7 дней.",
  },
]

export function HowItWorks() {
  return (
    <section id="how" className="border-b border-border/60 bg-foreground text-background">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2 lg:gap-20">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">От первого балла до цели</h2>
          <div className="mt-10 rounded-2xl bg-background/[0.07] p-5 sm:p-7">
            <p className="text-6xl leading-none font-semibold tracking-tight">
              61<span className="text-2xl font-normal text-background/70"> из 140</span>
            </p>
            <ScoreScale score={61} goal={105} surface="inverse" className="mt-4" />
            <p className="mt-5 text-sm text-background/70">Пример результата: до цели осталось 44 балла.</p>
          </div>
        </div>
        <ol className="flex flex-col divide-y divide-background/15">
          {steps.map((step, index) => (
            <li key={step.title} className="flex gap-5 py-7 first:pt-0 last:pb-0">
              <span aria-hidden className="text-3xl leading-none font-semibold text-accent-inverse">
                {index + 1}
              </span>
              <div>
                <h3 className="text-xl font-semibold tracking-tight">{step.title}</h3>
                <p className="mt-2 leading-relaxed text-background/75">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
