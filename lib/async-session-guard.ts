export type IsCurrentSession = () => boolean;

/** Invalidates asynchronous UI work when a session is replaced or its screen closes. */
export class AsyncSessionGuard {
  private generation = 0;
  private disposed = false;

  begin(): IsCurrentSession {
    if (this.disposed) return () => false;
    const generation = ++this.generation;
    return () => !this.disposed && generation === this.generation;
  }

  invalidate(): void {
    if (!this.disposed) this.generation += 1;
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
  }
}
