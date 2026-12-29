const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/;
const IMAGE_INLINE = /!\[([^\]]*)\]\(([^)]+)\)/g;
const LINK = /\[([^\]]+)\]\(([^)]+)\)/g;
const HEADING = /^\s{0,3}#{1,6}\s+/;
const QUOTE = /^\s{0,3}>\s?/;
const UL = /^\s*[-*+]\s+/;
const OL = /^\s*\d+[.)]\s+/;
const CHECKBOX = /^\s*[-*+]\s+\[[ xX]\]\s+/;
const FENCE = /^\s*(```|~~~)/;

export function noteHasImage(text: string): boolean {
  return /!\[[^\]]*\]\([^)]+\)/.test(text);
}

export function attachmentIdsInText(text: string): string[] {
  const ids = new Set<string>();
  const pattern = /!\[[^\]]*\]\(attachment:([A-Za-z0-9._-]+)(?:\s+"[^"]*")?\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match[1]) {
      ids.add(match[1]);
    }
  }
  return [...ids];
}

export function imageMarkdown(id: string, alt = '', width?: number): string {
  const safeAlt = alt.replace(/[[\]]/g, '');
  const title = width && width > 0 ? ` "w=${Math.round(width)}"` : '';
  return `![${safeAlt}](attachment:${id}${title})`;
}

export function parseImageWidth(title: string | undefined): number | undefined {
  if (!title) {
    return undefined;
  }
  const match = /(?:^|\s)w=(\d{2,4})(?:\s|$)/.exec(title);
  if (!match) {
    return undefined;
  }
  const width = Number(match[1]);
  return Number.isFinite(width) && width >= 40 ? width : undefined;
}

/** Visible note text with Markdown decorations removed. Ordinary characters stay intact. */
export function stripMarkdown(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  for (const raw of lines) {
    if (FENCE.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(raw);
      continue;
    }
    out.push(stripMarkdownLine(raw));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function firstPlainLine(text: string, max = 140): string {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  let line = '';
  for (const raw of rawLines) {
    if (IMAGE_LINE.test(raw)) {
      continue;
    }
    const stripped = stripMarkdownLine(raw);
    if (stripped) {
      line = stripped;
      break;
    }
  }
  if (!line) {
    const image = IMAGE_LINE.exec(rawLines.find((item) => IMAGE_LINE.test(item)) ?? '');
    const alt = image?.[1]?.trim();
    line = alt ? alt : rawLines.some((item) => IMAGE_LINE.test(item)) ? '[image]' : '';
  }
  if (line.length <= max) {
    return line;
  }
  return `${line.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

export function plainNoteText(text: string): string {
  return stripMarkdown(text);
}

function stripMarkdownLine(line: string): string {
  if (IMAGE_LINE.test(line)) {
    const match = IMAGE_LINE.exec(line);
    const alt = match?.[1]?.trim();
    return alt ? alt : '[image]';
  }
  let value = line;
  value = value.replace(CHECKBOX, '');
  value = value.replace(HEADING, '');
  value = value.replace(QUOTE, '');
  value = value.replace(UL, '');
  value = value.replace(OL, '');
  value = value.replace(IMAGE_INLINE, (_all, alt: string) => {
    const label = alt.trim();
    return label ? label : '[image]';
  });
  value = value.replace(LINK, '$1');
  value = stripPaired(value, '**');
  value = stripPaired(value, '__');
  value = stripPaired(value, '~~');
  value = stripPaired(value, '`');
  value = stripEmphasis(value, '*');
  value = stripEmphasis(value, '_');
  return value.replace(/\s+/g, ' ').trim();
}

function stripPaired(value: string, marker: string): string {
  if (marker === '**') {
    return value.replace(/\*\*([^*]+?)\*\*/g, '$1');
  }
  if (marker === '__') {
    return value.replace(/__([^_]+?)__/g, '$1');
  }
  if (marker === '~~') {
    return value.replace(/~~([^~]+?)~~/g, '$1');
  }
  if (marker === '`') {
    return value.replace(/`([^`]+?)`/g, '$1');
  }
  return value;
}

function stripEmphasis(value: string, marker: '*' | '_'): string {
  if (marker === '_') {
    // Keep snake_case and similar identifiers intact.
    return value.replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s).,!?:;]|$)/g, '$1$2');
  }
  return value.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,!?:;]|$)/g, '$1$2');
}
