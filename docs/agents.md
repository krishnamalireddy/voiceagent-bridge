# Agents

An **agent** is anything that takes a message and returns an answer. The bridge accepts three
forms.

## 1. A function

```ts
new VoiceAgentBridge({
  agent: async ({ message, sessionId, history, signal, locale, source }) => {
    return await myAgent.ask(message);
  },
});
```

The context object (`AgentContext`) contains:

| Field       | Description                                                                |
| ----------- | -------------------------------------------------------------------------- |
| `message`   | What the user said, validated and trimmed                                  |
| `sessionId` | Stable conversation id                                                     |
| `history`   | Earlier turns `{ role: "user" \| "assistant", content, at }`, oldest first |
| `signal`    | `AbortSignal` that fires on timeout; pass it to `fetch` and SDK calls      |
| `agentName` | Which named agent is handling the request                                  |
| `source`    | `"alexa"`, `"siri"`, `"rest"`…                                             |
| `locale`    | For example `"en-IN"`, when the platform sends one                         |
| `metadata`  | Extra adapter data                                                         |

Return a string, or `{ text, endSession: true }` to end the voice session.

## 2. An existing REST API

```ts
import { restAgent } from "@voiceagent-bridge/core";

restAgent({
  url: "https://my-bot.example.com/chat",
  headers: { authorization: `Bearer ${process.env.MY_BOT_TOKEN}` },
  // Optional, if your API uses other field names:
  body: (ctx) => ({ prompt: ctx.message, conversation_id: ctx.sessionId }),
  parseResponse: (json) => (json as { result: { answer: string } }).result.answer,
});
```

The default body is `{ message, sessionId, history, agent, locale }`. By default the answer is read
from `reply`, `text`, `answer`, `message`, `output`, `response` or `content`, or from a plain-text
body.

## 3. OpenAI and compatible APIs

```ts
import { openAIAgent } from "@voiceagent-bridge/openai";

openAIAgent({ model: "your-model", maxTokens: 300 }); // uses OPENAI_API_KEY
openAIAgent({ model: "llama3.1", baseURL: "http://localhost:11434/v1" }); // Ollama, no key
```

The default system prompt asks for short, plain sentences suitable for speech. You can override it
with `systemPrompt`.

## Several agents

```ts
new VoiceAgentBridge({
  agents: { general: …, research: …, tasks: … },
  defaultAgent: "general",
  route: ({ message }) => (/^research\b/i.test(message) ? "research" : undefined),
});
```

A request picks an agent in this order: its explicit `agent` field (Siri JSON body, or the Alexa
adapter's `agent` option), then `route()`, then `defaultAgent`.

## Writing an adapter package

Adapters for Claude, Gemini, LangChain, MCP and so on are welcome. An adapter is a function that
returns an `AgentAdapter`:

```ts
import type { AgentAdapter } from "@voiceagent-bridge/core";

export function myProviderAgent(options: MyOptions): AgentAdapter {
  return {
    name: `myprovider:${options.model}`,
    async handle(ctx) {
      // 1. Map ctx.history + ctx.message to the provider's format.
      // 2. Call the provider with ctx.signal so timeouts cancel the request.
      // 3. Return plain text. Throw on failure; the bridge turns errors into a spoken apology.
      return text;
    },
  };
}
```

Guidelines:

- Make no runtime dependency on the provider's SDK if `fetch` is enough. It keeps installs small.
- Require the model name rather than defaulting to one, because model names go stale.
- Never log prompts or answers.
- Add tests with a mocked `fetch` (see `packages/openai/test`).

## Session stores

The default `MemorySessionStore` is fine for one long-running server. For several instances or
serverless functions, implement `SessionStore`:

```ts
const redisStore: SessionStore = {
  get: async (id) => JSON.parse((await redis.get(`vab:${id}`)) ?? "null") ?? undefined,
  set: async (id, data, ttlMs) =>
    void (await redis.set(`vab:${id}`, JSON.stringify(data), "PX", ttlMs)),
  delete: async (id) => void (await redis.del(`vab:${id}`)),
};
```
