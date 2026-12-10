type LogValue = unknown;

const SENSITIVE_KEY = /(authorization|cookie|set-cookie|token|secret|password|api[-_]?key|code|state|body|headers|user|email)/i;

function sanitizeText(value: string): string {
  return value
    .replace(/([?&](?:key|token|code|state|sessionToken|api[_-]?key)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/Bearer\s+[^\s]+/gi, 'Bearer [REDACTED]');
}

function redact(value: LogValue, key?: string): LogValue {
  if (key && SENSITIVE_KEY.test(key)) return '[REDACTED]';
  if (typeof value === 'string') return sanitizeText(value);
  if (value == null || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) return {
    name: value.name,
    message: sanitizeText(value.message),
  };
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([name, item]) => [name, redact(item, name)]));
  }
  return '[REDACTED]';
}

const enabled = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

export const logger = {
  debug(message: string, context?: Record<string, unknown>) {
    if (enabled) console.debug(message, context ? redact(context) : undefined);
  },
  info(message: string, context?: Record<string, unknown>) {
    if (enabled) console.info(message, context ? redact(context) : undefined);
  },
  warn(message: string, context?: Record<string, unknown>) {
    console.warn(message, context ? redact(context) : undefined);
  },
  error(message: string, error?: unknown, context?: Record<string, unknown>) {
    console.error(message, redact(error), context ? redact(context) : undefined);
  },
};

export { redact };
