// What the screens read and write through: PodApi, over HTTP on the Node target and in the page in the browser one,
// and what only the host knows. A screen never knows which host it runs on.
import { createContext, useContext, type ComponentType } from "react";
import {
  type Checked,
  type Failure,
  type Person,
  type Series,
} from "cascade-runtime/app";
import type { TableRead } from "./tables.tsx";

/** A pod there is, by name, with the name it was made under. */
export interface PodListed {
  readonly name: string;
  readonly title: string;
}

/** What the tables say of a pod's codes and variants, as PodApi sends it: each `Map` as its pairs. */
export type SaidSent = Record<string, unknown>;

/** The operations the screens call so far; the rest come with the screens that call them. */
export interface PodApi extends WritesApi, HospitalsApi {
  pods(input?: object): Promise<{ pods: PodListed[] }>;
  held(input?: object): Promise<{ held: Series[]; failed?: boolean }>;
  pod(input: { pod: string }): Promise<{
    name: string;
    title: string;
    encrypted: boolean;
    locked?: string;
  }>;
  trend(input: {
    pod: string;
    test?: string;
    medication?: string;
    named?: boolean;
  }): Promise<SaidSent>;
  classes(input: { pod: string }): Promise<SaidSent>;
  panel(input: { pod: string; panel?: string }): Promise<SaidSent>;
  makePod(input: {
    person: string;
    encrypt?: boolean;
  }): Promise<{ pod: string; waiting?: boolean }>;
  setWorldDate(input: { date: string }): Promise<{ asOf?: string }>;
  /**
   * The store's calls (#1124), read as `KindCount`, `EntryListed`, `EntryShown`, `RecordShown`, `ReviewListed` and
   * `ImportListed` say: the runtime types their answers as `unknown`.
   */
  counts(input: { pod: string }): Promise<unknown>;
  entries(input: {
    pod: string;
    kind?: string;
    status?: string;
    q?: string;
    sort?: "name" | "date";
    order?: "asc" | "desc";
    limit?: number;
    cursor?: string;
  }): Promise<unknown>;
  entry(input: { pod: string; entry: string }): Promise<unknown>;
  /** A record with its revisions when `history`, read as `RecordShown` says. */
  record(input: {
    pod: string;
    record: string;
    history?: boolean;
  }): Promise<unknown>;
  review(input: { pod: string }): Promise<unknown>;
  imports(input: {
    pod: string;
    limit?: number;
    cursor?: string;
  }): Promise<unknown>;
  /** One import or entry session with the records it wrote, read as `ImportShown` says. */
  import(input: { pod: string; import: string }): Promise<unknown>;
  /** What the pod's current tables say of each code. */
  codes(input: {
    pod: string;
    codes: string[];
  }): Promise<{ codes: CodeSaid[] }>;
  /** How each report that states an ACMG classification stands to the ClinVar row its variant finds. */
  agreement(input: {
    pod: string;
  }): Promise<{ rows: readonly Readonly<Record<string, string>>[] }>;
  /** A change tool's answer: `find_changes` gives the pod's lab changes. */
  tool(input: {
    pod: string;
    tool: string;
    input?: Record<string, unknown>;
  }): Promise<{ value: unknown }>;
}

/** What the current tables say of a code: its name, and whether it is retired, each with the version that says it. */
export interface CodeSaid {
  readonly code: string;
  readonly name?: string;
  readonly nameFrom?: string;
  readonly retired?: {
    readonly replacedBy: readonly string[];
    readonly from: string;
  };
}

/** A report's verdict against the ClinVar row its variant finds, in the version `origin`. */
export interface AgreementRow {
  readonly report: string;
  readonly row: string;
  readonly origin: string;
  readonly verdict: string;
}

/** A lab change `find_changes` finds: a test's results before and after a medication started or stopped. */
export interface LabChangeListed {
  readonly key: string;
  readonly kind: "after start" | "after stop";
  readonly medication: {
    readonly name: string;
    /** Its RxNorm code's notation, when it has one. */
    readonly notation?: string;
    readonly date: string;
  };
  readonly test: {
    readonly code: string;
    readonly notation?: string;
    readonly name?: string;
  };
  readonly unit: string;
  readonly direction: "up" | "down" | "not enough results";
  readonly before: { readonly count: number; readonly mean: number };
  readonly after: { readonly count: number; readonly mean: number };
}

/** One thing the store lists for review (#1124): its kind, what it is about, and the records it names. */
export interface ReviewListed {
  readonly kind: string;
  readonly about: string;
  readonly names: readonly string[];
}

/** One import or entry session, as the store lists them. */
export interface ImportListed {
  readonly id: string;
  readonly kind: "import" | "entry";
  readonly started: string | null;
  /** What the import was labelled, as the download or connection it came from. */
  readonly label: string | null;
  readonly adapter: string | null;
  readonly documents: readonly string[];
  readonly added: number;
  readonly changed: number;
}

