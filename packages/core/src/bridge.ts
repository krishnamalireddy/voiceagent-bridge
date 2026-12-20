import { randomUUID } from "node:crypto";
import { BridgeError } from "./errors.js";
import {
  createConsoleLogger,
  describeError,
  hashId,
  type LogLevel,
  type Logger,
} from "./logger.js";
import { MemorySessionStore, type SessionStore } from "./session.js";
import { formatForSpeech, splitSpeech } from "./speech.js";
import type {
  AgentContext,
  AgentHandler,
  AgentLike,
  AskInput,
  BridgeResponse,
  ResponseStatus,
  SessionData,
  Turn,
} from "./types.js";
import {
  normalizeResult,
  validateAgentName,
  validateMessage,
  validateSessionId,
  type NormalizedResult,
} from "./validation.js";

/** Words the bridge speaks on its own. Override them to change tone or language. */
export interface BridgeMessages {
  error: string;
  timeout: string;
  pending: string;
  stillWorking: string;
  nothingPending: string;
  noMore: string;
  failedInBackground: string;
}

export const DEFAULT_MESSAGES: BridgeMessages = {
  error: "Sorry, something went wrong while getting your answer. Please try again.",
  timeout: "Sorry, that took too long. Please try again.",
  pending: "I'm working on that. Ask me for the result in a moment.",
  stillWorking: "I'm still working on it. Try again in a moment.",
  nothingPending: "I don't have any results waiting for you.",
  noMore: "That's everything.",
  failedInBackground: "Sorry, I couldn't finish your earlier request. Please ask again.",
};

export interface DeferredResultEvent {
  sessionId: string;
  agentName: string;
  question: string;
  status: "done" | "error";
  text?: string;
}

export interface VoiceAgentBridgeOptions {
  /** A single agent. Shorthand for `agents: { default: agent }`. */
  agent?: AgentLike;
  /** Several named agents. Names: letters, digits, '_' or '-'. */
  agents?: Record<string, AgentLike>;
  /** Agent used when a request names none. Defaults to "default" or the first agent. */
  defaultAgent?: string;
  /** Pick an agent from the message, e.g. by keyword. Return undefined for the default. */
  route?: (input: { message: string }) => string | undefined;

  /** Defaults to an in-memory store. */
  sessionStore?: SessionStore;
  history?: {
    /** Messages kept per conversation (user and assistant each count). Default 20. 0 disables. */
    maxTurns?: number;
    /** How long an idle conversation is kept. Default 30 minutes. */
    ttlMs?: number;
  };

  /**
   * Longest time the agent may run, in ms. Default 15,000.
   * With `softTimeoutMs` set, this is the limit for the background run.
   */
  timeoutMs?: number;
  /**
   * If set, the bridge replies "I'm working on that" after this many ms and
   * lets the agent keep running. The answer is collected later with
   * `collect()` or delivered through `onDeferredResult`.
   * Voice platforms wait only a few seconds, so 5,000-6,000 suits most agents.
   */
  softTimeoutMs?: number;
  onDeferredResult?: (event: DeferredResultEvent) => void | Promise<void>;

  /** Default 1,000 characters. */
  maxInputLength?: number;
  /** Agent answers longer than this are cut. Default 20,000 characters. */
  maxOutputLength?: number;
  /** Characters spoken per turn before offering to continue. Default 600. */
  maxSpeechChars?: number;

  logger?: Logger;
  /** Used only when no `logger` is given. Default "info". */
  logLevel?: LogLevel;
  /** Log message and answer text. Off by default; avoid in production. */
  logContent?: boolean;

  messages?: Partial<BridgeMessages>;
}

interface ResolvedAgent {
  name: string;
  handle: AgentHandler;
}

const toHandler = (agent: AgentLike): AgentHandler =>
  typeof agent === "function" ? agent : (ctx) => agent.handle(ctx);

