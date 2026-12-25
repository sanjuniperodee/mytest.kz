import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))

/* ── Classes ─────────────────────────────────────────────────────────────── */

const RAW_PALETTE =
  /(?<![\w-])(?:[a-z]+-)+(?:emerald|green|lime|teal|cyan|amber|yellow|orange|rose|red|pink|fuchsia|sky|blue|indigo|violet|purple|slate|gray|zinc|neutral|stone)-\d{2,3}(?!\d)/g

/** Colours that belong to someone else's brand. Add a file only for a logo. */
const BRAND_FILES = new Set(["components/legal/payment-brand-strip.tsx"])

function offences(pattern, { skip = new Set() } = {}) {
  const files = globSync("{app,components,lib}/**/*.{ts,tsx}", { cwd: root })
  assert.ok(files.length > 100, `only ${files.length} files found`)
  return files
    .filter((file) => !skip.has(file))
    .flatMap((file) =>
      readFileSync(`${root}/${file}`, "utf8")
        .split("\n")
        .flatMap((line, i) => [...line.matchAll(pattern)].map((match) => `${file}:${i + 1}  ${match[0]}`)),
    )
}

test("colours come from the tokens, not from the raw Tailwind palette", () => {
  const found = offences(RAW_PALETTE, { skip: BRAND_FILES })
  assert.equal(
    found.length,
    0,
    `Raw palette classes have no dark theme and no checked contrast. Use success / warning / destructive / info / accent-strong / muted (app/globals.css):\n${found.join("\n")}`,
  )
})

test("no serif accents", () => {
  const found = offences(/(?<![\w-])font-serif(?![\w-])/g)
  assert.equal(found.length, 0, `The site has no serif font: Cyrillic would fall back to Times New Roman. Use text-accent-strong or a font weight:\n${found.join("\n")}`)
})

/* ── Contrast (WCAG 2, 4.5:1 for text) ───────────────────────────────────── */

const css = readFileSync(`${root}/app/globals.css`, "utf8")

function tokens(selector) {
  const block = css.slice(css.indexOf(`${selector} {`)).split("}")[0]
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)].map(([, name, ...lch]) => [name, toRgb(...lch.map(Number))]),
  )
}

/** oklch → sRGB, 0…1, clipped to the gamut. */
function toRgb(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180)
  const b = C * Math.sin((H * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((x) => {
    const linear = Math.min(1, Math.max(0, x))
    return linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055
  })
}

const tint = (color, surface, alpha) => color.map((c, i) => c * alpha + surface[i] * (1 - alpha))

function contrast(a, b) {
  const luminance = (rgb) => {
    const [r, g, bl] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

for (const [theme, selector] of [["light", ":root"], ["dark", ".dark"]]) {
  test(`token contrast, ${theme} theme`, () => {
    const t = tokens(selector)
    const pairs = [
      ["accent-foreground on accent-solid", t["accent-foreground"], t["accent-solid"]],
      ["accent-inverse on foreground", t["accent-inverse"], t.foreground],
      ["accent-strong on accent/10", t["accent-strong"], tint(t.accent, t.background, 0.1)],
      ["muted-foreground on background", t["muted-foreground"], t.background],
      ...["accent-strong", "success", "warning", "info", "destructive"].flatMap((name) => [
        [`${name} on background`, t[name], t.background],
        [`${name} on card`, t[name], t.card],
        [`${name} on secondary`, t[name], t.secondary],
      ]),
      ...["success", "warning", "info", "destructive"].flatMap((name) => [
        [`${name} on ${name}/10`, t[name], tint(t[name], t.background, 0.1)],
        [`${name}-foreground on ${name}`, t[`${name}-foreground`], t[name]],
      ]),
    ]
    const low = pairs
      .map(([label, text, surface]) => ({ label, ratio: contrast(text, surface) }))
      .filter(({ ratio }) => ratio < 4.5)
      .map(({ label, ratio }) => `${label}: ${ratio.toFixed(2)}`)
    assert.deepEqual(low, [])
  })
}
