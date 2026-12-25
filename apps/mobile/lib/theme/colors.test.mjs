import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { darkColors, lightColors } from "./colors.ts"

const css = await readFile(new URL("../../../web/app/globals.css", import.meta.url), "utf8")

function webTokens(selector) {
  const start = css.indexOf(`\n${selector} {`)
  const block = css.slice(start, css.indexOf("\n}", start))
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+): oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g)].map(([, name, l, c, h]) => [
      name,
      oklchToHex(Number(l), Number(c), Number(h)),
    ]),
  )
}

/** CSS Color 4: OKLCH → OKLab → linear sRGB → sRGB, clipped to the gamut. */
function oklchToHex(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ]
  const channel = (value) => {
    const v = Math.min(1, Math.max(0, value))
    const encoded = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055
    return Math.round(encoded * 255).toString(16).padStart(2, "0")
  }
  return `#${linear.map(channel).join("")}`.toUpperCase()
}

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)

for (const [selector, colors] of [
  [":root", lightColors],
  [".dark", darkColors],
]) {
  test(`${selector}: the app has the colours of the website`, () => {
    const web = webTokens(selector)
    const expected = Object.fromEntries(Object.keys(colors).map((name) => [name, web[kebab(name)]]))
    assert.deepEqual(colors, expected)
  })
}
