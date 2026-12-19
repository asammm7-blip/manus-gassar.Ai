import { describe, expect, it } from 'vitest';
import { retrieveRelevantTextChunks, normalizeRetrievalText } from '../src/chat/attachment-retrieval';

describe('Arabic-aware attachment retrieval', () => {
  it('normalizes common Arabic letter variants and diacritics', () => {
    expect(normalizeRetrievalText('إِدارةُ الأَعْمَال')).toBe(normalizeRetrievalText('ادارة الاعمال'));
  });

  it('ranks a relevant later chunk ahead of unrelated document text', () => {
    const unrelated = 'مقدمة عامة عن تاريخ المؤسسة وخدماتها. '.repeat(30);
    const relevant = 'سياسة استرداد المبلغ وإلغاء الطلب خلال سبعة أيام. '.repeat(30);
    const chunks = retrieveRelevantTextChunks(
      [{ id: 'doc-1', name: 'policy.txt', text: `${unrelated}\n\n${relevant}` }],
      'ما هي سياسة استرداد المبلغ؟',
      { chunkChars: 500, overlapChars: 50, maxChunks: 2, maxChars: 1000 },
    );

    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].text).toContain('استرداد المبلغ');
    expect(chunks[0].sourceName).toBe('policy.txt');
    expect(chunks[0].score).toBeGreaterThan(0);
  });

  it('preserves source identity and one-based chunk numbers', () => {
    const chunks = retrieveRelevantTextChunks([
      { id: 'a', name: 'first.txt', text: 'alpha '.repeat(500) },
      { id: 'b', name: 'second.txt', text: 'beta retrieval '.repeat(500) },
    ], 'beta retrieval', { chunkChars: 400, overlapChars: 40, maxChunks: 3, maxChars: 1200 });

    expect(chunks[0]).toMatchObject({ sourceId: 'b', sourceName: 'second.txt', chunkIndex: 1 });
  });

  it('bounds the number and total character count of returned chunks', () => {
    const chunks = retrieveRelevantTextChunks(
      [{ id: 'large', name: 'large.txt', text: 'بحث واسترجاع معلومات. '.repeat(1000) }],
      'بحث استرجاع معلومات',
      { chunkChars: 600, overlapChars: 60, maxChunks: 3, maxChars: 1200 },
    );

    expect(chunks.length).toBeLessThanOrEqual(3);
    expect(chunks.reduce((total, chunk) => total + chunk.text.length, 0)).toBeLessThanOrEqual(1200);
  });

  it('keeps a small leading sample for broad requests without discriminative terms', () => {
    const chunks = retrieveRelevantTextChunks(
      [{ id: 'doc', name: 'report.txt', text: 'فقرة أولى. '.repeat(80) }],
      'لخص هذا الملف',
      { chunkChars: 300, overlapChars: 30, maxChunks: 2, maxChars: 600 },
    );

    expect(chunks).toHaveLength(2);
    expect(chunks[0].chunkIndex).toBe(1);
  });


  it('keeps chunk indices unique and offsets aligned to the exact returned text', () => {
    const text = 'تفاصيل فنية '.repeat(90);
    const chunks = retrieveRelevantTextChunks(
      [{ id: 'offset-doc', name: 'details.txt', text }],
      'تفاصيل فنية',
      { chunkChars: 300, overlapChars: 30, maxChunks: 8, maxChars: 2400 },
    );

    expect(chunks.length).toBeGreaterThan(1);
    expect(new Set(chunks.map(chunk => chunk.chunkIndex)).size).toBe(chunks.length);
    expect(chunks.every(chunk => Number.isInteger(chunk.chunkIndex) && chunk.chunkIndex > 0)).toBe(true);
    for (const chunk of chunks) {
      expect(text.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.text);
      expect(chunk.endOffset).toBeGreaterThan(chunk.startOffset);
    }
  });

  it('never creates a chunk that spans separate blank-line paragraphs', () => {
    const first = 'مقدمة عامة عن تاريخ المؤسسة. '.repeat(35);
    const second = 'تفاصيل سياسة الاسترداد وإلغاء الطلب. '.repeat(35);
    const text = `${first}\n\n${second}`;
    const chunks = retrieveRelevantTextChunks(
      [{ id: 'paragraph-doc', name: 'policy.txt', text }],
      'سياسة الاسترداد',
      { chunkChars: 300, overlapChars: 30, maxChunks: 8, maxChars: 2400 },
    );

    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(chunk => chunk.text.includes('سياسة') || chunk.text.includes('الاسترداد'))).toBe(true);
    expect(chunks.every(chunk => chunk.startOffset >= first.length + 2)).toBe(true);
    expect(chunks.every(chunk => text.slice(chunk.startOffset, chunk.endOffset) === chunk.text)).toBe(true);
  });

  it('reserves retrieval coverage for multiple attachments before filling the remaining budget', () => {
    const first = 'سياسة الاسترداد وإلغاء الطلب. '.repeat(80);
    const second = 'سياسة الاسترداد للطلبات الخاصة. '.repeat(12);
    const chunks = retrieveRelevantTextChunks([
      { id: 'large-source', name: 'large-policy.txt', text: first },
      { id: 'small-source', name: 'small-policy.txt', text: second },
    ], 'سياسة الاسترداد', { chunkChars: 300, overlapChars: 30, maxChunks: 3, maxChars: 900 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(new Set(chunks.map(chunk => chunk.sourceId))).toEqual(new Set(['large-source', 'small-source']));
    expect(chunks.find(chunk => chunk.sourceId === 'small-source')?.sourceName).toBe('small-policy.txt');
    expect(chunks.length).toBeLessThanOrEqual(3);
    expect(chunks.reduce((total, chunk) => total + chunk.text.length, 0)).toBeLessThanOrEqual(900);
  });

  it('keeps broad no-keyword requests represented across multiple attachments', () => {
    const chunks = retrieveRelevantTextChunks([
      { id: 'first', name: 'first.txt', text: 'المحتوى الأول. '.repeat(40) },
      { id: 'second', name: 'second.txt', text: 'المحتوى الثاني. '.repeat(40) },
    ], 'لخص هذا الملف', { chunkChars: 300, overlapChars: 30, maxChunks: 2, maxChars: 600 });

    expect(chunks.map(chunk => chunk.sourceId)).toEqual(['first', 'second']);
  });


  it('does not treat unrelated Arabic vocabulary as semantic synonyms', () => {
    const chunks = retrieveRelevantTextChunks(
      [{ id: 'fees', name: 'fees.txt', text: 'رسوم الاشتراك السنوية وشروط السداد.' }],
      'تكلفة',
      { chunkChars: 300, overlapChars: 30, maxChunks: 1, maxChars: 300 },
    );

    // BM25 has no synonym model: the fallback may preserve a sample, but its
    // zero score must not be presented as a lexical or semantic match.
    expect(chunks).toHaveLength(1);
    expect(chunks[0].score).toBe(0);
  });

  it('rejects unsafe retrieval budgets', () => {
    expect(() => retrieveRelevantTextChunks([], 'query', { chunkChars: 100, overlapChars: 10 }))
      .toThrow('إعدادات استرجاع المرفقات غير صالحة');
  });
});
