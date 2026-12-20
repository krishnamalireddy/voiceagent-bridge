/**
 * Two named agents: a general OpenAI assistant and your own REST chatbot.
 * Say "research ..." to reach the REST agent; everything else goes to OpenAI.
 *
 *   OPENAI_API_KEY=... OPENAI_MODEL=... BRIDGE_API_TOKEN=... MY_BOT_URL=... pnpm start
 */
import { VoiceAgentBridge, restAgent } from "@voiceagent-bridge/core";
import { openAIAgent } from "@voiceagent-bridge/openai";
import { startServer } from "@voiceagent-bridge/server";

const model = process.env.OPENAI_MODEL;
const token = process.env.BRIDGE_API_TOKEN;
if (!model || !token) {
  console.error("Set OPENAI_API_KEY, OPENAI_MODEL and BRIDGE_API_TOKEN.");
  process.exit(1);
}

const agents: ConstructorParameters<typeof VoiceAgentBridge>[0]["agents"] = {
  general: openAIAgent({ model, maxTokens: 300 }),
};
if (process.env.MY_BOT_URL) {
  agents.research = restAgent({
    url: process.env.MY_BOT_URL,
    headers: process.env.MY_BOT_TOKEN
      ? { authorization: `Bearer ${process.env.MY_BOT_TOKEN}` }
      : {},
  });
}

const bridge = new VoiceAgentBridge({
  agents,
  defaultAgent: "general",
  route: ({ message }) =>
    agents.research && /^research\b/i.test(message) ? "research" : undefined,
  softTimeoutMs: 6_000,
  timeoutMs: 90_000,
});

await startServer({
  bridge,
  apiTokens: [token],
  alexa: process.env.ALEXA_SKILL_ID ? { skillId: process.env.ALEXA_SKILL_ID } : false,
});
