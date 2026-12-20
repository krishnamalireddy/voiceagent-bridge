import { createHash } from "node:crypto";

export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

/**
 * Minimal structured logger. Compatible with pino and Fastify's logger,
 * so you can pass either straight in.
 */
export interface Logger {
  debug(obj: Record<string, unknown>, msg?: string): void;
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

/** JSON-lines logger writing to stderr. */
export function createConsoleLogger(level: LogLevel = "info"): Logger {
  const write = (lvl: Exclude<LogLevel, "silent">, obj: Record<string, unknown>, msg?: string) => {
    if (ORDER[lvl] < ORDER[level]) return;
    process.stderr.write(
      `${JSON.stringify({ level: lvl, time: new Date().toISOString(), msg, ...obj })}\n`,
    );
  };
  return {
    debug: (o, m) => write("debug", o, m),
    info: (o, m) => write("info", o, m),
    warn: (o, m) => write("warn", o, m),
    error: (o, m) => write("error", o, m),
  };
}

export const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

/**
 * One-way, short hash so logs can correlate a session without storing the
 * raw id (Alexa user and session ids are personal data).
 */
export function hashId(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, 12);
}

/** Safe error summary for logs: never includes request content. */
export function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return {
      errorName: error.name,
      errorMessage: error.message,
      ...(code ? { errorCode: code } : {}),
    };
  }
  return { errorName: typeof error };
}
