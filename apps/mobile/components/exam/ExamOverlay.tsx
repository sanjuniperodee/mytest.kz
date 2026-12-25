import { MaterialCommunityIcons } from "@expo/vector-icons"
import type { ComponentProps, ReactNode } from "react"
import { StyleSheet, Text, View } from "react-native"
import { Card } from "@/components/ui/card"
import { fonts } from "@/lib/theme/fonts"
import { useAppTheme } from "@/lib/theme/provider"

/**
 * Covers the whole exam while it is stopped. A plain view, not a Modal: iOS does not present
 * a Modal while another one (calculator, question list) is still closing.
 */
export function ExamOverlay({
  icon,
  title,
  text,
  children,
}: {
  icon: ComponentProps<typeof MaterialCommunityIcons>["name"]
  title: string
  text: string
  children?: ReactNode
}) {
  const { colors } = useAppTheme()
  return (
    <View accessibilityViewIsModal style={[styles.overlay, { backgroundColor: colors.background }]}>
      <Card style={styles.card}>
        <View style={[styles.icon, { backgroundColor: colors.secondary }]}>
          <MaterialCommunityIcons name={icon} size={28} color={colors.foreground} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>
        <Text accessibilityLiveRegion="polite" style={[styles.text, { color: colors.mutedForeground }]}>
          {text}
        </Text>
        {children}
      </Card>
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 420, padding: 28, alignItems: "center", gap: 14 },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, fontFamily: fonts.sansSemi, textAlign: "center" },
  text: { fontSize: 14, textAlign: "center", lineHeight: 20 },
})
