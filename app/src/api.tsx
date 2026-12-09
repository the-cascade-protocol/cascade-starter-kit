// What the screens read and write through: PodApi, over HTTP on the Node target and in the page in the browser one,
// and what only the host knows. A screen never knows which host it runs on.
import { createContext, useContext, type ComponentType } from "react";
import {
  type Failure,
  type Input,
  type Operation,
  type Output,
  type Person,
} from "cascade-runtime/app";

/** A pod there is, by name, with the name it was made under. */
export type PodListed = Output<"pods">["pods"][number];

/** An operation of PodApi, typed as the runtime types it; one that needs nothing may be sent nothing. */
type Operated<K extends Operation> = K extends
  "pods" | "held" | "checkTables" | "lock" | "deleteAll" | "resetAll"
  ? (input?: Input<K>) => Promise<Output<K>>
  : (input: Input<K>) => Promise<Output<K>>;

/** The operations the screens call: the store's (#1124), the hospitals', the tables', the writes and the File menu's. */
export type PodApi = {
  readonly [
    K in
      | "pods"
      | "held"
      | "pod"
      | "trend"
      | "classes"
      | "panel"
      | "makePod"
      | "setWorldDate"
      | "counts"
      | "entries"
      | "entry"
      | "record"
      | "review"
      | "imports"
      | "import"
      | "codes"
      | "agreement"
      | "tool"
      | "hospitals"
      | "connect"
      | "connection"
      | "bring"
      | "table"
      | "checkTables"
      | "waiting"
      | "waitingWords"
      | "confirmWords"
      | "unlock"
      | "lock"
      | "deleteAll"
      | "resetAll"
  ]: Operated<K>;
};

/** What the current tables say of a code: its name, and whether it is retired, each with the version that says it. */
export type CodeSaid = Output<"codes">["codes"][number];

/** A report's verdict against the ClinVar row its variant finds, in the version `origin`. */
export interface AgreementRow {
  readonly report: string;
  readonly row: string;
  readonly origin: string;
  readonly verdict: string;
}

/** The store's rows (#1124), as the runtime types them. */
export type ReviewListed = Output<"review">["items"][number];
export type ImportListed = Output<"imports">["items"][number];
export type ImportShown = Output<"import">;
export type RecordShown = Output<"record">;
export type KindCount = Output<"counts">["kinds"][number];
export type EntryListed = Output<"entries">["items"][number];
export type EntryShown = Output<"entry">;

/** A hospital of the directory, as PodApi's `hospitals` lists it. */
export type Hospital = Output<"hospitals">["rows"][number];

type Connection = Output<"connection">;
type Every<U> = (U extends unknown ? (each: U) => void : never) extends (
  all: infer All,
) => void
  ? All
  : never;

/**
 * Where a connection to a hospital has got to, as PodApi's `connection` says it: the fields each of its answers has,
 * and those only some have (why it failed, what it pulled), each when given.
 */
export type ConnectionNow = Pick<Connection, keyof Connection> &
  Partial<Every<Connection>>;

/** What the About box says: the app, its version, the cascade-runtime it runs, where its code is and the hub it leads back to. */
export interface About {
  readonly name: string;
  readonly version: string;
  readonly runtime: string;
  readonly code?: string;
  readonly hub?: string;
}

/** The host the app runs on: its PodApi and what only it knows. */
export interface Host {
  readonly api: PodApi;
  readonly about: About;
  /** The demo people, as `demoPeople` gives them; none where the host has not said. */
  people(): Promise<Person[]>;
  /** The sample pods, by name, that the new-pod box offers to load; none on a host that has none. */
  readonly samples: readonly string[];
  /** Copies the samples into a browser that has no pod; nothing on a host that has none to copy. */
  firstVisit(): Promise<void>;
  /** Resolves once the engine can say what the tables say, rejecting when it cannot. */
  engine(): Promise<void>;
  /** Resolves once the tables are kept up to date. */
  tables(): Promise<void>;
  /** The reads of the one list of tools that a model reaches by this host. */
  readonly reads: HostReads;
  /**
   * Opens the window a sign-in at a hospital goes on, in the click that asks for it, where the host signs in in one;
   * a host without it signs in on the hospital's own page in place of the app, which `connect`'s `authorize` names.
   * It returns what closes the window, for a `connect` the pod or the directory refuses before it signs in.
   */
  openSignIn?(): () => void;
  /** What this host says of a failed sign-in where its cause differs from the app's: a sentence by failure kind. */
  readonly failures?: Readonly<Record<string, Failure>>;
  /** The chat with a model, on a host that has one: the Node target's. */
  readonly chat?: HostChat;
}

/** A read of the one list of tools (`tools.ts`) as a host names it; `ofPod` for one that takes the pod's name. */
export interface ReadTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: object;
  readonly ofPod: boolean;
}

/** The reads a host runs for a model, where the host runs them: in the page, or at its server. */
export interface HostReads {
  list(): Promise<readonly ReadTool[]>;
  /** Runs the read `name` on `input`, which carries `pod` for one that takes it; a refusal rejects by name. */
  run(name: string, input: object): Promise<unknown>;
}

/** The model a chat talks to, as the host names it: never its address or key. */
export interface ChatModel {
  readonly provider: string;
  readonly name: string;
  readonly local: boolean;
}

/** A host's chat: the model it was set up with, none when none is, and the window, loaded when it is first drawn. */
export interface HostChat {
  model(): Promise<ChatModel | undefined>;
  readonly Window: ComponentType<{
    model: ChatModel | undefined;
    pod: string;
  }>;
}

const HostContext = createContext<Host | undefined>(undefined);

export const HostProvider = HostContext.Provider;

export function useHost(): Host {
  const host = useContext(HostContext);
  if (host === undefined) throw new Error("the app is drawn with no host");
  return host;
}

/** An error PodApi threw for an input the rules refused, told by its name: `Refusal`, or `Unopened` with its `outcome`. */
export const isRefusal = (error: unknown): error is Error =>
  error instanceof Error &&
  (error.name === "Refusal" || error.name === "Unopened");
