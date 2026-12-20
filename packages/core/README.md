# @voiceagent-bridge/core

Provider-independent core of [VoiceAgent Bridge](https://github.com/voiceagent-bridge/voiceagent-bridge):
connect your existing AI agent to voice assistants. No runtime dependencies.

```ts
import { VoiceAgentBridge, restAgent } from "@voiceagent-bridge/core";

const bridge = new VoiceAgentBridge({
  agent: async ({ message, sessionId, history }) => myAgent.ask(message),
  // or: agent: restAgent({ url: "https://my-bot.example.com/chat" }),
  softTimeoutMs: 6_000,
  timeoutMs: 60_000,
});

const reply = await bridge.ask({ message: "what are my tasks", sessionId: "me" });
reply.speech; // speech-ready text
```

Main API: `ask()`, `continue()`, `collect()`, `hasReadyResult()`, `reset()`, `idle()`.
See the [agents guide](https://github.com/voiceagent-bridge/voiceagent-bridge/blob/main/docs/agents.md).

MIT licensed.
