import { SEASON_PLAN_CODE } from "@bilimland/shared"

export type BillingReason =
    | "limit_exhausted"
    | "daily_limit"
    | "no_access"
    | "post_trial"
    | "premium_explanation"
    | "review_recovery"
    | "mistakes_practice"
    | "mistakes_subject_detail"
    | "daily_practice"
    | "retake"
    | "default"

export function normalizeBillingReason(value: string | null): BillingReason {
    if (
        value === "limit_exhausted" ||
        value === "daily_limit" ||
        value === "no_access" ||
        value === "post_trial" ||
        value === "premium_explanation" ||
        value === "review_recovery" ||
        value === "mistakes_practice" ||
        value === "mistakes_subject_detail" ||
        value === "daily_practice" ||
        value === "retake"
    ) {
        return value
    }
    return "default"
}

/**
 * Тарифы отличаются только сроком, поэтому питч продаёт результат (разбор, слабые
 * темы, план до гранта), а рекомендация — срок: сразу после теста лучше всего берут
 * короткий доступ «разобрать ошибки сейчас», в остальных случаях — сезон до ЕНТ.
 */
export function getBillingPitch(reason: BillingReason) {
    if (reason === "limit_exhausted" || reason === "no_access") {
        return {
            title: "Готовься по своим ошибкам, а не наугад",
            text: "Тариф открывает безлимитные пробные ЕНТ, объяснение к каждой ошибке, тренировку слабых тем и AI-план до цели.",
            recommendedPlan: SEASON_PLAN_CODE,
        }
    }
    if (reason === "daily_limit") {
        return {
            title: "Не жди следующего — продолжай сейчас",
            text: "С тарифом можно пройти ещё один пробный прямо сейчас и разобрать каждую ошибку.",
            recommendedPlan: SEASON_PLAN_CODE,
        }
    }
    if (reason === "premium_explanation") {
        return {
            title: "Не просто узнай ответ, а пойми ошибку",
            text: "Объяснение к каждому вопросу и тренировка на похожих задачах — самый быстрый способ не повторить ошибку на ЕНТ.",
            recommendedPlan: "starter",
        }
    }
    if (reason === "mistakes_practice") {
        return {
            title: "Преврати прошлые ошибки в короткую тренировку",
            text: "Собираем твои ошибки в мини-тесты по темам, чтобы закрывать слабые места и видеть рост балла.",
            recommendedPlan: "starter",
        }
    }
    if (reason === "daily_practice") {
        return {
            title: "Решай больше вопросов каждый день",
            text: "С тарифом в ежедневной тренировке больше вопросов — слабые темы закрываются быстрее.",
            recommendedPlan: "starter",
        }
    }
    if (reason === "mistakes_subject_detail") {
        return {
            title: "Тренируй только нужный предмет",
            text: "С тарифом можно собрать тренировку из ошибок по одному предмету и подтянуть именно его.",
            recommendedPlan: "starter",
        }
    }
    if (reason === "retake") {
        return {
            title: "Повтори ЕНТ и проверь рост",
            text: "С тарифом можно пересдать тот же пробный, сравнить результат и увидеть, какие темы ещё отнимают баллы.",
            recommendedPlan: "starter",
        }
    }
    if (reason === "post_trial" || reason === "review_recovery") {
        return {
            title: "Разбери ошибки, пока они свежие",
            text: "Мы знаем, где ты потерял баллы. Открой объяснения и тренировку именно этих тем — так баллы растут быстрее всего.",
            recommendedPlan: "starter",
        }
    }
    return {
        title: "Добери баллы до гранта",
        text: "Тест остаётся бесплатным. Тариф открывает то, что поднимает балл: разбор каждой ошибки, тренировку слабых тем и AI-план.",
        recommendedPlan: SEASON_PLAN_CODE,
    }
}
