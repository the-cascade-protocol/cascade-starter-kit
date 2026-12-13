import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Browser, chromium, type Page, type Route } from "playwright";
import { type ImportAnswer, type Pod } from "cascade-runtime";
import { recordsAt } from "@the-cascade-protocol/sandbox";
import {
  loadHospital,
  loadHospitals,
  loadStories,
} from "@the-cascade-protocol/sandbox/node";
import * as oxigraph from "oxigraph";
import { installedParts } from "cascade-runtime/fixtures";
import { keptStore } from "cascade-runtime/store";
import { terms } from "cascade-runtime/terms";
import { openPodWith, samplesToPublish } from "cascade-runtime/published";
import { type Served, servePages } from "../try/build/serve.js";
import { APP, importClaimingEveryProfile } from "../test/claiming.js";
import {
  allowAs,
  bringIn,
  called,
  listed,
  offered,
  inPlace,
  inputOf,
  kindsShown,
  KEPT_PLAIN,
  newPod,
  pathsThatShow,
  recordTools,
  saysWhatEncryptionHides,
  setWorldDate,
  settled,
  signInAt,
  watched,
} from "./shown.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PAGES = join(ROOT, "build", "pages");
/** The components the page serves, as the package carries them. */
const SERVED = join(PAGES, "try", "cascade-runtime", "components");
/** The hub, the front page of the runtime's site, which try/ is a row of. */
const HUB = "https://reference.cascadeprotocol.org/";

/** The tools every screen offers the model context, and the ops none may name. */
const TOOLS = await listed();

/** The page's addresses: paths under its base, try/. */
const AT = {
  home: "try/",
  pod: (pod: string) => `try/pods/${pod}/`,
  podOf: (url: string) =>
    /\/pods\/([^/]+)\//.exec(new URL(url).pathname)?.[1] ?? null,
  classes: (pod: string) => `try/pods/${pod}/classes`,
  kinds: (pod: string, kind: string) => `try/pods/${pod}/kinds?kind=${kind}`,
  trendOf: (url: string) => {
    const at = new URL(url);
    const pod = /\/pods\/([^/]+)\/trend$/.exec(at.pathname)?.[1];
    return pod === undefined
      ? null
      : {
          pod,
          test: at.searchParams.get("test"),
          medication: at.searchParams.get("medication"),
        };
  },
  worker: /\/try\/demo-hospital-worker\.js$/,
};

/** The electrolytes panel by its full LOINC code, as the page's panel links and `open_panel` take it. */
const ELECTROLYTES = "http://loinc.org/rdf/24326-1";
const { addresses } = (await import(
  new URL("../../app/addresses.ts", import.meta.url).href
)) as {
  addresses(base: string): { panel(pod: string, panel: string): string };
};
/** Where `open_panel` with the electrolytes panel moves the app on Priya Natarajan's pod. */
const PRIYAS_ELECTROLYTES = addresses("/try/").panel(
  "priya-natarajan",
  ELECTROLYTES,
);

interface Followed {
  readonly repository: string;
}

interface Config {
  readonly vocabulary: Followed;
  readonly adapters: readonly Followed[];
  readonly tables: { readonly feeds: readonly string[] };
}

/** The cascade-runtime.json try/ serves. */
const servedConfig = async (): Promise<Config> =>
  JSON.parse(
    await readFile(join(SERVED, "cascade-runtime.json"), "utf8"),
  ) as Config;

type Triple = readonly [
  oxigraph.Quad_Subject,
  oxigraph.Quad_Predicate,
  oxigraph.Quad_Object,
];

/** A Turtle document's triples, each as its subject, predicate and object. */
const turtle = (bytes: Uint8Array, base: string): Triple[] =>
  oxigraph
    .parse(bytes, { format: "text/turtle", base_iri: base })
    .map(
      ({ subject, predicate, object }) => [subject, predicate, object] as const,
    );

/** The triples as N-Triples. */
const ntriples = (triples: readonly Triple[]): string =>
  new oxigraph.Store(
    triples.map(([subject, predicate, object]) =>
      oxigraph.quad(subject, predicate, object),
    ),
  ).dump({
    format: "application/n-triples",
    from_graph_name: oxigraph.defaultGraph(),
  });
const ALEX = "alex-rivera";
const DCAT = "http://www.w3.org/ns/dcat#";
/** Oxigraph's module, the engine a pod computes with. */
const ENGINE = /\/web_bg\.wasm$/;

/** An adapter's module, in its folder among the components. */
const MODULE = "dist/adapter.js";

interface Person {
  readonly name: string;
  readonly family: string;
  readonly given: string;
  readonly at: readonly { readonly name: string; readonly fhirBase: string }[];
}
/** What the test reads of what the pages say: `cascade-runtime/app`'s, which both pages draw with, and the app's. */
interface Library {
  demoPeople(demo: unknown): Person[];
  familyFirst(person: Person): string;
  slug(person: string): string;
}
const library = (await import("cascade-runtime/app")) as unknown as Library;
const kit = (await import(
  pathToFileURL(join(ROOT, "app", "said.ts")).href
)) as {
  hospitalName(name: string): string;
};
const view = {
  ...library,
  ...kit,
  /** The person a hospital's Patient file is about: its official name, else its first. */
  patientName(bundle: unknown): string | undefined {
    const patients = (
      (bundle as { entry?: { resource?: Patient }[] }).entry ?? []
    ).flatMap(({ resource }) =>
      resource?.resourceType === "Patient" ? [resource] : [],
    );
    const names = patients.at(-1)?.name ?? [];
    const name = names.find(({ use }) => use === "official") ?? names[0];
    return (
      [...(name?.given ?? []), name?.family].filter(Boolean).join(" ").trim() ||
      undefined
    );
  },
};
interface Patient {
  readonly resourceType?: string;
  readonly name?: {
    readonly use?: string;
    readonly given?: string[];
    readonly family?: string;
  }[];
}

let served: Served;
let browser: Browser;
/** A demo person, their patient ID at each hospital, and how many records of each type those hold. */
interface Joined {
  person: Person;
  patients: Map<string, string>;
  held: Map<string, number>;
}
/** Rowan Marsh, whom both hospitals hold, and Tobias Fenn, whom only North does. */
let joined: Joined;
let tobias: Joined;

/** The demo person with this name, the hospital that holds them (alone, unless `alone` is false), and their patient id there. */
async function demoPatient(
  name: string,
  alone = true,
): Promise<{
  person: Person;
  hospital: Person["at"][number];
  patient: string;
}> {
  const demo = await loadHospitals();
  const person = view.demoPeople(demo).find((each) => each.name === name);
  assert.ok(person, `no demo person is ${name}`);
  const [hospital] = person.at;
  assert.ok(hospital, `${name} is at no hospital`);
  assert.ok(
    !alone || person.at.length === 1,
    `${name} is not at one hospital alone`,
  );
  const loaded = demo.find(
    (each) => each.hospital.fhirBase === hospital.fhirBase,
  );
  const patient = Object.entries(loaded?.patients ?? {}).find(
    ([, bundle]) => view.patientName(bundle) === person.name,
  )?.[0];
  assert.ok(patient, `${hospital.name} holds no patient ${name}`);
  return { person, hospital, patient };
}

/** A Node pod in memory, opened by the installed package over the starter tables it carries, which the page ships. */
async function pageTablesPod(): Promise<Pod> {
  return openPodWith(
    { ...(await installedParts()), keepStore: keptStore },
    undefined,
    { app: `pkg:npm/${APP.name}@${APP.version}` },
  );
}

/** The demo person with this family name, their patient ID at each of their hospitals, and the records those hold. */
function nodeJoin(
  demo: Awaited<ReturnType<typeof loadHospitals>>,
  family: string,
): Joined {
  const person = view.demoPeople(demo).find((each) => each.family === family);
  assert.ok(person, `no demo person is named ${family}`);
  const patients = new Map<string, string>();
  const held = new Map<string, number>();
  for (const hospital of person.at) {
    const loaded = demo.find(
      (each) => each.hospital.fhirBase === hospital.fhirBase,
    );
    assert.ok(loaded);
    const id = Object.entries(loaded.patients).find(
      ([, bundle]) => view.patientName(bundle) === person.name,
    )?.[0];
    assert.ok(id);
    patients.set(hospital.name, id);
    for (const resource of recordsAt(loaded.patients[id]!))
      held.set(
        resource.resourceType,
        (held.get(resource.resourceType) ?? 0) + 1,
      );
  }
  return { person, patients, held };
}

before(async () => {
  if (!existsSync(join(PAGES, "try", "index.html")))
    throw new Error(`${PAGES} holds no try/; run npm run build:try first`);
  const { kits } = await samplesToPublish();
  SAMPLE_SLUGS = [...kits.keys()].sort();
  SAMPLE_PODS = SAMPLE_SLUGS.map((slug) => kits.get(slug) ?? slug);
  assert.ok(SAMPLE_SLUGS.length > 0, "samplesToPublish names no sample");
  const demo = await loadHospitals();
  joined = nodeJoin(demo, "Marsh");
  tobias = nodeJoin(demo, "Fenn");
  served = await servePages(PAGES);
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await served?.close();
});

const texts = (page: Page, selector: string): Promise<string[]> =>
  page.$$eval(selector, (found) => found.map((each) => each.textContent ?? ""));

/**
 * What a person waits for on Martin's pages, in ms with the HTTP cache warm: the median of five, which fails over its
 * budget. On CI on 9 December 2026, six runs gave medians of at most 472, 231, 439 and
 * 204 ms. Each budget is about 1.5 times that, so a slow runner still passes and a wait that doubles fails: the pod page
 * at 980 / 566 ms, when `agreement()` read the tables' files on every call, passed under the old 1.5 times margin.
 */
const BUDGET_MS = {
  "Martin's pod page, a new load, until its kinds are drawn": 650,
  "Martin's pod page, a reload, until its kinds are drawn": 350,
  "Martin's variants, a new load, until their rows are drawn": 600,
  "Martin's variants, a reload, until their rows are drawn": 300,
};
const SAMPLES = 5;

/** Prints each sample and the median, and fails a median over its budget. */
function withinBudget(
  what: string,
  samples: readonly number[],
  budget: number,
): void {
  for (const [at, ms] of samples.entries())
    console.log(`# ${what} ${at + 1} ${Math.round(ms)} ms`);
  console.log(
    `# ${what}: median ${Math.round(median(samples))} ms, budget ${budget} ms`,
  );
  assert.ok(
    median(samples) <= budget,
    `${what}: median ${Math.round(median(samples))} ms is over its budget of ${budget} ms (${samples.map(Math.round).join(", ")})`,
  );
}

interface Drawn {
  drawn: Record<string, number>;
  clicked?: number;
}

/**
 * Records, in every page of the context, `performance.now()` when a pod's page first draws its table of kinds (`pod`)
 * and a kind's page its first row (`kind`); a click starts the count again. Playwright's waits and the test's round
 * trips are not in the number.

 */
function recordDraws(): void {
  const here = globalThis as unknown as Drawn;
  here.drawn = {};
  const sees: Record<string, () => boolean> = {
    pod: () =>
      /\/pods\/[^/]+\/$/.test(location.pathname) &&
      document.querySelector("main table") !== null,
    kind: () =>
      location.search.includes("kind=") &&
      document.querySelector("main tbody tr") !== null,
  };
  new MutationObserver(() => {
    for (const [what, seen] of Object.entries(sees))
      if (here.drawn[what] === undefined && seen())
        here.drawn[what] = performance.now();
  }).observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener(
    "click",
    () => {
      here.clicked = performance.now();
      here.drawn = {};
    },
    true,
  );
}

/** When `what` was first drawn in the page, ms since its navigation started or, after a click, since the click. */
async function drawnAt(page: Page, what: string): Promise<number> {
  try {
    await page.waitForFunction(
      (what) => (globalThis as unknown as Drawn).drawn[what] !== undefined,
      what,
      { timeout: 20_000 },
    );
  } catch (error) {
    throw new Error(`"${what}" was never drawn on ${page.url()} in 20 s`, {
      cause: error,
    });
  }
  return page.evaluate((what) => {
    const here = globalThis as unknown as Drawn;
    return (here.drawn[what] ?? 0) - (here.clicked ?? 0);
  }, what);
}

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** The folders of the sample pods the app copies on a first visit and on Reset all data, as `samplesToPublish` makes them, in the order the app lists them. */
let SAMPLE_SLUGS: string[] = [];
/** Their names, as the left list shows them. */
let SAMPLE_PODS: string[] = [];

