import Link from "next/link"
import { Reveal } from "@/components/motion/reveal"

// Карточки ведут на страницы предметов (/ent/<slug>) — это главный внутренний
// путь к ним с главной. Для грамотности чтения отдельной страницы нет.
// Обязательные и профильные входят в полный пробный (пары — lib/ent-profile-pairs.ts),
// по остальным есть только открытые тесты по темам.
const MANDATORY = "Обязательный"
const PROFILE = "Профильный"
const TOPIC_TESTS = "Тесты по темам"

const subjects = [
  { letter: "И", name: "История Казахстана", href: "/ent/istoriya-kazahstana", kind: MANDATORY },
  { letter: "М", name: "Мат. грамотность", href: "/ent/matematicheskaya-gramotnost", kind: MANDATORY },
  { letter: "Г", name: "Грамотность чтения", href: "/probnyy-ent", kind: MANDATORY },
  { letter: "М", name: "Математика", href: "/ent/matematika", kind: PROFILE },
  { letter: "Ф", name: "Физика", href: "/ent/fizika", kind: PROFILE },
  { letter: "И", name: "Информатика", href: "/ent/informatika", kind: PROFILE },
  { letter: "Х", name: "Химия", href: "/ent/himiya", kind: PROFILE },
  { letter: "Б", name: "Биология", href: "/ent/biologiya", kind: PROFILE },
  { letter: "Г", name: "География", href: "/ent/geografiya", kind: PROFILE },
  { letter: "А", name: "Английский язык", href: "/ent/anglijskij-yazyk", kind: TOPIC_TESTS },
  { letter: "В", name: "Всемирная история", href: "/ent/vsemirnaya-istoriya", kind: TOPIC_TESTS },
  { letter: "Р", name: "Русский язык", href: "/ent/russkij-yazyk", kind: TOPIC_TESTS },
]

export function Subjects() {
  return (
    <section id="subjects" className="border-b border-border/60 bg-secondary/40">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28">
        <Reveal className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <span className="text-xs font-medium uppercase tracking-[0.18em] text-accent-strong">
              Предметы
            </span>
            <h2 className="mt-4 text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
              Предметы ЕНТ — в одном месте.
            </h2>
          </div>
          <p className="max-w-md text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
            Обязательные и профильные предметы входят в полный пробный ЕНТ. По остальным есть
            тесты по темам с ответами и разбором.
          </p>
        </Reveal>

        <ul className="mt-12 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {subjects.map((s, i) => (
            <Reveal as="li" key={s.name} delay={(i % 4) * 60}>
              <Link
                href={s.href}
                className="lift group flex items-center gap-3 rounded-xl border border-border bg-background p-4 hover:border-foreground/40"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-foreground text-lg font-semibold text-background transition-colors group-hover:bg-accent-solid group-hover:text-accent-foreground">
                  {s.letter}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{s.name}</div>
                  <div className="text-xs text-muted-foreground">{s.kind}</div>
                </div>
              </Link>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
