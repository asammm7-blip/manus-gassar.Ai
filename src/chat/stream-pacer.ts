export type PacedDelta = { text?: string; reasoning?: string };

type Sink = (delta: PacedDelta) => void;

/**
 * Coalesces token callbacks into small frame-friendly batches. This keeps the
 * native/cloud callback rate from forcing a full React tree update per token.
 */
export class StreamPacer {
  private pending: PacedDelta = {};
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waiters: Array<() => void> = [];
  private closed = false;

  constructor(private readonly sink: Sink, private readonly intervalMs = 24) {}

  push(delta: PacedDelta) {
    if (this.closed) return;
    if (delta.text) this.pending.text = `${this.pending.text ?? ''}${delta.text}`;
    if (delta.reasoning) this.pending.reasoning = `${this.pending.reasoning ?? ''}${delta.reasoning}`;
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.intervalMs);
  }

  flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const delta = this.pending;
    this.pending = {};
    if (delta.text || delta.reasoning) this.sink(delta);
    if (!this.pending.text && !this.pending.reasoning) {
      const waiters = this.waiters.splice(0);
      waiters.forEach(resolve => resolve());
    }
  }

  drain(): Promise<void> {
    if (!this.pending.text && !this.pending.reasoning && !this.timer) return Promise.resolve();
    return new Promise(resolve => {
      this.waiters.push(resolve);
      this.flush();
    });
  }

  close() {
    this.closed = true;
    this.flush();
    this.waiters.splice(0).forEach(resolve => resolve());
  }
}
