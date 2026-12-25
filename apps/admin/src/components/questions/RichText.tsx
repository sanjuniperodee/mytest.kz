import { useMemo, type ReactNode } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { resolveMediaUrl } from '../../lib/resolveMediaUrl';

/** Та же разметка, что понимает сайт (apps/web/components/exam/rich-text.tsx). */
const TOKEN =
  /\[\[img:(\d+)\]\]|!\[([^\]]*)\]\(([^)]+)\)|\[!([^\]]*)\]\(([^)]+)\)|```(?:[a-z0-9_-]+)?\n([\s\S]*?)```|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(?<!\$)\$(?!\$)((?:[^$\\]|\\.)+?)\$|\\\(([\s\S]+?)\\\)/gi;

function Formula({ latex, display }: { latex: string; display: boolean }) {
  const { html, error } = useMemo(() => {
    try {
      return {
        html: katex.renderToString(latex.trim(), { displayMode: display, throwOnError: true }),
        error: null,
      };
    } catch (e) {
      return { html: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [latex, display]);
  if (html === null) {
    return (
      <span className="ops-formula-error" title={error ?? undefined}>
        Ошибка в формуле: {latex}
      </span>
    );
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

function Picture({ url, alt }: { url: string | undefined; alt: string }) {
  return url ? (
    <img className="ops-preview__image" src={resolveMediaUrl(url)} alt={alt} />
  ) : (
    <span className="ops-formula-error">Нет картинки: {alt}</span>
  );
}

function renderToken(match: RegExpMatchArray, imageUrls: string[], key: number): ReactNode {
  const [, poolIndex, alt1, url1, alt2, url2, code, block1, block2, inline1, inline2] = match;
  if (poolIndex) {
    return <Picture key={key} url={imageUrls[Number(poolIndex) - 1]} alt={`изображение ${poolIndex}`} />;
  }
  if (url1 ?? url2) return <Picture key={key} url={(url1 ?? url2).trim()} alt={(alt1 ?? alt2 ?? '').trim()} />;
  if (code !== undefined) return <pre key={key}>{code}</pre>;
  const block = block1 ?? block2;
  return <Formula key={key} latex={block ?? inline1 ?? inline2} display={block !== undefined} />;
}

export function RichText({ text, imageUrls = [] }: { text: string; imageUrls?: string[] }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > from) parts.push(text.slice(from, match.index));
    parts.push(renderToken(match, imageUrls, match.index));
    from = match.index + match[0].length;
  }
  parts.push(text.slice(from));
  return <span className="ops-rich-text">{parts}</span>;
}
