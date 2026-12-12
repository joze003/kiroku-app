/** Down chevron for selects. Unicode arrows render as a blue emoji on iOS. */
export const chevronSvg =
  '<svg class="chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path d="M2.2 4.25 6 8.05 9.8 4.25" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function linkify(value: string): string {
  const pattern = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
  let html = '';
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    let url = match[0];
    let trailing = '';
    while (/[.,!?。、，；：）)\]}＞》」』】]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    let valid = false;
    const href = url.startsWith('www.') ? `https://${url}` : url;
    try {
      const parsed = new URL(href);
      valid = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      valid = false;
    }
    html += esc(value.slice(cursor, index));
    html += valid
      ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(trailing)}`
      : esc(match[0]);
    cursor = index + match[0].length;
  }
  return html + esc(value.slice(cursor));
}

export function safeColor(color: string | undefined): string {
  return color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#6A6255';
}

export function uid(): string {
  return crypto.randomUUID();
}