export class VoiceAgentBridge {
  readonly messages: BridgeMessages;
  private readonly agents = new Map<string, AgentHandler>();
  private readonly defaultAgent: string;
  private readonly store: SessionStore;
  private readonly logger: Logger;
  private readonly options: Required<
    Pick<
      VoiceAgentBridgeOptions,
      "timeoutMs" | "maxInputLength" | "maxOutputLength" | "maxSpeechChars" | "logContent"
    >
  > & { maxTurns: number; ttlMs: number; softTimeoutMs?: number };
  private readonly route?: VoiceAgentBridgeOptions["route"];
  private readonly onDeferredResult?: VoiceAgentBridgeOptions["onDeferredResult"];
  private readonly background = new Set<Promise<void>>();

  constructor(options: VoiceAgentBridgeOptions) {
    if (options.agent) this.agents.set("default", toHandler(options.agent));
    for (const [name, agent] of Object.entries(options.agents ?? {})) {
      this.agents.set(validateAgentName(name), toHandler(agent));
    }
    if (this.agents.size === 0) {
      throw new BridgeError("CONFIG", "Provide `agent` or at least one entry in `agents`");
    }
    const first = this.agents.keys().next().value as string;
    this.defaultAgent = options.defaultAgent ?? (this.agents.has("default") ? "default" : first);
    if (!this.agents.has(this.defaultAgent)) {
      throw new BridgeError("CONFIG", `defaultAgent "${this.defaultAgent}" is not configured`);
    }

    const timeoutMs = options.timeoutMs ?? 15_000;
    if (options.softTimeoutMs !== undefined && options.softTimeoutMs >= timeoutMs) {
      throw new BridgeError("CONFIG", "softTimeoutMs must be smaller than timeoutMs");
    }
    this.options = {
      timeoutMs,
      softTimeoutMs: options.softTimeoutMs,
      maxInputLength: options.maxInputLength ?? 1_000,
      maxOutputLength: options.maxOutputLength ?? 20_000,
      maxSpeechChars: options.maxSpeechChars ?? 600,
      logContent: options.logContent ?? false,
      maxTurns: Math.max(0, options.history?.maxTurns ?? 20),
      ttlMs: options.history?.ttlMs ?? 30 * 60_000,
    };
    this.store = options.sessionStore ?? new MemorySessionStore();
    this.logger = options.logger ?? createConsoleLogger(options.logLevel ?? "info");
    this.messages = { ...DEFAULT_MESSAGES, ...options.messages };
    this.route = options.route;
    this.onDeferredResult = options.onDeferredResult;
  }

  /** Names of the configured agents. */
  get agentNames(): string[] {
    return [...this.agents.keys()];
  }

  /**
   * Send a user's message to an agent and get a speech-ready reply.
   * Throws `BridgeError` with code INVALID_INPUT or UNKNOWN_AGENT for bad
   * requests; agent failures and timeouts come back as a status instead.
   */
  async ask(input: AskInput): Promise<BridgeResponse> {
    const message = validateMessage(input?.message, this.options.maxInputLength);
    const sessionId =
      input.sessionId === undefined ? randomUUID() : validateSessionId(input.sessionId);
    const agent = this.resolveAgent(input.agent, message);
    const source = input.source ?? "rest";
    const session = (await this.store.get(sessionId)) ?? emptySession();
    const started = Date.now();
    const logBase = { session: hashId(sessionId), agent: agent.name, source };

    this.logger.info(
      {
        ...logBase,
        inputLength: message.length,
        ...(this.options.logContent ? { message } : {}),
      },
      "request received",
    );

    const controller = new AbortController();
    const context: AgentContext = {
      message,
      sessionId,
      history: session.history.map((t) => ({ ...t })),
      agentName: agent.name,
      source,
      locale: input.locale,
      userId: input.userId,
      signal: controller.signal,
      metadata: { ...input.metadata },
    };

    const run = this.runWithTimeout(agent, context, controller, this.options.timeoutMs);
    const soft = this.options.softTimeoutMs;
    const outcome = soft === undefined ? await run : await raceSoft(run, soft);

    if (outcome === SOFT_TIMEOUT) {
      const deferredId = randomUUID();
      session.deferred = {
        id: deferredId,
        status: "pending",
        agentName: agent.name,
        question: message,
        startedAt: started,
        delivered: false,
      };
      session.continuation = undefined;
      await this.save(sessionId, session);
      this.trackBackground(this.finishDeferred(sessionId, deferredId, agent.name, message, run));
      this.logger.info({ ...logBase, durationMs: Date.now() - started }, "answer deferred");
      return this.reply("pending", this.messages.pending, sessionId, agent.name, false, session);
    }

    if (outcome.ok) {
      this.appendTurns(session, message, outcome.result.text);
      session.agentName = agent.name;
      const response = this.reply(
        "ok",
        outcome.result.text,
        sessionId,
        agent.name,
        outcome.result.endSession,
        session,
      );
      await this.save(sessionId, session);
      this.logger.info(
        {
          ...logBase,
          status: "ok",
          durationMs: Date.now() - started,
          outputLength: outcome.result.text.length,
          ...(this.options.logContent ? { answer: outcome.result.text } : {}),
        },
        "request completed",
      );
      return response;
    }

    const status: ResponseStatus = outcome.timedOut ? "timeout" : "error";
    this.logger.warn(
      { ...logBase, status, durationMs: Date.now() - started, ...describeError(outcome.error) },
      "agent failed",
    );
    return this.reply(
      status,
      outcome.timedOut ? this.messages.timeout : this.messages.error,
      sessionId,
      agent.name,
      false,
      undefined,
      true,
    );
  }

