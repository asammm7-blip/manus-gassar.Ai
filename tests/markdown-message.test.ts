import { describe, expect, it } from 'vitest';
import { parseMarkdownParts } from '@/src/chat/markdown-parser';

describe('MarkdownMessage block parser', () => {
  it('keeps fenced code intact and captures the language', () => {
    const parts = parseMarkdownParts('قبل\n```ts\nconst value = "|";\n\nconsole.log(value);\n```\nبعد');
    expect(parts).toEqual([
      { kind: 'text', value: 'قبل' },
      { kind: 'code', language: 'ts', value: 'const value = "|";\n\nconsole.log(value);' },
      { kind: 'text', value: 'بعد' },
    ]);
  });

  it('renders an unfinished fence as code while a response is streaming', () => {
    expect(parseMarkdownParts('```python\nprint("جارٍ")')).toEqual([
      { kind: 'code', language: 'python', value: 'print("جارٍ")' },
    ]);
    expect(parseMarkdownParts('~~~js\nalert(1)\n~~~')).toEqual([
      { kind: 'code', language: 'js', value: 'alert(1)' },
    ]);
  });

  it('parses GFM tables with alignment and preserves escaped pipes', () => {
    expect(parseMarkdownParts('| الاسم | الوصف | العدد |\n| :--- | :---: | ---: |\n| أ | قيمة \\| آمنة | 2 |')).toEqual([
      {
        kind: 'table',
        headers: ['الاسم', 'الوصف', 'العدد'],
        alignments: ['left', 'center', 'right'],
        rows: [['أ', 'قيمة | آمنة', '2']],
      },
    ]);
  });

  it('does not interpret a separator inside a fenced code block as a table', () => {
    const parts = parseMarkdownParts('```text\n| a | b |\n| --- | --- |\n```');
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ kind: 'code' });
  });
});
