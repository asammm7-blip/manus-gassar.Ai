import { describe, expect, it } from 'vitest';
import { parseHttpRequest, httpResponse, getCorsHeaders } from '../lib/local-server-protocol';
import { validateServerSettings, type LocalServerSettings } from '../lib/local-server-settings';

describe('local server safety', () => {
  it('uses distinct API/dashboard ports with LAN authentication', () => {
    expect(validateServerSettings({})).toMatchObject({ port: 11434, dashboardPort: 8080, bindHost: '127.0.0.1', requireAuth: true });
  });
  const unsafeSettings: Partial<LocalServerSettings>[] = [{ port: 10 }, { port: 8080 }, { dashboardPort: 11434 }, { requestTimeoutMs: 1 }, { maxBodyBytes: 999999999 }, { temperature: 5 }, { maxOutputTokens: -1 }, { maxRequestsPerMinute: 0 }, { maxRequestsPerMinute: 601 }, { bindHost: '0.0.0.0', requireAuth: false }];
  it.each(unsafeSettings)('rejects unsafe settings %j', input => {
    expect(() => validateServerSettings(input)).toThrow();
  });
  it('allows no-auth only on loopback', () => {
    expect(validateServerSettings({ bindHost: '127.0.0.1', requireAuth: false }).requireAuth).toBe(false);
  });
  it('truncates UTF-8 bodies by bytes rather than characters', () => {
    const body = '{"سؤال":"مرحبا"}';
    const length = new TextEncoder().encode(body).length;
    const result = parseHttpRequest(`POST /api/chat HTTP/1.1\r\nContent-Length: ${length}\r\n\r\n${body}NEXT`);
    expect(result?.body).toBe(body);
  });
  it.each(['Content-Length: -1', 'Content-Length: abc', 'Transfer-Encoding: chunked', 'Content-Length: 999999999', 'Content-Length: 2\r\nContent-Length: 2'])('rejects ambiguous or huge headers %s', header => {
    expect(() => parseHttpRequest(`POST /api/chat HTTP/1.1\r\n${header}\r\n\r\n{}`)).toThrow();
  });
  it('includes authorization preflight headers', () => {
    expect(httpResponse(200, { ok: true })).toContain('Access-Control-Allow-Headers: Authorization, Content-Type');
  });
  it('varies response CORS for a permitted local origin without reflecting arbitrary origins', () => {
    expect(httpResponse(200, { ok: true }, false, 'http://localhost:9090'))
      .toContain('Access-Control-Allow-Origin: http://localhost:9090');
    expect(httpResponse(200, { ok: true }, false, 'https://evil.example'))
      .not.toContain('Access-Control-Allow-Origin: https://evil.example');
  });
  it('rejects oversized headers', () => {
    expect(() => parseHttpRequest('x'.repeat(17000))).toThrow();
  });
  it('uses the configured body limit and rejects wildcard CORS', () => {
    const body = '12345';
    const request = `POST /api/chat HTTP/1.1\r\nContent-Length: ${body.length}\r\n\r\n${body}`;
    expect(parseHttpRequest(request, 5)?.body).toBe(body);
    expect(() => parseHttpRequest(request, 4)).toThrow('Request body too large');
    expect(getCorsHeaders('https://evil.example')).not.toContain('Access-Control-Allow-Origin: *');
    expect(getCorsHeaders('http://localhost:8081')).toContain('Access-Control-Allow-Origin: http://localhost:8081');
  });
});
