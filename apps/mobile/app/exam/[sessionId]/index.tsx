import { useEffect, useMemo } from "react"
import { Alert, StyleSheet, View } from "react-native"
import { router, useLocalSearchParams } from "expo-router"
import { ExamPlayer } from "@/components/exam/ExamPlayer"
import { ExamOverlay } from "@/components/exam/ExamOverlay"
import { SessionLoadError } from "@/components/exam/SessionLoadError"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { forgetAttempts } from "@/lib/api/attempts-cache"
import { useAuth } from "@/lib/api/auth-context"
import { flattenSessionQuestions } from "@/lib/api/test-session"
import { clearLastQuestionIndex } from "@/lib/exam/session-question-index"
import { useExamSession } from "@/lib/exam/use-exam-session"
import { useUiLocale } from "@/lib/i18n/ui"
import { useTr } from "@/lib/i18n/use-tr"
import { useAppTheme } from "@/lib/theme/provider"

export default function ExamSessionRoute() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>()
  return sessionId ? <ExamSessionScreen key={sessionId} sessionId={sessionId} /> : null
}

function ExamSessionScreen({ sessionId }: { sessionId: string }) {
  const { colors } = useAppTheme()
  const { user, isLoading: isAuthLoading, isAuthenticated, isUnreachable, refresh } = useAuth()
  const { locale } = useUiLocale()
  const tr = useTr()
  const exam = useExamSession(sessionId)
  const { session, loadError, reload, discardLocal } = exam
  const questions = useMemo(() => (session ? flattenSessionQuestions(session, locale) : []), [session, locale])
  const isOver = session !== undefined && session.status !== "in_progress"
  const userId = user?.id

  useEffect(() => {
    if (!isOver) return
    void clearLastQuestionIndex(userId, sessionId)
    void discardLocal().then((lost) => {
      if (lost === 0) return
      Alert.alert(
        tr("Тест завершён", "Тест аяқталды"),
        tr(
          `Ответы, которые не успели дойти до сервера, не вошли в результат: ${lost}`,
          `Серверге жетпеген жауаптар нәтижеге кірмеді: ${lost}`,
        ),
      )
    })
    forgetAttempts()
    void refresh() // the attempts left are part of the profile
    router.replace(`/exam/${sessionId}/review`)
  }, [isOver, discardLocal, refresh, sessionId, tr, userId])

  if (!isAuthLoading && !isAuthenticated && !isUnreachable) {
    return (
      <View style={[styles.wrap, { backgroundColor: colors.background }]}>
        <ExamOverlay
          icon="account-lock-outline"
          title={tr("Нужно войти снова", "Қайта кіру керек")}
          text={tr(
            "Вход устарел. Твои ответы сохранены: войди и продолжи тест.",
            "Кіру мерзімі өтті. Жауаптарың сақталған: кіріп, тестті жалғастыр.",
          )}
        >
          <Button fullWidth onPress={() => router.replace("/login")}>
            {tr("Войти", "Кіру")}
          </Button>
        </ExamOverlay>
      </View>
    )
  }

  if (session && !isOver && questions.length > 0) {
    return <ExamPlayer session={session} questions={questions} exam={exam} />
  }

  if (loadError || (session && !isOver)) {
    return (
      <View style={[styles.wrap, styles.center, { backgroundColor: colors.background }]}>
        <SessionLoadError
          title={tr("Не удалось открыть тест", "Тестті ашу мүмкін болмады")}
          error={loadError}
          onRetry={() => void reload()}
        />
      </View>
    )
  }

  return (
    <View
      accessibilityLabel={tr("Загружаем тест", "Тест жүктелуде")}
      style={[styles.wrap, { backgroundColor: colors.background }]}
    >
      <Skeleton height={14} width="50%" />
      <Skeleton height={128} radius={12} />
      <Skeleton height={14} />
      <Skeleton height={14} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, gap: 16 },
  center: { justifyContent: "center" },
})
