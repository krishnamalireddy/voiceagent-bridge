/** One message in a conversation. */
export interface Turn {
  role: "user" | "assistant";
  content: string;
  /** Unix epoch milliseconds. */
  at: number;
}

/** Everything your agent receives for a single request. */
export interface AgentContext {
  /** What the user said, already validated and trimmed. */
  message: string;
  /** Stable identifier for this conversation. */
  sessionId: string;
  /** Earlier turns in this conversation, oldest first. Does not include `message`. */
  history: Turn[];
  /** Name of the agent handling the request ("default" for a single agent). */
  agentName: string;
  /** Where the request came from, e.g. "alexa", "siri", "rest". */
  source: string;
  /** BCP-47 locale when the voice platform provides one, e.g. "en-IN". */
  locale?: string;
  /** Platform user identifier, when available. Treat as personal data. */
  userId?: string;
  /** Aborted when the request times out. Pass it to fetch() and SDK calls. */
  signal: AbortSignal;
  /** Free-form extra data from the adapter. */
  metadata: Record<string, unknown>;
}

/** What an agent may return: plain text, or text plus options. */
export type AgentResult =
  | string
  | {
      text: string;
      /** Ask the voice platform to end the conversation after speaking. */
      endSession?: boolean;
    };

/** The simplest agent: a function. */
export type AgentHandler = (context: AgentContext) => AgentResult | Promise<AgentResult>;

/** An object-style agent, for adapters that keep state. */
export interface AgentAdapter {
  readonly name?: string;
  handle: AgentHandler;
}

export type AgentLike = AgentHandler | AgentAdapter;

export type ResponseStatus =
  /** The agent answered. */
  | "ok"
  /** The agent is still working; the answer can be collected later. */
  | "pending"
  /** The agent took longer than the hard timeout. */
  | "timeout"
  /** The agent failed or returned something invalid. */
  | "error"
  /** No answer is waiting (for `collect()` and `continue()`). */
  | "empty";

/** What the bridge returns to a voice adapter. */
export interface BridgeResponse {
  status: ResponseStatus;
  /** Full answer text (unformatted). Empty for errors. */
  text: string;
  /** Speech-ready text: markdown removed and length-limited. */
  speech: string;
  /** True when the answer was cut short and `continue()` will read the rest. */
  hasMore: boolean;
  /** True when the agent asked to end the conversation. */
  endSession: boolean;
  sessionId: string;
  agentName: string;
}

export interface AskInput {
  message: string;
  /** Omit to start a new conversation; a random id is generated. */
  sessionId?: string;
  /** Name of the agent to use when several are configured. */
  agent?: string;
  source?: string;
  locale?: string;
  userId?: string;
  metadata?: Record<string, unknown>;
}

/** Background answer state, kept when the soft timeout is exceeded. */
export interface DeferredResult {
  /** Identifies the background run, so a stale run never overwrites a newer one. */
  id: string;
  status: "pending" | "done" | "error";
  agentName: string;
  question: string;
  text?: string;
  startedAt: number;
  delivered: boolean;
}

export interface SessionData {
  history: Turn[];
  /** Unspoken remainder of the last long answer. */
  continuation?: string;
  deferred?: DeferredResult;
  agentName?: string;
  updatedAt: number;
}
