import { describe, expect, it } from "vitest";
import { formatForSpeech, splitSpeech } from "@voiceagent-bridge/core";

describe("formatForSpeech", () => {
  it("removes markdown", () => {
    const md = [
      "# Today's tasks",
      "",
      "- **Call** the bank",
      "- Review [the PR](https://github.com/x/y/pull/1)",
      "1. Ship `v0.1`",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "See https://example.com for more",
    ].join("\n");
    expect(formatForSpeech(md)).toBe(
      "Today's tasks. Call the bank. Review the PR. Ship v0.1. (code omitted). See a link for more.",
    );
  });

  it("keeps snake_case words intact", () => {
    expect(formatForSpeech("Set my_var to _five_")).toBe("Set my_var to five.");
  });

  it("reads tables as lists", () => {
    expect(formatForSpeech("| City | Temp |\n|---|---|\n| Pune | 31 |")).toBe(
      "City, Temp. Pune, 31.",
    );
  });
});

describe("splitSpeech", () => {
  it("leaves short text alone", () => {
    expect(splitSpeech("Hi there.", 100)).toEqual({ speech: "Hi there." });
  });

  it("cuts at a word boundary when there is no sentence end", () => {
    const { speech, rest } = splitSpeech("one two three four five six seven", 15);
    expect(speech).toBe("one two three");
    expect(rest).toBe("four five six seven");
  });
});
