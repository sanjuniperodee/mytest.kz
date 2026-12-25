import Link from "next/link"
import { ArrowRight } from "lucide-react"

// Карточки ведут на страницы предметов (/ent/<slug>) — это главный внутренний
// путь к ним с главной. Для грамотности чтения отдельной страницы нет.
// Обязательные и профильные входят в полный пробный (пары — lib/ent-profile-pairs.ts),
// по остальным есть только открытые тесты по темам.
const MANDATORY = "Обязательные"
const PROFILE = "Профильные"
const TOPIC_TESTS = "Тесты по темам"

const subjects = [
  { name: "История Казахстана", href: "/ent/istoriya-kazahstana", kind: MANDATORY },
  { name: "Мат. грамотность", href: "/ent/matematicheskaya-gramotnost", kind: MANDATORY },
  { name: "Грамотность чтения", href: "/probnyy-ent", kind: MANDATORY },
  { name: "Математика", href: "/ent/matematika", kind: PROFILE },
  { name: "Физика", href: "/ent/fizika", kind: PROFILE },
  { name: "Информатика", href: "/ent/informatika", kind: PROFILE },
  { name: "Химия", href: "/ent/himiya", kind: PROFILE },
  { name: "Биология", href: "/ent/biologiya", kind: PROFILE },
  { name: "География", href: "/ent/geografiya", kind: PROFILE },
  { name: "Английский язык", href: "/ent/anglijskij-yazyk", kind: TOPIC_TESTS },
  { name: "Всемирная история", href: "/ent/vsemirnaya-istoriya", kind: TOPIC_TESTS },
  { name: "Русский язык", href: "/ent/russkij-yazyk", kind: TOPIC_TESTS },
]

export function Subjects() {
  return (
    <section id="subjects" className="border-b border-border/60">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24">
        <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">Предметы ЕНТ</h2>
        <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground">
          Обязательные и профильные предметы входят в полный пробный ЕНТ. По остальным есть тесты по темам с ответами и
          разбором.
        </p>
        <div className="mt-10 grid gap-10 md:grid-cols-3">
          {[MANDATORY, PROFILE, TOPIC_TESTS].map((kind) => (
            <div key={kind}>
              <h3 className="font-semibold">{kind}</h3>
              <ul className="mt-3 divide-y divide-border border-y border-border">
                {subjects
                  .filter((subject) => subject.kind === kind)
                  .map((subject) => (
                    <li key={subject.name}>
                      <Link href={subject.href} className="group flex min-h-12 items-center justify-between gap-3 py-2.5">
                        <span className="group-hover:underline">{subject.name}</span>
                        <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
