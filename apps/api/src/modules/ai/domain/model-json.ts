/**
 * Команды LaTeX, которые начинаются с буквы JSON-экранирования (\b \f \n \r \t). Если модель
 * не удвоила слэш, JSON остаётся валидным, но `\frac` превращается в «перевод страницы + rac».
 */
const LATEX_AFTER_JSON_ESCAPE = [
  'bar', 'begin', 'beta', 'big', 'bigl', 'bigr', 'binom', 'bmod', 'boldsymbol', 'bot', 'boxed', 'bullet',
  'flat', 'forall', 'frac', 'frown',
  'nabla', 'natural', 'ne', 'nearrow', 'neg', 'neq', 'nexists', 'ni', 'not', 'notin', 'nu',
  'rangle', 'rbrace', 'rceil', 'rfloor', 'rho', 'right', 'rightarrow', 'rm',
  'tan', 'tanh', 'tau', 'text', 'textbf', 'textit', 'tfrac', 'tg', 'therefore', 'theta', 'tilde', 'times', 'to', 'top', 'triangle',
];
const SINGLE_SLASH_COMMAND = new RegExp(`\\\\+(?=(?:${LATEX_AFTER_JSON_ESCAPE.join('|')})(?![a-zA-Z]))`, 'g');

function escapeLatexCommands(text: string): string {
  return text.replace(SINGLE_SLASH_COMMAND, (slashes) =>
    slashes.length % 2 === 1 ? `${slashes}\\` : slashes,
  );
}

/** Слэши, недопустимые в JSON (`\sqrt`, `\(`), и запятая перед закрывающей скобкой. */
function repairInvalidJson(text: string): string {
  return text.replace(/\\(?!["\\/bfnrtu])/g, '\\\\').replace(/,\s*([}\]])/g, '$1');
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** JSON из ответа модели: без ```-обёртки, с уцелевшими формулами. undefined — разобрать нельзя. */
export function parseModelJson(raw: string): unknown {
  const cleaned = raw
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const candidates = [cleaned, ...(start !== -1 && end > start ? [cleaned.slice(start, end + 1)] : [])];
  for (const candidate of candidates) {
    const escaped = escapeLatexCommands(candidate);
    const value = tryParse(escaped) ?? tryParse(repairInvalidJson(escaped));
    if (value !== undefined) return value;
  }
  return undefined;
}
