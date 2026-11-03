import { describe, expect, it } from 'vitest';
import { parseHttpRequest } from '../lib/local-server-protocol';

describe('local model server HTTP parser', () => {
  it('parses a complete JSON request and normalizes headers', () => {
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'مرحبا' }] });
    const request = parseHttpRequest(`POST /v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: ${new TextEncoder().encode(body).byteLength}\r\nAuthorization: Bearer test\r\n\r\n${body}`);
    expect(request).toMatchObject({ method: 'POST', path: '/v1/chat/completions', headers: { authorization: 'Bearer test' }, body });
  });

  it('waits for the full body when a TCP chunk is incomplete', () => {
    expect(parseHttpRequest('POST /v1/chat/completions HTTP/1.1\r\nContent-Length: 12\r\n\r\n{"messages"')).toBeNull();
  });

  it('supports health-style requests with no body', () => {
    expect(parseHttpRequest('GET /v1/models HTTP/1.1\r\nHost: localhost\r\n\r\n')).toMatchObject({ method: 'GET', path: '/v1/models', body: '' });
  });
});
