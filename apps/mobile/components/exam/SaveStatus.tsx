import { MaterialCommunityIcons } from "@expo/vector-icons"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import type { OutboxState } from "@/lib/exam/answer-outbox"
import { useTr } from "@/lib/i18n/use-tr"
import { accentPalette } from "@/lib/theme/accents"
import { fonts } from "@/lib/theme/fonts"
import { useAppTheme } from "@/lib/theme/provider"

/** Where the student's answers are right now. Always in the same place. */
export function SaveStatus({
  state,
  hasAnswers,
  onRetry,
}: {
  state: OutboxState
  hasAnswers: boolean
  onRetry: () => void
}) {
  const { colors, resolved } = useAppTheme()
  const tr = useTr()
  const palette = accentPalette(resolved)
  const isCalm = state === "saved" || state === "saving"
  const color = isCalm ? colors.mutedForeground : palette.amber.fg

  const text = {
    saved: hasAnswers ? tr("Сохранено", "Сақталды") : tr("Ответы сохраняются сами", "Жауаптар өздігінен сақталады"),
    saving: tr("Сохраняем…", "Сақталуда…"),
    offline: tr(
      "Нет сети — ответ сохранится, когда связь вернётся",
      "Желі жоқ — байланыс қалпына келгенде жауап сақталады",
    ),
    retrying: tr("Ответ ещё не сохранён — пробуем снова", "Жауап әлі сақталған жоқ — қайта көріп жатырмыз"),
    stalled: tr("Ответ не сохранён.", "Жауап сақталмады."),
  }[state]

  return (
    <View style={styles.row}>
      {state === "saving" ? (
        <ActivityIndicator size="small" color={color} style={styles.spinner} />
      ) : (
        <MaterialCommunityIcons
          name={state === "saved" ? "check" : state === "retrying" ? "refresh" : "cloud-off-outline"}
          size={14}
          color={state === "saved" ? palette.emerald.fg : color}
        />
      )}
      {/* Every answer passes through «saving» and «saved»: only trouble is worth announcing. */}
      <Text accessibilityLiveRegion={isCalm ? "none" : "polite"} style={[styles.text, { color }]}>
        {text}
      </Text>
      {state === "stalled" ? (
        <Pressable accessibilityRole="button" hitSlop={12} onPress={onRetry}>
          <Text style={[styles.text, styles.link, { color }]}>{tr("Повторить", "Қайталау")}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 20 },
  spinner: { transform: [{ scale: 0.7 }], width: 14, height: 14 },
  text: { fontSize: 12, lineHeight: 16, flexShrink: 1, fontFamily: fonts.sans },
  link: { fontFamily: fonts.sansSemi, textDecorationLine: "underline" },
})
