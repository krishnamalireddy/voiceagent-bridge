import { readFileSync } from "node:fs";
import { sign } from "node:crypto";
import type { AlexaRequestEnvelope } from "@voiceagent-bridge/alexa";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

export const ROOT_PEM = fixture("root.pem");
export const LEAF_PEM = fixture("leaf.pem");
export const OTHER_PEM = fixture("other.pem");
const LEAF_KEY = fixture("leaf.key");

export const SKILL_ID = "amzn1.ask.skill.test-skill";
export const CERT_URL = "https://s3.amazonaws.com/echo.api/echo-api-cert-test.pem";

export function signBody(body: string): string {
  return sign("sha256", Buffer.from(body, "utf8"), LEAF_KEY).toString("base64");
}

export function envelope(
  request: Partial<AlexaRequestEnvelope["request"]> & { type: string },
  opts: {
    userId?: string;
    sessionId?: string;
    attributes?: Record<string, unknown>;
    skillId?: string;
  } = {},
): AlexaRequestEnvelope {
  const skillId = opts.skillId ?? SKILL_ID;
  const userId = opts.userId ?? "amzn1.ask.account.user1";
  return {
    version: "1.0",
    session: {
      new: false,
      sessionId: opts.sessionId ?? "amzn1.echo-api.session.1",
      application: { applicationId: skillId },
      attributes: opts.attributes ?? {},
      user: { userId },
    },
    context: { System: { application: { applicationId: skillId }, user: { userId } } },
    request: {
      requestId: "req-1",
      timestamp: new Date().toISOString(),
      locale: "en-IN",
      ...request,
    },
  };
}

export const ask = (query: string, opts?: Parameters<typeof envelope>[1]) =>
  envelope(
    {
      type: "IntentRequest",
      intent: { name: "AskAgentIntent", slots: { query: { name: "query", value: query } } },
    },
    opts,
  );

export const intent = (name: string, opts?: Parameters<typeof envelope>[1]) =>
  envelope({ type: "IntentRequest", intent: { name } }, opts);
