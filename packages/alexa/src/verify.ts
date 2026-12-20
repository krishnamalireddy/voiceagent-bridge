import { X509Certificate, verify as verifySignature } from "node:crypto";
import { rootCertificates } from "node:tls";

/**
 * Verifies that an HTTPS request really comes from Alexa, as required for
 * skills hosted outside AWS Lambda:
 * https://developer.amazon.com/docs/custom-skills/host-a-custom-skill-as-a-web-service.html
 */

export class AlexaVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AlexaVerificationError";
  }
}

export interface VerifyOptions {
  /** Max allowed age of the request timestamp. Alexa requires 150 seconds or less. */
  toleranceSeconds?: number;
  /** Clock override for tests. */
  now?: () => number;
  /** Override how the certificate chain is downloaded (tests, proxies). */
  fetchCertChain?: (url: string) => Promise<string>;
  /** PEM root certificates to trust. Defaults to Node's bundled Mozilla roots. */
  trustedRoots?: readonly string[];
}

const ALEXA_SAN = "DNS:echo-api.amazon.com";
const MAX_CERT_BYTES = 64 * 1024;

/** Checks the SignatureCertChainUrl header against Amazon's rules. */
export function validateCertUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AlexaVerificationError("Certificate URL is not a valid URL");
  }
  if (url.protocol !== "https:") throw new AlexaVerificationError("Certificate URL must use https");
  if (url.hostname.toLowerCase() !== "s3.amazonaws.com") {
    throw new AlexaVerificationError("Certificate URL host must be s3.amazonaws.com");
  }
  if (url.port !== "" && url.port !== "443") {
    throw new AlexaVerificationError("Certificate URL port must be 443");
  }
  // URL() already resolves "." and ".." segments, so this check is on the normalized path.
  if (!url.pathname.startsWith("/echo.api/")) {
    throw new AlexaVerificationError("Certificate URL path must start with /echo.api/");
  }
  return url;
}

async function defaultFetchCertChain(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok)
    throw new AlexaVerificationError(`Certificate download failed: ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_CERT_BYTES) throw new AlexaVerificationError("Certificate chain too large");
  return text;
}

function parseChain(pem: string): X509Certificate[] {
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
  if (!blocks || blocks.length === 0) throw new AlexaVerificationError("No certificates found");
  try {
    return blocks.map((b) => new X509Certificate(b));
  } catch {
    throw new AlexaVerificationError("Certificate could not be parsed");
  }
}

const isCurrent = (cert: X509Certificate, now: number) =>
  Date.parse(cert.validFrom) <= now && now <= Date.parse(cert.validTo);

let defaultRoots: X509Certificate[] | undefined;
const rootsCache = new WeakMap<readonly string[], X509Certificate[]>();

function loadRoots(pems?: readonly string[]): X509Certificate[] {
  if (!pems) {
    defaultRoots ??= rootCertificates.map((p) => new X509Certificate(p));
    return defaultRoots;
  }
  let roots = rootsCache.get(pems);
  if (!roots) {
    roots = pems.map((p) => new X509Certificate(p));
    rootsCache.set(pems, roots);
  }
  return roots;
}

function validateChain(chain: X509Certificate[], roots: X509Certificate[], now: number): void {
  const leaf = chain[0]!;
  const sans = (leaf.subjectAltName ?? "").split(",").map((s) => s.trim());
  if (!sans.includes(ALEXA_SAN)) {
    throw new AlexaVerificationError("Certificate is not issued to echo-api.amazon.com");
  }
  for (let i = 0; i < chain.length; i++) {
    const cert = chain[i]!;
    if (!isCurrent(cert, now))
      throw new AlexaVerificationError("Certificate is expired or not yet valid");
    const issuer = chain[i + 1];
    if (issuer && !(cert.checkIssued(issuer) && cert.verify(issuer.publicKey))) {
      throw new AlexaVerificationError("Certificate chain is broken");
    }
  }
  const top = chain[chain.length - 1]!;
  const trusted = roots.some(
    (root) =>
      isCurrent(root, now) &&
      (root.fingerprint256 === top.fingerprint256 ||
        (top.checkIssued(root) && top.verify(root.publicKey))),
  );
  if (!trusted) throw new AlexaVerificationError("Certificate chain is not trusted");
}

const chainCache = new Map<string, { chain: X509Certificate[]; expiresAt: number }>();

/** Clears cached certificate chains (for tests). */
export function clearCertCache(): void {
  chainCache.clear();
}

/**
 * Throws AlexaVerificationError unless the request is signed by Alexa and recent.
 * `rawBody` must be the exact bytes received, before any JSON parsing.
 */
export async function verifyAlexaRequest(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  options: VerifyOptions = {},
): Promise<void> {
  const now = (options.now ?? Date.now)();
  const header = (name: string) => {
    const value = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(value) ? value[0] : value;
  };

  const certUrl = header("signaturecertchainurl");
  const signature = header("signature-256");
  if (!certUrl || !signature) {
    throw new AlexaVerificationError("Missing SignatureCertChainUrl or Signature-256 header");
  }

  let timestamp: unknown;
  try {
    timestamp = (JSON.parse(rawBody) as { request?: { timestamp?: unknown } }).request?.timestamp;
  } catch {
    throw new AlexaVerificationError("Body is not valid JSON");
  }
  const ts = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  const tolerance = (options.toleranceSeconds ?? 150) * 1000;
  if (Number.isNaN(ts) || Math.abs(now - ts) > tolerance) {
    throw new AlexaVerificationError("Request timestamp is missing or too old");
  }

  const url = validateCertUrl(certUrl).toString();
  let cached = chainCache.get(url);
  if (!cached || cached.expiresAt <= now) {
    const chain = parseChain(await (options.fetchCertChain ?? defaultFetchCertChain)(url));
    validateChain(chain, loadRoots(options.trustedRoots), now);
    const leafExpiry = Date.parse(chain[0]!.validTo);
    cached = { chain, expiresAt: Math.min(leafExpiry, now + 60 * 60_000) };
    chainCache.set(url, cached);
  }

  const valid = verifySignature(
    "sha256",
    Buffer.from(rawBody, "utf8"),
    cached.chain[0]!.publicKey,
    Buffer.from(signature, "base64"),
  );
  if (!valid) throw new AlexaVerificationError("Signature does not match the request body");
}
