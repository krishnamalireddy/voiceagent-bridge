# VoiceAgent Bridge

**Connect the AI agent you already have to Alexa and Siri, with no backend rewrite.**

> "Alexa, ask my assistant about my tasks."
> "Hey Siri, Ask My Assistant" → "Summarize today's news."

VoiceAgent Bridge takes a voice request, forwards it to your agent, and returns an answer the voice
assistant can speak. It handles the voice-specific parts for you: sessions and follow-ups,
timeouts, long-running answers, markdown-free speech, request verification and auth.

```ts
import { VoiceAgentBridge } from "@voiceagent-bridge/core";

const bridge = new VoiceAgentBridge({
  agent: async ({ message, sessionId, history }) => {
    return await myAgent.ask(message);
  },
});
```

> **Status: v0.1, early.** APIs may change before 1.0. Not affiliated with or endorsed by Amazon or
> Apple. Alexa is a trademark of Amazon.com, Inc.; Siri is a trademark of Apple Inc.

## How it works

```
 "Alexa, ask my assistant..."         "Hey Siri, Ask My Assistant"
            │                                     │ (Apple Shortcut or App Intent)
            ▼                                     ▼
   POST /alexa (signed by Amazon)        POST /v1/ask (bearer token)
            └──────────────┬──────────────────────┘
                           ▼
                  ┌──────────────────┐   sessions · history · timeouts
                  │ VoiceAgentBridge │   background answers · speech formatting
                  └────────┬─────────┘
             ┌─────────────┼──────────────┐
             ▼             ▼              ▼
      your function   your REST API    OpenAI (or compatible)
```

Each user deploys their own bridge with their own keys. There is no shared hosted service, so
your conversations and credentials stay with you.

## Packages

| Package                                        | What it does                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`@voiceagent-bridge/core`](packages/core)     | Provider-independent SDK: agents, sessions, timeouts, speech formatting, REST agent     |
| [`@voiceagent-bridge/alexa`](packages/alexa)   | Alexa Skills Kit adapter (HTTPS + Lambda), signature verification, interaction model    |
| [`@voiceagent-bridge/server`](packages/server) | Ready-made Fastify server: `/v1/ask` for Siri Shortcuts, `/alexa`, auth and rate limits |
| [`@voiceagent-bridge/openai`](packages/openai) | OpenAI agent; also works with OpenAI-compatible servers such as Ollama and vLLM         |

## Quickstart (5 minutes)

Requires Node.js 22.12 or later.

```bash
npm install @voiceagent-bridge/core @voiceagent-bridge/server
```

```ts
// server.ts
import { VoiceAgentBridge } from "@voiceagent-bridge/core";
import { startServer } from "@voiceagent-bridge/server";

const bridge = new VoiceAgentBridge({
  agent: async ({ message }) => `You asked: ${message}`, // ← your agent here
  softTimeoutMs: 6_000, // say "I'm working on that" instead of timing out
  timeoutMs: 60_000, // background limit
});

await startServer({
  bridge,
  apiTokens: [process.env.BRIDGE_API_TOKEN!], // generate: openssl rand -hex 24
  alexa: { skillId: process.env.ALEXA_SKILL_ID }, // omit to disable /alexa
});
```

```bash
export BRIDGE_API_TOKEN=$(openssl rand -hex 24)
npx tsx server.ts

curl -X POST localhost:3000/v1/ask \
  -H "Authorization: Bearer $BRIDGE_API_TOKEN" -H "Content-Type: application/json" \
  -d '{"message":"what are my tasks","sessionId":"me"}'
```

Then connect a voice assistant:

- **Alexa:** [docs/alexa.md](docs/alexa.md): create a custom skill, upload the included interaction
  model, point it at `https://your-domain/alexa`.
- **Siri:** [docs/siri.md](docs/siri.md): build a 4-step Apple Shortcut that calls `/v1/ask`, or use
  the App Intents sample.
- **Hosting:** [docs/deployment.md](docs/deployment.md) covers Docker, reverse proxies, Lambda and
  HTTPS tunnels for testing.

## Connecting your agent

```ts
import { VoiceAgentBridge, restAgent } from "@voiceagent-bridge/core";
import { openAIAgent } from "@voiceagent-bridge/openai";

const bridge = new VoiceAgentBridge({
  agents: {
    general: openAIAgent({ model: "your-model-name" }),
    research: restAgent({ url: "https://my-bot.example.com/chat" }), // existing API, unchanged
    tasks: async ({ message, history }) => myTaskAgent.run(message, history), // plain function
  },
  defaultAgent: "general",
  route: ({ message }) => (/^research\b/i.test(message) ? "research" : undefined),
});
```

See [docs/agents.md](docs/agents.md) for the full agent API and how to write an adapter.

## Features

- **Any agent:** a callback, any REST API, or OpenAI-compatible models. Several named agents with
  routing.
- **Conversations:** per-session history (configurable length and TTL), pluggable `SessionStore`.
- **Built for voice deadlines:** hard timeouts that abort your agent's `fetch` calls, plus
  `softTimeoutMs`, which answers "I'm working on that" and keeps the agent running. Users collect
  the answer later ("Alexa, ask my assistant for the result"), or you push it with
  `onDeferredResult`.
- **Speech-ready output:** strips markdown, links, tables and code, and splits long answers into
  chunks the user can continue ("Want me to continue?").
- **Security by default:** Alexa signature, timestamp and skill ID verification; bearer-token auth
  with constant-time comparison; per-IP rate limiting; strict request validation; body size limits.
- **Private logs:** structured JSON logs record lengths, timings and hashed session ids, never what
  people said, unless you opt in with `logContent: true`.

## Honest limitations

- **Siri:** there is no API for sending free-form speech from Siri to a third-party server in one
  phrase. With a Shortcut it takes two steps: "Hey Siri, Ask My Assistant" → Siri asks → you speak.
  The App Intents sample works the same way.
- **Alexa:** the custom skill needs a carrier word before the question ("ask my assistant
  **about** my tasks"), and that word is not passed to your agent. Alexa only waits a few seconds
  for a reply, so use `softTimeoutMs` for slow agents.
- **Alexa+ MCP add-ons:** Amazon's newer MCP-based integration is in private preview and is not
  covered yet (see roadmap).

## Roadmap

- **v0.2:** MCP client agent (use any MCP server as an agent), Redis `SessionStore`, Anthropic
  Claude adapter, Alexa progressive responses.
- **v0.3:** Alexa+ MCP add-on path, Gemini, Ollama-native and LangChain adapters, Hindi (`hi-IN`)
  interaction model.

Ideas and votes welcome in [GitHub Discussions](https://github.com/voiceagent-bridge/voiceagent-bridge/discussions).

## Contributing

PRs are welcome, especially new agent adapters, session stores and locales. Start with
[CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