/** The request for any sample's pod files, which a test blocks so that no sample copies. */
const sampleRequest = (): RegExp =>
  new RegExp(`/(${SAMPLE_SLUGS.join("|")})/pod[/.]`);

/** The samples the new-pod box offers to load, by folder. */
const loadable = (page: Page): Promise<string[]> =>
  page.$$eval('#new-pod input[name="pod"]', (found) =>
    found.map((each) => (each as HTMLInputElement).value),
  );

interface Late {
  late: string[];
}

/**
 * Records, in the page, each change to `main` made while the body says `ready`, from the last time it came to say so:
 * a screen drawn again after it said it was ready shows there. A record of `data-state` holds its old value, so the
 * state each change was made in is the next record's old value, or the state now.
 */
function watchLate(): void {
  const here = globalThis as unknown as Late;
  here.late = [];
  let state = document.body.dataset.state;
  new MutationObserver((records) => {
    const states = records.filter(
      ({ attributeName }) => attributeName === "data-state",
    );
    let next = 0;
    for (const record of records) {
      if (record.attributeName === "data-state") {
        next += 1;
        const was = state;
        state = states[next]?.oldValue ?? document.body.dataset.state;
        if (state === "ready" && was !== "ready") here.late = [];
      } else if (
        state === "ready" &&
        record.type !== "attributes" &&
        document.querySelector("main")?.contains(record.target)
      )
        here.late.push(
          `${record.type} in ${(record.target as Element).nodeName ?? ""}: ${(record.target.textContent ?? "").slice(0, 80)}`,
        );
    }
  }).observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: ["data-state"],
  });
}

/** What a pod shows after an import, its own address left out, so two pods compare. */
interface After {
  readonly refused?: string;
  readonly profiles: number;
  readonly unanswered: number;
  readonly rows: string[][];
}

/** The lists the import comparison reads after each import: the pod's active allergies and medications. */
const QUESTIONS = [
  { kind: "allergy", status: "active" },
  { kind: "medication", status: "active" },
];

/** The import and the entries of the lists after it, from the pod's store; self-contained, so the page runs it from its source as Node does. */
async function shownAfter(
  pod: Pod,
  imported: ImportAnswer,
  questions: readonly { kind: string; status: string }[],
): Promise<After> {
  const rows: string[][] = [];
  for (const list of questions) {
    const { items } = pod.store!.entries({
      ...list,
      fields: [
        "id",
        "kind",
        "status",
        "criticality",
        "date",
        "sources",
        "codes",
      ],
      limit: 500,
    });
    for (const entry of items)
      rows.push([
        `${list.kind} ${list.status}`,
        ...Object.entries(entry)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([column, value]) => {
            const text = String(value);
            return `${column}=${text.startsWith(pod.address) ? text.slice(pod.address.length) : text}`;
          }),
      ]);
  }
  const refused = "refused" in imported ? imported.refused : undefined;
  return {
    ...(refused === undefined ? {} : { refused }),
    profiles: "profiles" in imported ? imported.profiles.length : 0,
    unanswered: pod
      .store!.review()
      .filter(({ kind }) => kind === "profile-unanswered").length,
    rows: rows.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
  };
}

/** Removes the value kept under `key` in the database `name`, in whichever of its object stores holds one. */
async function forgetKey(page: Page, name: string, key: string): Promise<void> {
  await page.evaluate(
    async ({ name, key }) => {
      const database = await new Promise<IDBDatabase>((done, failed) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => failed(opening.error);
        opening.onsuccess = () => done(opening.result);
      });
      const stores = [...database.objectStoreNames];
      const transaction = database.transaction(stores, "readwrite");
      for (const store of stores) transaction.objectStore(store).delete(key);
      await new Promise<void>((done, failed) => {
        transaction.onerror = () => failed(transaction.error);
        transaction.oncomplete = () => done();
      });
      database.close();
    },
    { name, key },
  );
}

/** Makes the encrypted pod for `person` from try/'s home, as the page asks, and gives its six words. */
async function madeEncrypted(page: Page, person: string): Promise<string[]> {
  await page.goto(`${served.url}${AT.home}`);
  await settled(page);
  await page.click('a[href="#new-pod"]');
  await page.check("#encrypt-pod");
  await page.fill('#new-pod input[aria-label="A person\'s name"]', person);
  await inPlace(page, () =>
    page.click('#new-pod button:has-text("Make the pod")'),
  );
  const words = await page.locator(".words li").allTextContents();
  await page.fill('input[name="word2"]', words[1]!);
  await page.fill('input[name="word5"]', words[4]!);
  await inPlace(page, () =>
    page.click('button:has-text("Make the encrypted pod")'),
  );
  return words;
}

/** Makes the plain pod for `person` from try/'s home. */
async function madePlain(page: Page, person: string): Promise<void> {
  await page.goto(`${served.url}${AT.home}`);
  await settled(page);
  await page.click('a[href="#new-pod"]');
  await page.fill('#new-pod input[aria-label="A person\'s name"]', person);
  await inPlace(page, () =>
    page.click('#new-pod button:has-text("Make the pod")'),
  );
}

/**
 * What the pod's page says and what each page it links to inside the pod says, in the order linked and at most `most`
 * of them, each reached by a click in the page and the pod's page reached again from the sidebar.
 */
async function pagesOf(
  page: Page,
  pod: string,
  most = 6,
): Promise<{ at: string; said: string }[]> {
  // An import's id and when it started are the pod's own, so two pods that brought in the same record compare without them.
  const read = async () => {
    const { pathname, search } = new URL(page.url());
    return {
      at: (pathname + search).replace(/(import|record)=[^&]+/g, "$1=…"),
      said: (await page.locator("main").innerText())
        .replace(/\s+/g, " ")
        .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, "…"),
    };
  };
  const home = `/${AT.pod(pod)}`;
  const pages = [await read()];
  const linked = await page
    .locator("main a:visible")
    .evaluateAll((anchors) =>
      anchors.map((anchor) => anchor.getAttribute("href") ?? ""),
    );
  const inside = [
    ...new Set(
      linked.filter(
        (href) => href.startsWith(home) && href.length > home.length,
      ),
    ),
  ].slice(0, most);
  for (const href of inside) {
    await inPlace(page, () => page.click(`main a[href="${href}"]:visible`));
    pages.push(await read());
    await inPlace(page, () => page.click('aside nav a[aria-current="page"]'));
  }
  return pages;
}

/** Every value of every object store of the database `name`, as text, by key. */
async function storedIn(
  page: Page,
  name: string,
): Promise<{ key: string; text: string }[]> {
  return page.evaluate(async (name) => {
    const database = await new Promise<IDBDatabase>((done, failed) => {
      const opening = indexedDB.open(name);
      opening.onerror = () => failed(opening.error);
      opening.onsuccess = () => done(opening.result);
    });
    const asked = <T>(request: IDBRequest<T>) =>
      new Promise<T>((done, failed) => {
        request.onerror = () => failed(request.error);
        request.onsuccess = () => done(request.result);
      });
    const decoder = new TextDecoder("latin1");
    const texted = (value: unknown): string =>
      typeof value === "string"
        ? value
        : value instanceof ArrayBuffer || ArrayBuffer.isView(value)
          ? decoder.decode(value)
          : JSON.stringify(value);
    const stores = [...database.objectStoreNames];
    const transaction = database.transaction(stores, "readonly");
    const reads = stores.map((store) => {
      const objects = transaction.objectStore(store);
      return Promise.all([
        asked(objects.getAllKeys()),
        asked(objects.getAll()),
      ]);
    });
    const found: { key: string; text: string }[] = [];
    for (const [keys, values] of await Promise.all(reads))
      keys.forEach((key, at) =>
        found.push({ key: String(key), text: texted(values[at]) }),
      );
    database.close();
    return found;
  }, name);
}

/** The words of `words` that the page's local or session storage holds. */
async function wordsKept(page: Page, words: readonly string[]) {
  return page.evaluate((words) => {
    const kept = [localStorage, sessionStorage]
      .flatMap((store) => Object.entries(store))
      .flat()
      .join(" ");
    return words.filter((word) => new RegExp(`\\b${word}\\b`).test(kept));
  }, words);
}

/**
 * try/ is the app built to run in a browser alone, with no server: its pods are kept in the browser. A first visit
 * copies the sample pods and opens the first, drawing from answers published with the samples while the engine (the
 * part that queries a pod) loads behind.
 */
describe("Opening try/ for the first time · try/", () => {
  test("when a first visit opens a sample pod's link", async (t) => {
    const link = await browser.newContext();
    try {
      const page = watched(await link.newPage());
      await page.goto(`${served.url}${AT.pod("martin-okafor")}`);
      await settled(page);
      await t.test("opens that sample", async () => {
        assert.equal(await page.textContent("main h1"), "Martin Okafor");
      });
      await t.test("copies all the samples", async () => {
        assert.equal((await texts(page, "nav a")).length, SAMPLE_PODS.length);
      });
    } finally {
      await link.close();
    }
  });

  test("with an address that is no page's", async (t) => {
    const link = await browser.newContext();
    try {
      const page = watched(await link.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.goto(`${served.url}${AT.pod("nobody")}`);
      await settled(page);
      await t.test(
        "draws Not found for a pod the browser does not hold",
        async () => {
          assert.equal(await page.textContent("main h1"), "Not found");
        },
      );
      const nowhere: string[] = [];
      for (const address of ["try/nothing/here", "tryx/pods/alex-rivera/"]) {
        await page.goto(`${served.url}${address}`);
        await settled(page);
        nowhere.push((await page.textContent("main h1")) ?? "");
      }
      await t.test(
        "draws Not found for an address outside the app's pages",
        async () => {
          assert.deepEqual(nowhere, ["Not found", "Not found"]);
        },
      );
      const old: string[] = [];
      for (const address of [
        "try/?pod=martin-okafor#records",
        "try/index.html?pod=martin-okafor",
      ]) {
        await page.goto(`${served.url}${address}`);
        await settled(page);
        old.push((await page.textContent("main h1")) ?? "");
      }
      await t.test(
        "opens the first pod for an old try/ link that names a pod in its query",
        async () => {
          assert.deepEqual(old, ["Alex Rivera", "Alex Rivera"]);
        },
      );
    } finally {
      await link.close();
    }
  });

  test("when no sample copies on a first visit", async (t) => {
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      const samples = sampleRequest();
      await page.route(samples, (route) => route.abort());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await t.test("leaves no pod database behind", async () => {
        assert.deepEqual(
          await page.evaluate(async () =>
            (await indexedDB.databases())
              .map(({ name }) => name ?? "")
              .filter((name) => name.startsWith("cascade-pod:")),
          ),
          [],
        );
      });
      await t.test("says there are no pods yet", async () => {
        assert.equal(await page.textContent("main h1"), "No pods yet");
        assert.deepEqual(await texts(page, "nav a"), []);
      });
      await t.test(
        "offers each sample to load in the new-pod box",
        async () => {
          assert.deepEqual(await loadable(page), SAMPLE_SLUGS);
        },
      );

      await page.unroute(samples);
      await newPod(page, "Load Alex Rivera");
      await t.test("loads a sample from the new-pod box", async () => {
        assert.equal(await page.textContent("main h1"), "Alex Rivera");
        assert.deepEqual(await texts(page, "nav a"), ["Alex Rivera"]);
      });
    } finally {
      await context.close();
    }
  });

  test("when a sample's copy fails inside `openPod()`", async (t) => {
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.route(sampleRequest(), (route) => route.abort());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      const outcome = await page.evaluate(async () => {
        const { openPod } = (await import("cascade-runtime" as string)) as {
          openPod(name: string, options: { from: string }): Promise<unknown>;
        };
        const raw = (name: string) =>
          new Promise<IDBDatabase>((resolve, reject) => {
            const opening = indexedDB.open(name, 1);
            opening.onupgradeneeded = () =>
              opening.result.createObjectStore("files");
            opening.onsuccess = () => resolve(opening.result);
            opening.onerror = () => reject(opening.error);
          });
        const failure = (opening: Promise<unknown>) =>
          Promise.race([
            opening.then(
              () => "opened",
              (error: unknown) => (error as Error).message,
            ),
            new Promise<string>((resolve) =>
              setTimeout(() => resolve("still waiting"), 5_000),
            ),
          ]);

        const holder = await raw("cascade-pod:held");
        const held = await failure(openPod("held", { from: "../nowhere/" }));
        holder.close();

        const fetched = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const url = String(input instanceof Request ? input.url : input);
          if (!url.includes("/raced/")) return fetched(input, init);
          if (url.endsWith("/files.json")) return Response.json(["mine.ttl"]);
          const other = await raw("cascade-pod:raced");
          await new Promise<void>((resolve, reject) => {
            const writing = other.transaction("files", "readwrite");
            writing
              .objectStore("files")
              .put(new TextEncoder().encode("theirs"), "theirs.ttl");
            writing.oncomplete = () => resolve();
            writing.onerror = () => reject(writing.error);
          });
          other.close();
          throw new TypeError("this copy failed");
        };
        const raced = await failure(openPod("raced", { from: "../raced/" }));
        globalThis.fetch = fetched;
        const kept = await raw("cascade-pod:raced");
        const paths = await new Promise<IDBValidKey[]>((resolve, reject) => {
          const keys = kept
            .transaction("files")
            .objectStore("files")
            .getAllKeys();
          keys.onsuccess = () => resolve(keys.result);
          keys.onerror = () => reject(keys.error);
        });
        kept.close();
        return { held, raced, kept: paths.map(String) };
      });
      await t.test(
        "says the pod has no files.json, naming its database, when another connection holds the database open",
        async () => {
          assert.match(outcome.held, /has no files\.json.*cascade-pod:held/);
        },
      );
      await t.test("rejects with the copy's own failure", async () => {
        assert.equal(outcome.raced, "this copy failed");
      });
      await t.test(
        "keeps the files another copy put in the database meanwhile",
        async () => {
          assert.deepEqual(outcome.kept, ["theirs.ttl"]);
        },
      );
    } finally {
      await context.close();
    }
  });
});

