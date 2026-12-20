# @voiceagent-bridge/openai

OpenAI agent for [VoiceAgent Bridge](https://github.com/voiceagent-bridge/voiceagent-bridge). It uses
the Chat Completions API through `fetch`, with no SDK dependency, so it also works with
OpenAI-compatible servers (Ollama, vLLM, LM Studio, gateways).

```ts
import { openAIAgent } from "@voiceagent-bridge/openai";

const agent = openAIAgent({ model: "your-model", maxTokens: 300 }); // reads OPENAI_API_KEY
const local = openAIAgent({ model: "llama3.1", baseURL: "http://localhost:11434/v1" });
```

The default system prompt keeps answers short and free of markdown so they sound natural.
Override it with `systemPrompt`.

MIT licensed.
