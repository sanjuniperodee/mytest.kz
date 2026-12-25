import { MaterialCommunityIcons } from "@expo/vector-icons"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native"
import { router } from "expo-router"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Calculator } from "@/components/exam/Calculator"
import { ExamOverlay } from "@/components/exam/ExamOverlay"
import { ExamQuestionContent } from "@/components/exam/ExamQuestionContent"
import { ExamQuestionGrid } from "@/components/exam/ExamQuestionGrid"
import { ExamTimer, formatHMS } from "@/components/exam/ExamTimer"
import { QuestionAppealButton, upsertAppeal } from "@/components/exam/QuestionAppeal"
import { SaveStatus } from "@/components/exam/SaveStatus"
import { Button } from "@/components/ui/button"
import { LogoMark } from "@/components/ui/logo-mark"
import { useAuth } from "@/lib/api/auth-context"
import type { FlatSessionQuestion } from "@/lib/api/test-session"
import type { QuestionAppeal } from "@/lib/api/types"
import {
  EXAM_SIDEBAR_WIDTH,
  EXAM_WIDE_BREAKPOINT,
  EXAM_SIDEBAR_GRID_INNER,
} from "@/lib/exam/layout"
import { readLastQuestionIndex, writeLastQuestionIndex } from "@/lib/exam/session-question-index"
import type { ExamActionResult, ExamFailure, ExamSession, useExamSession } from "@/lib/exam/use-exam-session"
import { useFinishOnTimeout } from "@/lib/exam/use-finish-on-timeout"
import { useUiLocale } from "@/lib/i18n/ui"
import { useTr } from "@/lib/i18n/use-tr"
import { fonts } from "@/lib/theme/fonts"
import { useAppTheme } from "@/lib/theme/provider"

const LG = EXAM_WIDE_BREAKPOINT
const SIDEBAR_W = EXAM_SIDEBAR_WIDTH

const NO_SELECTION: string[] = []

type OpenPanel = "questions" | "finish" | "calculator" | null