/**
 * Each pod is a database in the browser, `cascade-pod:<name>`, with what is kept beside it at its root, so it is
 * there on the next visit. File, Delete all data removes them; File, Reset all data brings the samples
 * back.
 */
describe("Keeping pods in the browser · indexedDB", () => {
  test("with a pod made in this browser, when all data is deleted and then reset", async (t) => {
    const MADE = "Hazel Thornbury";
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.click('a[href="#new-pod"]');
      await page.fill(
        '#new-pod input[name="person"]:not([type="hidden"])',
        MADE,
      );
      await page.click('#new-pod button:has-text("Make the pod")');
      await settled(page);
      assert.equal(await page.textContent("main h1"), MADE);
      await page.reload();
      await settled(page);
      await t.test(
        "lists the made pod beside the samples after a reload",
        async () => {
          assert.deepEqual(
            (await texts(page, "nav a")).sort(),
            [...SAMPLE_PODS, MADE].sort(),
          );
        },
      );

      const before = await texts(page, "nav a");
      /** Opens File, picks `item`, and presses the confirming box's one button; waits for the page it draws in place. */
      const fromFile = async (item: string): Promise<void> => {
        await page.click('.menu summary:has-text("File")');
        await page.click(`.menu a:has-text(${JSON.stringify(item)})`);
        await inPlace(page, () => page.click(".dialog:target button"));
      };
      await fromFile("Delete all data");
      await t.test("empties the pods column on Delete all data", async () => {
        assert.deepEqual(await texts(page, "nav a"), []);
      });
      await t.test(
        "leaves no pod database and no answers database",
        async () => {
          assert.deepEqual(
            await page.evaluate(async () =>
              (await indexedDB.databases())
                .map(({ name }) => name ?? "")
                .filter((name) => /^cascade-(pod|answers):/.test(name)),
            ),
            [],
          );
        },
      );
      await t.test("says how many pods were deleted", async () => {
        assert.equal(await page.textContent("main h1"), "No pods yet");
        assert.equal(
          await page.textContent("main .note"),
          `Deleted ${before.length} pods.`,
        );
      });
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await t.test("still lists no pods on a later visit", async () => {
        assert.equal(await page.textContent("main h1"), "No pods yet");
        assert.deepEqual(await texts(page, "nav a"), []);
      });
      await fromFile("Reset all data");
      await t.test("lists the samples again on Reset all data", async () => {
        assert.deepEqual(await texts(page, "nav a"), SAMPLE_PODS);
      });
      await t.test("says which pods are back", async () => {
        assert.equal(
          await page.textContent("main .note"),
          `Reset: ${SAMPLE_PODS.slice(0, -1).join(", ")} and ${SAMPLE_PODS.at(-1)} are back.`,
        );
      });
    } finally {
      await context.close();
    }
  });

  test("with an encrypted pod made in this browser, when the page is loaded again and asks for its six words", async (t) => {
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.click('a[href="#new-pod"]');
      await page.check('#new-pod input[type="checkbox"]');
      await page.fill(
        '#new-pod input[name="person"]:not([type="hidden"])',
        "Ada Wren",
      );
      await page.click('#new-pod button:has-text("Make the pod")');
      await settled(page);
      const words = await page.locator(".words li").allTextContents();
      await page.getByLabel("Word 2").fill(words[1]!);
      await page.getByLabel("Word 5").fill(words[4]!);
      await page.click('button:has-text("Make the encrypted pod")');
      await settled(page);
      const pod = new URL(page.url());
      await page.goto(pod.href);
      await settled(page);
      await page
        .getByLabel("Your six words")
        .fill("one two three four five six");
      await page.click('button:has-text("Open this pod")');
      await settled(page);
      await t.test("refuses six words that are not the pod's", async () => {
        assert.match(
          (await page.textContent("main")) ?? "",
          /don't open this pod/,
        );
      });
      await page.getByLabel("Your six words").fill(words.join(" "));
      await page.click('button:has-text("Open this pod")');
      await settled(page);
      await t.test("opens the pod with its six words", async () => {
        assert.equal(await page.getByLabel("Your six words").count(), 0);
        assert.equal(await page.textContent("main h1"), "Ada Wren");
      });
    } finally {
      await context.close();
    }
  });

  test("when a person names a pod Con", async (t) => {
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.click('a[href="#new-pod"]');
      await page.fill(
        '#new-pod input[name="person"]:not([type="hidden"])',
        "Con",
      );
      await page.click('#new-pod button:has-text("Make the pod")');
      await settled(page);
      await t.test(
        "draws Not done, saying Windows keeps that name for itself",
        async () => {
          assert.equal(await page.textContent("main h1"), "Not done");
          assert.match(
            (await page.textContent("main")) ?? "",
            /Windows keeps for itself/,
          );
        },
      );
    } finally {
      await context.close();
    }
  });
});

/** The menus lead back to the hub, the site that lists the Cascade projects, and to this repository's code. */
describe("Menus and the About box · File, Help, #about", () => {
  test("with try/ open", async (t) => {
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await t.test("links The code to this repository", async () => {
        assert.equal(
          await page.getAttribute('#about a:has-text("The code")', "href"),
          "https://github.com/the-cascade-protocol/cascade-starter-kit",
        );
      });
      const hubLinks = (on: Page): Promise<(string | null)[]> =>
        on.$$eval(
          '.menu a:has-text("Cascade Protocol reference"), #about a:has-text("Cascade Protocol reference")',
          (found) => found.map((each) => each.getAttribute("href")),
        );
      const loaded = watched(await context.newPage());
      await loaded.goto(`${served.url}${AT.pod(ALEX)}#about`);
      await settled(loaded);
      await t.test(
        "leads back to the hub from the Help menu and from the About box",
        async () => {
          assert.deepEqual(
            await hubLinks(page),
            [HUB, HUB],
            "the Help menu and the About box lead back to the hub",
          );
          assert.deepEqual(
            await hubLinks(loaded),
            [HUB, HUB],
            "a pod's own page leads back to the hub too",
          );
        },
      );
      const openMenus = (): Promise<string[]> =>
        texts(page, "details.menu[open] > summary");
      await page.click('.menu summary:has-text("File")');
      await page.click('.menu summary:has-text("Help")');
      await t.test("closes File when Help is opened", async () => {
        assert.deepEqual(
          await openMenus(),
          ["Help"],
          "opening Help left File open",
        );
      });
      await page.keyboard.press("Escape");
      await t.test("closes an open menu on Escape", async () => {
        assert.deepEqual(await openMenus(), [], "Escape left a menu open");
      });
      await t.test(
        "shows the About box on a page loaded at its address",
        async () => {
          assert.equal(
            await loaded.isVisible("#about"),
            true,
            "a page loaded at a box's address shows the box",
          );
        },
      );
    } finally {
      await context.close();
    }
  });
});

/**
 * In a browser a person picks a folder or a file; `pod.look()` and `session.import()` take the picked files where Node
 * takes a path. An export is converted by its adapter's module, which the first import reads from the package.
 */
describe("Importing files a person picks · pod.look(), session.import()", () => {
  test("when a person picks an Apple Health export's folder, then a C-CDA file", async (t) => {
    const config = await servedConfig();
    const packed = JSON.parse(
      await readFile(join(SERVED, "packed.json"), "utf8"),
    ) as {
      readonly components: readonly {
        readonly repository: string;
        readonly commit: string;
      }[];
    };
    const vocabulary = packed.components.find(
      ({ repository }) => repository === config.vocabulary.repository,
    );
    assert.ok(vocabulary);
    const { repository } = config.vocabulary;
    const kits = join(
      SERVED,
      repository.slice(repository.lastIndexOf("/") + 1),
      vocabulary.commit,
      "conformance",
    );
    const picked = [
      join(
        kits,
        "alex-rivera/scripted-input/alex/downloads/x-e2/apple_health_export",
      ),
      join(
        kits,
        "priya-natarajan/scripted-input/priya/downloads/kestrel-harbor-health-summary.xml",
      ),
    ];

    const node = await pageTablesPod();
    const expected: { look: unknown; after: After }[] = [];
    try {
      for (const path of picked)
        expected.push({
          look: await node.look(path),
          after: await shownAfter(
            node,
            await importClaimingEveryProfile(node, path),
            QUESTIONS,
          ),
        });
    } finally {
      await node.close();
    }

    const page = watched(await browser.newPage());
    try {
      /** Each adapter's module the page asked for, by where it is served, in the order asked. */
      const modulesRead: string[] = [];
      page.on("request", (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.endsWith(`/${MODULE}`))
          modulesRead.push(pathname.slice(pathname.indexOf("/components/")));
      });
      const tablesWorker = page.waitForEvent("worker", {
        predicate: (worker) => worker.url().endsWith("/tables-worker.js"),
        timeout: 120_000,
      });
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await tablesWorker;
      await page.evaluate(() => {
        for (const [id, folder] of [
          ["pick-folder", true],
          ["pick-file", false],
        ] as const) {
          const input = document.createElement("input");
          input.type = "file";
          input.id = id;
          input.webkitdirectory = folder;
          document.body.append(input);
        }
      });
      const [folder = "", file = ""] = picked;
      await page.setInputFiles("#pick-folder", folder);
      await page.setInputFiles("#pick-file", file);
      await page.evaluate(async (app) => {
        const { openPod } = (await import(
          "cascade-runtime" as string
        )) as typeof import("cascade-runtime");
        (globalThis as unknown as { pod: Pod }).pod = await openPod(undefined, {
          app,
        });
      }, APP);

      /** Where the page reads the module of each adapter the app follows: its folder among the components, by its commit. */
      const adapters = config.adapters
        .map(({ repository }) => {
          const commit = packed.components.find(
            (component) => component.repository === repository,
          )?.commit;
          assert.ok(commit, `the package carries no ${repository}`);
          return `/components/${repository.slice(repository.lastIndexOf("/") + 1)}/${commit}/${MODULE}`;
        })
        .sort();
      /** What each pick's look and import gave, and the modules read once the first look was done and by the end of each import. */
      const looks: unknown[] = [];
      const imports: After[] = [];
      let readAfterLook: string[] | undefined;
      const readAfter: string[][] = [];
      for (const [at, id] of ["pick-folder", "pick-file"].entries()) {
        looks.push(
          await page.evaluate(async (id) => {
            const input = document.getElementById(id) as HTMLInputElement;
            const files = new Map(
              [...(input.files ?? [])].map((file) => [
                file.webkitRelativePath || file.name,
                file,
              ]),
            );
            (globalThis as unknown as { picked: Map<string, File> }).picked =
              files;
            return (globalThis as unknown as { pod: Pod }).pod.look(files);
          }, id),
        );
        if (at === 0) readAfterLook = [...modulesRead];
        imports.push(
          await page.evaluate(
            async ({ questions, source, claimingSource }) => {
              const scope = globalThis as unknown as {
                pod: Pod;
                picked: Map<string, File>;
              };
              const run = new Function(`return ${source}`)() as (
                pod: Pod,
                imported: ImportAnswer,
                questions: typeof QUESTIONS,
              ) => Promise<After>;
              const claiming = new Function(`return ${claimingSource}`)() as (
                pod: Pod,
                files: Map<string, File>,
              ) => Promise<ImportAnswer>;
              return run(
                scope.pod,
                await claiming(scope.pod, scope.picked),
                questions,
              );
            },
            {
              questions: QUESTIONS,
              source: shownAfter.toString(),
              claimingSource: importClaimingEveryProfile.toString(),
            },
          ),
        );
        readAfter.push([...modulesRead].sort());
      }

      await t.test(
        "returns from `pod.look()` what Node returns for the same path",
        async () => {
          assert.deepEqual(
            looks,
            expected.map(({ look }) => look),
          );
        },
      );
      await t.test("reads no adapter's module for a look", async () => {
        assert.deepEqual(readAfterLook, []);
      });
      await t.test(
        "answers the same questions after `session.import()` with the rows Node's import gives",
        async () => {
          assert.deepEqual(
            imports,
            expected.map(({ after }) => after),
          );
        },
      );
      const [first, both] = readAfter;
      await t.test(
        "reads the module of each adapter the app follows for the first import",
        async () => {
          assert.deepEqual(first, adapters);
        },
      );
      await t.test(
        "reads no adapter's module again for a second import",
        async () => {
          assert.deepEqual(both, adapters);
        },
      );
    } finally {
      await page.close();
    }
  });
});