/** One import with the records it wrote, each added or changed. */
export interface ImportShown extends ImportListed {
  readonly records: readonly {
    readonly record: string;
    readonly kind: string;
    readonly revision: string;
    readonly arrived: "added" | "changed";
  }[];
}

/** One record with its revisions, in the order the pod wrote them, and the judgments that name it. */
export interface RecordShown {
  readonly id: string;
  readonly kind: string;
  /** The entry it is in; null for a kind that has no entries. */
  readonly entry: string | null;
  readonly current: {
    readonly revision: string;
    readonly version: string;
  } | null;
  readonly revisions?: readonly {
    readonly id: string;
    readonly written: string | null;
    readonly documents: readonly string[];
  }[];
  readonly judgments: readonly {
    readonly id: string;
    readonly verdict: string | null;
    readonly at: string | null;
    readonly stands: boolean;
  }[];
}

/** How much a pod holds of one kind, as the store counts it (#1124). */
export interface KindCount {
  readonly kind: string;
  readonly records: number;
  readonly current: number;
  readonly entries: number;
}

/** One entry as the store lists it. */
export interface EntryListed {
  readonly id: string;
  readonly kind: string;
  readonly name: string | null;
  readonly status: string | null;
  readonly criticality: string | null;
  readonly date: string | null;
  readonly sources: number;
  /** The codes its records state, its lead's first. */
  readonly codes: readonly string[];
}

/** One entry with its records, its lead's first. */
export interface EntryShown extends EntryListed {
  readonly members: readonly {
    readonly record: string;
    readonly lead: boolean;
    readonly name: string | null;
    readonly status: string | null;
    readonly version: string | null;
    readonly documents: readonly string[];
  }[];
}

/** A hospital of the directory, as PodApi's `hospitals` lists it. */
export interface Hospital {
  readonly name: string;
  readonly vendor: string;
  readonly fhirBase: string;
  readonly places?: readonly string[];
}

/** Where a connection to a hospital has got to, as PodApi's `connection` says it. */
export interface ConnectionNow {
  readonly n: number;
  readonly row: Hospital;
  /** `signing in`, `pulling`, `pulled`, `bringing in` or `failed`. */
  readonly step: string;
  readonly settled: boolean;
  readonly requests: number;
  /** The world's date the pull was made under. */
  readonly asOf?: string;
  readonly bringing?: { part: string; done?: number; of?: number };
  /** The developer's sentence of why it stopped, and its `ConnectionFailure` kind when it has one. */
  readonly failed?: string;
  readonly failure?: string;
  readonly retry?: boolean;
  readonly sources?: readonly {
    records: Readonly<Record<string, number>>;
    holdsSubjectsRecords: boolean;
  }[];
  readonly pulled?: {
    readonly denied: readonly { type: string; category?: string }[];
    readonly missing: readonly string[];
  };
  readonly patient?: string;
  readonly patientNames?: readonly { name?: string; family?: string }[];
  /** Whether the pod keeps a name, which bringing the record in leaves; a pod with none is named for the record's person. */
  readonly titled?: boolean;
  /** Why the pod holds no record of the connect, when it does not. */
  readonly notRecorded?: string;
  readonly broughtIn?: boolean;
}

/** The operations of the hospitals and a connection's box. */
export interface HospitalsApi {
  hospitals(input: { q?: string }): Promise<{
    rows: Hospital[];
    asOf?: string;
  }>;
  connect(input: {
    pod: string;
    fhirBase: string;
  }): Promise<{ connection: number; authorize?: string }>;
  connection(input: {
    pod: string;
    connection: number;
    wait?: true | "change";
  }): Promise<ConnectionNow>;
  bring(input: { pod: string; connection: number }): Promise<{ step: string }>;
}

/** The operations of the tables screens, the new-pod box, the six words, the unlock screen and the File menu. */
export interface WritesApi {
  table(input: {
    id?: string;
    q?: string;
    page?: number;
    code?: string;
  }): Promise<TableRead>;
  checkTables(input?: object): Promise<{
    checked: Checked[];
    held: Series[];
  }>;
  waiting(input: { pod: string }): Promise<{ pod: string; person: string }>;
  waitingWords(input: {
    pod: string;
  }): Promise<{ pod: string; person: string; words: string }>;
  confirmWords(input: {
    pod: string;
    word2: string;
    word5: string;
    password: string;
    username: string;
  }): Promise<{ pod: string; made: boolean }>;
  unlock(input: {
    pod: string;
    secret: string;
  }): Promise<{ pod: string; opened: boolean }>;
  lock(input?: object): Promise<{ locked: string[] }>;
  deleteAll(input?: object): Promise<{ deleted: string[] }>;
  resetAll(input?: object): Promise<{ pods: string[] }>;
}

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
  /** Whether the host keeps a store beside each pod, which the pod's page and the lists of entries read (#1124). */
  readonly store?: boolean;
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
