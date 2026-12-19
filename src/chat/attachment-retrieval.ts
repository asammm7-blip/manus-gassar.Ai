export interface RetrievalDocument {
  id: string;
  name: string;
  text: string;
}

export interface RetrievedTextChunk {
  sourceId: string;
  sourceName: string;
  chunkIndex: number;
  startOffset: number;
  endOffset: number;
  text: string;
  score: number;
}

export interface RetrievalOptions {
  chunkChars?: number;
  overlapChars?: number;
  maxChunks?: number;
  maxChars?: number;
}

const DEFAULT_OPTIONS: Required<RetrievalOptions> = {
  chunkChars: 1800,
  overlapChars: 180,
  maxChunks: 8,
  maxChars: 12_000,
};

export function normalizeRetrievalText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0600-\u06FF\u0750-\u077F\u08A0-\u08FFa-z0-9]+/gi, ' ')
    .trim();
}

const ARABIC_QUERY_STOPWORDS = new Set(['ما', 'هي', 'هو', 'من', 'في', 'على', 'عن', 'الي', 'الى', 'هذا', 'هذه', 'ذلك', 'تلك', 'الذي', 'التي', 'هل', 'كم', 'كيف', 'ماذا', 'لماذا', 'متى', 'اين', 'او', 'ثم', 'مع', 'لي', 'لك', 'له', 'لها', 'انا', 'انت', 'انتم', 'نحن', 'كان', 'كانت', 'يكون', 'يمكن', 'يرجى', 'فضلا', 'لخص', 'لخصه', 'اشرح', 'وضح']);

export function tokenizeRetrievalText(value: string): string[] {
  const normalized = normalizeRetrievalText(value);
  return normalized ? normalized.split(/\s+/).filter(token => token.length > 1 && !ARABIC_QUERY_STOPWORDS.has(token)) : [];
}

function splitDocument(document: RetrievalDocument, chunkChars: number, overlapChars: number): RetrievedTextChunk[] {
  const text = document.text.replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  const chunks: RetrievedTextChunk[] = [];
  const paragraphs = text.split(/\n{2,}/);
  let searchFrom = 0;
  let index = 0;

  for (const rawParagraph of paragraphs) {
    const paragraph = rawParagraph.trim();
    if (!paragraph) continue;
    const paragraphStart = text.indexOf(paragraph, searchFrom);
    if (paragraphStart < 0) continue;
    searchFrom = paragraphStart + paragraph.length;

    let localStart = 0;
    while (localStart < paragraph.length) {
      let localEnd = Math.min(paragraph.length, localStart + chunkChars);
      if (localEnd < paragraph.length) {
        const boundary = paragraph.lastIndexOf(' ', localEnd);
        if (boundary > localStart + Math.floor(chunkChars * 0.6)) localEnd = boundary;
      }
      const rawChunk = paragraph.slice(localStart, localEnd);
      const chunk = rawChunk.trim();
      if (chunk) {
        const leadingTrim = rawChunk.length - rawChunk.trimStart().length;
        const trailingTrim = rawChunk.length - rawChunk.trimEnd().length;
        chunks.push({
          sourceId: document.id,
          sourceName: document.name,
          chunkIndex: index + 1,
          startOffset: paragraphStart + localStart + leadingTrim,
          endOffset: paragraphStart + localEnd - trailingTrim,
          text: chunk,
          score: 0,
        });
        index += 1;
      }
      if (localEnd >= paragraph.length) break;
      localStart = Math.max(localStart + 1, localEnd - overlapChars);
    }
  }
  return chunks;
}

function termFrequency(tokens: string[]): Map<string, number> {
  const frequencies = new Map<string, number>();
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  return frequencies;
}

