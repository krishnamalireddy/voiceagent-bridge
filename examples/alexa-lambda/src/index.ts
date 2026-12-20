/**
 * AWS Lambda entry point for an Alexa skill. Bundle with esbuild, e.g.:
 *   npx esbuild src/index.ts --bundle --platform=node --target=node22 --format=esm --outfile=dist/index.mjs
 * then set the Lambda handler to "index.handler" and add the Alexa Skills Kit trigger
 * with your skill ID. See docs/alexa.md.
 *
 * Lambda instances don't share memory: use a shared SessionStore (Redis,
 * DynamoDB) if you need history to survive across instances. Background
 * answers (softTimeoutMs) are not suitable for Lambda, because the function
 * freezes after responding.
 */
import { VoiceAgentBridge, restAgent } from "@voiceagent-bridge/core";
import { createAlexaLambdaHandler } from "@voiceagent-bridge/alexa";

const bridge = new VoiceAgentBridge({
  agent: restAgent({ url: process.env.AGENT_URL ?? "https://my-agent.example.com/chat" }),
  timeoutMs: 7_000, // stay under Alexa's response deadline
});

export const handler = createAlexaLambdaHandler(bridge, {
  skillId: process.env.ALEXA_SKILL_ID,
});