/**
 * A demo hospital is a pretend hospital the app serves itself; in try/ a service worker serves it. A person signs in
 * in a popup, picks a patient and allows; the connection's box says what the hospital holds and brings it into the pod.
 */
describe("Connecting to a demo hospital · Sign in at", () => {
  test("when a demo person's new pod signs in at both of their hospitals in try/", async (t) => {
    const { person, patients, held } = joined;
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      const said: string[] = [];
      page.on("console", (message) => said.push(message.text()));
      const secrets = new Set<string>();
      page.on("request", (request) => {
        const bearer = /^Bearer (.+)$/.exec(
          request.headers().authorization ?? "",
        );
        if (bearer?.[1]) secrets.add(bearer[1]);
      });
      /** The scope each sign-in popup asked for. */
      const scopes: string[] = [];
      const signIn = async (hospital: string, again = false): Promise<Page> => {
        const popup = await signInAt(page, view.hospitalName(hospital), again);
        popup.on("framenavigated", (frame) => {
          const code = new URL(frame.url()).searchParams.get("code");
          if (code) secrets.add(code);
        });
        scopes.push(new URL(popup.url()).searchParams.get("scope") ?? "");
        return popup;
      };
      /** Waits for the connection's box over the pod's page, open, with the pod's page behind it. */
      const boxed = async (): Promise<void> => {
        await settled(page);
        assert.ok(await page.isVisible("#connection"), "the box is not open");
        assert.equal(await page.textContent("main h1"), person.name);
      };
      const failed = async (): Promise<string> => {
        await boxed();
        const text =
          (await page.textContent("#connection .card .detail")) ?? "";
        await page.goto(page.url().split("#")[0] ?? "");
        await settled(page);
        return text;
      };

      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await newPod(page, view.familyFirst(person));
      assert.equal(await page.textContent("main h1"), person.name);
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      await t.test(
        "serves the hospitals from try/'s own service worker",
        async () => {
          assert.match(
            (await page.evaluate(
              () => navigator.serviceWorker.controller?.scriptURL,
            )) ?? "",
            AT.worker,
          );
        },
      );

      const [north = "", south = ""] = person.at.map(({ name }) => name);
      const cancelled = await signIn(north);
      const cancelledCloses = cancelled.waitForEvent("close");
      await cancelled.click('button[value="cancel"]');
      await cancelledCloses;
      await boxed();
      const cancelledSaid =
        (await page.textContent("#connection [role=alert]")) ?? "";
      const again = await signIn(north, true);
      const againCloses = again.waitForEvent("close");
      await again.click('button[value="cancel"]');
      const againSaid = await failed();
      await againCloses;
      await t.test(
        "says the sign-in was cancelled, naming the hospital, when the person cancels",
        async () => {
          assert.match(cancelledSaid, /Cascade North.*cancelled/);
          assert.match(againSaid, /cancel/);
        },
      );

      const closed = await signIn(north);
      await closed.close();
      const closedSaid = await failed();
      await t.test(
        "says the popup was closed when the person closes it",
        async () => {
          assert.match(closedSaid, /closed/);
        },
      );

      /** What the connection's box said of each hospital, and how many alerts it showed for the first. */
      const holds: string[][] = [];
      let alerts = -1;
      const doings: (string | null)[] = [];
      const bringings: string[][] = [];
      const brought: (string | null)[] = [];
      const boxLeft: boolean[] = [];
      for (const hospital of [north, south]) {
        const allowed = await signIn(hospital);
        await page.evaluate(() => {
          const frame = document.createElement("iframe");
          frame.src = `data:text/html,<script>parent.postMessage({ type: "cascade-runtime:signed-in", url: "${location.origin}/try/signed-in.html?code=forged&state=forged" }, "*")</script>`;
          document.body.append(frame);
        });
        await allowAs(page, allowed, patients.get(hospital) ?? "");
        await boxed();
        if (hospital === north)
          alerts = await page.locator("#connection [role=alert]").count();
        holds.push(
          (await texts(page, "#connection .card p")).filter((line) =>
            line.startsWith("What "),
          ),
        );
        await page.evaluate(() => {
          const seen: string[] = [];
          Object.assign(globalThis, { bringing: seen });
          new MutationObserver(() => {
            const now = document.querySelector("#connection .steps li.now");
            const text = now?.textContent ?? "";
            if (text.startsWith("Bringing it in") && seen.at(-1) !== text)
              seen.push(text);
          }).observe(document.body, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        });
        await page.click("#connection button:has-text('Bring it into')");
        doings.push(await page.textContent(".doing:not([hidden])"));
        // A bring takes 70 s and more in Chromium on CI (#131, step 6 measures it): the second one passed 120 s.
        await settled(page, 300_000);
        brought.push(await page.textContent("main .note"));
        bringings.push(
          await page.evaluate(
            () => (globalThis as unknown as { bringing: string[] }).bringing,
          ),
        );
        boxLeft.push((await page.$("#connection")) === null);
      }

      await t.test("asks for the scope `patient/*.rs`", async () => {
        assert.equal(scopes.length, 5, "the test saw every sign-in");
        for (const scope of scopes)
          assert.ok(
            scope.split(" ").includes("patient/*.rs"),
            `the sign-in asks for ${scope}`,
          );
      });
      await t.test(
        "ignores a signed-in message another frame forges",
        async () => {
          assert.equal(alerts, 0, "the box shows a failure");
        },
      );
      await t.test(
        "says what each hospital holds before it is brought in",
        async () => {
          assert.equal(holds.length, 2);
          for (const lines of holds)
            assert.ok(lines.length > 0, "the box says nothing it holds");
        },
      );
      await t.test(
        `says "Bringing the record in…" while it brings`,
        async () => {
          assert.deepEqual(doings, [
            "Bringing the record in…",
            "Bringing the record in…",
          ]);
        },
      );
      await t.test(
        "reports the bring's steps in order: loading the adapter, converting, saving, judging",
        async () => {
          // The page follows the connection by asking for its latest state, so a step the bring leaves before the
          // page asks again is never drawn: the steps it drew are held to the order, not to all four.
          const steps = [
            "loading the adapter",
            "converting",
            "saving",
            "judging",
          ];
          for (const bringing of bringings) {
            const drawn = [
              ...new Set(
                bringing.flatMap(
                  (line) => /^Bringing it in: ([a-z ]+)/.exec(line)?.[1] ?? [],
                ),
              ),
            ];
            assert.ok(drawn.length > 0, bringing.join("\n"));
            assert.deepEqual(
              drawn,
              steps.filter((step) => drawn.includes(step)),
              bringing.join("\n"),
            );
          }
        },
      );
      await t.test(
        `says "Brought in the record from" the hospital`,
        async () => {
          assert.deepEqual(
            brought,
            [north, south].map(
              (hospital) =>
                `Brought in the record from ${view.hospitalName(hospital)}.`,
            ),
          );
        },
      );
      await t.test("closes the connection's box", async () => {
        assert.deepEqual(boxLeft, [true, true], "the box is still there");
      });
      const pod = view.slug(person.name);
      /** The name and link of each entry the kind's page lists. */
      const listed = async (kind: string) => {
        await page.goto(`${served.url}${AT.kinds(pod, kind)}`);
        await settled(page);
        return page.$$eval('main table a[href*="entry="]', (links) =>
          links.map((link) => ({
            name: (link.textContent ?? "").trim(),
            href: link.getAttribute("href") ?? "",
          })),
        );
      };
      const medicines = (await listed("medication")).map(({ name }) => name);
      await t.test(
        "joins a brand and its generic into one medication",
        async () => {
          assert.equal(
            medicines.filter((name) => /loratadine/i.test(name)).length,
            1,
            `Claritin and loratadine are one medicine, among ${medicines.join("; ")}`,
          );
          assert.ok(
            !medicines.some((name) => /claritin/i.test(name)),
            "a brand row",
          );
        },
      );
      const allergies = (await listed("allergy")).map(({ name }) => name);
      await t.test(
        "joins the two amoxicillin allergies and leaves penicillin apart",
        async () => {
          assert.equal(
            allergies.filter((name) => /amoxicillin/i.test(name)).length,
            1,
            `the two amoxicillin allergies are one, among ${allergies.join("; ")}`,
          );
          assert.equal(
            allergies.length,
            (held.get("AllergyIntolerance") ?? 0) - 1,
            `exactly the two amoxicillin allergies join, among ${allergies.join("; ")}`,
          );
          assert.ok(
            allergies.some((name) => /penicillin/i.test(name)) &&
              !allergies.some(
                (name) => /penicillin/i.test(name) && /amoxicillin/i.test(name),
              ),
            `penicillin stays apart from amoxicillin, among ${allergies.join("; ")}`,
          );
        },
      );
      await t.test(
        "never shows a token or an authorization code in the page or the console",
        async () => {
          assert.ok(secrets.size >= 2, "the test saw no token or no code");
          const shown = await page.content();
          for (const secret of secrets) {
            assert.ok(
              !shown.includes(secret),
              "the page shows a token or a code",
            );
            assert.ok(
              !said.some((line) => line.includes(secret)),
              "the console shows a token or a code",
            );
          }
        },
      );

      const hypertension = (await listed("condition")).find(({ name }) =>
        /hypertension/i.test(name),
      );
      assert.ok(hypertension, "no entry of hypertension");
      await page.goto(new URL(hypertension.href, served.url).href);
      await settled(page);
      const imports = new Set(
        (
          await page.$$eval('main a[href*="import="]', (links) =>
            links.map((link) => link.getAttribute("href") ?? ""),
          )
        ).map((href) =>
          new URL(href, "http://link/").searchParams.get("import"),
        ),
      );
      await t.test(
        "names the import from each hospital on an entry both recorded",
        async () => {
          assert.equal(imports.size, 2, [...imports].join(", "));
        },
      );
    } finally {
      await context.close();
    }
  });

  test("with a browser where the demo hospitals' service worker cannot run", async (t) => {
    const { person: ines, hospital: north } =
      await demoPatient("Ines Calloway");

    const context = await browser.newContext({ serviceWorkers: "block" });
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await newPod(page, view.familyFirst(ines));
      await page.click(
        `button:has-text("Sign in at ${view.hospitalName(north.name)}")`,
      );
      const box = page.locator("#connection");
      await box.waitFor();
      await settled(page);
      const said = (await box.textContent()) ?? "";
      await t.test("says why in the connection's box", async () => {
        assert.ok(said.trim().length > 0, "the box says nothing");
      });
      await t.test("never blames the hospital", async () => {
        assert.ok(!said.includes("refused the sign-in"), said);
      });
      await t.test("offers no Sign in again", async () => {
        assert.ok(!said.includes("Sign in again"), said);
        assert.equal(await box.locator("button").count(), 0, said);
      });
    } finally {
      await context.close();
    }
  });

  test("when the patient signed in as is not the pod's person", async (t) => {
    const { person: rowan } = await demoPatient("Rowan Ellery Marsh", false);
    const { hospital: north, patient } = await demoPatient(
      "Odalys Brandt",
      false,
    );

    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await newPod(page, view.familyFirst(rowan));
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      await allowAs(
        page,
        await signInAt(page, view.hospitalName(north.name)),
        patient,
      );
      await t.test(
        "warns that the record is the patient's, not the pod's person's",
        async () => {
          assert.equal(
            (await page.textContent("#connection .note.warm"))?.trim(),
            "This record is Odalys Brandt's, not Rowan Ellery Marsh's.",
          );
        },
      );
      await t.test("offers only a button that names both", async () => {
        assert.deepEqual(
          await page.$$eval("#connection button", (found) =>
            found.map((each) => each.textContent?.trim()),
          ),
          [
            "Bring Odalys Brandt's records into Rowan Ellery Marsh's pod anyway",
          ],
        );
      });
      await page.click("#connection button.quiet:has-text('anyway')");
      await settled(page, 300_000);
      await t.test("brings the record in from that button", async () => {
        assert.ok(
          (await kindsShown(page)).size > 0,
          "the pod's page shows no record",
        );
      });
    } finally {
      await context.close();
    }
  });
});

