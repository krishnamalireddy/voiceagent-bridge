# Contributing

Thanks for helping! This project aims to stay **small, dependency-light and easy to read**.

## Setup

```bash
corepack enable          # provides the pinned pnpm version
pnpm install
pnpm test                # vitest
pnpm lint && pnpm typecheck
pnpm build
```

Node.js 22.12+ is required. Try the end-to-end example:

```bash
export BRIDGE_API_TOKEN=$(openssl rand -hex 24)
pnpm --filter @voiceagent-bridge/example-basic start
```

## Repository layout

```
packages/core     provider-independent SDK (no runtime dependencies)
packages/alexa    Alexa Skills Kit adapter + skill-package/ (interaction models)
packages/server   Fastify server (REST for Siri, /alexa)
packages/openai   OpenAI-compatible agent
examples/         runnable examples, the Lambda sample and the Siri App Intents sample
docs/             user guides
```

## Good first contributions

- **Agent adapters:** Anthropic Claude, Gemini, LangChain, MCP. Follow
  [docs/agents.md](docs/agents.md#writing-an-adapter-package).
- **Session stores:** Redis, DynamoDB.
- **Locales:** Alexa interaction models (for example `hi-IN`) and translated bridge messages.
- **Docs:** clearer setup steps, screenshots of the Shortcut and Alexa console.

Open an issue before starting large changes so we can agree on the approach.

## Pull requests

1. Add or update tests. Mock all network calls; tests must pass offline.
2. Run `pnpm format && pnpm lint && pnpm typecheck && pnpm test`.
3. If a published package changes, run `pnpm changeset` and describe the change for users.
4. Keep PRs focused. One feature or fix per PR.

## Principles

- **No new runtime dependencies** without discussion; `fetch` and `node:crypto` go a long way.
- **Privacy:** never log message or answer content, raw user ids or tokens.
- **Honesty:** document real platform limits; don't claim integrations Apple or Amazon don't
  support.
- **Secure defaults:** new endpoints require auth; verification stays on unless explicitly
  disabled.

By contributing you agree that your contributions are licensed under the MIT License and that you
follow our [Code of Conduct](CODE_OF_CONDUCT.md).