/** The running exam. Rendered only for a loaded session that is still in progress. */
export function ExamPlayer({
  session,
  questions,
  exam,
}: {
  session: ExamSession
  questions: FlatSessionQuestion[]
  exam: ReturnType<typeof useExamSession>
}) {
  const { colors } = useAppTheme()
  const { width: winW, height: winH } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const isWide = winW >= LG
  const navGridInner = Math.max(240, winW - 80)
  const { user } = useAuth()
  const { locale } = useUiLocale()
  const tr = useTr()
  const { answers, saveState, unsentCount, rejected, selectAnswer, pause, resume, finish, patch } = exam

  const [activeIdx, setActiveIdx] = useState(0)
  /** The position is written only after the saved one was read, so the initial 0 cannot overwrite it. */
  const [isPositionRead, setIsPositionRead] = useState(false)
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null)
  const [busy, setBusy] = useState<"pause" | "resume" | "finish" | null>(null)
  const [failure, setFailure] = useState<ExamFailure | null>(null)
  /** Bottom sheet “Все вопросы”: measured header + scroll content height — avoid ScrollView % height white gap */
  const [navSheetHdrH, setNavSheetHdrH] = useState(0)
  const [navScrollContentH, setNavScrollContentH] = useState(0)
  const timeout = useFinishOnTimeout(finish, exam.confirmTimeUp)

  const total = questions.length
  const current = questions[Math.min(activeIdx, total - 1)]
  const isPaused = Boolean(session.isPaused)
  const isBlocked = isPaused || timeout.isTimeUp
  const answered = questions.filter((question) => (answers[question.id]?.length ?? 0) > 0).length
  const progress = Math.round((answered / total) * 100)
  const rejectedIdx = questions.findIndex((question) => rejected.includes(question.id))
  const selected = useMemo(() => [...(answers[current.id] ?? NO_SELECTION)], [answers, current.id])
  const userId = user?.id

  useEffect(() => {
    let isCancelled = false
    void readLastQuestionIndex(userId, session.id, total).then((index) => {
      if (isCancelled) return
      setActiveIdx(index)
      setIsPositionRead(true)
    })
    return () => {
      isCancelled = true
    }
  }, [session.id, total, userId])

  useEffect(() => {
    if (isPositionRead) void writeLastQuestionIndex(userId, session.id, activeIdx)
  }, [activeIdx, isPositionRead, session.id, userId])

  const showPanel = (panel: OpenPanel) => {
    setFailure(null)
    setOpenPanel(panel)
  }

  const run = async (kind: "pause" | "resume" | "finish", action: () => Promise<ExamActionResult>) => {
    setBusy(kind)
    setFailure(null)
    const result = await action()
    setBusy(null)
    if (!result.ok) setFailure(result.reason)
  }

  const chooseRef = useRef<(optionId: string) => void>(() => undefined)
  useEffect(() => {
    chooseRef.current = (optionId) => {
      const chosen = answers[current.id] ?? NO_SELECTION
      if (!current.multiSelect) selectAnswer(current.id, [optionId])
      else if (chosen.includes(optionId)) selectAnswer(current.id, chosen.filter((id) => id !== optionId))
      else if (!current.maxSelections || chosen.length < current.maxSelections) {
        selectAnswer(current.id, [...chosen, optionId])
      }
    }
  }, [answers, current, selectAnswer])
  const onOptionPress = useCallback((optionId: string) => chooseRef.current(optionId), [])

  const onAppealSaved = (saved: QuestionAppeal) =>
    patch((latest) => ({ ...latest, appeals: upsertAppeal(latest.appeals ?? [], saved) }))

  const failureText =
    failure === "offline"
      ? tr("Нет сети. Проверь интернет и попробуй ещё раз.", "Желі жоқ. Интернетті тексеріп, қайта көр.")
      : failure === "unsent"
        ? tr(
            `Ещё не сохранено ответов: ${unsentCount}. Они остаются на этом устройстве — попробуй ещё раз.`,
            `Әлі сақталмаған жауаптар: ${unsentCount}. Олар осы құрылғыда тұр — қайта көр.`,
          )
        : failure
          ? tr("Сервер не ответил. Попробуй ещё раз.", "Сервер жауап бермеді. Қайта көр.")
          : null
  const failureNote = failureText ? (
    <Text accessibilityRole="alert" style={[styles.failure, { color: colors.destructive }]}>
      {failureText}
    </Text>
  ) : null

  const finishLabel = tr("Завершить", "Аяқтау")
  const outlineBtnStyle = [styles.headerOutlineBtn, { borderColor: colors.border, backgroundColor: colors.card }]
  const primaryBtnStyle = [styles.headerPrimaryBtn, { backgroundColor: colors.foreground }]

  const navSheetMaxH = winH * 0.88
  const navHdrFallback = 88
  const hdrForNavScroll = navSheetHdrH > 0 ? navSheetHdrH : navHdrFallback
  const navScrollMax = Math.max(160, navSheetMaxH - hdrForNavScroll - 40)
  const navScrollNeedsCap = navScrollContentH > navScrollMax

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={styles.fill}
        accessibilityElementsHidden={isBlocked}
        importantForAccessibility={isBlocked ? "no-hide-descendants" : "auto"}
      >
        <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
          <Pressable
            onPress={() => router.replace("/dashboard")}
            style={styles.headerLeft}
            accessibilityRole="button"
            accessibilityLabel={tr("В кабинет", "Кабинетке")}
          >
            <LogoMark size={32} />
          </Pressable>
          <View style={styles.headerRight}>
            <ExamTimer
              deadlineMs={exam.deadlineMs}
              pausedSeconds={isPaused ? (session.timeRemaining ?? 0) : null}
              onTimeUp={timeout.onTimeUp}
            />
            <Pressable
              onPress={() => void run("pause", pause)}
              disabled={busy !== null || isBlocked}
              style={[outlineBtnStyle, busy === "pause" && { opacity: 0.5 }]}
              accessibilityRole="button"
              accessibilityLabel={tr("Пауза", "Кідірту")}
            >
              <MaterialCommunityIcons name="pause" size={18} color={colors.foreground} />
            </Pressable>
            <Pressable
              onPress={() => showPanel("calculator")}
              style={outlineBtnStyle}
              accessibilityRole="button"
              accessibilityLabel={tr("Калькулятор", "Калькулятор")}
            >
              <MaterialCommunityIcons name="calculator-variant" size={18} color={colors.foreground} />
            </Pressable>
            {!isWide ? (
              <Pressable
                onPress={() => showPanel("questions")}
                style={[outlineBtnStyle, styles.headerNavCombo]}
                accessibilityRole="button"
                accessibilityLabel={tr(
                  `Все вопросы, отвечено ${answered} из ${total}`,
                  `Барлық сұрақтар, жауап берілгені: ${answered} / ${total}`,
                )}
              >
                <MaterialCommunityIcons name="format-list-checks" size={18} color={colors.foreground} />
                <Text style={[styles.headerNavNums, { color: colors.foreground }]}>
                  {answered}/{total}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => showPanel("finish")}
              style={primaryBtnStyle}
              accessibilityRole="button"
              accessibilityLabel={finishLabel}
            >
              <MaterialCommunityIcons name="flag-outline" size={18} color={colors.background} />
              {winW >= 640 ? (
                <Text style={[styles.headerFinishTxt, { color: colors.background }]}>{finishLabel}</Text>
              ) : null}
            </Pressable>
          </View>
        </View>

        <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
          <View style={[styles.progressFill, { width: `${progress}%`, backgroundColor: colors.foreground }]} />
        </View>

        <View style={styles.mainRow}>
          <View style={styles.mainCol}>
            <ScrollView
              style={styles.mainScroll}
              contentContainerStyle={{
                paddingHorizontal: 16,
                paddingTop: 24,
                paddingBottom: 24,
                maxWidth: isWide ? undefined : 896,
                alignSelf: "center",
                width: "100%",
              }}
              keyboardShouldPersistTaps="handled"
            >
              <ExamQuestionContent
                activeIdx={activeIdx}
                total={total}
                question={current}
                selectedIds={selected}
                locale={locale}
                colors={colors}
                onOptionPress={onOptionPress}
              />
              {/* Its own sheet would stay on top of the overlay. */}
              {isBlocked ? null : (
                <View style={styles.appealRow}>
                  <QuestionAppealButton
                    sessionId={session.id}
                    questionId={current.id}
                    appeal={session.appeals?.find((item) => item.questionId === current.id) ?? null}
                    onSaved={onAppealSaved}
                  />
                </View>
              )}
            </ScrollView>

            <View
              style={[
                styles.bottomNavBar,
                {
                  borderTopColor: colors.border,
                  backgroundColor: colors.background,
                  paddingBottom: Math.max(insets.bottom, 10),
                },
              ]}
            >
              <View style={styles.statusRow}>
                <SaveStatus state={saveState} hasAnswers={answered > 0} onRetry={exam.retrySaving} />
                {rejectedIdx >= 0 ? (
                  <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setActiveIdx(rejectedIdx)}>
                    <Text style={[styles.failure, { color: colors.destructive }]}>
                      {tr(
                        `Сервер не принял ответ на вопрос ${rejectedIdx + 1}. Ответь ещё раз`,
                        `Сервер ${rejectedIdx + 1}-сұрақтың жауабын қабылдамады. Қайта жауап бер`,
                      )}
                    </Text>
                  </Pressable>
                ) : null}
                {openPanel === null ? failureNote : null}
              </View>
              <View style={styles.bottomNavInner}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setActiveIdx((i) => Math.max(0, i - 1))}
                  disabled={activeIdx === 0}
                  style={[
                    styles.bottomBtn,
                    styles.bottomBtnOutline,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      opacity: activeIdx === 0 ? 0.45 : 1,
                    },
                  ]}
                >
                  <MaterialCommunityIcons name="arrow-left" size={18} color={colors.foreground} />
                  <Text style={[styles.bottomBtnTxt, { color: colors.foreground }]}>{tr("Назад", "Артқа")}</Text>
                </Pressable>
                {activeIdx < total - 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setActiveIdx((i) => Math.min(total - 1, i + 1))}
                    style={[styles.bottomBtn, { backgroundColor: colors.foreground }]}
                  >
                    <Text style={[styles.bottomBtnTxt, { color: colors.background }]}>{tr("Далее", "Келесі")}</Text>
                    <MaterialCommunityIcons name="arrow-right" size={18} color={colors.background} />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => showPanel("finish")}
                    style={[styles.bottomBtn, { backgroundColor: colors.foreground }]}
                  >
                    <MaterialCommunityIcons name="flag-outline" size={18} color={colors.background} />
                    <Text style={[styles.bottomBtnTxt, { color: colors.background }]}>{finishLabel}</Text>
                  </Pressable>
                )}
              </View>
            </View>
          </View>

          {isWide ? (
            <View style={[styles.sidebar, { borderLeftColor: colors.border }]}>
              <ExamQuestionGrid
                flat={questions}
                answers={answers}
                activeIdx={activeIdx}
                onSelect={setActiveIdx}
                answered={answered}
                total={total}
                colors={colors}
                gridInnerWidth={EXAM_SIDEBAR_GRID_INNER}
              />
            </View>
          ) : null}
        </View>

      </View>

      <Calculator open={openPanel === "calculator" && !isBlocked} onClose={() => showPanel(null)} />

      <Modal
        visible={openPanel === "questions" && !isBlocked}
        transparent
        animationType="slide"
        onRequestClose={() => showPanel(null)}
      >
        <View style={styles.modalRoot}>
          <Pressable style={styles.modalBackdrop} onPress={() => showPanel(null)} />
          <View style={styles.modalBottomWrap} pointerEvents="box-none">
            <View style={[styles.navSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View
                onLayout={(e) => {
                  const h = Math.ceil(e.nativeEvent.layout.height)
                  if (h <= 0) return
                  setNavSheetHdrH((prev) => (Math.abs(h - prev) > 1 ? h : prev))
                }}
              >
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>{tr("Все вопросы", "Барлық сұрақтар")}</Text>
                <Text style={[styles.modalDesc, { color: colors.mutedForeground }]}>
                  {tr(`Отвечено ${answered} из ${total}`, `Жауап берілді: ${answered} / ${total}`)}
                </Text>
              </View>
              <ScrollView
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
                style={navScrollNeedsCap ? { maxHeight: navScrollMax } : undefined}
                contentContainerStyle={styles.navSheetScrollContent}
                onContentSizeChange={(_, h) => {
                  const rounded = Math.ceil(h)
                  if (rounded <= 0) return
                  setNavScrollContentH((prev) => (Math.abs(rounded - prev) > 1 ? rounded : prev))
                }}
              >
                <ExamQuestionGrid
                  flat={questions}
                  answers={answers}
                  activeIdx={activeIdx}
                  onSelect={(i) => {
                    setActiveIdx(i)
                    showPanel(null)
                  }}
                  answered={answered}
                  total={total}
                  colors={colors}
                  gridInnerWidth={navGridInner}
                />
              </ScrollView>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={openPanel === "finish" && !isBlocked}
        transparent
        animationType="fade"
        onRequestClose={() => busy === null && showPanel(null)}
      >
        <View style={styles.finishOverlay}>
          <Pressable style={StyleSheet.absoluteFillObject} onPress={() => busy === null && showPanel(null)} />
          <View style={[styles.finishSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text accessibilityRole="header" style={[styles.modalTitle, { color: colors.foreground }]}>
              {tr("Завершить тест?", "Тестті аяқтайсың ба?")}
            </Text>
            <Text style={[styles.finishDesc, { color: colors.mutedForeground }]}>
              {tr(
                `Отвечено ${answered} из ${total}. После завершения изменить ответы нельзя.`,
                `Жауап берілді: ${answered} / ${total}. Аяқтағаннан кейін жауаптарды өзгерту мүмкін емес.`,
              )}
            </Text>
            {failureNote}
            <View style={styles.finishActions}>
              <Button
                fullWidth
                disabled={busy !== null}
                onPress={() => void run("finish", finish)}
                icon={(color) =>
                  busy === "finish" ? (
                    <ActivityIndicator size="small" color={color} />
                  ) : (
                    <MaterialCommunityIcons name="check-circle-outline" size={18} color={color} />
                  )
                }
              >
                {busy === "finish"
                  ? tr("Завершаем…", "Аяқталуда…")
                  : failure
                    ? tr("Повторить", "Қайталау")
                    : finishLabel}
              </Button>
              <Button fullWidth variant="outline" disabled={busy !== null} onPress={() => showPanel(null)}>
                {tr("Продолжить тест", "Тестті жалғастыру")}
              </Button>
              {failure === "unsent" ? (
                <Button
                  fullWidth
                  variant="ghost"
                  disabled={busy !== null}
                  onPress={() => void run("finish", () => finish({ skipUnsent: true }))}
                >
                  {tr("Завершить без них", "Оларсыз аяқтау")}
                </Button>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      {timeout.isTimeUp ? (
        <ExamOverlay
          icon="timer-sand-complete"
          title={tr("Время вышло", "Уақыт аяқталды")}
          text={
            timeout.hasFailed
              ? tr(
                  "Пока не удаётся связаться с сервером. Пробуем снова сами — результат откроется, как только получится.",
                  "Әзірге серверге қосылу мүмкін болмай тұр. Өзіміз қайта көріп жатырмыз — нәтиже байланыс орнаған бойда ашылады.",
                )
              : tr("Завершаем тест и считаем результат…", "Тестті аяқтап, нәтижені есептеп жатырмыз…")
          }
        >
          <ActivityIndicator color={colors.mutedForeground} />
          {timeout.hasFailed ? (
            <>
              <Button fullWidth variant="outline" onPress={timeout.retryNow}>
                {tr("Повторить сейчас", "Қазір қайталау")}
              </Button>
              <Button fullWidth variant="ghost" onPress={() => router.replace("/dashboard")}>
                {tr("Выйти", "Шығу")}
              </Button>
            </>
          ) : null}
        </ExamOverlay>
      ) : isPaused ? (
        <ExamOverlay
          icon="pause"
          title={tr("Тест на паузе", "Тест паузада")}
          text={tr(
            "Время остановлено, вопросы скрыты. Продолжай, когда захочешь: отсчёт пойдёт с того же места.",
            "Уақыт тоқтатылды, сұрақтар жасырылды. Қалаған кезде жалғастыр: уақыт дәл сол жерден жүреді.",
          )}
        >
          {session.timeRemaining != null ? (
            <View style={[styles.pauseTime, { borderColor: colors.border, backgroundColor: colors.secondary }]}>
              <Text style={[styles.pauseTimeText, { color: colors.foreground }]}>{formatHMS(session.timeRemaining)}</Text>
            </View>
          ) : null}
          {failureNote}
          <Button
            fullWidth
            disabled={busy !== null}
            onPress={() => void run("resume", resume)}
            icon={(color) => <MaterialCommunityIcons name="play" size={18} color={color} />}
          >
            {tr("Продолжить тест", "Тестті жалғастыру")}
          </Button>
          <Button fullWidth variant="ghost" onPress={() => router.replace("/dashboard")}>
            {tr("Выйти", "Шығу")}
          </Button>
        </ExamOverlay>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  appealRow: { marginTop: 20 },
  statusRow: { maxWidth: 896, width: "100%", alignSelf: "center", gap: 4, marginBottom: 8 },
  failure: { fontSize: 13, lineHeight: 18, fontFamily: fonts.sansSemi },
  pauseTimeText: { fontSize: 18, fontFamily: fonts.sansSemi, fontVariant: ["tabular-nums"] },
  pauseTime: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 8 },
  header: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerOutlineBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
  },
  headerNavCombo: { flexDirection: "row", gap: 6 },
  headerNavNums: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  headerPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    minHeight: 40,
  },
  headerFinishTxt: { fontSize: 14, fontWeight: "600" },
  progressTrack: { height: 2, width: "100%" },
  progressFill: { height: 2 },
  mainRow: { flex: 1, flexDirection: "row" },
  mainCol: { flex: 1, minWidth: 0 },
  mainScroll: { flex: 1 },
  bottomNavBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    paddingHorizontal: 16,
  },
  bottomNavInner: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    alignItems: "center",
    maxWidth: 896,
    width: "100%",
    alignSelf: "center",
  },
  sidebar: {
    width: SIDEBAR_W,
    borderLeftWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 24,
  },
  bottomBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    minHeight: 44,
    flexShrink: 0,
  },
  bottomBtnOutline: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  bottomBtnTxt: { fontSize: 15, fontWeight: "600" },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  modalRoot: {
    flex: 1,
  },
  modalBottomWrap: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  navSheet: {
    width: "100%",
    borderRadius: 16,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    maxHeight: "88%",
  },
  navSheetScrollContent: {
    flexGrow: 0,
    paddingBottom: 4,
  },
  finishOverlay: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 24,
  },
  finishSheet: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 400,
    borderRadius: 16,
    padding: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontFamily: fonts.sansSemi },
  modalDesc: { fontSize: 14, marginTop: 8, lineHeight: 20 },
  finishDesc: { fontSize: 14, marginTop: 10, lineHeight: 22 },
  finishActions: { gap: 10, marginTop: 20 },
})
