import { StyleSheet, Text } from "react-native"
import type { AccessByExamItem } from "@/lib/api/types"
import { attemptsLeft, freeAttemptText } from "@/lib/billing/free-attempts"
import { useFreePeriod } from "@/lib/billing/use-free-period"
import { useTr } from "@/lib/i18n/use-tr"
import { useUiLocale } from "@/lib/i18n/ui"
import { fonts } from "@/lib/theme/fonts"
import { useAppTheme } from "@/lib/theme/provider"

/** Under the start button: what this start costs a student without paid attempts. */
export function FreeAttemptNote({
  access,
  isExpress,
  isNewcomer,
}: {
  access: AccessByExamItem | undefined
  isExpress: boolean
  /** No finished ENT of any kind, so the first express is certainly still ahead. */
  isNewcomer: boolean
}) {
  const { colors } = useAppTheme()
  const { locale } = useUiLocale()
  const tr = useTr()
  const period = useFreePeriod()
  const left = attemptsLeft(access)
  if (!left || left.kind === "unlimited" || left.kind === "paid") return null

  // The server never counts the very first express against the free ENT, but does not say if it was taken.
  const expressRule = isExpress
    ? tr(
        "Первый экспресс бесплатный и не тратит бесплатный полный ЕНТ.",
        "Алғашқы экспресс тегін және тегін толық ҰБТ-ны жұмсамайды.",
      )
    : null
  const freeText = left.kind === "free" && !(isExpress && isNewcomer) ? freeAttemptText(left.free, period, locale) : null
  const text = [expressRule, freeText].filter(Boolean).join(" ")
  return text ? <Text style={[styles.text, { color: colors.mutedForeground }]}>{text}</Text> : null
}

const styles = StyleSheet.create({
  text: { fontSize: 13, lineHeight: 19, fontFamily: fonts.sans },
})
