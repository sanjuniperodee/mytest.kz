// The site is translated by a dictionary keyed by the exact Russian text, so any edited string
// silently falls back to Russian in the Kazakh interface. This test names such strings.
import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { ENT_PROFILE_PAIR_LABELS } from "../ent-profile-pairs.ts"
import { loadDictionary, uiStrings } from "./ui-strings.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))

/** Not covered on purpose. */
const SKIPPED = [
  /^app\/layout\.tsx$/, // JSON-LD only
  /^app\/(uat|ubt-otu-baly)\//, // written in Kazakh
  /^app\/(pay|progress)\//, // pages for parents: both languages are in the components
  /^app\/(ent|prohodnoj-ball-ent|istochniki)\//, // Russian SEO pages; their Kazakh versions are separate URLs
]

const { hasTranslation } = loadDictionary()
/** Kazakh-only letters mean the string is already Kazakh; single letters are drawings, not text. */
const needsTranslation = (text) => !/[әғқңөұүһі]/i.test(text) && text.length > 1

test("subject pairs built from the list of allowed profiles are translated", () => {
  assert.deepEqual(ENT_PROFILE_PAIR_LABELS.filter((label) => !hasTranslation(label)), [])
})

test("every Russian string of the interface has a Kazakh translation", () => {
  const files = globSync("{app,components}/**/*.tsx", { cwd: root }).filter((file) => !SKIPPED.some((re) => re.test(file)))
  assert.ok(files.length > 100, `only ${files.length} files found`)
  const missing = files.flatMap((file) =>
    uiStrings(readFileSync(`${root}/${file}`, "utf8"), file)
      .filter((text) => needsTranslation(text) && !hasTranslation(text))
      .map((text) => `${file}: ${text}`),
  )
  assert.deepEqual(missing, [], `Add these to lib/i18n/kk-additions.json:\n${missing.join("\n")}`)
})
