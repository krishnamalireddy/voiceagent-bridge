/**
 * Turns chatbot-style text (markdown, links, code) into something a voice
 * assistant can read aloud naturally.
 */
export function formatForSpeech(text: string): string {
  let out = text.replace(/\r\n?/g, "\n");

  out = out
    .replace(/```[\s\S]*?```/g, "\n(code omitted)\n")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/<[^>]+>/g, "");

  const lines = out.split("\n").map((raw) => {
    let line = raw.trim();
    if (/^\|?\s*:?-{2,}/.test(line)) return ""; // table separator row
    line = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s?/, "")
      .replace(/^([-*+•]|\d+[.)])\s+/, "")
      .replace(/^\||\|$/g, "")
      .replace(/\s*\|\s*/g, ", ")
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(?<!\w)[*_](\S[^*_]*?)[*_](?!\w)/g, "$1")
      .replace(/~~(.+?)~~/g, "$1")
      .trim();
    if (line && !/[.!?:;,]$/.test(line)) line += ".";
    return line;
  });

  return lines.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

export interface SpeechChunk {
  speech: string;
  /** Text left over after `speech`, or undefined if everything fit. */
  rest?: string;
}

/**
 * Cuts speech at a sentence boundary so it fits in `maxChars`.
 * Falls back to a word boundary for very long sentences.
 */
export function splitSpeech(speech: string, maxChars: number): SpeechChunk {
  const text = speech.trim();
  if (text.length <= maxChars) return { speech: text };

  const window = text.slice(0, maxChars + 1);
  const minCut = Math.floor(maxChars * 0.4);
  let cut = -1;
  for (const match of window.matchAll(/[.!?](\s|$)/g)) {
    const end = (match.index ?? 0) + 1;
    if (end <= maxChars && end >= minCut) cut = end;
  }
  if (cut === -1) {
    const space = window.lastIndexOf(" ", maxChars);
    cut = space > minCut ? space : maxChars;
  }
  const head = text.slice(0, cut).trim();
  const rest = text.slice(cut).trim();
  return rest ? { speech: head, rest } : { speech: head };
}
