import { BridgeError } from "./errors.js";
import type { AgentResult } from "./types.js";

// Control characters except tab, newline and carriage return.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SESSION_ID = /^[A-Za-z0-9._:-]{1,512}$/;
const AGENT_NAME = /^[A-Za-z0-9_-]{1,64}$/;

export function validateMessage(message: unknown, maxLength: number): string {
  if (typeof message !== "string") {
    throw new BridgeError("INVALID_INPUT", "message must be a string");
  }
  const cleaned = message.replace(CONTROL_CHARS, "").trim();
  if (cleaned.length === 0) {
    throw new BridgeError("INVALID_INPUT", "message must not be empty");
  }
  if (cleaned.length > maxLength) {
    throw new BridgeError("INVALID_INPUT", `message is longer than ${maxLength} characters`);
  }
  return cleaned;
}

export function validateSessionId(sessionId: unknown): string {
  if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) {
    throw new BridgeError(
      "INVALID_INPUT",
      "sessionId must be 1-512 characters of letters, digits, '.', '_', ':' or '-'",
    );
  }
  return sessionId;
}

export function validateAgentName(name: string): string {
  if (!AGENT_NAME.test(name)) {
    throw new BridgeError(
      "CONFIG",
      `Invalid agent name "${name}": use 1-64 letters, digits, '_' or '-'`,
    );
  }
  return name;
}

export interface NormalizedResult {
  text: string;
  endSession: boolean;
}

export function normalizeResult(result: unknown, maxLength: number): NormalizedResult {
  let text: unknown;
  let endSession = false;
  if (typeof result === "string") {
    text = result;
  } else if (result && typeof result === "object" && "text" in result) {
    const r = result as Exclude<AgentResult, string>;
    text = r.text;
    endSession = r.endSession === true;
  }
  if (typeof text !== "string") {
    throw new BridgeError(
      "INVALID_OUTPUT",
      "Agent must return a string or an object with a string `text` property",
    );
  }
  const cleaned = text.replace(CONTROL_CHARS, "").trim();
  if (cleaned.length === 0) {
    throw new BridgeError("INVALID_OUTPUT", "Agent returned an empty answer");
  }
  return { text: cleaned.slice(0, maxLength), endSession };
}
