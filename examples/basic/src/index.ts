/**
 * Smallest useful setup: your own agent function behind an HTTP server that
 * Siri Shortcuts (POST /v1/ask) and Alexa (POST /alexa) can call.
 *
 *   BRIDGE_API_TOKEN=$(openssl rand -hex 24) pnpm --filter @voiceagent-bridge/example-basic start
 */
import { VoiceAgentBridge } from "@voiceagent-bridge/core";
import { startServer } from "@voiceagent-bridge/server";

// Stand-in for your existing agent. Replace with your real one.
const myAgent = {
  async ask(message: string, history: { role: string; content: string }[]): Promise<string> {
    if (/task/i.test(message))
      return "You have three tasks today: call the bank, review the pull request, and buy groceries.";
    if (/news/i.test(message))
      return "I'm a demo agent, so I don't read the news. Connect a real agent to get summaries.";
    return `You said: ${message}. This is turn ${history.length / 2 + 1} of our conversation.`;
  },
};

const bridge = new VoiceAgentBridge({
  agent: async ({ message, history }) => {
    return await myAgent.ask(message, history);
  },
  softTimeoutMs: 6_000, // reply "I'm working on that" before voice platforms give up
  timeoutMs: 60_000, // ...and let the agent keep working in the background
});

const token = process.env.BRIDGE_API_TOKEN;
if (!token) {
  console.error(
    "Set BRIDGE_API_TOKEN first, e.g.: export BRIDGE_API_TOKEN=$(openssl rand -hex 24)",
  );
  process.exit(1);
}

await startServer({
  bridge,
  apiTokens: [token],
  alexa: process.env.ALEXA_SKILL_ID ? { skillId: process.env.ALEXA_SKILL_ID } : false,
  trustProxy: process.env.TRUST_PROXY === "true",
});
