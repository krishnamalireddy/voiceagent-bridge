/**
 * The subset of the Alexa Skills Kit JSON interface this adapter uses.
 * Full reference: https://developer.amazon.com/docs/custom-skills/request-and-response-json-reference.html
 */

export interface AlexaSlot {
  name: string;
  value?: string;
}

export interface AlexaRequestBody {
  type: string;
  requestId: string;
  timestamp: string;
  locale?: string;
  intent?: {
    name: string;
    slots?: Record<string, AlexaSlot>;
  };
  reason?: string;
}

export interface AlexaRequestEnvelope {
  version: string;
  session?: {
    new?: boolean;
    sessionId: string;
    application?: { applicationId: string };
    attributes?: Record<string, unknown>;
    user?: { userId: string };
  };
  context?: {
    System?: {
      application?: { applicationId: string };
      user?: { userId: string };
    };
  };
  request: AlexaRequestBody;
}

export interface AlexaResponseEnvelope {
  version: "1.0";
  sessionAttributes?: Record<string, unknown>;
  response: {
    outputSpeech?: { type: "PlainText"; text: string };
    reprompt?: { outputSpeech: { type: "PlainText"; text: string } };
    shouldEndSession?: boolean;
  };
}
