import type { CookieOptions, Request } from "express";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const TRUSTED_PARENT_DOMAINS = ["manuspre.computer", "manus.computer", "manus.space"] as const;

function isIpAddress(host: string) {
  // Basic IPv4 check and IPv6 presence detection.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes(":");
}

function isSecureRequest(req: Request) {
  if (req.protocol === "https") return true;

  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;

  const protoList = Array.isArray(forwardedProto) ? forwardedProto : forwardedProto.split(",");

  return protoList.some((proto) => proto.trim().toLowerCase() === "https");
}

/**
 * Extract parent domain for cookie sharing across subdomains.
 * e.g., "3000-xxx.manuspre.computer" -> ".manuspre.computer"
 * This allows cookies set by 3000-xxx to be read by 8081-xxx
 */
function getParentDomain(hostname: string): string | undefined {
  // Don't set domain for localhost or IP addresses
  if (LOCAL_HOSTS.has(hostname) || isIpAddress(hostname)) {
    return undefined;
  }

  const configured = process.env.COOKIE_PARENT_DOMAIN?.trim().toLowerCase();
  const trustedDomain = configured && isTrustedSubdomain(hostname, configured)
    ? configured
    : TRUSTED_PARENT_DOMAINS.find((domain) => isTrustedSubdomain(hostname, domain));

  return trustedDomain ? `.${trustedDomain}` : undefined;
}

function isTrustedSubdomain(hostname: string, parentDomain: string): boolean {
  const normalizedParent = parentDomain.replace(/^\.+/, "");
  return hostname.endsWith(`.${normalizedParent}`) && hostname !== normalizedParent;
}

export function getSessionCookieOptions(
  req: Request,
): Pick<CookieOptions, "domain" | "httpOnly" | "path" | "sameSite" | "secure"> {
  const hostname = typeof req.hostname === "string" && req.hostname.trim()
    ? req.hostname.trim().toLowerCase()
    : "localhost";
  const secure = isSecureRequest(req);
  const domain = getParentDomain(hostname);

  return {
    domain,
    httpOnly: true,
    path: "/",
    // SameSite=None is rejected by browsers unless Secure is also set.
    sameSite: secure ? "none" : "lax",
    secure,
  };
}
