import { createHash } from "node:crypto";
import {
  describeError,
  isBridgeError,
  silentLogger,
  type BridgeResponse,
  type Logger,
  type VoiceAgentBridge,
} from "@voiceagent-bridge/core";
import type { AlexaRequestEnvelope, AlexaResponseEnvelope } from "./types.js";
import { AlexaVerificationError, verifyAlexaRequest, type VerifyOptions } from "./verify.js";

export interface AlexaMessages {
  welcome: string;
  /** Spoken before a background answer that finished since the last visit. */
  resultReady: string;
  help: string;
  goodbye: string;
  reprompt: string;
  /** Added after a long answer that was cut short. */
  offerMore: string;
  fallback: string;
  askForQuery: string;
  invalidInput: string;
}

export const DEFAULT_ALEXA_MESSAGES: AlexaMessages = {
  welcome: "Hi! What would you like to ask?",
  resultReady: "Your earlier answer is ready.",
  help: "You can ask me anything, like: ask about my tasks. Say continue to hear more of a long answer, or ask for the result if I was still working. What would you like to ask?",
  goodbye: "Goodbye!",
  reprompt: "Anything else?",
  offerMore: "Want me to continue?",
  fallback: "Sorry, I didn't catch that. Try starting with: ask, or tell me.",
  askForQuery: "What would you like to ask?",
  invalidInput: "Sorry, I couldn't use that request. Please try asking in a different way.",
};

export interface AlexaAdapterOptions {
  /**
   * Your skill ID(s), from the Alexa developer console. Requests for other
   * skills are rejected. Strongly recommended.
   */
  skillId?: string | string[];
  /**
   * Check Alexa's request signature (required for HTTPS endpoints; Amazon
   * certification tests this). Default true. Not used by the Lambda handler.
   */
  verifySignature?: boolean;
  verifyOptions?: VerifyOptions;
  /**
   * "user" (default): one conversation per Alexa account, kept between skill
   * launches until the bridge's history TTL expires, so follow-ups and
   * background results survive closing the skill.
   * "session": a fresh conversation every time the skill opens.
   */
  conversationScope?: "user" | "session";
  /** Keep the microphone open for a follow-up after each answer. Default true. */
  keepSessionOpen?: boolean;
  /** Bridge agent to use: a fixed name, or picked per request. */
  agent?: string | ((request: AlexaRequestEnvelope) => string | undefined);
  /** Slot holding the user's question in AskAgentIntent. Default "query". */
  querySlot?: string;
  messages?: Partial<AlexaMessages>;
  logger?: Logger;
}

export interface HttpResult {
  statusCode: number;
  body: AlexaResponseEnvelope | { error: string };
}

/** Alexa rejects outputSpeech over 8,000 characters. */
const MAX_ALEXA_SPEECH = 7_900;

