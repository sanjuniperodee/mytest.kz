const GOOGLE_CLIENT_ID = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/

/** Things only the owner can fill in. A build without them would reach the stores broken, so all are listed. */
export function findReleaseBlockers({ legal, env }) {
  const blockers = []
  if (/000-00-00/.test(legal)) {
    blockers.push("Телефон поддержки — заглушка 000-00-00: SUPPORT_PHONE в apps/web/lib/legal-content.ts и копии lib/legal/content.ts")
  }
  if (/уточня[ею]тся|нақтылануда/i.test(legal)) {
    blockers.push(
      "Реквизиты компании — заглушки «уточняется» (название, БИН, ИИК, БИК, банк; ru и kk): apps/web/lib/legal-content.ts и копия lib/legal/content.ts",
    )
  }
  // iOS has no Google sign-in on purpose (App Store guideline 4.8), and the web client id is not used in store builds.
  if (!GOOGLE_CLIENT_ID.test(env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim() ?? "")) {
    blockers.push(
      "Нет EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID в eas.json → build.production.env: вход через Google на Android будет скрыт",
    )
  }
  return blockers
}
