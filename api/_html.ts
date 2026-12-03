// HTML to text, in one pass over the page: long or broken markup costs no more
// than its length.

/** Takes out every `open`…`close` stretch; one that never closes stays. */
function without(html: string, open: RegExp, close: (m: RegExpExecArray) => RegExp): string {
  const unclosed = new Set<string>();
  let out = '', at = 0, m: RegExpExecArray | null;
  open.lastIndex = 0;
  while ((m = open.exec(html))) {
    const end = close(m);
    if (unclosed.has(end.source)) continue;
    end.lastIndex = open.lastIndex;
    if (!end.exec(html)) { unclosed.add(end.source); continue; }
    out += `${html.slice(at, m.index)} `;
    at = open.lastIndex = end.lastIndex;
  }
  return out + html.slice(at);
}

function tags(html: string, to: (tag: string) => string): string {
  let out = '', at = 0;
  for (;;) {
    const i = html.indexOf('<', at);
    const j = i < 0 ? -1 : html.indexOf('>', i);
    if (j < 0) return out + html.slice(at);
    out += html.slice(at, i) + (j === i + 1 ? '<>' : to(html.slice(i, Math.min(j + 1, i + 40))));
    at = j + 1;
  }
}

/** HTML to readable text, keeping the line breaks that separate schedule rows. */
export function htmlToText(html: string): string {
  const visible = without(
    without(html, /<(script|style|noscript|svg|template)/gi, m => new RegExp(`</${m[1].toLowerCase()}>`, 'gi')),
    /<!--/g, () => /-->/g);
  return tags(visible, t => /^<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/header|\/table)/i.test(t) ? '\n' : /^<t[dh]/i.test(t) ? ' | ' : ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&ndash;/g, '–').replace(/&mdash;/g, '—')
    .replace(/&#(\d{1,7});/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
