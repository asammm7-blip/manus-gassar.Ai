import { useEffect } from 'react';

/**
 * قياسات خفيفة تخص JavaScript فقط.
 * لا تدّعي هذه الخدمة قياس RAM/CPU أو تشفير البيانات؛ تلك القدرات يجب أن تأتي
 * من وحدة Android أصلية أو خدمة تشفير مخصصة، وليس من قيم ثابتة أو Base64.
 */
class PerformanceService {
  private metrics: Record<string, number> = {};
  private startTimes: Record<string, number> = {};

  startMeasure(label: string): void {
    this.startTimes[label] = Date.now();
  }

  endMeasure(label: string): number {
    const startedAt = this.startTimes[label];
    if (!startedAt) return 0;
    const duration = Math.max(0, Date.now() - startedAt);
    this.metrics[label] = duration;
    delete this.startTimes[label];
    return duration;
  }

  getMetrics(): Record<string, number> {
    return { ...this.metrics };
  }

  clearMetrics(): void {
    this.metrics = {};
  }

  debounce<T extends (...args: any[]) => any>(func: T, wait: number): (...args: Parameters<T>) => void {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    return (...args: Parameters<T>) => {
      if (timeout) clearTimeout(timeout);
      timeout = setTimeout(() => func(...args), wait);
    };
  }

  throttle<T extends (...args: any[]) => any>(func: T, limit: number): (...args: Parameters<T>) => void {
    let lastRun = 0;
    let trailing: ReturnType<typeof setTimeout> | null = null;
    return (...args: Parameters<T>) => {
      const remaining = limit - (Date.now() - lastRun);
      if (remaining <= 0) {
        if (trailing) clearTimeout(trailing);
        trailing = null;
        lastRun = Date.now();
        func(...args);
        return;
      }
      if (!trailing) {
        trailing = setTimeout(() => {
          trailing = null;
          lastRun = Date.now();
          func(...args);
        }, remaining);
      }
    };
  }

  /** JavaScript cannot force native GC in a release React Native runtime. */
  async cleanupMemory(): Promise<void> {
    return Promise.resolve();
  }

  getPerformanceStats(): { metrics: Record<string, number> } {
    return { metrics: this.getMetrics() };
  }
}

export const performanceService = new PerformanceService();

export function usePerformance(label: string): PerformanceService {
  useEffect(() => {
    performanceService.startMeasure(label);
    return () => {
      performanceService.endMeasure(label);
    };
  }, [label]);
  return performanceService;
}

export function useCleanup(callback: () => void): void {
  useEffect(() => () => {
    callback();
    void performanceService.cleanupMemory();
  }, [callback]);
}
