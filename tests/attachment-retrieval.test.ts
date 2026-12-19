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

  it('rejects unsafe retrieval budgets', () => {
    expect(() => retrieveRelevantTextChunks([], 'query', { chunkChars: 100, overlapChars: 10 }))
      .toThrow('إعدادات استرجاع المرفقات غير صالحة');
  });
});
