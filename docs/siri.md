# Siri setup

Siri doesn't let third-party servers receive free-form speech directly. The two supported ways
to reach your bridge are:

1. **Apple Shortcuts** (recommended, no app needed): a shortcut you build once in the Shortcuts
   app. You run it by saying its name to Siri.
2. **App Intents** (for developers who ship an iOS app): see
   [`examples/siri-app-intents`](../examples/siri-app-intents/AskAssistantIntent.swift).

Both work in two steps: **"Hey Siri, Ask My Assistant"** → Siri: _"What would you like?"_ → you
speak your question → Siri reads the answer.

## Before you start

- The bridge runs on a public HTTPS URL ([deployment.md](deployment.md)).
- You have the value of `BRIDGE_API_TOKEN`.

## Build the "Ask My Assistant" shortcut

Open the **Shortcuts** app on your iPhone, tap **+**, and add these actions in order:

1. **Dictate Text**
   - _Stop Listening_: **After Pause**
   - _Language_: your language (for example English (India))
2. **Get Contents of URL**
   - URL: `https://your-domain/v1/ask`
   - Tap _Show More_ and set _Method_ to **POST**
   - _Headers_:
     - `Authorization` → `Bearer YOUR_BRIDGE_API_TOKEN`
     - `X-Voice-Source` → `siri`
   - _Request Body_: **JSON**
     - `message` (Text) → the **Dictated Text** variable
     - `sessionId` (Text) → `siri-yourname` (any fixed id, so follow-up questions have context)
3. **Get Dictionary Value**: get **Value** for key `speech` in **Contents of URL**
4. **Speak Text**: speak **Dictionary Value**

Rename the shortcut to the phrase you want to say, for example **Ask My Assistant**. That name is
the Siri trigger, so pick something short and distinctive. You can make one shortcut per agent by
adding `agent` (Text) → `research` to the JSON body.

Test it: _"Hey Siri, Ask My Assistant"_.

## Optional companion shortcuts

Duplicate the shortcut and change it for these:

| Shortcut name        | Remove                                                            | URL                               | JSON body                     |
| -------------------- | ----------------------------------------------------------------- | --------------------------------- | ----------------------------- |
| "Assistant Continue" | Dictate                                                           | `https://your-domain/v1/continue` | `sessionId` → `siri-yourname` |
| "Assistant Result"   | Dictate                                                           | `https://your-domain/v1/result`   | `sessionId` → `siri-yourname` |
| "New Assistant Chat" | Dictate, step 3 and 4; add a _Speak Text_ "Okay, starting fresh." | `https://your-domain/v1/reset`    | `sessionId` → `siri-yourname` |

## Response format

`POST /v1/ask` returns:

```json
{
  "status": "ok",
  "speech": "You have three tasks today…",
  "text": "Full original answer, including markdown",
  "hasMore": false,
  "endSession": false,
  "sessionId": "siri-yourname",
  "agent": "default"
}
```

`status` is one of `ok`, `pending` (the agent is still working; run "Assistant Result" later),
`timeout`, `error` or `empty`. `speech` is always safe to speak.

To add a follow-up prompt, put an **If** action after step 3: if `hasMore` is `1`, speak "Say
continue for more."

## Sharing the shortcut

You can share the shortcut with an iCloud link. **Remove your token first**: anyone with the
token can use your agent. Ask recipients to paste their own token and URL.

## Limitations

- Siri can't take the question in the same phrase as the shortcut name. "Hey Siri, Ask My
  Assistant about my tasks" runs the shortcut, but the words after the name are not passed in.
- Siri and Shortcuts stop waiting after a while. Set `softTimeoutMs` on the bridge (for example 6000) so slow agents reply "I'm working on that" instead of failing.
- The token lives in the shortcut. Use a token for this purpose only, and rotate it by adding
  the new one to `apiTokens` before removing the old one.
- The App Intents sample is a starting point that you build and sign yourself in Xcode. It is not
  a published app.
