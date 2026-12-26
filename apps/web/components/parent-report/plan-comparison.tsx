import type { PremiumFeatureKey } from "@bilimland/shared"
import { Check, Minus } from "lucide-react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ParentOffer } from "@/lib/parent-report-server"

type Copy = (ru: string, kk: string) => string
/** true — доступно, false — нет, строка — сколько. */
type Value = boolean | string
type Row = { label: string; free: Value; paid: Value }

function comparisonRows({ plans, freeTier, dailyPractice, premiumFeatures }: ParentOffer, t: Copy): Row[] {
  const rows: Row[] = []
  if (freeTier && plans.length > 0) {
    const count = freeTier.enabled ? freeTier.dailyEntAttempts : 0
    const unlimited = plans.every((p) => p.attemptsLimit == null && p.dailyLimit == null)
    rows.push({
      label: t("Полный пробный ЕНТ", "Толық ҰБТ сынағы"),
      free:
        count > 0 &&
        (freeTier.periodDays === 7 ? t(`${count} в неделю`, `аптасына ${count}`) : t(`${count} в день`, `күніне ${count}`)),
      paid: unlimited ? t("без лимита", "шектеусіз") : t("по условиям тарифа", "тариф шарты бойынша"),
    })
  }
  if (dailyPractice && premiumFeatures) {
    const { freeQuestions, paidQuestions } = dailyPractice
    // Пока «работа над ошибками» бесплатна, тренировка дня у всех без ограничения.
    const unlimited = t(`по ${paidQuestions} вопросов, сколько угодно`, `${paidQuestions} сұрақтан, шектеусіз`)
    rows.push({
      label: t("Тренировка дня", "Күнделікті жаттығу"),
      free: premiumFeatures.mistakesPractice
        ? freeQuestions > 0 && t(`${freeQuestions} вопросов в день`, `күніне ${freeQuestions} сұрақ`)
        : unlimited,
      paid: unlimited,
    })
  }
  if (premiumFeatures) {
    const labels: Record<PremiumFeatureKey, string> = {
      explanations: t("Объяснения к вопросам", "Сұрақтардың түсіндірмесі"),
      mistakesPractice: t("Работа над ошибками", "Қателермен жұмыс"),
      aiCoach: t("AI-разбор слабых тем", "Әлсіз тақырыптарды AI-талдау"),
      retake: t("Пересдача того же пробного", "Сол сынақты қайта тапсыру"),
    }
    for (const key of Object.keys(labels) as PremiumFeatureKey[]) {
      rows.push({ label: labels[key], free: !premiumFeatures[key], paid: true })
    }
  }
  return rows
}

/** Что меняет тариф по сравнению с бесплатным доступом — только из настроек монетизации. */
export function PlanComparison({ offer, t }: { offer: ParentOffer; t: Copy }) {
  const rows = comparisonRows(offer, t)
  if (rows.length === 0) return null
  const cell = (value: Value) =>
    typeof value === "string" ? (
      value
    ) : value ? (
      <>
        <Check className="mx-auto size-4 text-success" aria-hidden />
        <span className="sr-only">{t("есть", "бар")}</span>
      </>
    ) : (
      <>
        <Minus className="mx-auto size-4 text-muted-foreground" aria-hidden />
        <span className="sr-only">{t("нет", "жоқ")}</span>
      </>
    )

  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-2/5 pl-0 text-xs whitespace-normal">
            <span className="sr-only">{t("Возможность", "Мүмкіндік")}</span>
          </TableHead>
          <TableHead className="text-center text-xs whitespace-normal text-muted-foreground">
            {t("Сейчас бесплатно", "Қазір тегін")}
          </TableHead>
          <TableHead className="pr-0 text-center text-xs whitespace-normal">{t("С тарифом", "Тарифпен")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.label} className="hover:bg-transparent">
            <TableHead scope="row" className="h-auto py-2 pl-0 font-normal whitespace-normal">
              {row.label}
            </TableHead>
            <TableCell className="text-center text-muted-foreground whitespace-normal">{cell(row.free)}</TableCell>
            <TableCell className="pr-0 text-center font-medium whitespace-normal">{cell(row.paid)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
