import { DEFAULT_SERVER_SETTINGS } from './local-server-settings';

export type HttpRequest = {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
};
export function parseHttpRequest(raw: string, maxBodyBytes = DEFAULT_SERVER_SETTINGS.maxBodyBytes): HttpRequest | null {
  const separator = raw.indexOf("\r\n\r\n");
  if (separator < 0) {
    if (raw.length > 16384) throw new Error("Request headers too large");
    return null;
  }
  if (separator > 16384) throw new Error("Request headers too large");
  const lines = raw.slice(0, separator).split("\r\n");
  const first = lines.shift()?.match(/^([A-Z]+) (\/\S*) HTTP\/1\.[01]$/);
  if (!first) throw new Error("Invalid HTTP request");
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const index = line.indexOf(":");
    if (index <= 0) throw new Error("Invalid header");
    const name = line.slice(0, index).trim().toLowerCase();
    if (name in headers) throw new Error("Duplicate HTTP header");
    headers[name] = line.slice(index + 1).trim();
  }
  if (headers["transfer-encoding"])
    throw new Error("Chunked request bodies are not supported");
  const lengthText = headers["content-length"] || "0";
  if (!/^\d+$/.test(lengthText)) throw new Error("Invalid Content-Length");
  const length = Number(lengthText);
  if (!Number.isSafeInteger(length) || length > maxBodyBytes)
    throw new Error("Request body too large");
  const bytes = new TextEncoder().encode(raw.slice(separator + 4));
  if (bytes.byteLength < length) return null;
  return {
    method: first[1],
    path: first[2].split("?")[0],
    headers,
    body: new TextDecoder().decode(bytes.slice(0, length)),
  };
}
export function getCorsHeaders(origin?: string): string {
  const allowed = origin && /^(https?:\/\/)(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    ? origin
    : 'http://localhost:8081';
  return `Access-Control-Allow-Origin: ${allowed}\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nVary: Origin\r\n`;
}

export const corsHeaders = getCorsHeaders();
export function httpResponse(
  status: number,
  body: unknown,
  html = false,
  origin?: string,
): string {
  const payload = html ? String(body) : JSON.stringify(body);
  return `HTTP/1.1 ${status} ${status === 200 ? "OK" : "Error"}\r\nContent-Type: ${html ? "text/html" : "application/json"}; charset=utf-8\r\nContent-Length: ${new TextEncoder().encode(payload).byteLength}\r\n${getCorsHeaders(origin)}Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n${payload}`;
}
