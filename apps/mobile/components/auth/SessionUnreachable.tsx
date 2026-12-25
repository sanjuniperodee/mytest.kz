import { MaterialCommunityIcons } from "@expo/vector-icons"
import { useCallback, useEffect, useRef, useState } from "react"
import { AppState, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/api/auth-context"
import { useTr } from "@/lib/i18n/use-tr"
import { fonts } from "@/lib/theme/fonts"
import { useAppTheme } from "@/lib/theme/provider"

/** The student is signed in on this device, but the server did not answer. */
export function SessionUnreachable() {
  const { colors } = useAppTheme()
  const tr = useTr()
  const { refresh, signOut } = useAuth()
  const [isBusy, setIsBusy] = useState(false)
  const isRunning = useRef(false)

  const retry = useCallback(async () => {
    if (isRunning.current) return
    isRunning.current = true
    setIsBusy(true)
    try {
      await refresh()
    } finally {
      isRunning.current = false
      setIsBusy(false)
    }
  }, [refresh])

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void retry()
    })
    return () => subscription.remove()
  }, [retry])

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <MaterialCommunityIcons name="cloud-off-outline" size={36} color={colors.mutedForeground} />
      <View accessibilityRole="alert" style={styles.texts}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {tr("Нет связи с сервером", "Серверге қосылу мүмкін болмады")}
        </Text>
        <Text style={[styles.text, { color: colors.mutedForeground }]}>
          {tr(
            "Вход в аккаунт сохранён. Проверь интернет и попробуй ещё раз.",
            "Аккаунтқа кіруің сақталған. Интернетті тексеріп, қайта көр.",
          )}
        </Text>
      </View>
      <View style={styles.actions}>
        <Button fullWidth disabled={isBusy} onPress={() => void retry()}>
          {isBusy ? tr("Подключаемся…", "Қосылуда…") : tr("Повторить", "Қайталау")}
        </Button>
        <Button fullWidth variant="ghost" onPress={signOut}>
          {tr("Выйти из аккаунта", "Аккаунттан шығу")}
        </Button>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20, padding: 24 },
  texts: { gap: 8, maxWidth: 360 },
  title: { fontSize: 20, lineHeight: 26, textAlign: "center", fontFamily: fonts.sansSemi },
  text: { fontSize: 15, lineHeight: 22, textAlign: "center", fontFamily: fonts.sans },
  actions: { width: "100%", maxWidth: 360, gap: 8 },
})
