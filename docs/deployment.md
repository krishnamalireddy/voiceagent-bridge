# Deployment

Alexa and Siri both need your bridge on a **public HTTPS URL**. Pick one of these options.

## Environment variables (examples)

| Variable           | Purpose                                                    |
| ------------------ | ---------------------------------------------------------- |
| `BRIDGE_API_TOKEN` | Bearer token for `/v1/*` (Siri). `openssl rand -hex 24`    |
| `ALEXA_SKILL_ID`   | Enables `/alexa` and restricts it to your skill            |
| `PORT`             | Default 3000                                               |
| `TRUST_PROXY`      | `true` behind a reverse proxy, so rate limits use real IPs |
| `OPENAI_API_KEY`   | For `@voiceagent-bridge/openai`                            |

Copy `.env.example` to `.env` and never commit it.

## Option A: Docker on any server

```dockerfile
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
USER node
EXPOSE 3000
CMD ["node", "server.js"]
```

Put it behind a reverse proxy that handles TLS (Caddy, nginx, a cloud load balancer). Set
`trustProxy: true` so rate limiting sees client IPs instead of the proxy's.

## Option B: a platform service

Any Node.js host with HTTPS works, such as a PaaS, Cloud Run or a container service. Run
`startServer()`, which listens on `PORT`. For background answers (`softTimeoutMs`), keep at least
one instance always running, because work stops when an instance is scaled to zero.

## Option C: AWS Lambda (Alexa only)

See [alexa.md](alexa.md#aws-lambda) and [`examples/alexa-lambda`](../examples/alexa-lambda).

## Testing from your laptop

Use an HTTPS tunnel service to expose `localhost:3000` temporarily, then use the tunnel URL in
the Alexa console and your Shortcut. Don't leave tunnels running.

## Production checklist

- [ ] HTTPS with a certificate from a trusted CA
- [ ] Strong `BRIDGE_API_TOKEN` (24+ random bytes), stored as a secret
- [ ] `ALEXA_SKILL_ID` set (requests for other skills are rejected)
- [ ] `trustProxy` set correctly for your setup
- [ ] `logContent` left off
- [ ] A shared `SessionStore` if you run more than one instance
- [ ] Your agent avoids irreversible actions without a confirmation step, because anyone near
      the speaker can talk to it
