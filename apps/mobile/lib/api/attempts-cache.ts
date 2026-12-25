import { mutate } from "swr"

/** Lists and totals that change when a test starts or ends. */
const isAttemptsKey = (key: unknown) =>
  typeof key === "string" &&
  (key.startsWith("/tests/sessions?") || key.startsWith("/tests/mistakes/") || key.startsWith("/users/me/stats"))

/** Screens stay mounted under the current one, and SWR does not know when an app screen gets focus. */
export const revalidateAttempts = () => void mutate(isAttemptsKey)

/** After a test ended: the old lists would lead back into it. */
export const forgetAttempts = () => void mutate(isAttemptsKey, undefined, { revalidate: true })
