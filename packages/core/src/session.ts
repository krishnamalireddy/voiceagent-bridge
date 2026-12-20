import type { SessionData } from "./types.js";

/**
 * Where conversations are kept. Implement this interface to use Redis,
 * DynamoDB, a database, etc. All methods may be async.
 */
export interface SessionStore {
  get(sessionId: string): Promise<SessionData | undefined>;
  set(sessionId: string, data: SessionData, ttlMs: number): Promise<void>;
  delete(sessionId: string): Promise<void>;
}

export interface MemorySessionStoreOptions {
  /** Oldest sessions are evicted past this count. Default 10,000. */
  maxSessions?: number;
  /** Clock override for tests. */
  now?: () => number;
}

/**
 * In-process store. Fine for a single long-running server; use a shared
 * store when you run several instances or serverless functions.
 */
export class MemorySessionStore implements SessionStore {
  private readonly entries = new Map<string, { data: SessionData; expiresAt: number }>();
  private readonly maxSessions: number;
  private readonly now: () => number;

  constructor(options: MemorySessionStoreOptions = {}) {
    this.maxSessions = options.maxSessions ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  async get(sessionId: string): Promise<SessionData | undefined> {
    const entry = this.entries.get(sessionId);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(sessionId);
      return undefined;
    }
    return structuredClone(entry.data);
  }

  async set(sessionId: string, data: SessionData, ttlMs: number): Promise<void> {
    this.entries.delete(sessionId); // re-insert so Map order tracks recency
    this.entries.set(sessionId, { data: structuredClone(data), expiresAt: this.now() + ttlMs });
    while (this.entries.size > this.maxSessions) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  async delete(sessionId: string): Promise<void> {
    this.entries.delete(sessionId);
  }

  /** Number of stored sessions (including expired ones not yet swept). */
  get size(): number {
    return this.entries.size;
  }
}
