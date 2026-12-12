import { describe, expect, it } from 'vitest';
import { AsyncSessionGuard } from '../lib/async-session-guard';

describe('AsyncSessionGuard', () => {
  it('invalidates prior asynchronous work when a newer session starts', () => {
    const guard = new AsyncSessionGuard();
    const first = guard.begin();
    const second = guard.begin();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it('invalidates pending work when explicitly cancelled and permits a later session', () => {
    const guard = new AsyncSessionGuard();
    const pending = guard.begin();
    guard.invalidate();
    expect(pending()).toBe(false);
    const next = guard.begin();
    expect(next()).toBe(true);
  });

  it('permanently invalidates work after screen disposal', () => {
    const guard = new AsyncSessionGuard();
    const pending = guard.begin();
    guard.dispose();
    expect(pending()).toBe(false);
    expect(guard.begin()()).toBe(false);
  });
});