  /** Read the next part of a long answer. */
  async continue(sessionId: string): Promise<BridgeResponse> {
    validateSessionId(sessionId);
    const session = await this.store.get(sessionId);
    const agentName = session?.agentName ?? this.defaultAgent;
    if (!session?.continuation) {
      return this.reply(
        "empty",
        this.messages.noMore,
        sessionId,
        agentName,
        false,
        undefined,
        true,
      );
    }
    const text = session.continuation;
    session.continuation = undefined;
    const response = this.reply("ok", text, sessionId, agentName, false, session, false, true);
    await this.save(sessionId, session);
    return response;
  }

  /** True when a background answer is ready and not yet delivered. */
  async hasReadyResult(sessionId: string): Promise<boolean> {
    validateSessionId(sessionId);
    const deferred = (await this.store.get(sessionId))?.deferred;
    return !!deferred && deferred.status !== "pending" && !deferred.delivered;
  }

  /** Deliver a background answer started by an earlier `ask()`. */
  async collect(sessionId: string): Promise<BridgeResponse> {
    validateSessionId(sessionId);
    const session = await this.store.get(sessionId);
    const deferred = session?.deferred;
    if (!session || !deferred || deferred.delivered) {
      const name = session?.agentName ?? this.defaultAgent;
      return this.reply(
        "empty",
        this.messages.nothingPending,
        sessionId,
        name,
        false,
        undefined,
        true,
      );
    }
    if (deferred.status === "pending") {
      return this.reply(
        "pending",
        this.messages.stillWorking,
        sessionId,
        deferred.agentName,
        false,
        undefined,
        true,
      );
    }
    deferred.delivered = true;
    if (deferred.status === "error" || !deferred.text) {
      await this.save(sessionId, session);
      return this.reply(
        "error",
        this.messages.failedInBackground,
        sessionId,
        deferred.agentName,
        false,
        undefined,
        true,
      );
    }
    const response = this.reply("ok", deferred.text, sessionId, deferred.agentName, false, session);
    await this.save(sessionId, session);
    return response;
  }

  /** Forget a conversation. */
  async reset(sessionId: string): Promise<void> {
    validateSessionId(sessionId);
    await this.store.delete(sessionId);
  }

  /** Wait for background answers to finish. Useful in tests and graceful shutdown. */
  async idle(): Promise<void> {
    while (this.background.size > 0) await Promise.allSettled([...this.background]);
  }

  // ---------------------------------------------------------------------------

  private resolveAgent(requested: string | undefined, message: string): ResolvedAgent {
    const name = requested ?? this.route?.({ message }) ?? this.defaultAgent;
    const handle = this.agents.get(name);
    if (!handle) throw new BridgeError("UNKNOWN_AGENT", `No agent named "${name}"`);
    return { name, handle };
  }