/**
 * The app compares a lab test's results before and after a medication starts or stops, lists each lab change on the
 * pod's page, and opens its trend: the results on a chart with the medication's date.
 */
describe("Seeing what changed after a medication · find_changes, trend", () => {
  test("with Ines Calloway's record brought in from North", async (t) => {
    const {
      person: ines,
      hospital: north,
      patient,
    } = await demoPatient("Ines Calloway");

    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await newPod(page, view.familyFirst(ines));
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      await allowAs(
        page,
        await signInAt(page, view.hospitalName(north.name)),
        patient,
      );
      await bringIn(page);

      const change = page.locator("main table.changes tbody tr", {
        has: page.locator('a[href*="test=18262-6"]'),
      });
      await change.first().waitFor({ timeout: 60_000 });
      await t.test("lists one lab change of her test 18262-6", async () => {
        assert.equal(await change.count(), 1);
      });
      const said = (await change.innerText()).replace(/\s+/g, " ");
      await t.test(
        "says a result was lower after a medication was prescribed",
        async () => {
          assert.match(said, /after start .*down/);
        },
      );
      await t.test("gives the two means", async () => {
        assert.match(said, /161\.67 98\.33 mg\/dL/);
      });

      await inPlace(page, () => change.locator("a").first().click());
      await t.test("opens the trend at its address", async () => {
        assert.deepEqual(AT.trendOf(page.url()), {
          pod: "ines-calloway",
          test: "18262-6",
          medication: "617310",
        });
      });
      const chart = page.locator("svg.chart:not(.lane)");
      await t.test("marks each result on the trend's chart", async () => {
        assert.equal(await chart.locator("circle.marker").count(), 6);
      });
      await t.test("titles the chart as the page's heading", async () => {
        assert.equal(
          await chart.locator("title").first().textContent(),
          await page.textContent("main h1"),
        );
      });

      await page.goto(`${served.url}${AT.classes("ines-calloway")}`);
      await settled(page);
      await page.waitForFunction(
        () =>
          document.querySelector("main h1")?.textContent ===
          "Medicines by class",
        undefined,
        { timeout: 120_000 },
      );
      await page.waitForSelector("main .card h2", { timeout: 120_000 });
      const estrogen = (
        await page
          .locator("main .card", {
            has: page.locator("h2", { hasText: "Estrogen [EPC]" }),
          })
          .innerText()
      ).replace(/\s+/g, " ");
      await t.test(
        "puts her estradiol in the class estrogen on the class page",
        async () => {
          assert.match(
            estrogen,
            /stradiol 1 (mg tablet|MG Oral Tablet) through estradiol/i,
          );
        },
      );
    } finally {
      await context.close();
    }
  });
});

/**
 * The world's date makes the demo hospitals answer with their records as they stood at the end of that day, so a developer can pull the same patient at two points of a story. Today takes it away.
 */
describe("Setting the world's date · .world-date", () => {
  test("when the world's date is set before a sign-in", async (t) => {
    const {
      person: ines,
      hospital: north,
      patient,
    } = await demoPatient("Ines Calloway");

    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      const box = page.locator("#connection");
      /** The sign-in page in a popup, and the date its line says records stood on, if it has one. */
      const signInPage = async (
        allow: boolean,
      ): Promise<string | null | undefined> => {
        const popup = await signInAt(page, view.hospitalName(north.name));
        const line = popup.locator("p.as-of time");
        const stood =
          (await line.count()) === 0
            ? undefined
            : await line.getAttribute("datetime");
        if (allow) {
          await popup.check(`input[name="patient"][value="${patient}"]`);
          await popup.click('button[value="allow"]');
        } else await popup.close();
        return stood;
      };
      const world = page.locator(".world-date");
      const worldSays = (what: string) =>
        page.waitForFunction(
          (text) =>
            document
              .querySelector(".world-date")
              ?.textContent?.includes(text) ?? false,
          what,
        );
      const boxSays = async () => (await box.textContent()) ?? "";
      /** Closes the connection's box, and sets the world's date to a day, or with undefined takes it away. */
      const setDate = async (day: string | undefined) => {
        if ((await box.count()) > 0) await box.locator("a.close").click();
        await settled(page);
        await setWorldDate(page, day);
      };
      const everything = /Hospitals answer with everything they hold\./;
      const asOfFeb = /Hospitals answer as of 1 February 2024\./;

      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await newPod(page, view.familyFirst(ines));
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      await worldSays("Hospitals answer with everything they hold.");
      await t.test(
        "says the hospitals answer with everything they hold, with no date set",
        async () => {
          assert.match((await world.textContent()) ?? "", everything);
        },
      );
      const unset = await signInPage(true);
      await t.test(
        "shows no date on the hospital's sign-in page with none set",
        async () => {
          assert.equal(unset, undefined);
        },
      );
      await settled(page);
      await t.test(
        "says no date in the connection's box with none set",
        async () => {
          assert.ok(!(await boxSays()).includes("Pulled as of"));
        },
      );

      await setDate("2024-02-01");
      await worldSays("Hospitals answer as of 1 February 2024.");
      await t.test(
        "says the date the hospitals answer as of, once one is set",
        async () => {
          assert.match((await world.textContent()) ?? "", asOfFeb);
        },
      );

      const cdp = await context.newCDPSession(page);
      await cdp.send("ServiceWorker.enable");
      await cdp.send("ServiceWorker.stopAllWorkers");
      await page.goto(`${served.url}${AT.pod("ines-calloway")}`);
      await settled(page);
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      await worldSays("Hospitals answer as of 1 February 2024.");
      await t.test(
        "keeps the date when the service worker is stopped",
        async () => {
          assert.match((await world.textContent()) ?? "", asOfFeb);
        },
      );
      const dated = await signInPage(true);
      await t.test(
        "shows the date on the hospital's sign-in page",
        async () => {
          assert.equal(dated, "2024-02-01T23:59:59Z");
        },
      );
      await settled(page);
      await t.test(
        "says in the connection's box the date the pull was made under",
        async () => {
          assert.ok(
            (await boxSays()).includes("Pulled as of 1 February 2024."),
          );
        },
      );

      await setDate(undefined);
      await worldSays("Hospitals answer with everything they hold.");
      const cleared = await signInPage(false);
      await t.test("clears the date from Today", async () => {
        assert.match((await world.textContent()) ?? "", everything);
        assert.equal(cleared, undefined);
      });

      /** What try/ says once it has drawn a page it called "Not done", as a page it drew ready, not as something gone wrong. */
      const notDone = async () => {
        await settled(page);
        return {
          heading: await page.textContent("main h1"),
          text: (await page.textContent("main")) ?? "",
        };
      };
      await settled(page);
      await inPlace(page, () => box.locator("a.close").click());
      await world.locator("details").evaluate((details: HTMLDetailsElement) => {
        details.open = true;
      });
      await world
        .locator('input[type="date"]')
        .evaluate((input: HTMLInputElement) => {
          input.type = "text";
          input.value = "soon";
        });
      await world.getByRole("button", { name: "Set", exact: true }).click();
      const soon = await notDone();
      await t.test(
        "draws Not done, saying why, for a typed date that is no date",
        async () => {
          assert.equal(soon.heading, "Not done");
          assert.match(soon.text, /"soon" is not a date/);
        },
      );

      await page.goto(`${served.url}${AT.pod("ines-calloway")}`);
      await settled(page);
      await setDate("2024-02-01");
      await worldSays("Hospitals answer as of 1 February 2024.");
      await page.reload();
      await settled(page);
      await setDate(undefined);
      await settled(page);
      await t.test(
        "clears the date from Today as the first step after a reload at the address a Set left",
        async () => {
          assert.match((await world.textContent()) ?? "", everything);
        },
      );
    } finally {
      await context.close();
    }
  });

  test("when Tamsin Vale's record is brought in at her story's first pull, then again today", async (t) => {
    const story = (await loadStories()).find(({ pulls }) => pulls?.length);
    assert.ok(story?.pulls, "no story names its pulls");
    const [finding] = story.findings;
    assert.ok(finding?.kind === "after stop", "the story's finding is no stop");
    const [first] = story.pulls;
    assert.ok(
      first && Date.parse(first.asOf) < Date.parse(finding.date),
      "the story's first pull is not before the stop",
    );
    const north = await loadHospital(story.hospital);

    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      /** The pod's page, drawn. */
      const home = async () => {
        await page.goto(`${served.url}${AT.pod(pod)}`);
        await settled(page);
      };
      /** Sets the date the demo hospitals answer as of to the day of `asOf`, or with none to today, by the pod's page's own form. */
      const world = async (asOf: string | undefined) => {
        await home();
        await setWorldDate(page, asOf?.slice(0, 10));
        await settled(page);
      };
      /** Signs the pod in at North as the story's patient, from Find a hospital, and brings the record in. */
      const signInAndBringIn = async () => {
        await page.click('a:has-text("Find a hospital")');
        await settled(page);
        const [popup] = await Promise.all([
          page.waitForEvent("popup"),
          page.click(
            `.card:has(h2:text-is(${JSON.stringify(view.hospitalName(north.hospital.name))})) button`,
          ),
        ]);
        await popup.waitForSelector('button[value="allow"]');
        await allowAs(page, popup, story.patient);
        await page.click("#connection button:has-text('Bring')");
        await settled(page, 300_000);
      };
      /** The rows of the pod's medications that name metformin, as its kind's page lists them. */
      const metformin = async () => {
        await page.goto(`${served.url}${AT.kinds(pod, "medication")}`);
        await settled(page);
        return (await texts(page, "main tbody tr")).filter((row) =>
          /metformin/i.test(row),
        );
      };
      /** The lab changes the pod's page lists. */
      const changes = async () => {
        await home();
        return page.$$eval("table.changes tbody tr", (rows) =>
          rows.map((row) =>
            [...(row as HTMLTableRowElement).cells]
              .map((cell) => cell.textContent ?? "")
              .join(" | "),
          ),
        );
      };

      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.click('a[href="#new-pod"]');
      await page.fill(
        '#new-pod input[name="person"]:not([type="hidden"])',
        "Tamsin at North",
      );
      await page.click('#new-pod button:has-text("Make the pod")');
      await settled(page);
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      assert.equal(
        await page.locator("h1").first().innerText(),
        "Tamsin at North",
      );
      const pod = AT.podOf(page.url()) ?? "";

      await world(first.asOf);
      await signInAndBringIn();
      const [taken, ...more] = await metformin();
      await t.test(
        "lists metformin as active at the first pull's date",
        async () => {
          assert.deepEqual(more, []);
          assert.match(taken ?? "", /active/, "metformin is not taken");
        },
      );
      const before = await changes();
      await t.test("lists no lab change at the first pull's date", async () => {
        assert.deepEqual(before, []);
      });

      await world(undefined);
      await signInAndBringIn();
      const [stopped, ...others] = await metformin();
      await t.test(
        "lists metformin as stopped once brought in again today",
        async () => {
          assert.deepEqual(others, []);
          assert.match(stopped ?? "", /stopped/, "metformin is still taken");
        },
      );
      const after = await changes();
      await t.test(
        "lists one lab change: a test that went up after metformin stopped",
        async () => {
          assert.equal(after.length, 1, after.join("; "));
          assert.match(after[0] ?? "", /metformin/i);
          assert.match(after[0] ?? "", /after stop/);
          assert.match(after[0] ?? "", /\| up \|/);
        },
      );
    } finally {
      await context.close();
    }
  });
});

