# @voiceagent-bridge/alexa

Alexa Skills Kit adapter for [VoiceAgent Bridge](https://github.com/voiceagent-bridge/voiceagent-bridge).
It handles launch, intents, follow-ups, long answers, background results and Alexa request
verification (certificate chain, `Signature-256`, timestamp, skill ID).

```ts
import { createAlexaHandler, createAlexaLambdaHandler } from "@voiceagent-bridge/alexa";

// HTTPS endpoint (pass the raw body for signature verification):
const alexa = createAlexaHandler(bridge, { skillId: process.env.ALEXA_SKILL_ID });
const { statusCode, body } = await alexa.handleHttp(rawBody, headers);

// AWS Lambda:
export const handler = createAlexaLambdaHandler(bridge, { skillId: process.env.ALEXA_SKILL_ID });
```

The interaction model and skill manifest are in `skill-package/`. For a complete walkthrough, see the
[Alexa setup guide](https://github.com/voiceagent-bridge/voiceagent-bridge/blob/main/docs/alexa.md).
Most people use this through `@voiceagent-bridge/server`, which mounts `/alexa` for you.

Not affiliated with Amazon. MIT licensed.
