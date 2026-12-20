import { BridgeError } from "../errors.js";
import type { AgentAdapter, AgentContext, AgentResult } from "../types.js";

export interface RestAgentOptions {
  /** Endpoint of your existing chatbot or agent. */
  url: string;
  /** Default "POST". */
  method?: "POST" | "PUT" | "GET";
  /** Static headers, or a function for per-request headers (e.g. fresh tokens). */
  headers?:
    | Record<string, string>
    | ((ctx: AgentContext) => Record<string, string> | Promise<Record<string, string>>);
  /**
   * Build the JSON request body. Default:
   * `{ message, sessionId, history, agent, locale }`.
   */
  body?: (ctx: AgentContext) => unknown;
  /**
   * Pick the answer out of the JSON response. By default the first string
   * found at `reply`, `text`, `answer`, `message`, `output`, `response` or
   * `content` is used, or the whole body if it is plain text.
   */
  parseResponse?: (body: unknown, response: Response) => AgentResult | Promise<AgentResult>;
  /** Custom fetch, e.g. for proxies or tests. */
  fetch?: typeof fetch;
}

const ANSWER_KEYS = ["reply", "text", "answer", "message", "output", "response", "content"];

export function defaultParseResponse(body: unknown): AgentResult {
  if (typeof body === "string") return body;
  if (body && typeof body === "object") {
    for (const key of ANSWER_KEYS) {
      const value = (body as Record<string, unknown>)[key];
      if (typeof value === "string") return value;
    }
  }
  throw new BridgeError(
    "INVALID_OUTPUT",
    `REST agent response had none of: ${ANSWER_KEYS.join(", ")}. Provide parseResponse.`,
  );
}

/**
 * Connect an agent that already has an HTTP API, without changing it.
 *
 * ```ts
 * new VoiceAgentBridge({ agent: restAgent({ url: "https://my-bot.example.com/chat" }) });
 * ```
 */
export function restAgent(options: RestAgentOptions): AgentAdapter {
  const url = new URL(options.url); // throws early on a bad URL
  const method = options.method ?? "POST";
  const doFetch = options.fetch ?? fetch;
  const buildBody =
    options.body ??
    ((ctx: AgentContext) => ({
      message: ctx.message,
      sessionId: ctx.sessionId,
      history: ctx.history.map(({ role, content }) => ({ role, content })),
      agent: ctx.agentName,
      locale: ctx.locale,
    }));
  const parse = options.parseResponse ?? defaultParseResponse;

  return {
    name: `rest:${url.host}`,
    async handle(ctx) {
      const extraHeaders =
        typeof options.headers === "function" ? await options.headers(ctx) : options.headers;
      const headers: Record<string, string> = {
        accept: "application/json, text/plain",
        ...extraHeaders,
      };
      let target = url;
      let body: string | undefined;
      if (method === "GET") {
        target = new URL(url);
        target.searchParams.set("message", ctx.message);
        target.searchParams.set("sessionId", ctx.sessionId);
      } else {
        headers["content-type"] ??= "application/json";
        body = JSON.stringify(buildBody(ctx));
      }

      const response = await doFetch(target, { method, headers, body, signal: ctx.signal });
      if (!response.ok) {
        throw new BridgeError("AGENT_FAILED", `REST agent returned HTTP ${response.status}`);
      }
      const type = response.headers.get("content-type") ?? "";
      const parsed: unknown = type.includes("json") ? await response.json() : await response.text();
      return parse(parsed, response);
    },
  };
}
