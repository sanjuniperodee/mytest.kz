import type { PublicMonetizationConfig } from "@bilimland/shared"
import useSWR from "swr"
import type { FreePeriodDays } from "./free-attempts"

/** How often the free ENT comes back is set in the admin panel: never hard-code it. */
export function useFreePeriod(): FreePeriodDays {
  const { data } = useSWR<PublicMonetizationConfig>("/public/monetization", { dedupingInterval: 5 * 60_000 })
  return data?.freeTier.periodDays ?? null
}
