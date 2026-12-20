# @voiceagent-bridge/server

Ready-made Fastify server for [VoiceAgent Bridge](https://github.com/voiceagent-bridge/voiceagent-bridge).

```ts
import { startServer } from "@voiceagent-bridge/server";

await startServer({
  bridge,
  apiTokens: [process.env.BRIDGE_API_TOKEN!],
  alexa: { skillId: process.env.ALEXA_SKILL_ID },
});
```

| Route               | Auth            | Purpose                                      |
| ------------------- | --------------- | -------------------------------------------- |
| `GET /health`       | none            | Liveness check                               |
| `POST /v1/ask`      | bearer token    | `{ message, sessionId?, agent?, locale? }`   |
| `POST /v1/continue` | bearer token    | `{ sessionId }`: next part of a long answer  |
| `POST /v1/result`   | bearer token    | `{ sessionId }`: collect a background answer |
| `POST /v1/reset`    | bearer token    | `{ sessionId }`: forget a conversation       |
| `POST /alexa`       | Alexa signature | Alexa custom skill endpoint                  |

Includes per-IP rate limiting, strict body validation, a 16 KiB body limit and graceful shutdown.
Use `createServer()` to get the Fastify instance without listening.

MIT licensed.
