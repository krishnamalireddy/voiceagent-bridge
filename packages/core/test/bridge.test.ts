import { describe, expect, it, vi } from "vitest";
import {
  BridgeError,
  VoiceAgentBridge,
  silentLogger,
  type AgentContext,
  type Logger,
} from "@voiceagent-bridge/core";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("VoiceAgentBridge", () => {
  it("supports the README example shape", async () => {
    const myAgent = { ask: async (m: string) => `You said: ${m}` };
    const bridge = new VoiceAgentBridge({
      agent: async ({ message }) => {
        return await myAgent.ask(message);
      },
      logger: silentLogger,
    });
    const res = await bridge.ask({ message: "  hello  " });
    expect(res.status).toBe("ok");
    expect(res.text).toBe("You said: hello");
    expect(res.speech).toBe("You said: hello.");
    expect(res.sessionId).toMatch(/[0-9a-f-]{36}/);
    expect(res.agentName).toBe("default");
  });

  it("keeps multi-turn history and trims it", async () => {
    const seen: number[] = [];
    const bridge = new VoiceAgentBridge({
      agent: ({ history }) => {
        seen.push(history.length);
        return "ok";
      },
      history: { maxTurns: 4 },
      logger: silentLogger,
    });
    for (let i = 0; i < 4; i++) await bridge.ask({ message: `m${i}`, sessionId: "s1" });
    expect(seen).toEqual([0, 2, 4, 4]);
  });

  it("disables history when maxTurns is 0", async () => {
    const agent = vi.fn((_ctx: AgentContext) => "ok");
    const bridge = new VoiceAgentBridge({ agent, history: { maxTurns: 0 }, logger: silentLogger });
    await bridge.ask({ message: "a", sessionId: "s" });
    await bridge.ask({ message: "b", sessionId: "s" });
    expect(agent.mock.calls[1]?.[0]?.history).toEqual([]);
  });

  it("routes between named agents", async () => {
    const bridge = new VoiceAgentBridge({
      agents: { general: () => "general", research: () => "research" },
      defaultAgent: "general",
      route: ({ message }) => (/research/i.test(message) ? "research" : undefined),
      logger: silentLogger,
    });
    expect((await bridge.ask({ message: "hi" })).text).toBe("general");
    expect((await bridge.ask({ message: "research llamas" })).text).toBe("research");
    expect((await bridge.ask({ message: "hi", agent: "research" })).text).toBe("research");
    await expect(bridge.ask({ message: "hi", agent: "nope" })).rejects.toMatchObject({
      code: "UNKNOWN_AGENT",
    });
    expect(bridge.agentNames).toEqual(["general", "research"]);
  });

  it("validates input", async () => {
    const bridge = new VoiceAgentBridge({
      agent: () => "x",
      maxInputLength: 5,
      logger: silentLogger,
    });
    await expect(bridge.ask({ message: "   " })).rejects.toBeInstanceOf(BridgeError);
    await expect(bridge.ask({ message: "toolong" })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(bridge.ask({ message: "ok", sessionId: "bad id!" })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });

  it("rejects bad configuration", () => {
    expect(() => new VoiceAgentBridge({})).toThrow(BridgeError);
    expect(() => new VoiceAgentBridge({ agents: { "bad name": () => "x" } })).toThrow(
      /Invalid agent/,
    );
    expect(
      () => new VoiceAgentBridge({ agent: () => "x", timeoutMs: 100, softTimeoutMs: 200 }),
    ).toThrow(/softTimeoutMs/);
  });

  it("turns agent errors and invalid output into an error status", async () => {
    const failing = new VoiceAgentBridge({
      agent: () => {
        throw new Error("boom");
      },
      logger: silentLogger,
    });
    const r1 = await failing.ask({ message: "hi" });
    expect(r1.status).toBe("error");
    expect(r1.speech).toMatch(/something went wrong/);

    const invalid = new VoiceAgentBridge({
      agent: () => 42 as unknown as string,
      logger: silentLogger,
    });
    expect((await invalid.ask({ message: "hi" })).status).toBe("error");
  });

  it("times out slow agents and aborts their signal", async () => {
    let aborted = false;
    const bridge = new VoiceAgentBridge({
      agent: async ({ signal }) => {
        signal.addEventListener("abort", () => (aborted = true));
        await sleep(200);
        return "late";
      },
      timeoutMs: 30,
      logger: silentLogger,
    });
    const res = await bridge.ask({ message: "hi" });
    expect(res.status).toBe("timeout");
    expect(aborted).toBe(true);
  });

  it("defers slow answers with softTimeoutMs and delivers them later", async () => {
    const onDeferredResult = vi.fn();
    const bridge = new VoiceAgentBridge({
      agent: async () => {
        await sleep(60);
        return "the slow answer";
      },
      softTimeoutMs: 10,
      timeoutMs: 1_000,
      onDeferredResult,
      logger: silentLogger,
    });
    const first = await bridge.ask({ message: "slow please", sessionId: "d1" });
    expect(first.status).toBe("pending");
    expect((await bridge.collect("d1")).status).toBe("pending");
    expect(await bridge.hasReadyResult("d1")).toBe(false);

    await bridge.idle();
    expect(await bridge.hasReadyResult("d1")).toBe(true);
    const collected = await bridge.collect("d1");
    expect(collected.status).toBe("ok");
    expect(collected.text).toBe("the slow answer");
    expect((await bridge.collect("d1")).status).toBe("empty");
    expect(onDeferredResult).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: "d1", status: "done", text: "the slow answer" }),
    );
  });

  it("splits long answers and continues them", async () => {
    const long = "First sentence here. Second sentence here. Third sentence here.";
    const bridge = new VoiceAgentBridge({
      agent: () => long,
      maxSpeechChars: 25,
      logger: silentLogger,
    });
    const res = await bridge.ask({ message: "hi", sessionId: "c1" });
    expect(res.speech).toBe("First sentence here.");
    expect(res.hasMore).toBe(true);
    const next = await bridge.continue("c1");
    expect(next.speech).toBe("Second sentence here.");
    const last = await bridge.continue("c1");
    expect(last.speech).toBe("Third sentence here.");
    expect(last.hasMore).toBe(false);
    expect((await bridge.continue("c1")).status).toBe("empty");
  });

  it("passes endSession through", async () => {
    const bridge = new VoiceAgentBridge({
      agent: () => ({ text: "Bye!", endSession: true }),
      logger: silentLogger,
    });
    expect((await bridge.ask({ message: "bye" })).endSession).toBe(true);
  });

  it("never logs message content by default", async () => {
    const lines: string[] = [];
    const capture = (o: Record<string, unknown>, m?: string) =>
      lines.push(JSON.stringify({ m, ...o }));
    const logger: Logger = { debug: capture, info: capture, warn: capture, error: capture };
    const bridge = new VoiceAgentBridge({ agent: () => "secret answer", logger });
    await bridge.ask({ message: "secret question", sessionId: "private-session" });
    const all = lines.join("\n");
    expect(all).not.toContain("secret");
    expect(all).not.toContain("private-session");
    expect(lines.length).toBeGreaterThan(0);
  });

  it("resets a conversation", async () => {
    const agent = vi.fn((_ctx: AgentContext) => "ok");
    const bridge = new VoiceAgentBridge({ agent, logger: silentLogger });
    await bridge.ask({ message: "a", sessionId: "r" });
    await bridge.reset("r");
    await bridge.ask({ message: "b", sessionId: "r" });
    expect(agent.mock.calls[1]?.[0]?.history).toEqual([]);
  });
});
