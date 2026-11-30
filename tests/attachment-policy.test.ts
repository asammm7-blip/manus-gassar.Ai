import { describe, expect, it } from 'vitest';
import { evaluateAttachmentCapability } from '@/src/attachments/attachment-policy';
import { resolveSpeechRoute } from '@/src/audio/mode-capability-resolver';

describe('attachment and audio policies', () => {
  it('blocks web links offline and allows them online', () => {
    expect(evaluateAttachmentCapability('link', 'offline', {}, false).allowed).toBe(false);
    expect(evaluateAttachmentCapability('link', 'online', {}, true).allowed).toBe(true);
  });

  it('only allows direct media when model capabilities advertise it', () => {
    expect(evaluateAttachmentCapability('audio', 'online', { audio: false }, true).allowed).toBe(false);
    expect(evaluateAttachmentCapability('audio', 'online', { audio: true }, true).allowed).toBe(true);
    expect(evaluateAttachmentCapability('video', 'online', { video: true }, true).allowed).toBe(true);
  });

  it('never falls back to network in offline mode', () => {
    expect(resolveSpeechRoute('offline', { isOnline: true, localReady: false, allowFallback: true }).allowed).toBe(false);
    expect(resolveSpeechRoute('offline', { isOnline: true, localReady: true, allowFallback: false }).source).toBe('local');
  });

  it('uses online recognition in online mode and local first in auto', () => {
    expect(resolveSpeechRoute('online', { isOnline: true, localReady: true, allowFallback: true }).source).toBe('online');
    expect(resolveSpeechRoute('auto', { isOnline: true, localReady: true, allowFallback: true }).source).toBe('local');
  });
});
