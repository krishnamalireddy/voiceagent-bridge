import { describe, expect, it, vi } from "vitest";
import { VoiceAgentBridge, restAgent, silentLogger } from "@voiceagent-bridge/core";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("restAgent", () => {
  it("posts the message and reads a common answer field", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ reply: "Three tasks today." }));
    const bridge = new VoiceAgentBridge({
      agent: restAgent({
        url: "https://bot.example.com/chat",
        headers: { authorization: "Bearer t" },
        fetch: fetchMock as unknown as typeof fetch,
      }),
      logger: silentLogger,
    });
    const res = await bridge.ask({ message: "my tasks", sessionId: "s1" });
    expect(res.text).toBe("Three tasks today.");

    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("https://bot.example.com/chat");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer t");
    expect(JSON.parse(init.body as string)).toMatchObject({ message: "my tasks", sessionId: "s1" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("supports custom body and parser", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: { out: "custom" } }));
    const agent = restAgent({
      url: "https://bot.example.com/v2",
      body: (ctx) => ({ input: ctx.message }),
      parseResponse: (b) => (b as { data: { out: string } }).data.out,
      fetch: fetchMock as unknown as typeof fetch,
    });
    const bridge = new VoiceAgentBridge({ agent, logger: silentLogger });
    expect((await bridge.ask({ message: "x" })).text).toBe("custom");
    const init = (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toEqual({ input: "x" });
  });

  it("reports HTTP failures as errors", async () => {
    const agent = restAgent({
      url: "https://bot.example.com",
      fetch: (async () => jsonResponse({}, 500)) as unknown as typeof fetch,
    });
    const bridge = new VoiceAgentBridge({ agent, logger: silentLogger });
    expect((await bridge.ask({ message: "x" })).status).toBe("error");
  });
});
