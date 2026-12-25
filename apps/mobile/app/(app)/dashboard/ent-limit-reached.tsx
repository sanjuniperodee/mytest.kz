import { MaterialCommunityIcons } from "@expo/vector-icons"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { router, useLocalSearchParams } from "expo-router"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useAuth } from "@/lib/api/auth-context"
import { attemptsLeft, limitTitle, nextFreeSentence } from "@/lib/billing/free-attempts"
import { useFreePeriod } from "@/lib/billing/use-free-period"
import { useTr } from "@/lib/i18n/use-tr"
import { useAppTheme } from "@/lib/theme/provider"
import { fonts } from "@/lib/theme/fonts"
import { t, useUiLocale } from "@/lib/i18n/ui"

/** The server refused to start an ENT: say when the next free one comes and offer not to wait. */
export default function EntLimitReachedScreen() {
  const { colors } = useAppTheme()
  const { locale: ui } = useUiLocale()
  const tr = useTr()
  const { user } = useAuth()
  const period = useFreePeriod()
  const { kind, nextAllowedAt } = useLocalSearchParams<{ kind?: string; nextAllowedAt?: string }>()
  const mustWait = kind === "daily" || kind === "daily_limit"
  const access = user?.accessByExam?.find((item) => item.examSlug === "ent")
  const next = nextFreeSentence(nextAllowedAt || access?.nextAllowedAt, ui)

  const left = attemptsLeft(access)
  const isPaid = left?.kind === "paid" || left?.kind === "unlimited"
  const title = mustWait ? limitTitle(left, period, ui) : t("entLimitTitleTotal", ui)
  const offer = isPaid ? null : tr("С подпиской ждать не нужно.", "Жазылыммен күтудің қажеті жоқ.")
  const body = mustWait
    ? [next, offer].filter(Boolean).join(" ")
    : t("entLimitBodyTotal", ui)
  const reason = mustWait ? "daily_limit" : "limit_exhausted"

  return (
    <ScrollView contentContainerStyle={[styles.pad, { backgroundColor: colors.background }]}>
      <Pressable onPress={() => router.back()} style={styles.backRow} accessibilityRole="button">
        <MaterialCommunityIcons name="arrow-left" size={16} color={colors.mutedForeground} />
        <Text style={[styles.backText, { color: colors.mutedForeground }]}>{tr("Назад", "Артқа")}</Text>
      </Pressable>

      <Card style={styles.card}>
        <View style={[styles.iconWrap, { backgroundColor: colors.secondary }]}>
          <MaterialCommunityIcons name="calendar-clock-outline" size={28} color={colors.foreground} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>{body}</Text>
        <Button onPress={() => router.push(`/dashboard/billing?reason=${reason}` as never)}>
          {tr("Посмотреть подписку", "Жазылымды көру")}
        </Button>
        <Button variant="outline" onPress={() => router.replace("/dashboard/mistakes")}>
          {tr("Разобрать ошибки", "Қателерді талдау")}
        </Button>
      </Card>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 32, flexGrow: 1 },
  backRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 16, minHeight: 36 },
  backText: { fontSize: 14, fontFamily: fonts.sans },
  card: { padding: 20, gap: 12 },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  title: { fontSize: 20, fontFamily: fonts.sansSemi, lineHeight: 26 },
  body: { fontSize: 15, lineHeight: 22, fontFamily: fonts.sans },
})
