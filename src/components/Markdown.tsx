import { Fragment, type ReactNode } from "react";

// Renderer Markdown ringan tanpa HTML mentah (aman dari injeksi).
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) out.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={k}>{tok.slice(1, -1)}</code>);
    else out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const Tag = (`h${Math.min(h[1].length + 1, 4)}`) as "h2" | "h3" | "h4";
      blocks.push(<Tag key={key++}>{inline(h[2], `h${key}`)}</Tag>);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) { blocks.push(<hr key={key++} />); i++; continue; }
    const listRe = /^\s*[-*•]\s+/.test(line) ? /^\s*[-*•]\s+/ : /^\s*\d+[.)]\s+/.test(line) ? /^\s*\d+[.)]\s+/ : null;
    if (listRe) {
      const ordered = /^\s*\d/.test(line);
      const start = ordered ? parseInt(line, 10) : undefined;
      const items: string[] = [];
      // Item daftar yang dipisah baris kosong tetap dianggap satu daftar.
      while (i < lines.length) {
        if (listRe.test(lines[i])) {
          items.push(lines[i++].replace(listRe, ""));
          continue;
        }
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j > i && j < lines.length && listRe.test(lines[j])) {
          i = j;
          continue;
        }
        break;
      }
      const lis = items.map((it, j) => <li key={j}>{inline(it, `l${key}-${j}`)}</li>);
      blocks.push(ordered ? <ol key={key++} start={start}>{lis}</ol> : <ul key={key++}>{lis}</ul>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*[-*•]\s|\s*\d+[.)]\s|-{3,}\s*$)/.test(lines[i])) para.push(lines[i++]);
    blocks.push(
      <p key={key++}>
        {para.map((p, j) => (
          <Fragment key={j}>{j > 0 && <br />}{inline(p, `p${key}-${j}`)}</Fragment>
        ))}
      </p>,
    );
  }
  return <div className="md">{blocks}</div>;
}
