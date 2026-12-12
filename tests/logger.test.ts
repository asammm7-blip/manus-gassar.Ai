import { describe, expect, it } from 'vitest';
import { redact } from '../lib/_core/logger';

describe('logger redaction', () => {
  it('redacts OAuth code and state embedded in endpoint strings', () => {
    expect(redact('/api/oauth/mobile?code=private-code&state=private-state')).toBe(
      '/api/oauth/mobile?code=[REDACTED]&state=[REDACTED]',
    );
  });

  it('redacts bearer credentials embedded in error text', () => {
    expect(redact(new Error('request failed Bearer private-token'))).toMatchObject({
      message: 'request failed Bearer [REDACTED]',
    });
  });
});
