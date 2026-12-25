import assert from "node:assert/strict"
import { test } from "node:test"
import { findReleaseBlockers } from "./release-blockers.mjs"

const legal = `export const SUPPORT_PHONE = "+7 (701) 234-56-78"
legalName: "ТОО «Пример»", bin: "123456789012"`
const env = {
  EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: "123456789012-abc123def456.apps.googleusercontent.com",
}

test("a build with real details and client ids has no blockers", () => {
  assert.deepEqual(findReleaseBlockers({ legal, env }), [])
})

test("placeholder phone and company details block the release in both languages", () => {
  assert.equal(findReleaseBlockers({ legal: legal.replace("234-56-78", "000-00-00"), env }).length, 1)
  for (const placeholder of ["Реквизиты компании уточняются", "уточняется", "Компания реквизиттері нақтылануда"]) {
    const found = findReleaseBlockers({ legal: `${legal}\nlegalName: "${placeholder}"`, env })
    assert.equal(found.length, 1, placeholder)
    assert.match(found[0], /legal-content\.ts/)
  }
})

test("a missing, empty or sample Google client id blocks the release", () => {
  const name = "EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID"
  for (const value of [undefined, "", "YOUR_ANDROID_CLIENT_ID.apps.googleusercontent.com"]) {
    const found = findReleaseBlockers({ legal, env: { ...env, [name]: value } })
    assert.equal(found.length, 1, String(value))
    assert.match(found[0], new RegExp(name))
  }
})

test("every blocker is listed at once", () => {
  assert.equal(findReleaseBlockers({ legal: 'phone "000-00-00" bin: "уточняется"', env: {} }).length, 3)
})
