import * as WebBrowser from "expo-web-browser"
import { StyleSheet, Text } from "react-native"
import type { QuestionSource as Source } from "@/lib/api/types"
import { useTr } from "@/lib/i18n/use-tr"
import { fonts } from "@/lib/theme/fonts"
import { useAppTheme } from "@/lib/theme/provider"

const OPENSTAX_CREDITS_URL = "https://my-test.kz/istochniki#openstax"

/** The CC BY 4.0 licence requires crediting OpenStax wherever its questions are shown. */
export function QuestionSource({ source }: { source: Source | null }) {
  const { colors } = useAppTheme()
  const tr = useTr()
  if (source !== "openstax") return null
  return (
    <Text
      accessibilityRole="link"
      onPress={() => void WebBrowser.openBrowserAsync(OPENSTAX_CREDITS_URL)}
      style={[styles.text, { color: colors.mutedForeground }]}
    >
      {tr("Источник: ", "Дереккөз: ")}
      <Text style={styles.link}>
        {tr(
          "адаптировано по учебникам OpenStax, CC BY 4.0",
          "OpenStax оқулықтары бойынша бейімделген, CC BY 4.0",
        )}
      </Text>
    </Text>
  )
}

const styles = StyleSheet.create({
  text: { fontSize: 12, lineHeight: 18, fontFamily: fonts.sans },
  link: { textDecorationLine: "underline" },
})
