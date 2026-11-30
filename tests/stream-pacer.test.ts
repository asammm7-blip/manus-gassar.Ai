import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreamPacer } from '@/src/chat/stream-pacer';

describe('StreamPacer', () => {
  afterEach(() => vi.useRealTimers());

  it('coalesces text and reasoning callbacks into one paced delta', () => {
    vi.useFakeTimers();
    const sink = vi.fn();
    const pacer = new StreamPacer(sink, 24);
    pacer.push({ text: 'مر' });
    pacer.push({ text: 'حباً', reasoning: 'تحليل' });
    expect(sink).not.toHaveBeenCalled();
    vi.advanceTimersByTime(24);
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith({ text: 'مرحباً', reasoning: 'تحليل' });
    pacer.close();
  });

  it('drains a pending batch immediately before final response commit', async () => {
    const sink = vi.fn();
    const pacer = new StreamPacer(sink, 1000);
    pacer.push({ text: 'final' });
    await pacer.drain();
    expect(sink).toHaveBeenCalledWith({ text: 'final' });
    pacer.close();
  });
});
