"use client"

import { ENT_TOTAL_MAX } from "@bilimland/shared"
import { useT } from "@/components/admission/chance"
import { ScoreScale } from "@/components/score/score-scale"
import type { ChanceProgram } from "@/lib/api/types"

/** Сумма введённых баллов на шкале; цель — проходной выбранной специальности. */
export function ScoreTotal({ total, program }: { total: number; program: ChanceProgram | null }) {
  const t = useT()
  const cutoff = program?.displayedMinScore ?? null
  return (
    <div className="mb-4 flex flex-col gap-1" data-no-translate>
      <p className="text-4xl font-semibold leading-none tabular-nums">
        {total}
        <span className="text-base font-normal text-muted-foreground"> / {ENT_TOTAL_MAX}</span>
      </p>
      <ScoreScale score={total} goal={cutoff} goalLabel={t("проходной", "өту балы")} />
      {program && cutoff != null && (
        <p className="text-xs text-muted-foreground">
          {t("Самый низкий проходной по специальности", "Мамандық бойынша ең төменгі өту балы")}: {program.programCode}{" "}
          {program.programName}
        </p>
      )}
    </div>
  )
}
