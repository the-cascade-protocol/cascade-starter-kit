// The browser target's host: PodApi in the page, over the pods this browser keeps in IndexedDB (`browserHost` of
// `cascade-runtime/app`), with what is the app's own beside it: the demo hospitals its own service worker answers, the
// first visit's samples and what Delete all data leaves in this browser. Every address is the app's base's, never the
// screen's: a screen's address is a path.
import {
  appTables,
  configureRuntime,
  configureTables,
  ConnectionFailure,
  directoryOf,
  openPod,
  TEST_DIRECTORY,
  Unopened,
  warm,
} from "cascade-runtime";
import {
  browserHost,
  idleCounted,
  PAGE_TOOLS,
  pageBusy,
  type Person,
  podApi,
  popupSignIns,
  TOOLS,
} from "cascade-runtime/app";
import {
  hospitalId,
  setWorldDate,
  useDemoHospitals,
  worldDate,
} from "@the-cascade-protocol/sandbox/web";
import { addresses } from "../../addresses.ts";
import { SECTIONS } from "../../said.ts";
import type { Host, PodApi } from "../api.tsx";

const BASE = new URL(import.meta.env.BASE_URL, location.href);
configureRuntime({ base: new URL("cascade-runtime/", BASE).href });
configureTables({ name: BASE.pathname });

const WORKER = new URL("demo-hospital-worker.js", BASE);
/** In this browser's storage while Delete all data is the last thing done, so that a later visit copies no sample in. */
const DELETED_ALL = "cascade-try:deleted-all";

/** What the site was built with, beside the app, as JSON; `none` when it cannot be read. */
async function beside<T>(file: string, none: T): Promise<T> {
  try {
    const answer = await fetch(new URL(file, BASE));
    return answer.ok ? ((await answer.json()) as T) : none;
  } catch {
    return none;
  }
}

/** The demo hospitals' rows, from the brands bundle the site was built with, then the test directory's. */
async function demoDirectory() {
  const bundle = await beside<unknown>("demo-brands.json", undefined);
  return bundle === undefined
    ? TEST_DIRECTORY
    : [...directoryOf(bundle as never, "demo"), ...TEST_DIRECTORY];
}

/** Whether Delete all data was the last thing done; false when storage cannot be read. */
function deletedAll(): boolean {
  try {
    return globalThis.localStorage.getItem(DELETED_ALL) !== null;
  } catch {
    return false;
  }
}

/** Notes, or with `false` forgets, that Delete all data was the last thing done; nothing when storage cannot be written. */
function markDeletedAll(deleted: boolean): void {
  try {
    if (deleted) globalThis.localStorage.setItem(DELETED_ALL, "1");
    else globalThis.localStorage.removeItem(DELETED_ALL);
  } catch {
    // Without storage, a later visit copies the samples, as a first one does.
  }
}

interface Row {
  readonly vendor: string;
  readonly fhirBase: string;
}

const demoHospitals = useDemoHospitals(WORKER);
demoHospitals.catch(() => undefined);
const directory = demoDirectory();
const sign = popupSignIns();
const samples = (document.body.dataset.samples ?? "")
  .split(" ")
  .filter(Boolean);

const browser = browserHost({
  samples: { names: samples, at: new URL("../", BASE) },
  // Each pod keeps a store beside it, in IndexedDB, which the pod's page and its lists read (#1124).
  store: true,
  busy: pageBusy,
  world: {
    get: () => worldDate(WORKER).catch(() => undefined),
    async set(asOf: string | undefined) {
      await demoHospitals;
      await setWorldDate(WORKER, asOf);
    },
  },
  hospitals: {
    directory: async () => directory,
    registration: {
      clientId: "cascade-runtime-demo",
      redirectUri: new URL("signed-in.html", BASE).href,
    },
    fetch: (url: RequestInfo | URL, init?: RequestInit) => fetch(url, init),
    /** Resolves once the service worker answers a demo hospital; else rejects with the worker's own sentence. */
    async ready(row: Row) {
      if (row.vendor !== "demo") return;
      try {
        await demoHospitals;
      } catch (error) {
        sign.close();
        throw new ConnectionFailure(
          "demo-unavailable" as ConstructorParameters<
            typeof ConnectionFailure
          >[0],
          error instanceof Error ? error.message : String(error),
        );
      }
    },
    signIn: sign.signIn,
    pullName: (row: Row) =>
      row.vendor === "demo"
        ? hospitalId({ hospital: row } as unknown as Parameters<
            typeof hospitalId
          >[0])
        : row.vendor,
  },
});

