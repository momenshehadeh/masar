import { Fragment, type ReactNode } from 'react';

/**
 * Markdown مصغّر لردود المساعد: فقرات، عناوين، قوائم، جداول، غامق، مائل، كود.
 * يبني عناصر React مباشرة، فلا HTML خام من النموذج يصل للصفحة.
 */
export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(
        <div key={out.length} className="my-2 overflow-x-auto rounded-lg border border-line">
          <table className="tbl text-sm">
            <thead><tr>{head.map((h, k) => <th key={k}>{inline(h)}</th>)}</tr></thead>
            <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, n) => <td key={n} className={/^[-\d.,\s٫]+(د\.أ)?$/.test(c) ? 'n' : ''}>{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }

    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (heading) {
      out.push(<p key={out.length} className="mt-3 font-semibold">{inline(heading[1])}</p>);
      i++;
      continue;
    }

    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      const List = ordered ? 'ol' : 'ul';
      out.push(
        <List key={out.length} className={`my-1.5 space-y-1 ps-5 ${ordered ? 'list-decimal' : 'list-disc'}`}>
          {items.map((it, k) => <li key={k}>{inline(it)}</li>)}
        </List>,
      );
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*([-*•]|\d+[.)])\s+|^#{1,4}\s|^\s*\|/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]);
    out.push(<p key={out.length} className="my-1.5">{para.map((p, k) => <Fragment key={k}>{k > 0 && <br />}{inline(p)}</Fragment>)}</p>);
  }
  return <div className="leading-7">{out}</div>;
}

function inline(s: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|_[^_\s][^_]*_)/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index! > last) parts.push(s.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) parts.push(<strong key={parts.length} className="font-semibold">{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) parts.push(<code key={parts.length} className="rounded bg-surface-3 px-1 text-[0.85em]" dir="ltr">{t.slice(1, -1)}</code>);
    else parts.push(<em key={parts.length} className="text-muted">{t.slice(1, -1)}</em>);
    last = m.index! + t.length;
  }
  if (last < s.length) parts.push(s.slice(last));
  return parts;
}
