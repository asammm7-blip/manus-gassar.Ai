export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

const SEARCH_ENDPOINT = 'https://api.duckduckgo.com/';
const MAX_RESULTS = 5;
const MAX_SNIPPET_LENGTH = 900;

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function flattenTopics(topics: unknown[], output: WebSearchResult[]): void {
  for (const topic of topics) {
    if (!topic || typeof topic !== 'object') continue;
    const item = topic as { FirstURL?: unknown; Text?: unknown; Topics?: unknown };
    const url = cleanText(item.FirstURL);
    const text = cleanText(item.Text);
    if (url && text) {
      output.push({ title: text.split(' - ')[0].slice(0, 180), url, snippet: text.slice(0, MAX_SNIPPET_LENGTH) });
    }
    if (Array.isArray(item.Topics)) flattenTopics(item.Topics, output);
    if (output.length >= MAX_RESULTS) return;
  }
}

export async function searchWeb(query: string, timeoutMs = 8_000, signal?: AbortSignal): Promise<WebSearchResult[]> {
  const cleanQuery = query.replace(/\n?\[وضع الويب مفعّل[^\]]*\]/g, '').trim().slice(0, 500);
  if (!cleanQuery) throw new Error('لا يمكن إجراء بحث ويب دون سؤال واضح.');
  if (signal?.aborted) {
    const error = new Error('تم إلغاء البحث الويب.');
    error.name = 'AbortError';
    throw error;
  }
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener('abort', abortFromCaller, { once: true });
  // Close the small race between the initial aborted check and listener setup.
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${SEARCH_ENDPOINT}?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`فشل البحث الويب (${response.status})`);
    const data = (await response.json()) as { AbstractText?: unknown; AbstractURL?: unknown; Heading?: unknown; RelatedTopics?: unknown };
    const results: WebSearchResult[] = [];
    const abstract = cleanText(data.AbstractText);
    const abstractUrl = cleanText(data.AbstractURL);
    if (abstract && abstractUrl) results.push({ title: cleanText(data.Heading) || 'ملخص البحث', url: abstractUrl, snippet: abstract.slice(0, MAX_SNIPPET_LENGTH) });
    if (Array.isArray(data.RelatedTopics)) flattenTopics(data.RelatedTopics, results);
    return results.slice(0, MAX_RESULTS);
  } catch (error) {
    if (signal?.aborted) {
      const cancelled = new Error('تم إلغاء البحث الويب.');
      cancelled.name = 'AbortError';
      throw cancelled;
    }
    if (error instanceof Error && error.name === 'AbortError') throw new Error('انتهت مهلة البحث الويب؛ تحقق من الاتصال وحاول مجدداً.');
    throw error instanceof Error ? error : new Error('تعذر تنفيذ البحث الويب.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

export function formatWebContext(results: WebSearchResult[]): string {
  if (!results.length) return '\n\n[نتيجة البحث الويب: لم يعثر محرك البحث على مصادر مباشرة. أجب بوضوح ولا تخترع مصادر.]';
  return `\n\n[مصادر بحث ويب حديثة — استخدمها للتحقق، واذكر الروابط عند الحاجة]\n${results.map((result, index) => `${index + 1}. ${result.title}\n${result.snippet}\nالرابط: ${result.url}`).join('\n\n')}\n[/مصادر بحث الويب]`;
}