/** PodApi in the page, an `Unopened` it throws named so, as the screens tell errors by name. */
function named<T extends object>(api: T): T {
  return Object.fromEntries(
    Object.entries(api).map(([operation, run]) => [
      operation,
      (input?: object) =>
        (run as (input?: object) => Promise<unknown>)(input).catch(
          (error: unknown) => {
            if (error instanceof Unopened)
              Object.defineProperty(error, "name", { value: "Unopened" });
            throw error;
          },
        ),
    ]),
  ) as T;
}

const inPage = named(podApi(browser, { sections: SECTIONS }));

/** PodApi in the page, with Delete all data noted in this browser's storage and a pod made or a reset forgetting it. */
const api: PodApi = idleCounted({
  ...inPage,
  async makePod(input) {
    const made = await inPage.makePod(input);
    markDeletedAll(false);
    return made;
  },
  async deleteAll(input) {
    const gone = await inPage.deleteAll(input);
    markDeletedAll(true);
    return gone;
  },
  resetAll(input) {
    markDeletedAll(false);
    return inPage.resetAll(input);
  },
});

/**
 * A browser with no pod starts with a copy of every sample, unless Delete all data was the last thing done; a sample
 * that fails and leaves nothing behind stays one to load. One that leaves its database behind throws.
 */
async function firstVisit() {
  if ((await api.pods()).pods.length > 0 || deletedAll()) return;
  const copies = await Promise.allSettled(
    samples.map((name) => api.makePod({ person: name })),
  );
  const pods = (await api.pods()).pods.map(({ name }) => name);
  const left = samples.findIndex(
    (name, at) => copies[at]?.status === "rejected" && pods.includes(name),
  );
  const failure = copies[left];
  if (failure?.status === "rejected") throw failure.reason;
  if (pods.length === 0) await (await openPod()).close();
}

const { dataset } = document.body;

const ADDRESS = addresses(BASE.pathname);
type Run = (api: PodApi, input: unknown, door: unknown) => Promise<unknown>;

/** The reads of the one list: the free tools the page does not run itself, which move nothing. */
const READS = TOOLS.filter(
  ({ name, tier, opens }) =>
    tier === "free" && !opens && !PAGE_TOOLS.some((each) => each.name === name),
);

export const host: Host = {
  api,
  store: true,
  reads: {
    list: async () =>
      READS.map(({ name, description, inputSchema, ofPod }) => ({
        name,
        description,
        inputSchema,
        ofPod: ofPod === true,
      })),
    async run(name, input) {
      const tool = READS.find((each) => each.name === name);
      if (tool === undefined) throw new Error(`no read tool ${name}`);
      return (tool.run as Run)(api, input, { address: ADDRESS });
    },
  },
  about: {
    name: dataset.name ?? "",
    version: dataset.version ?? "",
    runtime: dataset.runtime ?? "",
    ...(dataset.code && { code: dataset.code }),
    ...(dataset.hub && { hub: dataset.hub }),
  },
  openSignIn: sign.open,
  failures: {
    "sign-in-unavailable": {
      said: (name) =>
        `The sign-in window for ${name} could not be opened. Allow this page to open pop-ups, then sign in again.`,
      again: true,
    },
  },
  people: () => beside<Person[]>("demo-people.json", []),
  samples,
  firstVisit,
  async engine() {
    warm().catch(() => undefined);
    await appTables();
  },
  async tables() {
    await (await appTables()).start();
  },
};