/**
 * Once the reference tables are loaded the app names each record by what its code's table says, joins codes a table
 * ties, tags a retired code, and opens a code's panel and class pages.
 */
describe("Naming records by the reference tables · try/tables/", () => {
  test("with Tobias Fenn's record brought in from North", async (t) => {
    const { person, patients, held } = tobias;
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await newPod(page, view.familyFirst(person));
      const [north = ""] = person.at.map(({ name }) => name);
      await allowAs(
        page,
        await signInAt(page, view.hospitalName(north)),
        patients.get(north) ?? "",
      );
      await bringIn(page);
      const pod = AT.podOf(page.url()) ?? "";
      /** The rows a kind's page lists. */
      const rowsIn = async (kind: string): Promise<string[]> => {
        await page.goto(`${served.url}${AT.kinds(pod, kind)}`);
        await settled(page);
        return texts(page, "main tbody tr");
      };
      const retired = (row: string): boolean => row.includes("Retired code");

      const conditions = await rowsIn("condition");
      await t.test(
        "names his hip condition once, by ICD-10-CM, for the retired code and the one that replaced it",
        async () => {
          const hip = conditions.filter((row) =>
            row.includes("Periprosthetic"),
          );
          assert.equal(hip.length, 1, conditions.join("; "));
          assert.ok(
            !conditions.some((row) => row.includes("hip replacement")),
            "a row keeps the record's own text, not ICD-10-CM's name",
          );
          assert.ok(
            conditions.length < (held.get("Condition") ?? 0),
            "the two codes of the hip condition were not joined into one entry",
          );
        },
      );

      const vaccines = await rowsIn("immunization");
      await t.test(
        "tags the retired CVX code of his hepatitis A vaccine",
        async () => {
          const hepA = vaccines.filter((row) => row.includes("Hep A"));
          assert.equal(hepA.length, 1, vaccines.join("; "));
          assert.ok(retired(hepA[0] ?? ""), hepA.join("; "));
        },
      );
      await t.test(
        "opens an entry from its row, by the entry's reference",
        async () => {
          const link = page.locator("main tbody a", { hasText: "Hep A" });
          const entry = new URL(
            (await link.getAttribute("href")) ?? "",
            "http://link/",
          ).searchParams.get("entry");
          assert.match(entry ?? "", /^immunization@e:/);
          await link.click();
          await settled(page);
          assert.match(
            (await page.textContent("main h1")) ?? "",
            /Hep A/,
            page.url(),
          );
        },
      );
      const hdl = (await rowsIn("lab-result")).filter((row) =>
        /Cholesterol.in HDL/.test(row),
      );
      await t.test(
        "lists a retired LOINC code and its replacement as two rows",
        async () => {
          assert.equal(hdl.length, 2, hdl.join("; "));
        },
      );
      await t.test("tags only the retired one of the two", async () => {
        const [old, current] = [
          hdl.filter((row) => /Deprecated/.test(row)),
          hdl.filter((row) => !/Deprecated/.test(row)),
        ];
        assert.equal(old?.length, 1, hdl.join("; "));
        assert.ok(old?.every(retired), `the Deprecated row is tagged: ${hdl}`);
        assert.ok(
          current?.every((row) => !retired(row)),
          `the current row is untagged: ${hdl}`,
        );
      });

      // The world's date set while the engine's module is held back, as when it is still loading: the store's pod page
      // is read from the store kept after his import, which needs no engine.
      await t.test(
        "draws nothing again after the page says it is ready, when the world's date is set while the engine loads",
        async () => {
          const engine: Route[] = [];
          await page.route(ENGINE, (route) => {
            engine.push(route);
          });
          await page.goto(`${served.url}${AT.pod(pod)}`);
          await settled(page, 30_000);
          await page.evaluate(watchLate);
          const world = page.locator(".world-date");
          await world
            .locator("details")
            .evaluate((details: HTMLDetailsElement) => {
              details.open = true;
            });
          await world.locator('input[type="date"]').fill("2024-02-01");
          await world.getByRole("button", { name: "Set", exact: true }).click();
          await page.waitForFunction(() =>
            document
              .querySelector(".world-date")
              ?.textContent?.includes(
                "Hospitals answer as of 1 February 2024.",
              ),
          );
          await page.unroute(ENGINE);
          for (const route of engine)
            await route.continue().catch(() => undefined);
          await settled(page);
          await page.waitForFunction(
            () => document.querySelector('main [aria-busy="true"]') === null,
          );
          assert.deepEqual(
            await page.evaluate(() => (globalThis as unknown as Late).late),
            [],
            "the pod's page was drawn again after it said it was ready",
          );
        },
      );
    } finally {
      await context.close();
    }
  });

  test("with Priya Natarajan's sample pod, at its panel and class screens", async (t) => {
    const context = await browser.newContext();
    await context.addInitScript(recordDraws);
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.waitForSelector('body[data-tables="ready"]', {
        timeout: 60_000,
      });
      await page.goto(
        `${served.url}${AT.pod("priya-natarajan")}panel?panel=${encodeURIComponent("http://loinc.org/rdf/24326-1")}`,
      );
      await settled(page);
      await page.waitForFunction(
        () =>
          document
            .querySelector("main h1")
            ?.textContent?.startsWith("Your results in"),
        undefined,
        { timeout: 120_000 },
      );
      await t.test("opens the electrolytes panel at its address", async () => {
        const { pathname, searchParams } = new URL(page.url());
        assert.equal(pathname, "/try/pods/priya-natarajan/panel");
        assert.match(searchParams.get("panel") ?? "", /24326-1$/);
        assert.match(
          (await page.textContent("main h1")) ?? "",
          /^Your results in/,
        );
      });
      const panel = ((await page.locator("main").innerText()) ?? "").replace(
        /\s+/g,
        " ",
      );
      const at = (word: string): number => panel.lastIndexOf(word);
      await t.test("lists her tests in LOINC's order", async () => {
        assert.ok(
          at("Sodium") > -1 &&
            at("Sodium") < at("Potassium") &&
            at("Potassium") < at("Chloride"),
          `her tests are not in LOINC's order in ${panel}`,
        );
      });
      await t.test(
        "lists the panel's required tests she has no result for",
        async () => {
          for (const said of ["required", "No result", "missing: "])
            assert.ok(panel.includes(said), `${said} is not in ${panel}`);
          assert.match(panel, /missing: [^.\s]/, "no missing test is named");
        },
      );
      await t.test(
        "stops saying in the sidebar that the tables are loading",
        async () => {
          assert.ok(
            !((await page.textContent("aside section.tables")) ?? "").includes(
              "Loading",
            ),
            "the sidebar still says the tables are loading",
          );
        },
      );
      await page.goto(`${served.url}${AT.classes("priya-natarajan")}`);
      await settled(page);
      await page.waitForFunction(
        () =>
          document.querySelector("main h1")?.textContent ===
          "Medicines by class",
        undefined,
        { timeout: 120_000 },
      );
      await page.waitForSelector("main .card h2", { timeout: 120_000 });
      await t.test("opens Medicines by class at its address", async () => {
        assert.equal(await page.textContent("main h1"), "Medicines by class");
      });
      const body = ((await page.locator("main").innerText()) ?? "").replace(
        /\s+/g,
        " ",
      );
      await t.test(
        "puts her amlodipine in its ingredient's class",
        async () => {
          for (const said of [
            "Calcium Channel Blocker [EPC]",
            "amlodipine 5 MG Oral Tablet through amlodipine",
          ])
            assert.ok(body.includes(said), `${said} is not in ${body}`);
        },
      );
      await t.test(
        "says FDA classes a different form of her lisinopril",
        async () => {
          const said =
            "lisinopril 10 MG Oral Tablet: FDA classes a different form of lisinopril; RxNorm does not tie this product to it.";
          assert.ok(body.includes(said), `${said} is not in ${body}`);
        },
      );
      await t.test("gives her lisinopril no class", async () => {
        assert.ok(
          !body.includes("Angiotensin Converting Enzyme Inhibitor [EPC]"),
          "lisinopril is given the class FDA gives lisinopril anhydrous",
        );
      });
    } finally {
      await context.close();
    }
  });

  test("with Priya Natarajan's sample pod, her results named by LOINC", async (t) => {
    const context = await browser.newContext();
    try {
      const page = watched(await context.newPage());
      await page.goto(
        `${served.url}${AT.kinds("priya-natarajan", "lab-result")}`,
      );
      await settled(page);
      const tests = (
        await page.locator("main tbody td:first-child").allInnerTexts()
      ).map((text) => text.trim());
      await t.test(
        "names her potassium result by LOINC, not by the record's own name",
        async () => {
          assert.ok(
            tests.includes("Potassium [Moles/volume] in Serum or Plasma"),
            `no potassium result is named by LOINC among ${tests.join("; ")}`,
          );
          assert.ok(
            !tests.includes("Potassium"),
            "a result keeps the record's own name",
          );
        },
      );
    } finally {
      await context.close();
    }
  });

  test("with Martin Okafor's sample pod, his variants named by ClinVar", async (t) => {
    const context = await browser.newContext();
    await context.addInitScript(recordDraws);
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.kinds("martin-okafor", "variant")}`);
      await settled(page);
      const variants = await texts(page, "main tbody tr");
      await t.test("names the MLH1 variant by ClinVar", async () => {
        assert.ok(
          variants.some((row) =>
            row.includes("NM_000249.4(MLH1):c.2042C>T (p.Ala681Val)"),
          ),
          `no variant is named by ClinVar among ${variants.join("; ")}`,
        );
      });
      await page.goto(`${served.url}${AT.pod("martin-okafor")}`);
      await settled(page);
      const pageText = (await page.locator("main").innerText()).replace(
        /\s+/g,
        " ",
      );
      const mlh1 = (await texts(page, "table.agreement tbody tr")).filter(
        (row) => row.includes("p.Ala681Val"),
      );
      // Martin's M2: the 2022 report's classification differs from ClinVar's and the 2024 report's agrees, each an
      // entry of its own about the one MLH1 variant.
      await t.test(
        "lists each of his two MLH1 reports against ClinVar, named by ClinVar",
        async () => {
          assert.equal(mlh1.length, 2, `${mlh1.join("; ")} in ${pageText}`);
        },
      );
      await t.test(
        "says one MLH1 report differs from ClinVar and the other agrees",
        async () => {
          assert.deepEqual(
            mlh1
              .map((row) =>
                /differs/.test(row)
                  ? "differs"
                  : /agrees/.test(row)
                    ? "agrees"
                    : row,
              )
              .sort(),
            ["agrees", "differs"],
          );
        },
      );

      // Each screen timed in a new page of the warm context, then reloaded, as a person opens and comes back to it.
      const timed = async (
        address: string,
        what: "pod" | "kind",
        load: keyof typeof BUDGET_MS,
        reload: keyof typeof BUDGET_MS,
      ): Promise<void> => {
        const loads: number[] = [];
        const reloads: number[] = [];
        for (let sample = 0; sample < SAMPLES; sample += 1) {
          const fresh = watched(await context.newPage());
          await fresh.goto(address);
          loads.push(await drawnAt(fresh, what));
          await fresh.reload();
          reloads.push(await drawnAt(fresh, what));
          await fresh.close();
        }
        await t.test(`draws ${load} within its budget`, () =>
          withinBudget(load, loads, BUDGET_MS[load]),
        );
        await t.test(`draws ${reload} within its budget`, () =>
          withinBudget(reload, reloads, BUDGET_MS[reload]),
        );
      };
      await timed(
        `${served.url}${AT.pod("martin-okafor")}`,
        "pod",
        "Martin's pod page, a new load, until its kinds are drawn",
        "Martin's pod page, a reload, until its kinds are drawn",
      );
      await timed(
        `${served.url}${AT.kinds("martin-okafor", "variant")}`,
        "kind",
        "Martin's variants, a new load, until their rows are drawn",
        "Martin's variants, a reload, until their rows are drawn",
      );
    } finally {
      await context.close();
    }
  });
});

/**
 * try/ ships starter copies of the reference tables and checks the feeds its `cascade-runtime.json` names; a newer version is kept in a database of the app's own and adopted by the next pod opened. A pod opened after a check adopts it by `runtime/opening.feature`.
 */
describe("Keeping the reference tables current in a browser · cascade-runtime.json", () => {
  test("with the starter tables try/ ships, after a check that finds nothing new", async (t) => {
    const [feedUrl] = (await servedConfig()).tables.feeds;
    assert.ok(feedUrl);
    const shipped = turtle(
      await readFile(join(SERVED, "tables", "references.ttl")),
      "urn:test:starter/",
    ).filter(([, predicate]) => predicate.value === terms.defaultTableVersion);
    assert.ok(shipped.length > 0, "try/ ships no starter tables");
    const feed = ntriples(
      shipped.flatMap(([series, , version]): Triple[] => [
        [
          series,
          oxigraph.namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type"),
          oxigraph.namedNode(terms.ReferenceSeries),
        ],
        [series, oxigraph.namedNode(`${DCAT}hasCurrentVersion`), version],
      ]),
    );
    const context = await browser.newContext();
    try {
      await context.route(feedUrl, (route) =>
        route.fulfill({ body: feed, contentType: "text/turtle" }),
      );
      await context.route(new URL("checked.json", feedUrl).href, (route) =>
        route.fulfill({ status: 404 }),
      );
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.waitForSelector('body[data-tables="ready"]', {
        timeout: 60_000,
      });
      const checked = await page.evaluate(async () => {
        const runtime = (await import("cascade-runtime" as string)) as {
          checkTables(): Promise<
            { kept: string[]; later?: string; refused: unknown[] }[]
          >;
        };
        return runtime.checkTables();
      });
      await t.test(
        "keeps nothing from a feed that names the versions try/ ships",
        async () => {
          assert.deepEqual(
            checked.map(({ kept, later, refused }) => ({
              kept,
              later,
              refused,
            })),
            [{ kept: [], later: undefined, refused: [] }],
          );
        },
      );

      await page.goto(`${served.url}${AT.pod(ALEX)}`);
      await settled(page);
      await t.test("draws a copied pod's page from its store", async () => {
        assert.equal(await page.textContent("main h1"), "Alex Rivera");
        assert.ok(
          !((await page.textContent("main")) ?? "").includes(
            "Something went wrong",
          ),
        );
      });
      const tablesKept = await page.evaluate(async () =>
        (await indexedDB.databases())
          .map(({ name }) => name ?? "")
          .filter((name) => name.endsWith(":cascade-tables")),
      );
      await t.test("keeps one set of tables for every address", async () => {
        assert.equal(tablesKept.length, 1, tablesKept.join(", "));
      });
      await page.close();
    } finally {
      await context.close();
    }
  });
});

/**
 * A page registers tools with `document.modelContext` (WebMCP) so a browser's agent can call them. The app offers its one tool list on every screen, the pod filled in where a pod is shown, and never a tool that calls an operation the list `NEVER` holds.
 */
describe("Offering the app's tools to a browser's agent · document.modelContext", () => {
  test("with the entry, classes, panel and table screens of try/", async (t) => {
    const context = await browser.newContext();
    await context.addInitScript(recordTools);
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.pod("alex-rivera")}`);
      await settled(page);
      const podFilled = {
        properties: ["test", "medication"],
        required: ["test"],
      };
      const named = {
        properties: ["pod", "test", "medication"],
        required: ["pod", "test"],
      };
      /** What each tool call did: its answer, where the app is after it, where it should be, and the tools then offered. */
      const calls: {
        name: string;
        answered: string;
        ok: boolean;
        at: string;
        path: string;
        offered: string[];
      }[] = [];
      /** The input each tool takes, and what it should take, where a pod is shown or not. */
      const inputs: { name: string; got: unknown; want: unknown }[] = [];
      const opens = async (
        name: string,
        input: object,
        path: string,
        takesPod?: boolean,
      ) => {
        let answer: object = {};
        await inPlace(page, async () => {
          answer = await called(page, name, input, takesPod);
        });
        const { pathname, search } = new URL(page.url());
        calls.push({
          name,
          answered: JSON.stringify(answer),
          ok: "result" in answer,
          at: pathname + search,
          path,
          offered: await offered(page),
        });
      };

      await opens("open_classes", {}, "/try/pods/alex-rivera/classes", false);
      inputs.push({
        name: "open_trend on the classes screen",
        got: await inputOf(page, "open_trend", false),
        want: podFilled,
      });

      await opens(
        "open_pod",
        { pod: "priya-natarajan" },
        "/try/pods/priya-natarajan/",
      );
      await opens(
        "open_panel",
        { panel: ELECTROLYTES },
        PRIYAS_ELECTROLYTES,
        false,
      );
      const panelHeading = (await page.textContent("main h1")) ?? "";

      await opens("open_table", {}, "/try/tables/");
      inputs.push(
        {
          name: "open_trend on the tables screen",
          got: await inputOf(page, "open_trend", true),
          want: named,
        },
        {
          name: "open_pod on the tables screen",
          got: await inputOf(page, "open_pod", true),
          want: { properties: ["pod"], required: ["pod"] },
        },
      );

      await opens(
        "open_pod",
        { pod: "priya-natarajan" },
        "/try/pods/priya-natarajan/",
      );
      const labs = await called(
        page,
        "list_entries",
        { kind: "lab-result", limit: 1 },
        false,
      );
      assert.ok("result" in labs, JSON.stringify(labs));
      const [lab] = (labs.result as { items: { id: string }[] }).items;
      await inPlace(page, async () => {
        await called(page, "open_entry", { entry: lab!.id }, false);
      });
      const entryOpened = new URL(page.url()).searchParams.get("entry");
      const entryOffered = await offered(page);
      inputs.push({
        name: "open_entry on the entry screen",
        got: await inputOf(page, "open_entry", false),
        want: { properties: ["entry"], required: ["entry"] },
      });
      await t.test("offers the tool list on each screen", async () => {
        for (const { name, offered: names } of calls)
          assert.deepEqual(names, TOOLS.names, name);
        assert.deepEqual(entryOffered, TOOLS.names);
      });
      await t.test("fills the pod in only where a pod is shown", async () => {
        for (const { name, got, want } of inputs)
          assert.deepEqual(got, want, name);
      });
      await t.test(
        "moves the app, without loading a page, from `open_classes`, `open_entry`, `open_panel`, `open_table` and `open_pod`",
        async () => {
          assert.equal(calls.length, 5);
          for (const { name, answered, ok, at, path } of calls) {
            assert.ok(ok, answered);
            assert.equal(at, path, name);
          }
          assert.match(panelHeading, /^Your results in/);
          assert.equal(entryOpened, lab!.id);
        },
      );
    } finally {
      await context.close();
    }
  });

  test("when two open tools are called back to back", async (t) => {
    const context = await browser.newContext();
    await context.addInitScript(recordTools);
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.pod("priya-natarajan")}`);
      await settled(page);
      await inputOf(page, "open_panel", false);
      const [first, second] = await page.evaluate(async (panel) => {
        const run = (name: string, input: object) => {
          const { tool } = (
            globalThis as unknown as {
              registered: {
                name: string;
                signal: AbortSignal;
                tool: { execute(input: object): Promise<unknown> };
              }[];
            }
          ).registered
            .filter(({ signal }) => !signal.aborted)
            .find((each) => each.name === name)!;
          return tool.execute(input);
        };
        const first = await run("open_classes", {});
        const at = location.pathname;
        const second = await run("open_panel", { panel });
        return [{ first, at }, second] as const;
      }, ELECTROLYTES);
      const { pathname, search } = new URL(page.url());
      await t.test("resolves each once its screen is drawn", async () => {
        assert.match(first.at, /\/classes$/);
        assert.equal(pathname + search, PRIYAS_ELECTROLYTES);
      });
      await t.test("never refuses the second as busy", async () => {
        assert.ok(!("refused" in (second as object)), JSON.stringify(second));
        assert.ok(
          !("refused" in (first.first as object)),
          JSON.stringify(first),
        );
      });
    } finally {
      await context.close();
    }
  });
});

describe("Confirming a write a model asks for · make_pod", () => {
  test("when a browser's agent asks to make a pod in try/", async (t) => {
    const context = await browser.newContext();
    await context.addInitScript(recordTools);
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.pod("alex-rivera")}`);
      await settled(page);
      const asking = page.getByRole("alertdialog");
      const pods = async (): Promise<string[]> => {
        const listed = await called(page, "list_pods");
        assert.ok("result" in listed, JSON.stringify(listed));
        return listed.result as string[];
      };

      const refused = called(page, "make_pod", { person: "Wren Tolliver" });
      await asking.waitFor();
      await t.test(
        "names the write and the person in the confirm box",
        async () => {
          assert.match(
            (await asking.textContent()) ?? "",
            /Make a pod.*Wren Tolliver/,
          );
        },
      );
      await t.test("makes no pod while the confirm box waits", async () => {
        assert.equal((await pods()).includes("wren-tolliver"), false);
      });
      await asking.getByRole("button", { name: "Cancel" }).click();
      const said = await refused;
      await t.test(
        'tells the browser\'s agent "The person said no" on Cancel',
        async () => {
          assert.deepEqual(said, {
            result: { refused: "The person said no" },
          });
        },
      );
      await t.test("makes no pod on Cancel", async () => {
        assert.equal((await pods()).includes("wren-tolliver"), false);
      });

      const allowed = called(page, "make_pod", { person: "Wren Tolliver" });
      await asking.waitFor();
      await asking.getByRole("button", { name: "Allow" }).click();
      const made = await allowed;
      assert.ok("result" in made, JSON.stringify(made));
      await settled(page);
      await t.test("makes the pod on Allow", async () => {
        assert.equal((made.result as { pod: string }).pod, "wren-tolliver");
        assert.equal((await pods()).includes("wren-tolliver"), true);
      });

      const encrypted = await called(page, "make_pod", {
        person: "Cora Diaz",
        encrypt: true,
      });
      assert.ok("result" in encrypted, JSON.stringify(encrypted));
      await t.test("refuses an encrypted pod without asking", async () => {
        assert.ok(
          typeof (encrypted.result as { refused?: unknown }).refused ===
            "string",
          JSON.stringify(encrypted),
        );
        assert.equal(await asking.count(), 0);
        assert.equal((await pods()).includes("cora-diaz"), false);
      });
    } finally {
      await context.close();
    }
  });
});

