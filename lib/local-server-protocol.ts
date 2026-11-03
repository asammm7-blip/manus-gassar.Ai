export function parseHttpRequest(raw: string): { method: string; path: string; headers: Record<string, string>; body: string } | null {
  const separator = raw.indexOf('\r\n\r\n');
  if (separator < 0) return null;
  const head = raw.slice(0, separator).split('\r\n');
  const [method = '', path = ''] = (head.shift() || '').split(' ');
  const headers: Record<string, string> = {};
  for (const line of head) {
    const index = line.indexOf(':');
    if (index > 0) headers[line.slice(0, index).trim().toLowerCase()] = line.slice(index + 1).trim();
  }
  const body = raw.slice(separator + 4);
  const contentLength = Number(headers['content-length'] || 0);
  if (contentLength > new TextEncoder().encode(body).byteLength) return null;
  return { method, path, headers, body: body.slice(0, contentLength || body.length) };
}
