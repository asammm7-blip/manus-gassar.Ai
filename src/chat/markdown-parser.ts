export type TableAlignment = 'left' | 'center' | 'right';

export type MarkdownPart =
  | { kind: 'text'; value: string }
  | { kind: 'code'; value: string; language?: string }
  | { kind: 'table'; headers: string[]; rows: string[][]; alignments: TableAlignment[] };

const FENCE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?\n?/;
const TABLE_SEPARATOR = /^:?-{3,}:?$/;

function splitTableRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|') && !value.endsWith('\\|')) value = value.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  let escaped = false;
  for (const character of value) {
    if (escaped) { cell += character; escaped = false; }
    else if (character === '\\') escaped = true;
    else if (character === '|') { cells.push(cell.trim()); cell = ''; }
    else cell += character;
  }
  if (escaped) cell += '\\';
  cells.push(cell.trim());
  return cells;
}

function parseAlignment(separator: string): TableAlignment {
  const trimmed = separator.trim();
  if (trimmed.startsWith(':') && trimmed.endsWith(':')) return 'center';
  if (trimmed.endsWith(':')) return 'right';
  return 'left';
}

function readTable(lines: string[], start: number): { part: MarkdownPart; next: number } | null {
  if (start + 1 >= lines.length || !lines[start].includes('|')) return null;
  const headers = splitTableRow(lines[start]);
  const separators = splitTableRow(lines[start + 1]);
  if (!separators.length || !separators.every((cell) => TABLE_SEPARATOR.test(cell))) return null;
  const alignments = headers.map((_, index) => parseAlignment(separators[index] ?? ''));
  const rows: string[][] = [];
  let next = start + 2;
  while (next < lines.length && lines[next].trim() && lines[next].includes('|')) {
    const row = splitTableRow(lines[next]);
    rows.push(Array.from({ length: headers.length }, (_, index) => row[index] ?? ''));
    next += 1;
  }
  return { part: { kind: 'table', headers, rows, alignments }, next };
}

/** Parse the supported GFM blocks without changing code or table cell content. */
export function parseMarkdownParts(content: string): MarkdownPart[] {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const parts: MarkdownPart[] = [];
  let text: string[] = [];
  let index = 0;
  const flushText = () => {
    if (text.length) {
      const value = text.join('\n');
      if (value) parts.push({ kind: 'text', value });
      text = [];
    }
  };

  while (index < lines.length) {
    const fence = lines[index].match(FENCE);
    if (fence) {
      flushText();
      const marker = fence[1];
      const language = fence[2].trim() || undefined;
      const code: string[] = [];
      index += 1;
      while (index < lines.length) {
        if (new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`).test(lines[index])) {
          index += 1;
          break;
        }
        code.push(lines[index]);
        index += 1;
      }
      parts.push({ kind: 'code', language, value: code.join('\n').replace(/\n$/, '') });
      continue;
    }

    const table = readTable(lines, index);
    if (table) {
      flushText();
      parts.push(table.part);
      index = table.next;
      continue;
    }
    text.push(lines[index]);
    index += 1;
  }
  flushText();
  return parts.length ? parts : [{ kind: 'text', value: '' }];
}
