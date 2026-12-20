import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { createAlexaHandler, type AlexaAdapterOptions } from "@voiceagent-bridge/alexa";
import {
  BridgeError,
  isBridgeError,
  type BridgeResponse,
  type VoiceAgentBridge,
} from "@voiceagent-bridge/core";
import { createRateLimiter, createTokenChecker } from "./auth.js";

export interface ServerOptions {
  bridge: VoiceAgentBridge;
  /**
   * Bearer tokens accepted on /v1/* (used by Siri Shortcuts and other HTTP
   * clients). Required unless you set `auth: false`, which you should only do
   * behind your own authentication layer.
   */
  apiTokens?: string[];
  auth?: false;
  /** Mount POST /alexa with these options. Omit or false to disable. */
  alexa?: AlexaAdapterOptions | false;
  /** Requests per IP per window. Default 60 per minute. false disables. */
  rateLimit?: { max: number; windowMs: number } | false;
  /** Max request body in bytes. Default 16 KiB. */
  bodyLimit?: number;
  /** Passed to Fastify. Request bodies are never logged. Default `{ level: "info" }`. */
  logger?: FastifyServerOptions["logger"];
  /** Trust X-Forwarded-For (set when behind a reverse proxy). Default false. */
  trustProxy?: boolean;
}

const sessionBody = {
  type: "object",
  required: ["sessionId"],
  additionalProperties: false,
  properties: { sessionId: { type: "string", minLength: 1, maxLength: 512 } },
} as const;

const askBody = {
  type: "object",
  required: ["message"],
  additionalProperties: false,
  properties: {
    message: { type: "string", minLength: 1, maxLength: 10_000 },
    sessionId: { type: "string", minLength: 1, maxLength: 512 },
    agent: { type: "string", minLength: 1, maxLength: 64 },
    locale: { type: "string", maxLength: 35 },
  },
} as const;

const toJson = (res: BridgeResponse) => ({
  status: res.status,
  speech: res.speech,
  text: res.text,
  hasMore: res.hasMore,
  endSession: res.endSession,
  sessionId: res.sessionId,
  agent: res.agentName,
});

/** Builds (but does not start) the HTTP server. */
export async function createServer(options: ServerOptions): Promise<FastifyInstance> {
  const { bridge } = options;
  if (options.auth !== false && !options.apiTokens?.length) {
    throw new BridgeError(
      "CONFIG",
      "Set apiTokens (e.g. from the BRIDGE_API_TOKEN env var) or pass auth: false explicitly",
    );
  }
  if (options.apiTokens?.some((t) => t.length < 16)) {
    throw new BridgeError("CONFIG", "API tokens must be at least 16 characters long");
  }

  const bodyLimit = options.bodyLimit ?? 16 * 1024;
  const app = Fastify({
    logger: options.logger ?? { level: "info" },
    bodyLimit,
    trustProxy: options.trustProxy ?? false,
    // Reject unknown fields instead of silently dropping them.
    ajv: { customOptions: { removeAdditional: false } },
  });

  app.setErrorHandler((error, request, reply) => {
    if (
      isBridgeError(error) &&
      (error.code === "INVALID_INPUT" || error.code === "UNKNOWN_AGENT")
    ) {
      return reply.code(400).send({ error: error.code, message: error.message });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: "BAD_REQUEST", message: (error as Error).message });
    }
    request.log.error(
      { err: { name: (error as Error).name, message: (error as Error).message } },
      "request failed",
    );
    return reply.code(500).send({ error: "INTERNAL", message: "Internal server error" });
  });

  if (options.rateLimit !== false) {
    const { max, windowMs } = options.rateLimit ?? { max: 60, windowMs: 60_000 };
    const limit = createRateLimiter(max, windowMs);
    app.addHook("onRequest", async (request, reply) => {
      const result = limit(request.ip);
      if (!result.allowed) {
        reply.header("retry-after", String(result.retryAfterSeconds));
        return reply.code(429).send({ error: "RATE_LIMITED", message: "Too many requests" });
      }
    });
  }

  app.get("/health", async () => ({ status: "ok", agents: bridge.agentNames }));

  await app.register(
    async (api) => {
      if (options.auth !== false) {
        const check = createTokenChecker(options.apiTokens ?? []);
        api.addHook("onRequest", async (request, reply) => {
          if (!check(request.headers.authorization)) {
            return reply
              .code(401)
              .send({ error: "UNAUTHORIZED", message: "Missing or invalid bearer token" });
          }
        });
      }

      api.post<{ Body: { message: string; sessionId?: string; agent?: string; locale?: string } }>(
        "/ask",
        { schema: { body: askBody } },
        async (request) => {
          const { message, sessionId, agent, locale } = request.body;
          const source = String(request.headers["x-voice-source"] ?? "rest").slice(0, 32);
          return toJson(await bridge.ask({ message, sessionId, agent, locale, source }));
        },
      );
      api.post<{ Body: { sessionId: string } }>(
        "/continue",
        { schema: { body: sessionBody } },
        async (r) => toJson(await bridge.continue(r.body.sessionId)),
      );
      api.post<{ Body: { sessionId: string } }>(
        "/result",
        { schema: { body: sessionBody } },
        async (r) => toJson(await bridge.collect(r.body.sessionId)),
      );
      api.post<{ Body: { sessionId: string } }>(
        "/reset",
        { schema: { body: sessionBody } },
        async (r, reply) => {
          await bridge.reset(r.body.sessionId);
          return reply.code(204).send();
        },
      );
    },
    { prefix: "/v1" },
  );

  if (options.alexa) {
    const alexa = createAlexaHandler(bridge, { logger: app.log, ...options.alexa });
    await app.register(async (scope) => {
      // Signature checks need the exact raw bytes, so skip JSON parsing here.
      scope.removeContentTypeParser("application/json");
      scope.addContentTypeParser(
        "application/json",
        { parseAs: "string", bodyLimit },
        (_req, body, done) => done(null, body),
      );
      scope.post("/alexa", async (request, reply) => {
        const result = await alexa.handleHttp(request.body as string, request.headers);
        return reply.code(result.statusCode).send(result.body);
      });
    });
  }

  return app;
}

export interface StartOptions extends ServerOptions {
  /** Default 3000, or the PORT env var. */
  port?: number;
  /** Default "0.0.0.0". */
  host?: string;
}

/** Builds and starts the server, with graceful shutdown on SIGINT/SIGTERM. */
export async function startServer(options: StartOptions): Promise<FastifyInstance> {
  const app = await createServer(options);
  const port = options.port ?? Number(process.env.PORT ?? 3000);
  await app.listen({ port, host: options.host ?? "0.0.0.0" });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "shutting down");
    await app.close();
    await options.bridge.idle();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  return app;
}