/**
 * An encrypted pod is sealed with six words the app shows once; only the words open it, and nothing readable is kept on disk or in the browser. The person proves they kept the words by typing words 2 and 5.
 */
describe("Encrypting a pod with six words · Encrypt this pod with six words", () => {
  test("with an encrypted pod made in try/", async (t) => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      const offered: { id: string; password: string }[] = [];
      Object.assign(globalThis, {
        offered,
        PasswordCredential: class {
          init: { id: string; password: string };
          constructor(init: { id: string; password: string }) {
            this.init = init;
          }
        },
      });
      navigator.credentials.store = async (credential) => {
        offered.push(
          (credential as unknown as { init: (typeof offered)[0] }).init,
        );
        return undefined;
      };
    });
    try {
      const page = watched(await context.newPage());
      await page.goto(`${served.url}${AT.home}`);
      await settled(page);
      await page.click('a[href="#new-pod"]');
      await page.check("#encrypt-pod");
      await page.fill(
        '#new-pod input[aria-label="A person\'s name"]',
        "Grace Hopper",
      );
      await inPlace(page, () =>
        page.click('#new-pod button:has-text("Make the pod")'),
      );
      const words = await page.locator(".words li").allTextContents();
      await t.test("shows six words", async () => {
        assert.equal(words.length, 6);
      });
      await t.test(
        "says what encryption hides and what it does not",
        async () => {
          saysWhatEncryptionHides(await page.locator("main").innerText());
        },
      );

      const confirm = page.locator("form", {
        has: page.locator('input[name="word2"]'),
      });
      const signUp = await confirm.evaluate((form) => {
        const named = (field: string) =>
          form.querySelector<HTMLInputElement>(`input[name="${field}"]`)!;
        return ["username", "password"].map((field) => {
          const input = named(field);
          return {
            type: input.type,
            autocomplete: input.autocomplete,
            value: input.value,
            hidden:
              input.readOnly ||
              input.closest("[aria-hidden]") !== null ||
              input.offsetParent === null,
          };
        });
      });
      await t.test(
        "offers the pod's name and the six words to a password manager as a new sign-up",
        async () => {
          assert.deepEqual(signUp, [
            {
              type: "text",
              autocomplete: "username",
              value: "grace-hopper",
              hidden: false,
            },
            {
              type: "password",
              autocomplete: "new-password",
              value: words.join(" "),
              hidden: false,
            },
          ]);
        },
      );
      const addressBefore = page.url();
      const keptBefore = await wordsKept(page, words);

      await t.test(
        "makes Copy words a plain button, so it submits nothing",
        async () => {
          assert.equal(
            await page.getAttribute("button[data-copy-words]", "type"),
            "button",
          );
        },
      );

      await page.fill('input[name="password"]', "a suggested password");
      await page.fill('input[name="word2"]', words[1]!);
      await page.fill('input[name="word5"]', words[4]!);
      await inPlace(page, () =>
        page.click('button:has-text("Make the encrypted pod")'),
      );
      await t.test(
        "refuses a changed password field, resets it to the words and makes nothing",
        async () => {
          assert.match(
            (await page.textContent("main")) ?? "",
            /must hold the six words above/,
          );
          assert.equal(
            await page.inputValue('input[name="password"]'),
            words.join(" "),
            "the field is reset to the words",
          );
          assert.equal(
            (await page.evaluate(async () => await indexedDB.databases())).some(
              ({ name }) => name === "cascade-pod:grace-hopper",
            ),
            false,
            "a changed password field makes nothing",
          );
        },
      );
      await page.fill('input[name="username"]', "someone-else");
      await page.fill('input[name="word2"]', words[1]!);
      await page.fill('input[name="word5"]', words[4]!);
      await inPlace(page, () =>
        page.click('button:has-text("Make the encrypted pod")'),
      );
      await t.test(
        "refuses a changed pod field and makes nothing",
        async () => {
          assert.match(
            (await page.textContent("main")) ?? "",
            /Pod field must keep the pod's name/,
          );
          assert.equal(
            (await page.evaluate(async () => await indexedDB.databases())).some(
              ({ name }) => name === "cascade-pod:grace-hopper",
            ),
            false,
            "a changed pod field makes nothing",
          );
        },
      );

      await page.fill('input[name="word2"]', words[1]!);
      await page.fill('input[name="word5"]', "wrong");
      await inPlace(page, () =>
        page.click('button:has-text("Make the encrypted pod")'),
      );
      await t.test(
        "refuses wrong words 2 and 5 and makes nothing",
        async () => {
          assert.match(
            (await page.textContent("main")) ?? "",
            /Those aren't words 2 and 5/,
          );
          assert.equal(
            (await page.evaluate(async () => await indexedDB.databases())).some(
              ({ name }) => name === "cascade-pod:grace-hopper",
            ),
            false,
            "a wrong check makes nothing",
          );
        },
      );

      await page.fill('input[name="word2"]', words[1]!);
      await page.fill('input[name="word5"]', words[4]!);
      await inPlace(page, () =>
        page.click('button:has-text("Make the encrypted pod")'),
      );
      await t.test("makes the pod once words 2 and 5 are typed", async () => {
        assert.equal(AT.podOf(page.url()), "grace-hopper");
      });
      await t.test("never puts a word in the address", async () => {
        for (const address of [addressBefore, page.url()])
          for (const word of words)
            assert.equal(
              new RegExp(String.raw`\b${word}\b`, "i").test(address),
              false,
              `the word ${word} is in the address ${address}`,
            );
      });
      const keptAfter = await wordsKept(page, words);
      await t.test(
        "never puts the words in localStorage or sessionStorage",
        async () => {
          assert.deepEqual(
            keptBefore,
            [],
            "the words are never in local or session storage",
          );
          assert.deepEqual(keptAfter, []);
        },
      );
      await t.test(
        "offers the words to the browser's password manager once",
        async () => {
          assert.deepEqual(
            await page.evaluate(
              () =>
                (globalThis as unknown as { offered: unknown[] })
                  .offered as object[],
            ),
            [
              {
                id: "grace-hopper",
                name: "grace-hopper",
                password: words.join(" "),
              },
            ],
            "the browser's password manager is offered the words, once",
          );
        },
      );

      const databases: {
        database: string;
        stored: { key: string; text: string }[];
      }[] = [];
      for (const database of ["cascade-pod:grace-hopper"]) {
        const stored = await storedIn(page, database);
        assert.ok(stored.length > 0, `${database} holds values`);
        databases.push({ database, stored });
      }
      await t.test(
        "keeps nothing readable, and no kind or place in a key, in the pod's database",
        async () => {
          for (const { database, stored } of databases) {
            assert.deepEqual(
              pathsThatShow(stored.map(({ key }) => key)),
              [],
              `${database} keys a value by what it holds`,
            );
            for (const { key, text } of stored) {
              if (key === "settings/encryption.json") continue;
              assert.ok(text.length > 0, key);
              for (const readable of ["@prefix", "Grace", '"title"', '"rows"'])
                assert.equal(
                  text.includes(readable),
                  false,
                  `${key}: ${readable}`,
                );
              assert.throws(() => JSON.parse(text), `${key} parses as JSON`);
            }
          }
        },
      );

      await page.goto(`${served.url}${AT.pod("grace-hopper")}`);
      await settled(page);
      await page.fill('input[name="password"]', "one two three four five six");
      await inPlace(page, () => page.click('button:has-text("Open this pod")'));
      await t.test("refuses other words after a reload", async () => {
        assert.match(
          (await page.textContent("main")) ?? "",
          /don't open this pod/,
        );
      });
      await page.fill('input[name="password"]', words.join(" "));
      await inPlace(page, () => page.click('button:has-text("Open this pod")'));
      await t.test(
        "opens the pod with its six words after a reload",
        async () => {
          assert.match((await page.textContent("main")) ?? "", /Grace Hopper/);
        },
      );

      const password = page.locator('input[name="password"]');
      await inPlace(page, () => page.click("button.lock"));
      await t.test(
        "asks for the six words again once Lock is pressed, with no reload",
        async () => {
          assert.match(
            (await page.textContent("main")) ?? "",
            /Open Grace Hopper's pod/,
          );
          assert.equal(await password.count(), 1);
        },
      );
      await page.goto(`${served.url}${AT.pod("grace-hopper")}`);
      await settled(page);
      await t.test("asks for them still after a reload", async () => {
        assert.equal(await password.count(), 1);
      });
      await page.fill('input[name="password"]', words.join(" "));
      await inPlace(page, () => page.click('button:has-text("Open this pod")'));

      const away = async () => {
        await inPlace(page, () => page.click('header a:has-text("Cascade")'));
        await inPlace(page, () =>
          page.click('aside nav a:has-text("Grace Hopper")'),
        );
      };
      await page.clock.install();
      await page.clock.fastForward(14 * 60 * 1000);
      await away();
      await t.test(
        "keeps the pod open while requests come within 15 minutes of each other",
        async () => {
          assert.equal(await password.count(), 0);
        },
      );
      await page.clock.fastForward(15 * 60 * 1000);
      await password.waitFor();
      await t.test(
        "asks for the six words again after 15 minutes with no request, with no click to ask it",
        async () => {
          assert.equal(await password.count(), 1);
        },
      );
    } finally {
      await context.close();
    }
  });

  test("with an encrypted pod and a plain one, each holding Ines Calloway's record brought in", async (t) => {
    const { hospital: north, patient } = await demoPatient("Ines Calloway");
    const sealedContext = await browser.newContext();
    const plainContext = await browser.newContext();
    try {
      const sealed = watched(await sealedContext.newPage());
      const plain = watched(await plainContext.newPage());
      const words = await madeEncrypted(sealed, "Ines Calloway");
      await madePlain(plain, "Ines Calloway");
      await Promise.all(
        [sealed, plain].map(async (page) => {
          await page.waitForFunction(
            () => navigator.serviceWorker.controller !== null,
          );
          await allowAs(
            page,
            await signInAt(page, view.hospitalName(north.name)),
            patient,
          );
          await bringIn(page);
        }),
      );

      const sealedPages = await pagesOf(sealed, "ines-calloway");
      await t.test("shows the same pages as the plain pod", async () => {
        assert.ok(sealedPages.length > 1, "the pod's page links to no page");
        assert.deepEqual(sealedPages, await pagesOf(plain, "ines-calloway"));
      });

      const databases = new Map<string, { key: string; text: string }[]>();
      for (const database of ["cascade-pod:ines-calloway"])
        databases.set(database, await storedIn(sealed, database));
      await t.test(
        "keeps no kind, title or place in any key, and no record in any value",
        () => {
          for (const [database, stored] of databases) {
            const keys = stored.map(({ key }) => key);
            assert.ok(keys.length > 5, `${keys.length} keys hold the record`);
            assert.deepEqual(
              pathsThatShow(keys),
              [],
              `${database} keys a value by what it holds`,
            );
            for (const { key, text } of stored) {
              if (KEPT_PLAIN.includes(key)) continue;
              for (const readable of ["@prefix", "Calloway", "Ines"])
                assert.equal(text.includes(readable), false, `${key}`);
            }
          }
        },
      );

      const [gone] = (databases.get("cascade-pod:ines-calloway") ?? [])
        .map(({ key }) => key)
        .filter((key) => !KEPT_PLAIN.includes(key));
      await forgetKey(sealed, "cascade-pod:ines-calloway", gone!);
      await sealed.goto(`${served.url}${AT.pod("ines-calloway")}`);
      await settled(sealed);
      await sealed.fill('input[name="password"]', words.join(" "));
      await inPlace(sealed, () =>
        sealed.click('button:has-text("Open this pod")'),
      );
      const said = ((await sealed.textContent("main")) ?? "").replace(
        /\s+/g,
        " ",
      );
      await t.test(
        "says in words that the pod was changed outside the app and to restore it from a copy, when a value of it is gone",
        () => {
          assert.match(
            said,
            /changed outside the app.*Restore the pod from a copy/,
          );
        },
      );
      await t.test(
        "shows no outcome string and no stack, and asks for no words again",
        async () => {
          assert.doesNotMatch(said, /outside the runtime|Unopened|\bat .*:\d+/);
          assert.equal(
            await sealed.locator('input[name="password"]').count(),
            0,
          );
        },
      );
    } finally {
      await sealedContext.close();
      await plainContext.close();
    }
  });
});
