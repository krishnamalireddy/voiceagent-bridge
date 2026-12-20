import { describe, expect, it } from "vitest";
import { VoiceAgentBridge, silentLogger, type AgentHandler } from "@voiceagent-bridge/core";
import { createAlexaHandler, createAlexaLambdaHandler } from "@voiceagent-bridge/alexa";
import { SKILL_ID, ask, envelope, intent } from "./helpers.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(agent: AgentHandler = ({ message }) => `Answer to ${message}`, extra = {}) {
  const bridge = new VoiceAgentBridge({ agent, logger: silentLogger, ...extra });
  const alexa = createAlexaHandler(bridge, { skillId: SKILL_ID, verifySignature: false });
  return { bridge, alexa };
}

describe("Alexa handler", () => {
  it("welcomes on launch and keeps the session open", async () => {
    const { alexa } = setup();
    const res = await alexa.handleEvent(envelope({ type: "LaunchRequest" }));
    expect(res.response.outputSpeech?.text).toMatch(/What would you like/);
    expect(res.response.shouldEndSession).toBe(false);
    expect(res.response.reprompt).toBeDefined();
  });

  it("sends the query to the agent and speaks the answer", async () => {
    const { alexa } = setup();
    const res = await alexa.handleEvent(ask("my tasks"));
    expect(res.response.outputSpeech?.text).toBe("Answer to my tasks.");
    expect(res.response.shouldEndSession).toBe(false);
  });

  it("keeps history across launches for the same user", async () => {
    const lengths: number[] = [];
    const { alexa } = setup(({ history }) => {
      lengths.push(history.length);
      return "ok";
    });
    await alexa.handleEvent(ask("one", { sessionId: "s-a" }));
    await alexa.handleEvent(ask("two", { sessionId: "s-b" }));
    await alexa.handleEvent(ask("three", { userId: "someone-else" }));
    expect(lengths).toEqual([0, 2, 0]);
  });

  it("offers to continue long answers and continues on yes", async () => {
    const long = "Alpha sentence one. Beta sentence two. Gamma sentence three.";
    const { alexa } = setup(() => long, { maxSpeechChars: 22 });
    const first = await alexa.handleEvent(ask("long"));
    expect(first.response.outputSpeech?.text).toBe("Alpha sentence one. Want me to continue?");
    expect(first.sessionAttributes).toEqual({ hasMore: true });

    const yes = await alexa.handleEvent(
      intent("AMAZON.YesIntent", { attributes: { hasMore: true } }),
    );
    expect(yes.response.outputSpeech?.text).toMatch(/^Beta sentence two\./);
    const cont = await alexa.handleEvent(intent("ContinueIntent"));
    expect(cont.response.outputSpeech?.text).toBe("Gamma sentence three.");
  });

  it("delivers deferred answers on the next launch", async () => {
    const { alexa, bridge } = setup(
      async () => {
        await sleep(40);
        return "Finished report.";
      },
      { softTimeoutMs: 5, timeoutMs: 1_000 },
    );
    const pending = await alexa.handleEvent(ask("big report"));
    expect(pending.response.outputSpeech?.text).toMatch(/working on that/);
    await bridge.idle();
    const launch = await alexa.handleEvent(
      envelope({ type: "LaunchRequest" }, { sessionId: "new" }),
    );
    expect(launch.response.outputSpeech?.text).toBe(
      "Your earlier answer is ready. Finished report.",
    );
  });

  it("handles help, stop, fallback and session end", async () => {
    const { alexa } = setup();
    expect((await alexa.handleEvent(intent("AMAZON.HelpIntent"))).response.shouldEndSession).toBe(
      false,
    );
    const stop = await alexa.handleEvent(intent("AMAZON.StopIntent"));
    expect(stop.response.outputSpeech?.text).toBe("Goodbye!");
    expect(stop.response.shouldEndSession).toBe(true);
    expect(
      (await alexa.handleEvent(intent("AMAZON.FallbackIntent"))).response.outputSpeech?.text,
    ).toMatch(/didn't catch/);
    expect(await alexa.handleEvent(envelope({ type: "SessionEndedRequest" }))).toEqual({
      version: "1.0",
      response: {},
    });
  });

  it("asks again when the query slot is empty", async () => {
    const { alexa } = setup();
    const res = await alexa.handleEvent(
      envelope({ type: "IntentRequest", intent: { name: "AskAgentIntent" } }),
    );
    expect(res.response.outputSpeech?.text).toBe("What would you like to ask?");
  });

  it("speaks an apology when the agent fails", async () => {
    const { alexa } = setup(() => {
      throw new Error("down");
    });
    const res = await alexa.handleEvent(ask("x"));
    expect(res.response.outputSpeech?.text).toMatch(/something went wrong/);
  });

  it("rejects requests for another skill", async () => {
    const { alexa } = setup();
    await expect(alexa.handleEvent(ask("x", { skillId: "amzn1.ask.skill.other" }))).rejects.toThrow(
      /different skill/,
    );
    const http = await alexa.handleHttp(JSON.stringify(ask("x", { skillId: "other" })), {});
    expect(http.statusCode).toBe(400);
  });

  it("provides a Lambda handler", async () => {
    const bridge = new VoiceAgentBridge({ agent: () => "From lambda", logger: silentLogger });
    const handler = createAlexaLambdaHandler(bridge, { skillId: SKILL_ID });
    const res = await handler(ask("hi"));
    expect(res.response.outputSpeech?.text).toBe("From lambda.");
  });

  it("can end the session after each answer", async () => {
    const bridge = new VoiceAgentBridge({ agent: () => "Done", logger: silentLogger });
    const alexa = createAlexaHandler(bridge, {
      skillId: SKILL_ID,
      verifySignature: false,
      keepSessionOpen: false,
    });
    const res = await alexa.handleEvent(ask("x"));
    expect(res.response.shouldEndSession).toBe(true);
    expect(res.response.reprompt).toBeUndefined();
  });
});
