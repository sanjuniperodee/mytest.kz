// Test helper: the Russian UI strings of a .tsx file as the DOM dictionary sees them (one per text
// node or attribute), and translateUiText itself, taken from ui.tsx without its React part.
import { readFileSync } from "node:fs"
import ts from "typescript"

const CYRILLIC = /[а-яё]/i
const TRANSLATED_ATTRS = new Set(["placeholder", "aria-label", "title", "alt"])
/** Object keys, props and variables whose value ends up as visible text on our pages. */
const TEXT_KEYS = /^(title|text|label|name|description|eyebrow|cta|badge|period|perDay|q|a|desc|mobileLabel|section|months|points|features|\w*Features)$/

const normalize = (value) => value.replace(/\s+/g, " ").trim()

/** JSX drops line breaks with their indentation, but keeps spaces inside a line. */
function jsxText(raw) {
  const lines = raw.split("\n")
  return lines
    .map((line, i) => (i > 0 ? line.trimStart() : line))
    .map((line, i) => (i < lines.length - 1 ? line.trimEnd() : line))
    .filter(Boolean)
    .join(" ")
}

/** `{{0}}`-style source of a template literal, the way kk-templates.json writes it. */
function templateText(node) {
  return node.head.text + node.templateSpans.map((span, i) => `{{${i}}}${span.literal.text}`).join("")
}

export function uiStrings(source, fileName = "file.tsx") {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found = new Set()
  const add = (value) => {
    const text = normalize(value)
    if (CYRILLIC.test(text)) found.add(text)
  }
  const isUntranslated = (attributes) =>
    attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText(file) === "data-no-translate")

  /** `text` = the expression's value is shown to the user. */
  function visit(node, text) {
    if (ts.isJsxElement(node) && isUntranslated(node.openingElement.attributes)) return
    if (ts.isJsxSelfClosingElement(node) && isUntranslated(node.attributes)) return
    // t("ru", "kk"), pick(locale, …): both languages are given in place.
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(file)
      if (/^(t|tr|tx)$/.test(callee)) return
      // Toasts and form errors are rendered as text too.
      if (/^(toast(\.\w+)?|setError|setSuccess)$/.test(callee)) return node.arguments.forEach((arg) => visit(arg, true))
    }

    if (ts.isJsxText(node)) return add(jsxText(node.text))
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(file)
      return node.initializer && visit(node.initializer, TRANSLATED_ATTRS.has(name) || TEXT_KEYS.test(name))
    }
    if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) text = true
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === "metadata") return
    if (ts.isFunctionDeclaration(node) && node.name?.text === "generateMetadata") return
    if (ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) {
      return node.initializer && visit(node.initializer, TEXT_KEYS.test(node.name.getText(file)))
    }
    if (text && ts.isStringLiteralLike(node)) return add(node.text)
    if (text && ts.isTemplateExpression(node)) return add(templateText(node))
    if (ts.isConditionalExpression(node)) {
      // locale === "kk" ? "…" : "…" picks the language in place as well.
      if (/^\(?(locale|language|lang) === ["']kk["']/.test(node.condition.getText(file))) return
      visit(node.condition, false)
      visit(node.whenTrue, text)
      return visit(node.whenFalse, text)
    }
    const keepsText =
      ts.isParenthesizedExpression(node) || ts.isBinaryExpression(node) || ts.isArrayLiteralExpression(node) ||
      ts.isStringLiteralLike(node) || ts.isJsxExpression(node) || ts.isAsExpression(node)
    ts.forEachChild(node, (child) => visit(child, keepsText && text))
  }
  visit(file, false)
  return [...found]
}

const readJson = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"))

/** `hasTranslation(text)`: does the dictionary know this string? Placeholders are probed with a number. */
export function loadDictionary() {
  const source = readFileSync(new URL("./ui.tsx", import.meta.url), "utf8")
  const start = source.indexOf("const kk: Record<string, string> = {")
  const end = source.indexOf("function translateDocumentTitle")
  if (start < 0 || end < 0) throw new Error("ui.tsx changed shape: update loadDictionary()")
  const js = ts.transpileModule(source.slice(start, end).replace("export function", "function"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText
  const { kk, translateUiText } = new Function(
    "kkTemplates",
    "kkAdditions",
    `${js}\nreturn { kk, translateUiText }`,
  )(readJson("./kk-templates.json"), readJson("./kk-additions.json"))
  return {
    keys: Object.keys(kk),
    hasTranslation(text) {
      const probe = text.replace(/\{\{\d+\}\}/g, "7")
      // Some words are the same in both languages, so an unchanged result alone is not a miss.
      return Object.hasOwn(kk, probe) || translateUiText(probe, "kk") !== probe
    },
  }
}
