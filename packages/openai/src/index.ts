import { BridgeError, type AgentAdapter } from "@voiceagent-bridge/core";

export const DEFAULT_VOICE_PROMPT =
  "You are a helpful voice assistant. Your replies are read aloud, so answer in short, " +
  "plain sentences. Do not use markdown, lists, tables, code blocks or URLs. " +
  "Keep most answers under three sentences unless the user asks for detail.";

export interface OpenAIAgentOptions {
  /** Model name, e.g. the one you already use in your app. Required on purpose: model names change. */
  model: string;
  /** Defaults to the OPENAI_API_KEY environment variable. */
  apiKey?: string;
  /** System prompt. Defaults to a short, voice-friendly prompt. */
  systemPrompt?: string;
  /**
   * API base URL. Change it for OpenAI-compatible servers (Azure OpenAI
   * gateways, Ollama's /v1, vLLM, LM Studio, OpenRouter...).
   */
  baseURL?: string;
  temperature?: number;
  /** Upper bound on answer length, in tokens. */
  maxTokens?: number;
  /** Send earlier turns for context. Default true. */
  includeHistory?: boolean;
  organization?: string;
  /** Extra fields merged into the request body. */
  extraBody?: Record<string, unknown>;
  fetch?: typeof fetch;
}

interface ChatCompletion {
  choices?: { message?: { content?: string | null } }[];
  error?: { message?: string };
}

/**
 * Uses the Chat Completions API, which OpenAI and most compatible servers support.
 *
 * ```ts
 * new VoiceAgentBridge({ agent: openAIAgent({ model: "gpt-4.1-mini" }) });
 * ```
 */
export function openAIAgent(options: OpenAIAgentOptions): AgentAdapter {
  if (!options.model) throw new BridgeError("CONFIG", "openAIAgent: `model` is required");
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const baseURL = (options.baseURL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const isOpenAI = baseURL.startsWith("https://api.openai.com");
  if (!apiKey && isOpenAI) {
    throw new BridgeError("CONFIG", "openAIAgent: set OPENAI_API_KEY or pass apiKey");
  }
  const doFetch = options.fetch ?? fetch;

  return {
    name: `openai:${options.model}`,
    async handle(ctx) {
      const messages = [
        { role: "system", content: options.systemPrompt ?? DEFAULT_VOICE_PROMPT },
        ...(options.includeHistory === false
          ? []
          : ctx.history.map(({ role, content }) => ({ role, content }))),
        { role: "user", content: ctx.message },
      ];
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (apiKey) headers.authorization = `Bearer ${apiKey}`;
      if (options.organization) headers["openai-organization"] = options.organization;

      const response = await doFetch(`${baseURL}/chat/completions`, {
        method: "POST",
        headers,
        signal: ctx.signal,
        body: JSON.stringify({
          model: options.model,
          messages,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
          ...(options.maxTokens !== undefined ? { max_completion_tokens: options.maxTokens } : {}),
          ...options.extraBody,
        }),
      });

      let data: ChatCompletion;
      try {
        data = (await response.json()) as ChatCompletion;
      } catch {
        throw new BridgeError(
          "AGENT_FAILED",
          `OpenAI returned HTTP ${response.status} with no JSON`,
        );
      }
      if (!response.ok) {
        const detail = data.error?.message ? `: ${data.error.message}` : "";
        throw new BridgeError("AGENT_FAILED", `OpenAI returned HTTP ${response.status}${detail}`);
      }
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new BridgeError("INVALID_OUTPUT", "OpenAI returned no text");
      }
      return content;
    },
  };
}