function selectChunksWithSourceCoverage(
  candidates: RetrievedTextChunk[],
  maxChunks: number,
  maxChars: number,
): RetrievedTextChunk[] {
  const selected: RetrievedTextChunk[] = [];
  let totalChars = 0;
  const add = (chunk: RetrievedTextChunk): boolean => {
    if (selected.length >= maxChunks || totalChars + chunk.text.length > maxChars) return false;
    const overlapsSelected = selected.some(item =>
      item.sourceId === chunk.sourceId
      && chunk.startOffset < item.endOffset
      && item.startOffset < chunk.endOffset
    );
    if (overlapsSelected) return false;
    selected.push(chunk);
    totalChars += chunk.text.length;
    return true;
  };

  // Reserve the strongest fitting chunk from each source before spending the
  // remaining budget on globally higher-ranked chunks. This prevents a long
  // attachment from crowding every other attachment out of the model context.
  const reservedSources = new Set<string>();
  for (const chunk of candidates) {
    if (selected.length >= maxChunks) break;
    if (reservedSources.has(chunk.sourceId)) continue;
    // A source's top-ranked chunk may exceed the remaining character budget.
    // Keep scanning that source so a shorter, non-overlapping chunk can still
    // receive its reserved slot before other sources consume the budget.
    if (add(chunk)) reservedSources.add(chunk.sourceId);
  }

  for (const chunk of candidates) {
    if (selected.length >= maxChunks) break;
    add(chunk);
  }
  return selected;
}

/**
 * On-demand BM25 retrieval for extracted attachment text. This is a lexical
 * retrieval stage, not a vector database or a persistent semantic index.
 */
export function retrieveRelevantTextChunks(
  documents: RetrievalDocument[],
  query: string,
  options: RetrievalOptions = {},
): RetrievedTextChunk[] {
  const config = { ...DEFAULT_OPTIONS, ...options };
  if (!Number.isInteger(config.chunkChars) || config.chunkChars < 256
    || !Number.isInteger(config.overlapChars) || config.overlapChars < 0 || config.overlapChars >= config.chunkChars
    || !Number.isInteger(config.maxChunks) || config.maxChunks < 1
    || !Number.isInteger(config.maxChars) || config.maxChars < 256) {
    throw new Error('إعدادات استرجاع المرفقات غير صالحة.');
  }

  const chunks = documents.flatMap(document => splitDocument(document, config.chunkChars, config.overlapChars));
  if (!chunks.length) return [];
  const queryTerms = [...new Set(tokenizeRetrievalText(query))];
  if (!queryTerms.length) {
    return selectChunksWithSourceCoverage(chunks, config.maxChunks, config.maxChars);
  }

  const tokenized = chunks.map(chunk => tokenizeRetrievalText(chunk.text));
  const frequencies = tokenized.map(termFrequency);
  const documentFrequency = new Map<string, number>();
  for (const term of queryTerms) {
    documentFrequency.set(term, frequencies.reduce((count, frequency) => count + (frequency.has(term) ? 1 : 0), 0));
  }
  const averageLength = tokenized.reduce((sum, tokens) => sum + tokens.length, 0) / tokenized.length || 1;
  const k1 = 1.2;
  const b = 0.75;
  const ranked = chunks.map((chunk, index) => {
    const length = tokenized[index].length;
    let score = 0;
    for (const term of queryTerms) {
      const tf = frequencies[index].get(term) ?? 0;
      if (!tf) continue;
      const df = documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
      score += idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * length / averageLength));
    }
    return { ...chunk, score };
  });

  // For broad requests such as "summarize this file", a query may contain no
  // discriminative terms. Preserve a small leading sample instead of returning
  // an empty attachment context.
  const candidates = ranked.some(chunk => chunk.score > 0)
    ? ranked.filter(chunk => chunk.score > 0).sort((a, b) => b.score - a.score || a.sourceId.localeCompare(b.sourceId) || a.chunkIndex - b.chunkIndex)
    : ranked;
  return selectChunksWithSourceCoverage(candidates, config.maxChunks, config.maxChars);
}
