import { describe, expect, it, vi } from "vitest";
import { VoiceAgentBridge, silentLogger } from "@voiceagent-bridge/core";
import { DEFAULT_VOICE_PROMPT, openAIAgent } from "@voiceagent-bridge/openai";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("openAIAgent", () => {
  it("sends system prompt, history and message", async () => {
    const fetchMock = vi.fn(async () =>
      reply({ choices: [{ message: { content: "Sunny in Pune." } }] }),
    );
    const bridge = new VoiceAgentBridge({
      agent: openAIAgent({
        model: "test-model",
        apiKey: "sk-test",
        fetch: fetchMock as unknown as typeof fetch,
      }),
      logger: silentLogger,
    });
    await bridge.ask({ message: "first", sessionId: "o1" });
    const res = await bridge.ask({ message: "weather?", sessionId: "o1" });
    expect(res.text).toBe("Sunny in Pune.");

    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("test-model");
    expect(body.messages).toEqual([
      { role: "system", content: DEFAULT_VOICE_PROMPT },
      { role: "user", content: "first" },
      { role: "assistant", content: "Sunny in Pune." },
      { role: "user", content: "weather?" },
    ]);
  });

  it("works with keyless OpenAI-compatible servers", async () => {
    const fetchMock = vi.fn(async () => reply({ choices: [{ message: { content: "local" } }] }));
    const agent = openAIAgent({
      model: "llama3",
      baseURL: "http://localhost:11434/v1/",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const bridge = new VoiceAgentBridge({ agent, logger: silentLogger });
    expect((await bridge.ask({ message: "hi" })).text).toBe("local");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it("reports API errors", async () => {
    const agent = openAIAgent({
      model: "m",
      apiKey: "k",
      fetch: (async () => reply({ error: { message: "bad key" } }, 401)) as unknown as typeof fetch,
    });
    await expect(
      agent.handle({
        message: "x",
        sessionId: "s",
        history: [],
        agentName: "default",
        source: "test",
        signal: new AbortController().signal,
        metadata: {},
      }),
    ).rejects.toThrow(/401: bad key/);
  });

  it("requires a model and key", () => {
    expect(() => openAIAgent({ model: "" })).toThrow(/model/);
    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    expect(() => openAIAgent({ model: "m" })).toThrow(/OPENAI_API_KEY/);
    if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
  });
});
