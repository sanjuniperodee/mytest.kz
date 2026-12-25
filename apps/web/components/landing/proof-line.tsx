"use client"

import { useLandingProof } from "@/lib/api/landing"

/** Одна строка с настоящими числами вместо отдельного блока; пока они не загрузились, места не меняет. */
export function LandingProofLine() {
  const { data } = useLandingProof()
  return (
    <p className="mt-8 min-h-5 text-sm text-muted-foreground">
      {data?.completedTrials != null && (
        <span className="animate-fade">
          Уже завершено тестов: <span className="font-semibold text-foreground">{data.completedTrials.toLocaleString("ru-RU")}</span>
        </span>
      )}
    </p>
  )
}