  private runWithTimeout(
    agent: ResolvedAgent,
    context: AgentContext,
    controller: AbortController,
    timeoutMs: number,
  ): Promise<RunOutcome> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<RunOutcome>((resolve) => {
      timer = setTimeout(() => {
        controller.abort(new BridgeError("TIMEOUT", `Agent exceeded ${timeoutMs} ms`));
        resolve({ ok: false, timedOut: true, error: new BridgeError("TIMEOUT", "timeout") });
      }, timeoutMs);
      timer.unref?.();
    });
    const work = Promise.resolve()
      .then(() => agent.handle(context))
      .then(
        (raw): RunOutcome => {
          try {
            return { ok: true, result: normalizeResult(raw, this.options.maxOutputLength) };
          } catch (error) {
            return { ok: false, timedOut: false, error };
          }
        },
        (error): RunOutcome => ({ ok: false, timedOut: false, error }),
      );
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  private async finishDeferred(
    sessionId: string,
    deferredId: string,
    agentName: string,
    question: string,
    run: Promise<RunOutcome>,
  ): Promise<void> {
    const outcome = await run;
    const session = (await this.store.get(sessionId)) ?? emptySession();
    const current = session.deferred?.id === deferredId;
    if (current && session.deferred) {
      if (outcome.ok) {
        session.deferred.status = "done";
        session.deferred.text = outcome.result.text;
        this.appendTurns(session, question, outcome.result.text);
        session.agentName = agentName;
      } else {
        session.deferred.status = "error";
      }
      await this.save(sessionId, session);
    }
    this.logger.info(
      {
        session: hashId(sessionId),
        agent: agentName,
        status: outcome.ok ? "done" : "error",
        superseded: !current,
        ...(outcome.ok ? {} : describeError(outcome.error)),
      },
      "deferred answer finished",
    );
    if (this.onDeferredResult) {
      try {
        await this.onDeferredResult({
          sessionId,
          agentName,
          question,
          status: outcome.ok ? "done" : "error",
          ...(outcome.ok ? { text: outcome.result.text } : {}),
        });
      } catch (error) {
        this.logger.error(describeError(error), "onDeferredResult failed");
      }
    }
  }

  private trackBackground(task: Promise<void>): void {
    const tracked = task.catch((error) =>
      this.logger.error(describeError(error), "background task failed"),
    );
    this.background.add(tracked);
    void tracked.finally(() => this.background.delete(tracked));
  }

  private appendTurns(session: SessionData, question: string, answer: string): void {
    if (this.options.maxTurns === 0) return;
    const now = Date.now();
    const turns: Turn[] = [
      { role: "user", content: question, at: now },
      { role: "assistant", content: answer, at: now },
    ];
    session.history = [...session.history, ...turns].slice(-this.options.maxTurns);
  }

  /**
   * Build a response. When `session` is given, any unspoken remainder is
   * stored on it so `continue()` can read it.
   */
  private reply(
    status: ResponseStatus,
    text: string,
    sessionId: string,
    agentName: string,
    endSession: boolean,
    session?: SessionData,
    isSystemMessage = false,
    alreadyFormatted = false,
  ): BridgeResponse {
    const formatted = alreadyFormatted ? text : formatForSpeech(text);
    const { speech, rest } = splitSpeech(formatted, this.options.maxSpeechChars);
    if (session && status === "ok") session.continuation = rest;
    return {
      status,
      text: isSystemMessage ? "" : text,
      speech,
      hasMore: !!rest && status === "ok",
      endSession,
      sessionId,
      agentName,
    };
  }

  private async save(sessionId: string, session: SessionData): Promise<void> {
    session.updatedAt = Date.now();
    await this.store.set(sessionId, session, this.options.ttlMs);
  }
}

type RunOutcome =
  { ok: true; result: NormalizedResult } | { ok: false; timedOut: boolean; error: unknown };

const SOFT_TIMEOUT = Symbol("soft-timeout");

function raceSoft(run: Promise<RunOutcome>, ms: number): Promise<RunOutcome | typeof SOFT_TIMEOUT> {
  let timer: NodeJS.Timeout | undefined;
  const soft = new Promise<typeof SOFT_TIMEOUT>((resolve) => {
    timer = setTimeout(() => resolve(SOFT_TIMEOUT), ms);
    timer.unref?.();
  });
  return Promise.race([run, soft]).finally(() => clearTimeout(timer));
}

const emptySession = (): SessionData => ({ history: [], updatedAt: Date.now() });
