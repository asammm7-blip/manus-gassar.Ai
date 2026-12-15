import { describe, expect, it } from 'vitest';
import { resolveLocalAudioFormat } from '../lib/local-audio-format';

describe('local audio format validation', () => {
  it('accepts WAV only when MIME, extension and RIFF/WAVE signature agree', () => {
    expect(resolveLocalAudioFormat({
      name: 'sample.wav',
      mimeType: 'audio/wav',
      base64: 'UklGRgAAAABXQVZF',
    })).toBe('wav');
  });

  it('accepts MP3 with a valid MPEG frame signature', () => {
    expect(resolveLocalAudioFormat({
      name: 'sample.mp3',
      mimeType: 'audio/mpeg',
      base64: '/+M=',
    })).toBe('mp3');
  });

  it.each([
    { name: 'sample.m4a', mimeType: 'audio/mp4', base64: 'UklGRgAAAABXQVZF' },
    { name: 'sample.ogg', mimeType: 'audio/ogg', base64: 'UklGRgAAAABXQVZF' },
    { name: 'sample.flac', mimeType: 'audio/flac', base64: 'UklGRgAAAABXQVZF' },
    { name: 'sample.mp3', mimeType: 'audio/wav', base64: 'UklGRgAAAABXQVZF' },
    { name: 'sample.wav', mimeType: 'audio/wav', base64: '/+M=' },
    { name: 'sample.wav', mimeType: 'application/octet-stream', base64: 'UklGRgAAAABXQVZF' },
    { name: 'sample.wav', mimeType: 'audio/wav', base64: '' },
  ])('rejects unsupported or contradictory metadata for $name', input => {
    expect(() => resolveLocalAudioFormat(input)).toThrow('WAV وMP3');
  });
});
