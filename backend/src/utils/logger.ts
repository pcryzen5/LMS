import { config } from '../config/index.js';
import { getCorrelationId } from './requestContext.js';

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'tokenhash',
  'authorization',
  'cookie',
  'secret',
  'sessionsecret',
  'creditcard',
  'apikey',
  'api_key',
  'signature',
  'x-mock-billing-signature',
  'set-cookie',
  'webhooksecret',
  'metrics_token',
  // PII
  'email',
  'firstname',
  'lastname',
  'phone',
  'ipaddress',
  'useragent',
]);

function redact(obj: unknown): unknown {
  if (typeof obj !== 'object' || obj === null) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(redact);
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      result[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      result[key] = redact(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export const logger = {
  log(level: LogLevel, message: string, meta?: Record<string, unknown>) {
    if (config.NODE_ENV === 'test' && level === 'debug') {
      return;
    }

    const payload = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...(getCorrelationId() ? { requestId: getCorrelationId() } : {}),
      ...(meta ? { meta: redact(meta) } : {}),
    };

    if (config.NODE_ENV === 'production') {
      console.log(JSON.stringify(payload));
    } else {
      const metaStr = meta ? ` ${JSON.stringify(redact(meta))}` : '';
      const prefix = `[${payload.timestamp}] [${level.toUpperCase()}]`;
      if (level === 'error') {
        console.error(`${prefix} ${message}${metaStr}`);
      } else if (level === 'warn') {
        console.warn(`${prefix} ${message}${metaStr}`);
      } else {
        console.log(`${prefix} ${message}${metaStr}`);
      }
    }
  },

  info(message: string, meta?: Record<string, unknown>) {
    this.log('info', message, meta);
  },
  warn(message: string, meta?: Record<string, unknown>) {
    this.log('warn', message, meta);
  },
  error(message: string, meta?: Record<string, unknown>) {
    this.log('error', message, meta);
  },
  debug(message: string, meta?: Record<string, unknown>) {
    this.log('debug', message, meta);
  },
};
