const MARKDOWN_LINK = /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const BARE_LINK = /(?:https?:\/\/|mailto:)[^\s<>()]+|www\.[^\s<>()]+/gi;

export function openableExternalUrl(raw: string): string | undefined {
  const trimmed = raw.trim().replace(/[),.;!?]+$/g, '');
  if (!trimmed) {
    return undefined;
  }
  const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  try {
    const url = new URL(candidate);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
      return url.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function linkHrefAt(text: string, pos: number): string | undefined {
  MARKDOWN_LINK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKDOWN_LINK.exec(text))) {
    const from = match.index;
    const to = from + match[0].length;
    if (pos >= from && pos <= to) {
      return match[2];
    }
  }
  BARE_LINK.lastIndex = 0;
  while ((match = BARE_LINK.exec(text))) {
    const from = match.index;
    const to = from + match[0].length;
    if (pos >= from && pos <= to) {
      return match[0].replace(/[),.;!?]+$/g, '');
    }
  }
  return undefined;
}

export function linkRanges(text: string): { from: number; to: number; href: string }[] {
  const ranges: { from: number; to: number; href: string }[] = [];
  MARKDOWN_LINK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKDOWN_LINK.exec(text))) {
    ranges.push({ from: match.index, to: match.index + match[0].length, href: match[2] ?? '' });
  }
  BARE_LINK.lastIndex = 0;
  while ((match = BARE_LINK.exec(text))) {
    const from = match.index;
    const to = from + match[0].replace(/[),.;!?]+$/g, '').length;
    if (ranges.some((range) => from >= range.from && to <= range.to)) {
      continue;
    }
    ranges.push({ from, to, href: text.slice(from, to) });
  }
  return ranges;
}
