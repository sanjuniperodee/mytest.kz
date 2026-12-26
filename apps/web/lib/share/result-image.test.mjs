import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { fitText, goalPlacement, HEIGHT, imageCopy, PALETTE, scaleX, subjectRows, WIDTH } from "./result-image.ts"

const image = { lang: "ru", score: 90, maxScore: 140, estimated: false, goal: null, subjects: [] }
// Every character is half the font size wide.
const measure = (text, size) => (text.length * size) / 2
const fit = (text, maxWidth, maxLines = 2) => fitText(text, { maxWidth, maxSize: 40, minSize: 20, maxLines }, measure)

test("the picture uses the light theme of globals.css", () => {
  const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8")
  const root = css.slice(css.indexOf(":root {")).split("}")[0]
  for (const [name, value] of Object.entries(PALETTE)) assert.ok(root.includes(`--${name}: ${value};`), name)
})

test("an express score is marked as approximate in both languages", () => {
  assert.match(imageCopy({ ...image, estimated: true }).title, /примерно/)
  assert.match(imageCopy({ ...image, estimated: true, lang: "kk" }).title, /шамамен/)
  assert.doesNotMatch(imageCopy(image).title, /примерно/)
})

test("only a score out of 140 goes on the scale", () => {
  assert.equal(imageCopy(image).onScale, true)
  const part = imageCopy({ ...image, score: 30, maxScore: 40 })
  assert.equal(part.onScale, false)
  assert.equal(part.suffix, "из 40")
})

test("the scale keeps scores between its ends", () => {
  assert.equal(scaleX(0), 80)
  assert.equal(scaleX(140), WIDTH - 80)
  assert.equal(scaleX(70), WIDTH / 2)
  assert.equal(scaleX(200), scaleX(140))
  assert.equal(scaleX(-5), scaleX(0))
})

test("the goal label stays on the picture at either end", () => {
  for (const goal of [0, 50, 70, 71, 140]) {
    const { x, align, maxWidth } = goalPlacement(goal)
    assert.ok(maxWidth >= 460, `${goal}: ${maxWidth}`)
    const left = align === "right" ? x - maxWidth : x
    assert.ok(left >= 80 && left + maxWidth <= WIDTH - 80, String(goal))
  }
})

test("subject rows do not overlap and end above the footer", () => {
  for (const onScale of [true, false]) {
    const rows = subjectRows(5, onScale)
    rows.slice(1).forEach((row, i) => assert.ok(row.y - rows[i].y >= row.height))
    assert.ok(rows[4].y + rows[4].height / 2 <= HEIGHT - 150)
  }
  assert.deepEqual(subjectRows(0, true), [])
})

test("a long name wraps, then shrinks, then is cut", () => {
  assert.deepEqual(fit("Тарих", 400), { size: 40, lines: ["Тарих"] })
  assert.deepEqual(fit("Математикалық сауаттылық", 300), { size: 40, lines: ["Математикалық", "сауаттылық"] })
  assert.deepEqual(fit("Математикалық сауаттылық", 200), { size: 30, lines: ["Математикалық", "сауаттылық"] })
  const cut = fit("один два три четыре пять шесть семь восемь", 100)
  assert.equal(cut.size, 20)
  assert.equal(cut.lines.length, 2)
  assert.ok(cut.lines[1].endsWith("…"))
  for (const line of [...cut.lines, ...fit("Оченьдлинноесловобезпробелов", 100).lines]) {
    assert.ok(measure(line, 20) <= 100, line)
  }
})