export interface AlexaHandler {
  /** For HTTPS endpoints: verifies the signature, then handles the request. */
  handleHttp(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<HttpResult>;
  /** Handles an already-trusted request envelope (e.g. from AWS Lambda). */
  handleEvent(event: AlexaRequestEnvelope): Promise<AlexaResponseEnvelope>;
}

export function createAlexaHandler(
  bridge: VoiceAgentBridge,
  options: AlexaAdapterOptions = {},
): AlexaHandler {
  const messages = { ...DEFAULT_ALEXA_MESSAGES, ...options.messages };
  const logger = options.logger ?? silentLogger;
  const skillIds = options.skillId === undefined ? undefined : new Set([options.skillId].flat());
  const keepOpen = options.keepSessionOpen ?? true;
  const scope = options.conversationScope ?? "user";
  const querySlot = options.querySlot ?? "query";

  if (!skillIds) {
    logger.warn({}, "Alexa adapter has no skillId set; requests from any skill are accepted");
  }

  const speak = (
    text: string,
    opts: { end?: boolean; attributes?: Record<string, unknown>; reprompt?: string } = {},
  ): AlexaResponseEnvelope => {
    const end = opts.end ?? !keepOpen;
    return {
      version: "1.0",
      ...(opts.attributes ? { sessionAttributes: opts.attributes } : {}),
      response: {
        outputSpeech: { type: "PlainText", text: text.slice(0, MAX_ALEXA_SPEECH) },
        ...(end
          ? {}
          : {
              reprompt: {
                outputSpeech: { type: "PlainText", text: opts.reprompt ?? messages.reprompt },
              },
            }),
        shouldEndSession: end,
      },
    };
  };

  const fromBridge = (res: BridgeResponse, prefix?: string): AlexaResponseEnvelope => {
    const parts = [prefix, res.speech];
    if (res.hasMore) parts.push(messages.offerMore);
    return speak(parts.filter(Boolean).join(" "), {
      end: res.endSession ? true : undefined,
      attributes: { hasMore: res.hasMore },
      reprompt: res.hasMore ? messages.offerMore : undefined,
    });
  };

  const conversationId = (event: AlexaRequestEnvelope): string => {
    const userId = event.context?.System?.user?.userId ?? event.session?.user?.userId;
    const raw =
      scope === "user" && userId
        ? `u:${userId}`
        : `s:${event.session?.sessionId ?? userId ?? "anonymous"}`;
    // Hash so platform ids (personal data) are never used as storage keys.
    return `alexa-${createHash("sha256").update(raw).digest("hex")}`;
  };

  const pickAgent = (event: AlexaRequestEnvelope) =>
    typeof options.agent === "function" ? options.agent(event) : options.agent;

  async function handleEvent(event: AlexaRequestEnvelope): Promise<AlexaResponseEnvelope> {
    const request = event?.request;
    if (!request || typeof request.type !== "string") {
      return { version: "1.0", response: {} };
    }

    const appId =
      event.context?.System?.application?.applicationId ??
      event.session?.application?.applicationId;
    if (skillIds && (!appId || !skillIds.has(appId))) {
      throw new AlexaVerificationError("Request is for a different skill");
    }

    const sessionId = conversationId(event);
    const hadMore = event.session?.attributes?.hasMore === true;

    try {
      switch (request.type) {
        case "LaunchRequest": {
          if (await bridge.hasReadyResult(sessionId)) {
            return fromBridge(await bridge.collect(sessionId), messages.resultReady);
          }
          return speak(messages.welcome, { end: false, reprompt: messages.askForQuery });
        }

        case "IntentRequest": {
          const intent = request.intent?.name ?? "";
          switch (intent) {
            case "AskAgentIntent": {
              const query = request.intent?.slots?.[querySlot]?.value?.trim();
              if (!query) return speak(messages.askForQuery, { end: false });
              const res = await bridge.ask({
                message: query,
                sessionId,
                agent: pickAgent(event),
                source: "alexa",
                locale: request.locale,
              });
              return fromBridge(res);
            }
            case "ContinueIntent":
              return fromBridge(await bridge.continue(sessionId));
            case "AMAZON.YesIntent":
              return hadMore
                ? fromBridge(await bridge.continue(sessionId))
                : speak(messages.askForQuery, { end: false });
            case "AMAZON.NoIntent":
              return speak(messages.goodbye, { end: true });
            case "CheckResultIntent":
              return fromBridge(await bridge.collect(sessionId));
            case "AMAZON.HelpIntent":
              return speak(messages.help, { end: false });
            case "AMAZON.StopIntent":
            case "AMAZON.CancelIntent":
            case "AMAZON.NavigateHomeIntent":
              return speak(messages.goodbye, { end: true });
            case "AMAZON.FallbackIntent":
            default:
              return speak(messages.fallback, { end: false });
          }
        }

        case "SessionEndedRequest":
          return { version: "1.0", response: {} };

        default:
          // e.g. System.ExceptionEncountered; Alexa expects an empty response.
          return { version: "1.0", response: {} };
      }
    } catch (error) {
      if (
        isBridgeError(error) &&
        (error.code === "INVALID_INPUT" || error.code === "UNKNOWN_AGENT")
      ) {
        logger.warn(describeError(error), "Alexa request rejected by bridge");
        return speak(messages.invalidInput, { end: false });
      }
      logger.error(describeError(error), "Alexa request failed");
      return speak(bridge.messages.error, { end: false });
    }
  }

  return {
    handleEvent,
    async handleHttp(rawBody, headers) {
      try {
        if (options.verifySignature !== false) {
          await verifyAlexaRequest(rawBody, headers, options.verifyOptions);
        }
        let event: AlexaRequestEnvelope;
        try {
          event = JSON.parse(rawBody) as AlexaRequestEnvelope;
        } catch {
          return { statusCode: 400, body: { error: "Invalid JSON" } };
        }
        return { statusCode: 200, body: await handleEvent(event) };
      } catch (error) {
        if (error instanceof AlexaVerificationError) {
          logger.warn(describeError(error), "Alexa request verification failed");
          return { statusCode: 400, body: { error: "Request verification failed" } };
        }
        throw error;
      }
    },
  };
}

/**
 * AWS Lambda entry point. Lambda's Alexa trigger already guarantees the
 * caller, so no signature check is needed; set `skillId` anyway.
 *
 * ```ts
 * export const handler = createAlexaLambdaHandler(bridge, { skillId: process.env.ALEXA_SKILL_ID });
 * ```
 */
export function createAlexaLambdaHandler(
  bridge: VoiceAgentBridge,
  options: AlexaAdapterOptions = {},
): (event: AlexaRequestEnvelope) => Promise<AlexaResponseEnvelope> {
  const handler = createAlexaHandler(bridge, { ...options, verifySignature: false });
  return (event) => handler.handleEvent(event);
}
