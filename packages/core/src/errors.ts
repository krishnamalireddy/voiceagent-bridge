export type BridgeErrorCode =
  "INVALID_INPUT" | "INVALID_OUTPUT" | "UNKNOWN_AGENT" | "AGENT_FAILED" | "TIMEOUT" | "CONFIG";

export class BridgeError extends Error {
  readonly code: BridgeErrorCode;

  constructor(code: BridgeErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "BridgeError";
    this.code = code;
  }
}

export const isBridgeError = (value: unknown): value is BridgeError => value instanceof BridgeError;
