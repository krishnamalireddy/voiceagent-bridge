import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { VoiceAgentBridge, silentLogger } from "@voiceagent-bridge/core";
import { createServer, createTokenChecker } from "@voiceagent-bridge/server";

const TOKEN = "test-token-0123456789";
const auth = { authorization: `Bearer ${TOKEN}` };
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function build(extra: Record<string, unknown> = {}) {
  const bridge = new VoiceAgentBridge({
    agent: ({ message }) => `Echo: ${message}`,
    logger: silentLogger,
    maxSpeechChars: 30,
  });
  app = await createServer({ bridge, apiTokens: [TOKEN], logger: false, ...extra });
  return app;
}

describe("server", () => {
  it("refuses to start without tokens", async () => {
    const bridge = new VoiceAgentBridge({ agent: () => "x", logger: silentLogger });
    await expect(createServer({ bridge, logger: false })).rejects.toThrow(/apiTokens/);
    await expect(createServer({ bridge, apiTokens: ["short"], logger: false })).rejects.toThrow(
      /16/,
    );
  });

  it("serves health without auth", async () => {
    const res = await (await build()).inject({ method: "GET", url: "/health" });
    expect(res.json()).toEqual({ status: "ok", agents: ["default"] });
  });

  it("requires a bearer token on /v1", async () => {
    const server = await build();
    const res = await server.inject({ method: "POST", url: "/v1/ask", payload: { message: "hi" } });
    expect(res.statusCode).toBe(401);
    const wrong = await server.inject({
      method: "POST",
      url: "/v1/ask",
      headers: { authorization: "Bearer nope-nope-nope-nope" },
      payload: { message: "hi" },
    });
    expect(wrong.statusCode).toBe(401);
  });

  it("answers, continues and resets", async () => {
    const server = await build();
    const res = await server.inject({
      method: "POST",
      url: "/v1/ask",
      headers: { ...auth, "x-voice-source": "siri" },
      payload: { message: "hello there. this is long. very long indeed.", sessionId: "siri-test" },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      status: "ok",
      sessionId: "siri-test",
      agent: "default",
      hasMore: true,
    });
    expect(body.speech).toBe("Echo: hello there.");

    const more = await server.inject({
      method: "POST",
      url: "/v1/continue",
      headers: auth,
      payload: { sessionId: "siri-test" },
    });
    expect(more.json()).toMatchObject({ speech: "this is long.", hasMore: true });

    const reset = await server.inject({
      method: "POST",
      url: "/v1/reset",
      headers: auth,
      payload: { sessionId: "siri-test" },
    });
    expect(reset.statusCode).toBe(204);
  });

  it("validates bodies", async () => {
    const server = await build();
    const empty = await server.inject({
      method: "POST",
      url: "/v1/ask",
      headers: auth,
      payload: {},
    });
    expect(empty.statusCode).toBe(400);
    const extra = await server.inject({
      method: "POST",
      url: "/v1/ask",
      headers: auth,
      payload: { message: "hi", evil: true },
    });
    expect(extra.statusCode).toBe(400);
    const blank = await server.inject({
      method: "POST",
      url: "/v1/ask",
      headers: auth,
      payload: { message: "   " },
    });
    expect(blank.statusCode).toBe(400);
    expect(blank.json().error).toBe("INVALID_INPUT");
  });

  it("rate limits by IP", async () => {
    const server = await build({ rateLimit: { max: 2, windowMs: 60_000 } });
    const codes = [];
    for (let i = 0; i < 3; i++)
      codes.push((await server.inject({ method: "GET", url: "/health" })).statusCode);
    expect(codes).toEqual([200, 200, 429]);
  });

  it("mounts the Alexa endpoint with raw-body verification", async () => {
    const server = await build({ alexa: { skillId: "amzn1.ask.skill.x" } });
    const res = await server.inject({
      method: "POST",
      url: "/alexa",
      headers: { "content-type": "application/json; charset=utf-8" },
      payload: JSON.stringify({
        version: "1.0",
        request: { type: "LaunchRequest", timestamp: new Date().toISOString() },
      }),
    });
    expect(res.statusCode).toBe(400); // unsigned request is rejected
    expect(res.json()).toEqual({ error: "Request verification failed" });
  });
});

describe("createTokenChecker", () => {
  it("accepts only configured tokens", () => {
    const check = createTokenChecker(["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"]);
    expect(check("Bearer bbbbbbbbbbbbbbbb")).toBe(true);
    expect(check("bearer aaaaaaaaaaaaaaaa")).toBe(true);
    expect(check("Bearer cccccccccccccccc")).toBe(false);
    expect(check("aaaaaaaaaaaaaaaa")).toBe(false);
    expect(check(undefined)).toBe(false);
  });
});
