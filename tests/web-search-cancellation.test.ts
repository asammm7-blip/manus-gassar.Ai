import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchWeb } from '../lib/web-search-service';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('web search cancellation', () => {
  it('rejects immediately when the chat signal is already aborted', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    controller.abort();
    await expect(searchWeb('اختبار', 8_000, controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aborts the in-flight network request when the chat is cancelled', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        }, { once: true });
      }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = searchWeb('اختبار', 8_000, controller.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError', message: 'تم إلغاء البحث الويب.' });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});
