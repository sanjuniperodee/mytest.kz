import type { AccessByExamItem, AccessLimit } from "../api/types"

/** null — the API did not say. */
export type AttemptCount = number | "unlimited" | null

function smaller(a: AttemptCount, b: AttemptCount): AttemptCount {
  if (a === null || b === null) return null
  if (a === "unlimited") return b
  if (b === "unlimited") return a
  return Math.min(a, b)
}

const remaining = (limit: AccessLimit): AttemptCount => (limit.isUnlimited ? "unlimited" : limit.remaining)

/**
 * Attempts left in all, and how many can start right now. Paid attempts are spent first; the free
 * quota is separate from them, so it is what counts once the paid ones are at zero.
 */
export function attemptCounts(
  access: Pick<AccessByExamItem, "total" | "daily" | "free"> | undefined,
): { left: AttemptCount; now: AttemptCount } {
  if (!access) return { left: null, now: null }
  const free = access.free?.remainingToday ?? 0
  const paidLeft = remaining(access.total)
  const paidNow = smaller(paidLeft, remaining(access.daily))
  return { left: paidLeft === 0 ? free : paidLeft, now: paidNow === 0 ? free : paidNow }
}
