import { MaterialCommunityIcons } from "@expo/vector-icons"
import { router } from "expo-router"
import { StyleSheet, Text } from "react-native"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { ApiError } from "@/lib/api/client"
import { useTr } from "@/lib/i18n/use-tr"
import { fonts } from "@/lib/theme/fonts"
import { useAppTheme } from "@/lib/theme/provider"

/** Shown only when there is nothing else to show: the test or its review has never been loaded. */
export function SessionLoadError({ title, error, onRetry }: { title: string; error: unknown; onRetry: () => void }) {
  const { colors } = useAppTheme()
  const tr = useTr()
  const status = error instanceof ApiError ? error.status : null
  const isMissing = status === 404
  const needsChannel = status === 403

  const text = isMissing
    ? tr("Такого теста нет или он принадлежит другому аккаунту.", "Мұндай тест жоқ немесе ол басқа аккаунтқа тиесілі.")
    : needsChannel
      ? tr("Чтобы открыть тест, нужна подписка на Telegram-канал.", "Тестті ашу үшін Telegram-арнаға жазылу қажет.")
      : !error
        ? tr("Тест пришёл без вопросов. Попробуй ещё раз.", "Тест сұрақтарсыз келді. Қайта көр.")
        : tr(
            "Твои ответы сохранены. Проверь интернет и попробуй ещё раз.",
            "Берген жауаптарың сақталған. Интернетті тексеріп, қайта көр.",
          )

  return (
    <Card style={styles.card}>
      <MaterialCommunityIcons name="alert-circle-outline" size={36} color={colors.destructive} />
      <Text accessibilityRole="alert" style={[styles.title, { color: colors.foreground }]}>
        {title}
      </Text>
      <Text style={[styles.text, { color: colors.mutedForeground }]}>{text}</Text>
      {isMissing ? null : (
        <Button fullWidth onPress={onRetry}>
          {tr("Повторить", "Қайталау")}
        </Button>
      )}
      {needsChannel ? (
        <Button fullWidth variant="outline" onPress={() => router.push("/dashboard/channel-gate")}>
          {tr("Проверить подписку", "Жазылымды тексеру")}
        </Button>
      ) : null}
      <Button fullWidth variant="ghost" onPress={() => router.replace("/dashboard/exams")}>
        {tr("К каталогу", "Каталогқа")}
      </Button>
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { width: "100%", maxWidth: 400, alignSelf: "center", padding: 28, alignItems: "center", gap: 12 },
  title: { fontSize: 17, fontFamily: fonts.sansSemi, textAlign: "center" },
  text: { fontSize: 14, textAlign: "center", lineHeight: 20, fontFamily: fonts.sans },
})
