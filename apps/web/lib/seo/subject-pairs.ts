/**
 * Фильтр таблиц проходных баллов по паре профильных предметов и тексту. Чистые функции:
 * их используют и серверные таблицы, и клиентский `RowFilter`.
 */
import type { SeoLang, SeoProgram } from "./grant-cutoffs"

type ProgramSubjects = Pick<SeoProgram, "subjects" | "subjectsKk">

export interface SubjectPairOption {
  key: string
  label: string
}

const normalize = (text: string) => text.toLocaleLowerCase("ru").replaceAll("ё", "е").replace(/\s+/g, " ").trim()

/** Дефис внутри названия не разделитель: делим только по тире с пробелами вокруг. */
const pairParts = (pair: string) => pair.split(/\s+[-–—]\s+/).map((part) => part.trim())

/** Один ключ на пару независимо от порядка предметов, регистра, пробелов и вида тире. */
export function subjectPairKey(pair: string): string {
  return pairParts(pair).map(normalize).sort().join("+")
}

export function programPairKeys(program: ProgramSubjects): string[] {
  return [...new Set(program.subjects.map(subjectPairKey))]
}

/** Пары, которые принимает хотя бы одна из программ. Ключ всегда по русскому названию. */
export function subjectPairOptions(programs: ProgramSubjects[], lang: SeoLang): SubjectPairOption[] {
  const labels = new Map<string, string>()
  for (const program of programs) {
    program.subjects.forEach((pair, i) => {
      const key = subjectPairKey(pair)
      if (labels.has(key)) return
      const shown = (lang === "kk" && program.subjectsKk[i]) || pair
      // «Творческий экзамен - Творческий экзамен» показываем один раз.
      labels.set(key, [...new Set(pairParts(shown))].join(" – "))
    })
  }
  return [...labels].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label, lang))
}

/** Строка видна, если в тексте есть все слова запроса и она принимает выбранную пару (`""` — любую). */
export function matchesRow(row: { text: string; pairs: string[] }, query: string, pair: string): boolean {
  const text = normalize(row.text)
  return (
    (pair === "" || row.pairs.includes(pair)) &&
    normalize(query)
      .split(" ")
      .every((word) => text.includes(word))
  )
}
