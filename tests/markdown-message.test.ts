import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMarkdownParts } from '@/src/chat/markdown-parser';

const ui = vi.hoisted(() => ({ alert: vi.fn(), copy: vi.fn().mockResolvedValue(undefined) }));
vi.mock('react-native', () => ({
  Alert: { alert: ui.alert },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('expo-clipboard', () => ({ setStringAsync: ui.copy }));
vi.mock('@expo/vector-icons', () => ({ MaterialIcons: 'MaterialIcons' }));
import { MarkdownMessage } from '@/components/markdown-message';

function nodes(tree: any): any[] {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree.props) return [];
  return [tree, ...nodes(tree.props.children)];
}

function text(node: any): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(text).join('');
  return node?.props ? text(node.props.children) : '';
}

beforeEach(() => {
  ui.alert.mockReset();
  ui.copy.mockReset().mockResolvedValue(undefined);
});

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

  it('preserves mixed Arabic, Latin identifiers, numbers, punctuation, and bidi controls', () => {
    const mixed = '\u200Fواجهة API_v2: HTTP 200 — ٢٠٢٤\u200E؛ لا تغيّر الترتيب.';
    expect(parseMarkdownParts(mixed)).toEqual([{ kind: 'text', value: mixed }]);
  });

  it('preserves Arabic table values and surrounding prose in source order', () => {
    expect(parseMarkdownParts('قبل API_v2\n| الاسم | القيمة |\n| --- | ---: |\n| عنصر | ٢٠٢٤ |\nبعد HTTP 200')).toEqual([
      { kind: 'text', value: 'قبل API_v2' },
      { kind: 'table', headers: ['الاسم', 'القيمة'], alignments: ['left', 'right'], rows: [['عنصر', '٢٠٢٤']] },
      { kind: 'text', value: 'بعد HTTP 200' },
    ]);
  });
});

describe('MarkdownMessage code block UI contract', () => {
  it('keeps Arabic prose around multiple code blocks and exposes readable code controls', () => {
    const tree = MarkdownMessage({
      content: 'قبل\n```ts\n  const value = 1;\n```\nبعد\n```python\nprint(value)\n',
      isDark: false,
      color: '#202124',
      fontSize: 14,
      lineHeight: 20,
    });
    const all = nodes(tree);
    const blocks = all.filter((node) => node.props?.accessibilityLabel?.startsWith('كتلة شيفرة بلغة'));
    expect(blocks).toHaveLength(2);
    expect(blocks[0].props.accessibilityLabel).toBe('كتلة شيفرة بلغة ts');
    expect(blocks[1].props.accessibilityLabel).toBe('كتلة شيفرة بلغة python');
    expect(text(tree)).toContain('قبل');
    expect(text(tree)).toContain('بعد');
    expect(text(tree)).toContain('  const value = 1;');
    expect(all.filter((node) => node.props?.accessibilityLabel === 'نسخ كتلة الشيفرة').length).toBe(2);
  });

  it('keeps long code on an LTR horizontal scroll surface and copies the exact value', async () => {
    const code = '  const veryLongValue = "لا تلتف هذه السلسلة؛ احتفظ بالمسافات";';
    const tree = MarkdownMessage({ content: `\`\`\`ts\n${code}\n\`\`\``, isDark: true, color: '#fff', fontSize: 14, lineHeight: 20 });
    const all = nodes(tree);
    const scroll = all.find((node) => node.type === 'ScrollView' && node.props?.accessibilityLabel === 'تمرير كتلة الشيفرة أفقياً');
    expect(scroll?.props.horizontal).toBe(true);
    expect(scroll?.props.showsHorizontalScrollIndicator).toBe(true);
    const codeText = all.find((node) => node.type === 'Text' && text(node).includes('veryLongValue'));
    expect(codeText?.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'ltr', textAlign: 'left' })]));
    const copy = all.find((node) => node.props?.accessibilityLabel === 'نسخ كتلة الشيفرة');
    await copy.props.onPress();
    expect(ui.copy).toHaveBeenCalledWith(code);
    expect(ui.alert).toHaveBeenCalledWith('تم النسخ', 'تم نسخ كتلة الشيفرة');
  });

  it('shows a clear error when copying a code block is rejected', async () => {
    ui.copy.mockRejectedValueOnce(new Error('clipboard unavailable'));
    const tree = MarkdownMessage({
      content: '```ts\nconst value = 42;\n```',
      isDark: false,
      color: '#202124',
      fontSize: 14,
      lineHeight: 20,
    });
    const copy = nodes(tree).find((node) => node.props?.accessibilityLabel === 'نسخ كتلة الشيفرة');
    expect(copy).toBeDefined();

    await copy.props.onPress();

    expect(ui.copy).toHaveBeenCalledWith('const value = 42;');
    expect(ui.alert).toHaveBeenCalledTimes(1);
    expect(ui.alert).toHaveBeenCalledWith('خطأ', 'تعذر نسخ كتلة الشيفرة');
    expect(ui.alert).not.toHaveBeenCalledWith('تم النسخ', 'تم نسخ كتلة الشيفرة');
  });
  it('keeps mixed Arabic prose RTL while code remains LTR beside an Arabic table', () => {
    const tree = MarkdownMessage({
      content: 'قبل API_v2\n| الاسم | القيمة |\n| --- | ---: |\n| عنصر | ٢٠٢٤ |\nبعد HTTP 200\n```js\nconst total = 42;\n```',
      isDark: false,
      color: '#202124',
      fontSize: 14,
      lineHeight: 20,
    });
    const all = nodes(tree);
    const prose = all.find((node) => node.type === 'Text' && text(node) === 'قبل API_v2');
    const tableValue = all.find((node) => node.type === 'Text' && text(node) === '٢٠٢٤');
    const code = all.find((node) => node.type === 'Text' && text(node).includes('const total'));
    expect(prose?.props.style).toEqual(expect.objectContaining({ writingDirection: 'rtl', textAlign: 'right' }));
    expect(tableValue?.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'rtl', textAlign: 'right' })]));
    expect(code?.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ writingDirection: 'ltr', textAlign: 'left' })]));
    expect(text(tree)).toContain('بعد HTTP 200');
  });
});
