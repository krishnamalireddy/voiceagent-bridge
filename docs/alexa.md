# Alexa setup

This connects a **custom Alexa skill** to your bridge. You publish the skill on your own Amazon
developer account. For personal use it stays in **development** mode and works on every Echo
device signed in to that account. No certification is needed.

## 1. Run the bridge on a public HTTPS URL

Alexa only calls HTTPS endpoints with a trusted certificate. Options are in
[deployment.md](deployment.md). For testing, an HTTPS tunnel to `localhost:3000` works.

```ts
await startServer({
  bridge,
  apiTokens: [process.env.BRIDGE_API_TOKEN!],
  alexa: { skillId: process.env.ALEXA_SKILL_ID }, // add after step 2
});
```

## 2. Create the skill

1. Open the [Alexa developer console](https://developer.amazon.com/alexa/console/ask) and choose
   **Create Skill**.
2. Choose type **Custom** and hosting **Provision your own**. Pick your locale (for example
   English (IN)).
3. Copy the **Skill ID** (`amzn1.ask.skill.…`) and set it as `ALEXA_SKILL_ID`, then restart the
   bridge.

## 3. Upload the interaction model

1. In **Build → Interaction Model → JSON Editor**, paste
   [`packages/alexa/skill-package/interactionModels/custom/en-US.json`](../packages/alexa/skill-package/interactionModels/custom/en-US.json)
   (the `en-IN` and `en-GB` files are the same).
2. Change `invocationName` if you like. It's the name users say: "Alexa, ask **my assistant** …".
   It must be two or more words, all lowercase.
3. **Save** and **Build**.

If you use the [ASK CLI](https://developer.amazon.com/docs/smapi/ask-cli-intro.html), you can deploy
the whole `skill-package/` folder instead. Edit the endpoint in `skill.json` first.

## 4. Point the skill at your bridge

**Build → Endpoint → HTTPS**: enter `https://your-domain/alexa`. For the certificate type, choose
_"My development endpoint has a certificate from a trusted certificate authority"_. Save.

## 5. Test

In the **Test** tab, set testing to **Development** and try:

- `open my assistant`
- `ask my assistant about my tasks`
- `ask my assistant to summarize today's news`
- `continue` / `yes` (after a long answer)
- `ask my assistant for the result` (after "I'm working on that")

The same phrases now work on your Echo devices.

## What users can say

| Say                                   | Intent              | What happens                                       |
| ------------------------------------- | ------------------- | -------------------------------------------------- |
| "ask my assistant **about** my tasks" | `AskAgentIntent`    | `my tasks` is sent to your agent                   |
| "continue", "tell me more", "yes"     | `ContinueIntent`    | Reads the next part of a long answer               |
| "what's the result", "are you done"   | `CheckResultIntent` | Delivers an answer that finished in the background |
| "open my assistant"                   | `LaunchRequest`     | Greets you, or reads an answer that finished since |
| "help" / "stop" / "cancel"            | built-in            | Help text / goodbye                                |

Carrier words such as "about", "to" and "what is" are required by Alexa's `AMAZON.SearchQuery`
slot, and Alexa does not pass them on. "ask my assistant what is the capital of France" reaches your
agent as "the capital of France". LLM agents usually handle this fine. Add your own carrier phrases
to the samples if your users phrase things differently.

## Adapter options

```ts
createAlexaHandler(bridge, {
  skillId: "amzn1.ask.skill.…", // or an array; strongly recommended
  verifySignature: true, // default; required for HTTPS endpoints
  conversationScope: "user", // "user" keeps history across launches; "session" starts fresh each time
  keepSessionOpen: true, // listen for a follow-up after each answer
  agent: "general", // fixed agent, or (request) => name
  messages: { welcome: "Namaste! What can I do for you?" },
});
```

## Long-running agents

Alexa gives up if a reply takes more than a few seconds. Set `softTimeoutMs` (for example 6000) on
the bridge. Slow answers then become "I'm working on that. Ask me for the result in a moment," the
agent keeps running, and the answer is read when the user asks for the result or next opens the
skill. Proactive notifications are on the roadmap.

## AWS Lambda

Use `createAlexaLambdaHandler` (see [`examples/alexa-lambda`](../examples/alexa-lambda)). Lambda's
Alexa trigger already authenticates the caller, so signature checks are skipped, but keep `skillId`
set. Background answers don't work on Lambda, because the function freezes after replying. Keep
`timeoutMs` short instead, and use a shared session store if you need history across instances.

## Publishing publicly

Each person can run their own development skill. If you publish a skill for others, you must pass
Amazon's certification and provide a privacy policy, and you are responsible for the agent's
answers. The bridge already handles signature verification, timestamps, help, stop and cancel.
