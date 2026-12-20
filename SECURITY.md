# Security Policy

## Reporting a vulnerability

**Please do not open public issues for security problems.**

Use GitHub's **private vulnerability reporting**: the _Security_ tab → _Report a vulnerability_.
We aim to acknowledge reports within 3 working days and to agree on a disclosure timeline with you.

## Supported versions

Only the latest minor release receives security fixes while the project is below 1.0.

## Scope

In scope: authentication and token handling, Alexa request verification, input validation, rate
limiting, leaking conversation content or ids through logs or errors, and dependency issues in
published packages.

## Security model (summary)

- Every user runs their own bridge; there is no shared service.
- `/v1/*` requires a bearer token, compared in constant time; the server refuses to start without
  one unless `auth: false` is set explicitly.
- `/alexa` verifies Amazon's certificate chain, the `Signature-256` header, the timestamp (150 s)
  and the skill ID.
- Logs contain lengths, timings and hashed session ids, never message content unless
  `logContent: true`.
- Agents receive an `AbortSignal` so timed-out work is cancelled.

## Guidance for users

- Keep tokens and API keys in environment variables or a secret manager; never commit `.env`.
- Remove your token before sharing an Apple Shortcut.
- Voice assistants can be triggered by anyone in the room. Don't give your agent tools that spend
  money, send messages or delete data without a separate confirmation step.
