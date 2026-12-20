import { beforeEach, describe, expect, it } from "vitest";
import { VoiceAgentBridge, silentLogger } from "@voiceagent-bridge/core";
import {
  clearCertCache,
  createAlexaHandler,
  validateCertUrl,
  verifyAlexaRequest,
  type VerifyOptions,
} from "@voiceagent-bridge/alexa";
import { CERT_URL, LEAF_PEM, OTHER_PEM, ROOT_PEM, SKILL_ID, ask, signBody } from "./helpers.js";

const chain = LEAF_PEM + ROOT_PEM;
const opts = (pem = chain): VerifyOptions => ({
  fetchCertChain: async () => pem,
  trustedRoots: [ROOT_PEM],
});
const headersFor = (body: string, sig = signBody(body)) => ({
  signaturecertchainurl: CERT_URL,
  "signature-256": sig,
});

beforeEach(() => clearCertCache());

describe("validateCertUrl", () => {
  it.each([
    "https://s3.amazonaws.com/echo.api/echo-api-cert.pem",
    "https://s3.amazonaws.com:443/echo.api/echo-api-cert.pem",
    "https://S3.AMAZONAWS.COM/echo.api/echo-api-cert.pem",
    "https://s3.amazonaws.com/echo.api/../echo.api/echo-api-cert.pem",
  ])("accepts %s", (url) => expect(() => validateCertUrl(url)).not.toThrow());

  it.each([
    "http://s3.amazonaws.com/echo.api/echo-api-cert.pem",
    "https://notamazon.com/echo.api/echo-api-cert.pem",
    "https://s3.amazonaws.com/EcHo.aPi/echo-api-cert.pem",
    "https://s3.amazonaws.com/invalid.path/echo-api-cert.pem",
    "https://s3.amazonaws.com/echo.api/../invalid.path/echo-api-cert.pem",
    "https://s3.amazonaws.com:563/echo.api/echo-api-cert.pem",
  ])("rejects %s", (url) => expect(() => validateCertUrl(url)).toThrow());
});

describe("verifyAlexaRequest", () => {
  it("accepts a correctly signed, recent request", async () => {
    const body = JSON.stringify(ask("hi"));
    await expect(verifyAlexaRequest(body, headersFor(body), opts())).resolves.toBeUndefined();
  });

  it("rejects a tampered body", async () => {
    const body = JSON.stringify(ask("hi"));
    const sig = signBody(body);
    const tampered = body.replace("hi", "ho");
    await expect(verifyAlexaRequest(tampered, headersFor(tampered, sig), opts())).rejects.toThrow(
      /Signature/,
    );
  });

  it("rejects old timestamps", async () => {
    const event = ask("hi");
    event.request.timestamp = new Date(Date.now() - 10 * 60_000).toISOString();
    const body = JSON.stringify(event);
    await expect(verifyAlexaRequest(body, headersFor(body), opts())).rejects.toThrow(/timestamp/);
  });

  it("rejects certificates not issued to echo-api.amazon.com", async () => {
    const body = JSON.stringify(ask("hi"));
    await expect(
      verifyAlexaRequest(body, headersFor(body), opts(OTHER_PEM + ROOT_PEM)),
    ).rejects.toThrow(/echo-api/);
  });

  it("rejects untrusted chains", async () => {
    const body = JSON.stringify(ask("hi"));
    const untrusted: VerifyOptions = { fetchCertChain: async () => LEAF_PEM }; // default Mozilla roots
    await expect(verifyAlexaRequest(body, headersFor(body), untrusted)).rejects.toThrow(
      /not trusted/,
    );
  });

  it("rejects missing headers", async () => {
    const body = JSON.stringify(ask("hi"));
    await expect(verifyAlexaRequest(body, {}, opts())).rejects.toThrow(/Missing/);
  });
});

describe("handleHttp", () => {
  it("verifies, then answers", async () => {
    const bridge = new VoiceAgentBridge({ agent: () => "Verified answer", logger: silentLogger });
    const alexa = createAlexaHandler(bridge, { skillId: SKILL_ID, verifyOptions: opts() });
    const body = JSON.stringify(ask("hi"));
    const ok = await alexa.handleHttp(body, headersFor(body));
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toMatchObject({ response: { outputSpeech: { text: "Verified answer." } } });

    const bad = await alexa.handleHttp(body, headersFor(body, "AAAA"));
    expect(bad.statusCode).toBe(400);
  });
});
