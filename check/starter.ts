// The starter, made by the command from create-cascade-app's tarball and used as a person would, in a new folder under
// the current one. `node starter.ts <tarball> [--runtime <cascade-runtime tarball>]` before a merge, the made app on
// the template's pinned runtime unless another is given; `node starter.ts --release <commit>` once that commit's
// release exists. Run from the repository after `npm ci` and `npm run build`. `--with chat,mcp` makes the app with
// those add-ons and checks only what an add-on can change. `--only <behaviour>` runs only the behaviours whose name
// holds that text, after making the app.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { request } from "node:http";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { argv, cwd, env, execPath, kill, platform, stdout } from "node:process";
import { pathToFileURL, URL } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { chromium } from "playwright";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { answerSignIn } from "@the-cascade-protocol/sandbox/testing";
import {
  agentPrompt,
  KITS,
  releaseAddress,
  startLine,
} from "../dist/create/src/create.js";
import {
  drawn,
  readable,
  saysWhatEncryptionHides,
  kindsShown,
  settled,
  watched,
} from "../dist/test-browser/shown.js";
import { APP, importClaimingEveryProfile } from "../dist/test/claiming.js";

/** What the tables the app holds now name each code, set once the app is installed. */
let heldNames: (
  codes: readonly string[],
) => Promise<
  Map<string, { name?: { label: string; origin: string } } | undefined>
> = async () => new Map();
const KIT = "conformance/alex-rivera";
const ROWAN = "Rowan Ellery Marsh";
const INES = "Ines Calloway";
const C_CDA = "kestrel-harbor-health-summary.xml";
const MINUTES = 60 * 1000;
/** How long a click that submits waits for what it starts, a reset of every pod the longest. */
const SUBMIT = { timeout: 5 * MINUTES };
const { fetch } = globalThis;

const { values, positionals } = parseArgs({
  args: argv.slice(2),
  options: {
    release: { type: "string" },
    runtime: { type: "string" },
    only: { type: "string" },
    with: { type: "string" },
  },
  allowPositionals: true,
});
const release = values.release;
const only = values.only;
/** The add-ons the app is made with, as `--with` names them to the command. */
const added = (values.with ?? "").split(",").filter(Boolean);
const withAdded = added.length === 0 ? [] : ["--with", added.join(",")];
const tarball =
  positionals[0] === undefined ? undefined : resolve(positionals[0]);
const runtime =
  values.runtime === undefined ? undefined : resolve(values.runtime);
if (
  (release === undefined) === (tarball === undefined) ||
  (release !== undefined && runtime !== undefined)
)
  throw new Error(
    "usage: node starter.ts <tarball> [--runtime <tarball>] [--with <add-on>,…] [--only <behaviour>] | node starter.ts --release <commit> [--with <add-on>,…] [--only <behaviour>]",
  );
const PIN = JSON.parse(
  await readFile(new URL("../app/package.json", import.meta.url), "utf8"),
).dependencies["cascade-runtime"];

const work = await mkdtemp(join(cwd(), "starter-"));
const app = join(work, "my-app");

function npmScript(name) {
  const found = [
    join(dirname(execPath), "node_modules", "npm", "bin", name),
    join(dirname(execPath), "..", "lib", "node_modules", "npm", "bin", name),
  ].find((path) => existsSync(path));
  if (found === undefined) throw new Error(`no ${name} beside ${execPath}`);
  return found;
}
const NPM = npmScript("npm-cli.js");
const NPX = npmScript("npx-cli.js");

/** How a command ended, and all it wrote. */
interface Ran {
  code: number | null;
  out: string;
  err: string;
}

/** A command run to its end, its standard input a pipe never written, its output logged. */
function run(
  command: string,
  args: readonly string[],
  options: object = {},
): Promise<Ran> {
  stdout.write(`\n$ ${[command, ...args].join(" ")}\n`);
  return new Promise((done, failed) => {
    const child = spawn(command, args, {
      cwd: app,
      timeout: 10 * MINUTES,
      ...options,
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("error", failed);
    child.on("close", (code) => {
      stdout.write(
        `${out}${err === "" ? "" : `[stderr]\n${err}`}[exit ${code}]\n`,
      );
      done({ code, out, err });
    });
  });
}

const npm = (...args: string[]) => run(execPath, [NPM, ...args]);

/** What the made app's runtime's store gives of the pod, from its folder: `call` over the pod's store, given `input`. */
async function stored(call, pod, input = {}) {
  const script = `
import { openPod } from "cascade-runtime";
const pod = await openPod(${JSON.stringify(join(app, "pods", pod))});
try {
  console.log(JSON.stringify(await pod.store.${call}(${JSON.stringify(input)})));
} finally {
  await pod.close();
}
`;
  const file = join(app, "stored.mjs");
  await writeFile(file, script);
  const { code, out } = await run(execPath, [file]);
  assert.equal(code, 0, `reading ${call} of ${pod} failed`);
  return JSON.parse(out.trim().split(/\r?\n/).at(-1));
}

/** Every page of a paged store call's items. */
async function storedAll(call, pod, input = {}) {
  const items = [];
  let cursor;
  do {
    const page = await stored(call, pod, {
      ...input,
      limit: 500,
      ...(cursor === undefined ? {} : { cursor }),
    });
    items.push(...page.items);
    cursor = page.next;
  } while (cursor !== undefined);
  return items;
}

/** The names of the pod's active allergies, as its store gives them, sorted. */
async function allergiesOf(pod) {
  return (
    await storedAll("entries", pod, { kind: "allergy", status: "active" })
  )
    .map(({ name }) => name)
    .sort();
}

/** The kinds the pod's store counts, each with its entries, those with none left out. */
async function countedKinds(pod) {
  const kinds: { kind: string; entries: number }[] = await stored(
    "counts",
    pod,
  );
  return new Map(
    kinds
      .filter(({ entries }) => entries > 0)
      .map(({ kind, entries }) => [kind, entries]),
  );
}

/** The pods' folders, without `.answers`, which keeps their answers. */
async function podsOf() {
  return (await readdir(join(app, "pods")))
    .filter((name) => !name.startsWith("."))
    .sort();
}

function multiset(rows) {
  return rows.map((row) => JSON.stringify(Object.entries(row).sort())).sort();
}

/** `npm start` with `settings` added to its environment, which is expected to stop; gives its exit code and all it wrote. */
async function stoppedAtStart(settings) {
  stdout.write("\n$ npm start (expected to stop)\n");
  const child = spawn(execPath, [NPM, "start"], {
    cwd: app,
    env: { ...env, ...settings, PORT: "0" },
  });
  let wrote = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => (wrote += chunk));
  const code = await new Promise((done) => child.on("close", done));
  return { code, wrote };
}

/** The cookies of the servers started, as a browser context takes them: the port is in each name, so one list holds every server's. */
const jar = [];

/**
 * Opens the address a server printed, `address` with `?launch=<token>`, as a page does, once: the cookie it is given,
 * as a request carries it, and kept for the tabs.
 */
async function traded(address, token) {
  const answer = await fetch(`${address}?launch=${token}`, {
    redirect: "manual",
  });
  assert.equal(
    answer.status,
    303,
    "the printed address is traded for a cookie",
  );
  const [pair] = (answer.headers.get("set-cookie") ?? "").split(";");
  const [name, ...value] = pair.split("=");
  assert.match(name, /^cascade-launch-\d+$/);
  jar.push({ name, value: value.join("="), url: address });
  return pair;
}

/**
 * `npm start`, or with `script` `npm run <script>`, on a port the system gives, with `settings` added to its
 * environment, and its address once it serves; `npm start`'s once its demo hospitals listen too.
 */
async function started(settings = {}, script = "start") {
  const args = script === "start" ? ["start"] : ["run", script];
  stdout.write(`\n$ npm ${args.join(" ")} (PORT=0)\n`);
  const child = spawn(execPath, [NPM, ...args], {
    cwd: app,
    env: { ...env, ...settings, PORT: "0" },
    detached: platform !== "win32",
  });
  let out = "";
  child.stderr.on("data", (chunk) => stdout.write(`[server] ${chunk}`));
  const {
    app: address,
    token,
    demo: listenerAddress,
  } = await new Promise<{
    app: string;
    token?: string;
    demo?: string;
  }>((done, failed) => {
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const app = /^(http:\/\/127\.0\.0\.1:\d+\/)(?:\?launch=([\w-]+))?$/m.exec(
        out,
      );
      const demo =
        /^The demo hospitals are listening at (http:\/\/127\.0\.0\.1:\d+\/)$/m.exec(
          out,
        );
      if (app !== null && (demo !== null || script !== "start"))
        done({ app: app[1], token: app[2], demo: demo?.[1] });
    });
    child.on("close", (code) =>
      failed(new Error(`npm ${args.join(" ")} exited ${code}: ${out}`)),
    );
  });
  stdout.write(`serving at ${address}\n`);
  const closed = new Promise((done) => child.on("close", done));
  const cookie = token === undefined ? undefined : await traded(address, token);
  return {
    address,
    cookie,
    listenerAddress,
    stop: async () => {
      if (platform === "win32")
        execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
      else kill(-child.pid, "SIGTERM");
      await closed;
    },
  };
}

/**
 * The pod API's `operation` at `server`, called as the app's own pages call it, from `from`, its own origin unless
 * another is given: the status it answered and the JSON it gave.
 */
async function called(server, operation, input = {}, from = undefined) {
  const origin = from ?? new URL(server.address).origin;
  const answer = await fetch(new URL(`/api/${operation}`, server.address), {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      ...(server.cookie !== undefined && { cookie: server.cookie }),
    },
    body: JSON.stringify(input),
  });
  return { status: answer.status, body: await answer.json().catch(() => ({})) };
}

/** What the pod API's `operation` at `server` gives for `input`, which it must not refuse. */
async function api(server, operation, input = {}) {
  const { status, body } = await called(server, operation, input);
  assert.equal(
    status,
    200,
    `${operation} ${JSON.stringify(input)} answered ${status}: ${JSON.stringify(body)}`,
  );
  return body;
}

/** The browser the app's pages are read in, launched for the first page. */
/** @type {import("playwright").Browser | undefined} */
let browser;

/** A new tab of the browser, what goes wrong in it kept for a failure's message. */
async function tab() {
  browser ??= await chromium.launch();
  const context = await browser.newContext();
  await context.addCookies(jar);
  const page = watched(await context.newPage());
  page.on("close", () => void context.close().catch(() => undefined));
  page.setDefaultTimeout(2 * MINUTES);
  return page;
}

/** `page` gone to `path` of the app at `server`, once it is drawn. */
async function opened(page, server, path) {
  await page.goto(new URL(path, server.address).href);
  await drawn(page);
  return page;
}

/** The page's heading, as its text. */
async function heading(page) {
  return ((await page.locator("h1").first().textContent()) ?? "").trim();
}

/** The `href` of each link of the page that `selector` finds, as written. */
function hrefsOf(page, selector = "a[href]") {
  return page.$$eval(selector, (found) =>
    found.map((link) => link.getAttribute("href")),
  );
}

/** Whether `text` names the hospital: by its whole name, or by its first words, two at least. */
function names(text, hospital) {
  const words = hospital.split(" ");
  return words.some(
    (_, at) => at > 0 && text.includes(words.slice(0, at + 1).join(" ")),
  );
}

/**
 * The pod's page, opened in `page`, reads as a record: the person's name as a heading, a row of its kinds table for each
 * kind the store counts entries of, with that count, and no IRI or address in what a person reads.
 */
async function pageShows(page, server, pod, person) {
  await opened(page, server, `/pods/${pod}/`);
  assert.equal(await heading(page), person, `the heading of ${pod}`);
  showsNoIri(await readable(page), `the page of ${pod}`);
  assert.deepEqual(
    await kindsShown(page),
    await countedKinds(pod),
    `the kinds table of ${pod}`,
  );
}

/** Fails when `text`, what `of` reads, shows an IRI. */
function showsNoIri(text, of) {
  for (const scheme of ["urn:", "ni:", "http://", "https://"])
    assert.ok(!text.includes(scheme), `${of} shows ${scheme}`);
}

/** The value of `name` in the query of each link `page` holds to one, in order. */
async function linked(page, name) {
  return (await hrefsOf(page, `a[href*="${name}="]`)).map((href) =>
    new URL(href, "http://link/").searchParams.get(name),
  );
}

/** How long the crawl gives a page to draw; one that does not fails the crawl at once, not after the rest. */
const DRAW_WITHIN = 30_000;

/**
 * The page at `address` in `page`, once drawn: the status it answered, the address it ended at, each `<a href>` of it
 * as written and each `id` an element of it has (forms are not links), what it reads, and what its error says.
 */
async function rendered(page, address) {
  try {
    const answer = await page.goto(address);
    await drawn(page, DRAW_WITHIN);
    const { hrefs, ids, said, found } = await page.evaluate(() => {
      const { document } = globalThis;
      return {
        hrefs: [...document.querySelectorAll("a[href]")].map((link) =>
          link.getAttribute("href"),
        ),
        ids: [...document.querySelectorAll("[id]")].map(({ id }) => id),
        said: document.querySelector("main pre")?.textContent ?? undefined,
        found:
          document.querySelector("h1")?.textContent?.trim() !== "Not found",
      };
    });
    return {
      status: found ? answer?.status() : "a page saying Not found",
      final: new URL(page.url()),
      hrefs,
      ids: new Set(ids),
      text: await readable(page),
      said,
    };
  } catch (error) {
    if (String(error?.message).includes("was never drawn")) throw error;
    return { status: String(error), hrefs: [], ids: new Set(), text: "" };
  }
}

/** `work` on each of `items`, at most `limit` at once, in the order of `items`. */
async function eachAtOnce(items, limit, work) {
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        results[at] = await work(items[at]);
      }
    }),
  );
  return results;
}

const MOST_PAGES = 2000;

/**
 * Every same-origin link reached from the pages at `roots`, each page drawn once in the browser by its address without
 * the fragment, four at a time. A page under a root's path has its own links followed; any other page is drawn and its
 * links not followed. A link is dead when it does not answer 200 after its redirects, or its page says Not found, or it
 * names a fragment no element of its page has as an id.
 */
async function crawled(server, roots) {
  const origin = new URL(server.address).origin;
  const under = roots.map((root) => new URL(root, origin).pathname);
  const pages = new Map();
  const links = [];
  let lastToAdd = roots[0];
  let frontier = roots.map((root) => new URL(root, origin).href);
  const idle = await Promise.all(Array.from({ length: 4 }, () => tab()));
  const all = [...idle];
  try {
    while (frontier.length > 0) {
      const fetchedNow = frontier;
      await eachAtOnce(fetchedNow, idle.length, async (address) => {
        const page = idle.pop();
        try {
          pages.set(address, await rendered(page, address));
        } finally {
          idle.push(page);
        }
      });
      frontier = [];
      for (const address of fetchedNow) {
        const page = pages.get(address);
        const answered = page.final?.pathname;
        if (
          answered === undefined ||
          !under.some((root) => answered.startsWith(root))
        )
          continue;
        for (const href of page.hrefs) {
          if (href === "#") continue;
          const to = new URL(href, page.final);
          if (to.origin !== origin) continue;
          const fragment = decodeURIComponent(to.hash.slice(1));
          to.hash = "";
          links.push({ on: address, href, target: to.href, fragment });
          if (!pages.has(to.href) && !frontier.includes(to.href)) {
            frontier.push(to.href);
            lastToAdd = address;
          }
        }
      }
      if (pages.size + frontier.length > MOST_PAGES)
        throw new Error(
          `The crawl passed ${MOST_PAGES} pages and is not ending; the last page to add a new address was ${lastToAdd}`,
        );
    }
  } finally {
    await Promise.all(all.map((page) => page.close()));
  }
  const dead = links.flatMap(({ on, href, target, fragment }) => {
    const reached = pages.get(target);
    if (reached.status !== 200)
      return [
        `${on} links ${href}, which answered ${reached.status}${reached.said === undefined ? "" : `: ${reached.said}`}`,
      ];
    return fragment === "" || reached.ids.has(fragment)
      ? []
      : [`${on} links ${href}, whose page has no element #${fragment}`];
  });
  return { pages, dead, links: links.length };
}

/** The steps `pod:load` printed, by name, in order. */
function loadedSteps(out) {
  return out
    .split(/\r?\n/)
    .map((line) => /^(\S+) \(\w+\) wrote /.exec(line)?.[1])
    .filter((step) => step !== undefined);
}

/**
 * What the app should show of patient A at Cascade North, worked out in the app with the packages it installed:
 * North's row, its patients, `look` over A's pull made with no person, and the allergens that pull brings into a new
 * pod.
 */
async function expectedPull() {
  const script = `
import { brandsBundle, demoHospital, recordsAt } from "@the-cascade-protocol/sandbox";
import { loadHospital } from "@the-cascade-protocol/sandbox/node";
import { answerSignIn } from "@the-cascade-protocol/sandbox/testing";
import { connect, DEMO_PLAN, directoryOf, openPod, pull, pullFiles } from "cascade-runtime";
const patient = "pt-1001";
const north = await loadHospital("cascade-north");
const hospital = demoHospital(north);
const fetch = (input, init) => hospital(new Request(input, init));
const [row] = directoryOf(brandsBundle([north.hospital], new Date().toISOString()), "demo");
const connection = await connect(
  row,
  { clientId: "check", redirectUri: "http://127.0.0.1:1/callback", scopes: ["launch/patient", "patient/*.read"] },
  { fetch, signIn: (authorize) => answerSignIn(fetch, authorize, patient) },
);
const pod = await openPod(undefined, { app: ${JSON.stringify(APP)} });
const files = pullFiles(await pull(connection, DEMO_PLAN), "expected");
const look = await pod.look(files);
const importClaimingEveryProfile = ${importClaimingEveryProfile};
await importClaimingEveryProfile(pod, files);
const allergens = pod.store.entries({ kind: "allergy", status: "active", limit: 500 }).items.map(({ name }) => name).sort();
await pod.close();
const south = await loadHospital("cascade-south");
const named = (data, person) =>
  Object.keys(data.patients).find((id) => {
    const { name } = recordsAt(data.patients[id]).find(({ resourceType }) => resourceType === "Patient");
    return [...name[0].given, name[0].family].join(" ") === person;
  });
const rowan = [north, south].map((data) => ({
  hospital: data.hospital.name,
  fhirBase: data.hospital.fhirBase,
  patient: named(data, ${JSON.stringify(ROWAN)}),
}));
const ines = { fhirBase: north.hospital.fhirBase, patient: named(north, ${JSON.stringify(INES)}) };
const familyFirst = (data, id) => {
  const { name } = recordsAt(data.patients[id]).find(({ resourceType }) => resourceType === "Patient");
  return [name[0].family, name[0].given.join(" ")].filter(Boolean).join(", ");
};
const choices = { rowan: familyFirst(north, rowan[0].patient), ines: familyFirst(north, ines.patient) };
console.log(JSON.stringify({ row, patient, patients: Object.keys(north.patients), look, allergens, rowan, ines, choices }));
`;
  // A file, not `--eval`: the import's Bridge runs in a worker, which inherits node's flags, and `--input-type` there
  // refuses its file.
  const file = join(app, "expected-pull.mjs");
  await writeFile(file, script);
  const { code, out } = await run(execPath, [file]);
  assert.equal(code, 0, "the expected pull failed");
  return JSON.parse(out.trim().split(/\r?\n/).at(-1));
}

/**
 * Checks the behaviour `name`; with `--only`, only when its name holds `--only`'s text. With `--with` and no `--only`,
 * only a behaviour an add-on can change, which `addOnBehaviour` checks: an add-on adds files, and reaches the base only
 * through its packages and scripts, the server's `/chat` and the page's chat window, so the run without `--with`
 * checks every other behaviour on the same code. The window sits on every page, so a behaviour that presses a page
 * control with a real click (the File menu's, Check now, a hospital's Sign in) runs with the add-ons too.
 */
async function behaviour(
  name: string,
  check: () => Promise<void>,
  addOnsChangeIt = false,
) {
  stdout.write(`\n# ${name}\n`);
  if (only !== undefined && !name.includes(only)) {
    stdout.write(`skip - not ${only}\n`);
    return;
  }
  if (only === undefined && added.length > 0 && !addOnsChangeIt) {
    stdout.write("skip - no add-on changes it\n");
    return;
  }
  await checked(name, check);
}

/** Runs the check `name`, saying when it passed. */
async function checked(name: string, check: () => Promise<void>) {
  await check();
  stdout.write(`ok - ${name}
`);
}

/** Checks the behaviour `name`, which an add-on can change, with `--with` too. */
async function addOnBehaviour(name: string, check: () => Promise<void>) {
  await behaviour(name, check, true);
}

/** Checks the behaviour `name`, which sets up what the behaviours after it need: with `--only` too. */
async function setUp(name: string, check: () => Promise<void>) {
  stdout.write(`\n# ${name}\n`);
  await checked(name, check);
}

let story;
let fresh;

await setUp("the command makes the app", async () => {
  const { code, out } =
    release === undefined
      ? await run(
          execPath,
          [
            NPX,
            "--yes",
            `--package=${tarball}`,
            "create-cascade-app",
            "my-app",
            ...withAdded,
            ...(runtime === undefined ? [] : ["--tarball", runtime]),
          ],
          { cwd: work },
        )
      : await run(
          [startLine(releaseAddress(release), "my-app"), ...withAdded].join(
            " ",
          ),
          [],
          { cwd: work, shell: true },
        );
  assert.equal(code, 0, "the command failed");
  assert.ok(out.includes(agentPrompt("my-app")), "no agent prompt");
  assert.match(
    out,
    runtime === undefined ? /with npm ci\./ : /npm install: --tarball/,
    "the install did not go by the lockfile the command ships, or did not say why it went by npm install",
  );
  assert.deepEqual(await podsOf(), [...KITS].sort());
  const loads = [
    ...out.matchAll(/Loading the pod (\S+),[^\n]*? loaded in ([\d.]+) s/g),
  ];
  assert.deepEqual(
    loads.map(([, pod]) => pod),
    KITS,
  );
  stdout.write(
    `\nthe loads took ${loads.map(([, pod, seconds]) => `${pod} ${seconds} s`).join(", ")}\n`,
  );
  fresh = {
    counts: await stored("counts", "alex-rivera"),
    imports: (await storedAll("imports", "alex-rivera")).length,
  };
  const fixtures = await import(
    pathToFileURL(
      createRequire(join(app, "package.json")).resolve(
        "cascade-runtime/fixtures",
      ),
    ).href
  );
  const held = await fixtures.heldTables(join(app, "pods", ".tables"));
  heldNames = (codes) => held.about(codes);
  const vocabulary = resolve(
    await fixtures.kitFolder("alex-rivera"),
    "..",
    "..",
  );
  const kit = (through?: string) =>
    fixtures.kitStory("alex-rivera", through === undefined ? {} : { through });
  const whole = await kit();
  const e15 = whole.steps.findIndex(({ name }) => name === "E15");
  assert.ok(e15 > 0, "Alex's story has no E15 after a first step");
  const through = whole.steps[e15 - 1].name;
  story = {
    vocabulary,
    e15: whole.steps[e15].when,
    through,
    throughSteps: (await kit(through)).steps
      .filter(({ happened }) => !["reference", "open"].includes(happened.kind))
      .map(({ name }) => name),
  };
});

await addOnBehaviour(
  "the app runs on the pinned runtime, or the one given, and installs with no git: each package is the runtime or bundled in it, the demo hospital beside the app, or from npm's registry",
  async () => {
    const manifest = JSON.parse(
      await readFile(join(app, "package.json"), "utf8"),
    );
    const { dependencies } = manifest;
    assert.equal(
      dependencies["cascade-runtime"],
      runtime === undefined ? PIN : `file:${runtime.replaceAll("\\", "/")}`,
    );
    assert.equal(
      dependencies["@the-cascade-protocol/sandbox"],
      "file:demo-hospital",
    );
    const { packages } = JSON.parse(
      await readFile(join(app, "package-lock.json"), "utf8"),
    ) as {
      packages: Record<
        string,
        {
          inBundle?: boolean;
          resolved?: string;
          link?: boolean;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        }
      >;
    };
    if (runtime === undefined)
      assert.deepEqual(
        [packages[""]?.dependencies, packages[""]?.devDependencies],
        [manifest.dependencies, manifest.devDependencies],
        "the lockfile the command shipped is not the app's package.json's",
      );
    const sandbox = packages["node_modules/@the-cascade-protocol/sandbox"];
    assert.deepEqual(
      [sandbox?.link, sandbox?.resolved],
      [true, "demo-hospital"],
      "the demo hospital is not linked from beside the app",
    );
    assert.doesNotMatch(
      packages["node_modules/cascade-runtime"]?.resolved ?? "",
      /^git|^github:|^ssh:/,
    );
    const elsewhere = Object.entries(packages)
      .filter(
        ([path, entry]) =>
          ![
            "",
            "demo-hospital",
            "node_modules/cascade-runtime",
            "node_modules/@the-cascade-protocol/sandbox",
          ].includes(path) &&
          entry.inBundle !== true &&
          !entry.resolved?.startsWith("https://registry.npmjs.org/"),
      )
      .map(([path, entry]) => `${path} came from ${entry.resolved}`);
    assert.deepEqual(elsewhere, []);
  },
);

await addOnBehaviour("help lists every command", async () => {
  const { code, out } = await npm("run", "--silent", "help");
  assert.equal(code, 0, "npm run help failed");
  const { scripts } = JSON.parse(
    await readFile(join(app, "package.json"), "utf8"),
  );
  const listed = out
    .split(/\r?\n/)
    .filter((line) => line.startsWith("  npm "))
    .map((line) => {
      const [command, what] = line.trim().split(/\s{2,}/);
      const [, word, script] = command.split(" ");
      return [word === "run" ? script : word, what];
    });
  assert.deepEqual(
    listed.map(([script]) => script),
    Object.keys(scripts),
  );
  for (const [script, what] of listed)
    assert.ok(what !== undefined, `help says nothing of ${script}`);
});

await addOnBehaviour("the app's own tests pass: npm test", async () => {
  const { code, out, err } = await npm("test");
  assert.equal(code, 0, `npm test failed:\n${out}\n${err}`);
  // vitest's `passWithNoTests` passes an app whose add-on's test was not copied, so the files run are counted.
  const files = Number(
    /Test Files\s+(\d+) passed/.exec(
      stripVTControlCharacters(`${out}\n${err}`),
    )?.[1] ?? 0,
  );
  assert.equal(
    files,
    added.length,
    `npm test ran ${files} test files; the app has ${added.length} add-ons, each with one`,
  );
});

await addOnBehaviour(
  "the app's browser test passes: npm run test:e2e",
  async () => {
    const { code, out, err } = await npm("run", "test:e2e");
    assert.equal(code, 0, `npm run test:e2e failed:\n${out}\n${err}`);
  },
);

await behaviour(
  "the app committed to git and cloned fresh installs and typechecks: its ignores swallow nothing the app is made of",
  async () => {
    // The repository sits beside the app, so the app's own folder is left as it was for the behaviours after this.
    const repository = join(work, "my-app.git");
    const git = async (...args: string[]) => {
      const { code, err } = await run(
        "git",
        [
          "-c",
          "user.name=check",
          "-c",
          "user.email=check@example.com",
          "-c",
          "core.autocrlf=false",
          `--git-dir=${repository}`,
          `--work-tree=${app}`,
          ...args,
        ],
        { cwd: work },
      );
      assert.equal(code, 0, `git ${args.join(" ")} failed:\n${err}`);
    };
    await git("init", "--quiet");
    await git("add", "-A");
    await git("commit", "--quiet", "-m", "x");
    const cloned = join(work, "cloned-app");
    const { code, err } = await run(
      "git",
      ["clone", "--quiet", repository, cloned],
      {
        cwd: work,
      },
    );
    assert.equal(code, 0, `git clone failed:\n${err}`);
    const install = existsSync(join(cloned, "package-lock.json"))
      ? "ci"
      : "install";
    for (const args of [[install], ["run", "typecheck"]]) {
      const ran = await run(execPath, [NPM, ...args], { cwd: cloned });
      assert.equal(
        ran.code,
        0,
        `npm ${args.join(" ")} failed in the clone:\n${ran.out}\n${ran.err}`,
      );
    }
  },
);

const server = await (async () => {
  let server: Awaited<ReturnType<typeof started>>;
  await setUp("a loaded pod is shown", async () => {
    server = await started();
    const page = await tab();
    await page.goto(new URL("/", server.address).href);
    await page.waitForURL((url) => url.pathname === "/pods/alex-rivera/");
    await pageShows(page, server, "alex-rivera", "Alex Rivera");
    const review: { names: { iri: string; is: string }[] }[] = await stored(
      "review",
      "alex-rivera",
    );
    assert.deepEqual(
      await linked(page, "record"),
      review.flatMap(({ names }) =>
        names.filter(({ is }) => is === "record").map(({ iri }) => iri),
      ),
      "To review does not link each record each item names, in order",
    );

    const allergies = await storedAll("entries", "alex-rivera", {
      kind: "allergy",
      fields: ["id", "codes", "sources"],
    });
    const named = await heldNames(
      allergies.flatMap(({ codes }) => codes ?? []),
    );
    const nameOf = (entry) =>
      (entry.codes ?? [])
        .map((code) => named.get(code)?.name?.label)
        .find((name) => name !== undefined) ??
      entry.name ??
      "An entry of kind allergy";
    await opened(page, server, "/pods/alex-rivera/kinds?kind=allergy");
    assert.deepEqual(
      new Map(
        await page.$$eval('table a[href*="entry="]', (links) =>
          links.map((link) => [
            new URL(
              link.getAttribute("href") ?? "",
              "http://link/",
            ).searchParams.get("entry"),
            (link.textContent ?? "").trim(),
          ]),
        ),
      ),
      new Map(allergies.map((entry) => [entry.ref ?? entry.id, nameOf(entry)])),
      "the allergies are not each listed by the tables' name, else their own, linking their entry",
    );

    const penicillin = allergies.find((entry) =>
      /penicillin/i.test(nameOf(entry)),
    );
    assert.ok(
      penicillin !== undefined && penicillin.sources > 1,
      "Alex's penicillin is not from more than one place",
    );
    await opened(
      page,
      server,
      `/pods/alex-rivera/kinds?entry=${encodeURIComponent(penicillin.id)}`,
    );
    assert.equal(await heading(page), nameOf(penicillin));
    showsNoIri(await readable(page), "penicillin's entry");
    assert.ok(
      (await linked(page, "record")).length > 1,
      "penicillin's entry does not link each of its records",
    );
    assert.ok(
      (await linked(page, "import")).length > 0,
      "penicillin's entry names no import its records came from",
    );
    const [record] = await linked(page, "record");
    await opened(
      page,
      server,
      `/pods/alex-rivera/kinds?record=${encodeURIComponent(record)}`,
    );
    assert.match(
      await heading(page),
      /record$/,
      "a record of penicillin's entry does not show its own page",
    );
    showsNoIri(await readable(page), "a record of penicillin's entry");
    assert.match(
      await readable(page),
      /one revision|\d+ revisions/,
      "a record of penicillin's entry does not show its revisions",
    );
    assert.ok(
      (await linked(page, "entry")).includes(penicillin.id),

      "a record of penicillin's entry does not link back to its entry",
    );
    await page.close();
  });
  return server;
})();

try {
  await addOnBehaviour(
    "an add-on is the app's only when added: the chat's /chat and window, the MCP server's npm run mcp and its tools",
    async () => {
      const chat = added.includes("chat");
      const answer = await fetch(new URL("/chat", server.address), {
        headers: { cookie: server.cookie },
      });
      assert.equal(answer.status, chat ? 200 : 404, "GET /chat");
      if (chat)
        assert.deepEqual(await answer.json(), {}, "a model with none set");
      const page = await tab();
      const asked: string[] = [];
      page.on("request", (request) => {
        if (new URL(request.url()).pathname === "/chat")
          asked.push(request.url());
      });
      await opened(page, server, "/pods/alex-rivera/");
      if (chat) {
        await page.locator(".chat-off").waitFor();
        await drawn(page);
        const covers = await page.evaluate(() => {
          document.scrollingElement?.scrollTo(0, document.body.scrollHeight);
          const layout = document
            .querySelector(".layout")!
            .getBoundingClientRect();
          const chat = document.querySelector(".chat")!.getBoundingClientRect();
          return layout.bottom > chat.top + 1;
        });
        assert.equal(
          covers,
          false,
          "the chat window covers the foot of the page",
        );
      } else {
        // A host with a chat asks GET /chat as it mounts and loads the window's chunk; both are done once the network idles.
        await page.waitForLoadState("networkidle");
        assert.deepEqual(asked, [], "the page asked /chat for a model");
        assert.equal(await page.locator(".chat").count(), 0, "a chat");
      }
      assert.equal(
        await page.locator("[data-ask]").count(),
        0,
        "an Ask about this with no model to ask",
      );
      await page.close();
      const { scripts } = JSON.parse(
        await readFile(join(app, "package.json"), "utf8"),
      );
      assert.equal("mcp" in scripts, added.includes("mcp"), "npm run mcp");
      if (!added.includes("mcp")) return;
      const client = new Client({ name: "check", version: "0.0.0" });
      await client.connect(
        new StdioClientTransport({
          command: execPath,
          args: [join(app, "mcp.ts")],
          cwd: app,
        }),
      );
      const { tools } = await client.listTools();
      await client.close();
      stdout.write(
        `npm run mcp lists ${tools.map(({ name }) => name).join(", ")}\n`,
      );
      assert.ok(
        tools.some(({ name }) => name === "list_pods"),
        "npm run mcp lists no list_pods",
      );
    },
  );

  await behaviour(
    "every link on each kit's pod page and its entries opens, Martin's reports against ClinVar among them, and each reaches an entry",
    async () => {
      const roots = KITS.map((kit) => `/pods/${kit}/`);
      const began = Date.now();
      const { pages, dead, links } = await crawled(server, roots);
      stdout.write(
        `followed ${links} links over ${pages.size} pages in ${Date.now() - began} ms\n`,
      );
      assert.equal(dead.length, 0, `dead links:\n${dead.join("\n")}`);
      const martin = pages.get(
        new URL("/pods/martin-okafor/", server.address).href,
      );
      assert.match(
        martin.text,
        /Reports against ClinVar[\s\S]*The report/,
        "Martin's page lists no report against ClinVar, whose links the crawl follows",
      );
      for (const root of roots)
        assert.ok(
          [...pages.keys()].some((address) => {
            const at = new URL(address);
            return (
              at.pathname === `${root}kinds` && at.searchParams.has("entry")
            );
          }),
          `the crawl from ${root} reached no entry`,
        );
      const addresses = [...pages.keys()].map((address) => new URL(address));
      const codePage = addresses.find(
        ({ pathname, searchParams }) =>
          pathname.startsWith("/tables/") && searchParams.has("code"),
      );
      assert.ok(codePage !== undefined, "the crawl reached no code's page");
      assert.ok(
        pages
          .get(codePage.href)
          .text.includes(codePage.searchParams.get("code")),
        `${codePage.pathname + codePage.search} does not show its code`,
      );
      assert.ok(
        addresses.some(
          ({ pathname, searchParams }) =>
            pathname.startsWith("/tables/") && !searchParams.has("code"),
        ),
        "the crawl reached no table's page",
      );
    },
  );
  await behaviour(
    "Tamsin's page says her result was higher after her metformin stopped, linking its trend, and lists her two imports",
    async () => {
      const { value: changes } = await api(server, "tool", {
        pod: "tamsin-vale",
        tool: "find_changes",
      });
      const up = changes.find(
        ({ kind, direction }) => kind === "after stop" && direction === "up",
      );
      assert.ok(
        up !== undefined,
        "find_changes finds no result higher after a medication stopped",
      );
      const page = await opened(await tab(), server, "/pods/tamsin-vale/");
      showsNoIri(await readable(page), "Tamsin's page");
      const row = page.locator("table.changes tr", {
        hasText: up.medication.name,
      });
      assert.match(
        (await row.first().textContent()) ?? "",
        /after stop.*up/,
        "the lab change is not on her page",
      );
      assert.ok(
        (await hrefsOf(page, "table.changes a[href]")).some((href) => {
          const trend = new URL(href, "http://link/");
          return (
            trend.pathname === "/pods/tamsin-vale/trend" &&
            trend.searchParams.get("test") ===
              (up.test.notation ?? up.test.code.split(/[/#]/).at(-1)) &&
            trend.searchParams.get("medication") ===
              (up.medication.notation ?? up.medication.name)
          );
        }),
        "the lab change does not link its trend",
      );
      assert.equal(
        (await linked(page, "import")).length,
        2,
        "her page does not list her two imports",
      );
      await page.close();
    },
  );
  if (release === undefined)
    await behaviour("a pod loaded through a step stops there", async () => {
      const pod = `alex-rivera-${story.through.toLowerCase()}`;
      const { code, out } = await npm(
        "run",
        "pod:load",
        "--",
        "alex-rivera",
        "--through",
        story.through,
        "--as",
        pod,
      );
      assert.equal(code, 0, "pod:load --through failed");
      assert.deepEqual(loadedSteps(out), story.throughSteps);
      const at = Date.parse(story.e15);
      const startedAtE15 = (rows) =>
        rows.some(({ started }) => Date.parse(started) === at);
      assert.equal(startedAtE15(await storedAll("imports", pod)), false);
      assert.equal(
        startedAtE15(await storedAll("imports", "alex-rivera")),
        true,
      );
      const page = await tab();
      await pageShows(page, server, pod, `Alex Rivera ${story.through}`);
      assert.deepEqual(
        await allergiesOf(pod),
        await allergiesOf("alex-rivera"),
      );
      const links = await hrefsOf(page);
      await page.close();
      for (const name of ["alex-rivera", pod])
        assert.ok(links.includes(`/pods/${name}/`), `the pods omit ${name}`);
    });
  await addOnBehaviour(
    "the reference tables are listed under the pods, and Check now says what it did",
    async () => {
      const { checked, held } = await api(server, "checkTables");
      assert.ok(
        Array.isArray(checked) && checked.length > 0,
        "Check now checked no feed",
      );
      assert.ok(held.length > 0, "Check now holds no table");
      const page = await opened(await tab(), server, "/pods/alex-rivera/");
      const aside = (await page.locator("aside").textContent()) ?? "";
      assert.ok(
        aside.indexOf("Reference tables") > aside.indexOf("Alex Rivera"),
        "no reference tables under the pods",
      );
      await page
        .locator("aside")
        .getByRole("button", { name: "Check now" })
        .click(SUBMIT);
      const note = page.locator('main p.note[role="status"]');
      await note.waitFor({ timeout: 2 * MINUTES });
      assert.notEqual(
        ((await note.textContent()) ?? "").trim(),
        "",
        "Check now says nothing",
      );
      await page.close();
    },
  );
} finally {
  await server.stop();
}

if (release === undefined) {
  await behaviour("a new pod is empty, and a reset removes it", async () => {
    assert.equal((await npm("run", "pod:new", "scratch")).code, 0);
    assert.deepEqual(await allergiesOf("scratch"), []);
    assert.equal((await npm("run", "pod:reset", "scratch")).code, 0);
    assert.equal(existsSync(join(app, "pods", "scratch")), false);
  });

  await behaviour("a kit's download is copied whole", async () => {
    const source = join(
      story.vocabulary,
      `${KIT}/scripted-input/alex/downloads/x-e12/apple_health_export`,
    );
    const filesIn = async (folder) =>
      (await readdir(folder, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
        .sort();
    assert.equal(
      (await npm("run", "kit:export", "--", "alex-rivera", "x-e12")).code,
      0,
    );
    const copied = await filesIn(join(app, "apple_health_export"));
    assert.ok(copied.length > 0, "x-e12 holds no files");
    assert.deepEqual(copied, await filesIn(source));
    const { code, err } = await npm(
      "run",
      "kit:export",
      "--",
      "alex-rivera",
      "x-e12",
    );
    assert.equal(code, 2);
    assert.ok(err.includes("apple_health_export exists already"));
  });

  await behaviour(
    "Priya's pod is loaded, and her C-CDA download is copied as its file",
    async () => {
      assert.equal(
        (await npm("run", "kit:export", "--", "priya-natarajan", C_CDA)).code,
        0,
      );
      const copied = await readFile(join(app, C_CDA), "utf8");
      assert.ok(
        copied.includes("<ClinicalDocument") &&
          copied.includes("<name>Kestrel Harbor Hospital</name>"),
        `${C_CDA} is not Kestrel Harbor's C-CDA`,
      );
    },
  );

  {
    assert.equal((await npm("run", "pod:new", "hospital")).code, 0);
    const expected = await expectedPull();
    const server = await started();
    const origin = new URL(server.address).origin;
    const at = (path) => new URL(path, origin).href;

    /**
     * Signs the pod's person in at `fhirBase` through the pod API, answering the hospital's own page with `decision` as
     * `patient`, and hands its answer to the app's `/callback`; gives the connection's number.
     */
    const signIn = async (pod, fhirBase, patient, decision, simulate?) => {
      const { connection, authorize: to } = await api(server, "connect", {
        pod,
        fhirBase,
      });
      assert.ok(to, "the sign-in goes to no hospital's page");
      const authorize = new URL(to);
      assert.equal(authorize.origin, new URL(server.listenerAddress).origin);
      assert.notEqual(authorize.origin, origin);
      assert.equal(authorize.hostname, "127.0.0.1");
      const picker = await (await fetch(authorize)).text();
      assert.ok(picker.includes(`value="${patient}"`), patient);
      if (simulate) {
        assert.match(
          picker,
          new RegExp(
            `<select[^>]*name="simulate_error"[\\s\\S]*value="${simulate}"`,
          ),
          `the sign-in page offers ${simulate}`,
        );
        authorize.searchParams.set("simulate_error", simulate);
      }
      const back = await answerSignIn(fetch, authorize, patient, decision);
      assert.equal(`${back.origin}${back.pathname}`, at("/callback"));
      const callback = await fetch(back, { redirect: "manual" });
      await callback.body?.cancel();
      assert.ok(callback.status < 400, `/callback answered ${callback.status}`);
      return connection;
    };

    /** The pod's connection `n` once it no longer moves by itself: signed in and pulled, brought in, or failed. */
    const settledConnection = async (pod, n) => {
      const until = Date.now() + 2 * MINUTES;
      for (;;) {
        const now = await api(server, "connection", {
          pod,
          connection: n,
          wait: true,
        });
        if (now.settled) return now;
        assert.ok(Date.now() < until, `connection ${n} is still ${now.step}`);
      }
    };

    /**
     * Brings the record of the pod's connection `n` in through the pod API, asked twice as a second click asks, which
     * brings nothing in twice; gives the connection once the record is in.
     */
    const bringIn = async (pod, n) => {
      const first = await api(server, "bring", { pod, connection: n });
      assert.equal(first.step, "bringing in", "the record is not brought in");
      const again = await api(server, "bring", { pod, connection: n });
      assert.ok(
        ["bringing in", "pulled"].includes(again.step),
        `bringing it in again answered ${again.step}`,
      );
      const done = await settledConnection(pod, n);
      assert.equal(done.failed, undefined, `not brought in: ${done.failed}`);
      assert.equal(done.broughtIn, true, "the record is not in");
      return done;
    };

    try {
      await addOnBehaviour(
        "a person signs in to a demo hospital and brings the record in",
        async () => {
          const pod = "hospital";
          const north = expected.row.fhirBase;
          const { rows } = await api(server, "hospitals", { q: "north" });
          assert.deepEqual(
            rows.map(({ fhirBase }) => fhirBase),
            [north],
          );

          const failed = await settledConnection(
            pod,
            await signIn(pod, north, expected.patient, "cancel"),
          );
          assert.ok(
            failed.failed?.includes("cancelled"),
            "Cancel is not cancelled",
          );
          assert.deepEqual(await allergiesOf(pod), []);
          const expired = await settledConnection(
            pod,
            await signIn(
              pod,
              north,
              expected.patient,
              "allow",
              "request_expired_token",
            ),
          );
          assert.ok(
            expired.failed?.includes("the access token expired"),
            "an expired token does not say so",
          );
          assert.deepEqual(await allergiesOf(pod), []);
          assert.notEqual(
            failed.broughtIn,
            true,
            "a cancelled sign-in brought a record in",
          );

          const elsewhere = await called(
            server,
            "connect",
            { pod, fhirBase: north },
            "http://elsewhere.invalid",
          );
          assert.equal(elsewhere.status, 403);
          const localhost = await called(
            server,
            "connect",
            { pod, fhirBase: north },
            origin.replace("127.0.0.1", "localhost"),
          );
          assert.equal(
            localhost.status,
            200,
            "a sign-in from localhost is refused",
          );

          const page = await opened(await tab(), server, `/pods/${pod}/`);
          await page.locator(`a[href="/pods/${pod}/hospitals"]`).click();
          await drawn(page);
          await page.getByLabel("Search by name or place").fill("north");
          await page.getByRole("button", { name: "Search" }).click(SUBMIT);
          await page.waitForURL(
            (url) => url.searchParams.get("q") === "north",
            SUBMIT,
          );
          const signIns = page.getByRole("button", { name: /^Sign in/ });
          await signIns.first().waitFor(SUBMIT);
          await signIns.nth(1).waitFor({ state: "detached", ...SUBMIT });
          await drawn(page);
          assert.equal(await signIns.count(), 1, "north finds one hospital");
          await signIns.click(SUBMIT);
          await page.waitForURL(
            (url) => url.origin === new URL(server.listenerAddress).origin,
          );
          assert.equal(new URL(page.url()).hostname, "127.0.0.1");
          await page.check(
            `input[name="patient"][value="${expected.patient}"]`,
          );
          await page.getByRole("button", { name: "Allow" }).click(SUBMIT);
          const bring = page.getByRole("button", { name: /^Bring / });
          await bring.waitFor({ timeout: 2 * MINUTES });
          assert.equal(
            new URL(page.url()).origin,
            origin,
            "the sign-in does not come back to the app in the same tab",
          );
          assert.equal(
            await heading(page),
            "Hospital",
            "the pod's page is not behind the box",
          );
          const looked =
            (await page.locator("#connection").textContent()) ?? "";
          const [source] = expected.look;
          const what = /What (.+?) has:/.exec(looked)?.[1];
          assert.ok(
            what !== undefined && names(what, expected.row.name),
            "no What it has",
          );
          for (const [kind, count] of Object.entries(source.records))
            assert.ok(
              looked.includes(
                `${count} ${kind.toLowerCase().replace(/y$/, "")}`,
              ),
              `no ${count} ${kind}`,
            );
          assert.ok(looked.includes("has nothing from here yet"));
          await bring.click(SUBMIT);
          const note = page.locator("main .note", {
            hasText: /^Brought in the record from /,
          });
          await note.waitFor({ timeout: 2 * MINUTES });
          assert.ok(
            names((await note.textContent()) ?? "", expected.row.name),
            "no note after the import",
          );
          await page.close();
          assert.ok(expected.allergens.length > 0, "A has no active allergy");
          assert.deepEqual(await allergiesOf(pod), expected.allergens);
        },
      );

      await behaviour(
        "the world's date is shown where a sign-in begins and set by post, the hospital's sign-in page says it and the connection's box the date it was pulled under, a bad date is refused, Today takes it away, the variable sets it at start, and a bad variable stops the app",
        async () => {
          const pod = "hospital";
          const north = expected.row.fhirBase;
          const INSTANT = "2024-02-01T23:59:59Z";
          const AS_OF = `<time datetime="${INSTANT}"`;
          const EVERYTHING = "Hospitals answer with everything they hold.";
          const AS_OF_SAID = "Hospitals answer as of 1 February 2024.";
          /** The hospital's sign-in page for a new sign-in, which is then cancelled. */
          const pickerNow = async () => {
            const { authorize } = await api(server, "connect", {
              pod,
              fhirBase: north,
            });
            const picker = await (await fetch(authorize)).text();
            await fetch(
              await answerSignIn(fetch, authorize, expected.patient, "cancel"),
              { redirect: "manual" },
            );
            return picker;
          };
          /** What the pod's page and the page that finds a hospital say, where a sign-in begins, and that they offer to change it. */
          const page = await tab();
          const beginsWith = async (said) => {
            for (const path of [
              "/pods/hospital/",
              "/pods/hospital/hospitals",
            ]) {
              await opened(page, server, path);
              assert.ok(
                (await readable(page)).includes(said),
                `${path} says not ${said}`,
              );
              assert.ok(
                (await page
                  .locator(".world-date", {
                    hasText: "Change the world's date",
                  })
                  .count()) > 0,
                `${path} offers no way to change the date`,
              );
            }
          };
          assert.equal((await api(server, "hospitals")).asOf, undefined);
          await beginsWith(EVERYTHING);
          assert.ok(!(await pickerNow()).includes('class="as-of"'));

          const set = await api(server, "setWorldDate", {
            date: "2024-02-01",
          });
          assert.equal(set.asOf, INSTANT);
          assert.equal((await api(server, "hospitals")).asOf, INSTANT);
          const appOrigin = new URL(server.address).origin;
          /** Where `/world-date?back=` sends a person, as its redirect names it. */
          const sentBack = async (back) => {
            const answer = await fetch(
              new URL(
                `/world-date?back=${encodeURIComponent(back)}`,
                server.address,
              ),
              { redirect: "manual" },
            );
            assert.ok(
              answer.status >= 300 && answer.status < 400,
              `${back}: /world-date answered ${answer.status}, no redirect`,
            );
            return new URL(
              answer.headers.get("location") ?? "",
              server.address,
            );
          };
          const own = await sentBack("/pods/hospital/");
          assert.equal(
            `${own.origin}${own.pathname}${own.hash}`,
            `${appOrigin}/pods/hospital/#world-date`,
            "/world-date does not go back to the pod's page with the date open",
          );
          for (const back of [
            "//evil.test/",
            "/..//evil.test/",
            "/.//evil.test/",
            "/%2e%2e//evil.test/",
            "/a/..//evil.test",
          ]) {
            assert.equal(
              (await sentBack(back)).origin,
              appOrigin,
              `${back}: /world-date sends a person off this app`,
            );
            await opened(
              page,
              server,
              `/world-date?back=${encodeURIComponent(back)}`,
            );
            assert.equal(
              new URL(page.url()).origin,
              appOrigin,
              `${back}: a back address off this app was followed`,
            );
          }
          await beginsWith(AS_OF_SAID);
          assert.ok((await pickerNow()).includes(AS_OF));

          const connection = await signIn(
            pod,
            north,
            expected.patient,
            "allow",
          );
          assert.equal(
            (await settledConnection(pod, connection)).asOf,
            INSTANT,
            "the connection does not keep the date it was pulled under",
          );
          /** The connection's box, opened on the screen, says the date it was pulled under. */
          const boxSays = async (n) => {
            await opened(
              page,
              server,
              `/pods/${pod}/?connection=${n}#connection`,
            );
            await page
              .locator("#connection", {
                hasText: "Pulled as of 1 February 2024.",
              })
              .waitFor();
          };
          await boxSays(connection);

          await api(server, "setWorldDate", {
            date: "2024-02-01T09:00:00+02:00",
          });
          await bringIn(
            pod,
            (
              await settledConnection(
                pod,
                await signIn(pod, north, expected.patient, "allow"),
              )
            ).n,
          );
          await api(server, "setWorldDate", { date: "2024-02-01" });

          const bad = await called(server, "setWorldDate", { date: "soon" });
          assert.equal(bad.status, 400);
          assert.ok(
            bad.body.refused?.includes('"soon" is not a date'),
            bad.body.refused,
          );
          assert.ok(
            (await pickerNow()).includes(AS_OF),
            "a refused date moved the world's date",
          );

          assert.deepEqual(await api(server, "setWorldDate", { date: "" }), {});
          assert.ok(!(await pickerNow()).includes('class="as-of"'));
          await beginsWith(EVERYTHING);
          await boxSays(connection);
          await page.close();
          assert.equal(
            (await settledConnection(pod, connection)).asOf,
            INSTANT,
            "the connection no longer says the date it was pulled under",
          );

          const dated = await started({ CASCADE_WORLD_DATE: "2024-02-01" });
          try {
            assert.equal(
              (await api(dated, "hospitals")).asOf,
              INSTANT,
              "the variable set at start is not the world's date",
            );
          } finally {
            await dated.stop();
          }

          const stopped = await stoppedAtStart({
            CASCADE_WORLD_DATE: "2024-02-30",
          });
          assert.notEqual(
            stopped.code,
            0,
            "a bad CASCADE_WORLD_DATE started the app",
          );
          assert.ok(
            stopped.wrote.includes("2024-02-30"),
            `the app did not name the bad date: ${stopped.wrote}`,
          );
        },
      );

      await addOnBehaviour(
        "the pod API answers its own origin, refuses another, and serves no close",
        async () => {
          const call = (operation, from) =>
            fetch(at(`/api/${operation}`), {
              method: "POST",
              headers: {
                origin: from,
                "content-type": "application/json",
                cookie: server.cookie,
              },
              body: "{}",
            });
          const own = await call("pods", origin);
          assert.equal(own.status, 200);
          assert.ok(Array.isArray((await own.json()).pods));
          assert.equal((await call("pods", "http://evil.example")).status, 403);
          assert.equal((await call("close", origin)).status, 404);
        },
      );

      await addOnBehaviour(
        "a program that names the app's own Host, Origin and Content-Type but holds no cookie reads no pod, and the cookie opens them",
        async () => {
          const bare = (method, path) =>
            fetch(at(path), {
              method,
              headers: { origin, "content-type": "application/json" },
              ...(method === "POST" && { body: "{}" }),
            });
          for (const [method, path] of [
            ["POST", "/api/pods"],
            ["POST", "/api/waitingWords"],
            ["GET", "/tools"],
            ["POST", "/tools/list_pods"],
          ])
            assert.equal(
              (await bare(method, path)).status,
              403,
              `${method} ${path}`,
            );
          assert.equal((await fetch(at("/"))).status, 200, "the page");
          assert.equal(
            (await fetch(at("/tools"), { headers: { cookie: server.cookie } }))
              .status,
            200,
          );
        },
      );

      await addOnBehaviour(
        "a request naming a host other than the app's own is refused",
        async () => {
          const status = await new Promise((done, fail) => {
            request(
              at("/"),
              { headers: { host: "rebound.example" } },
              (response) => {
                response.resume();
                done(response.statusCode);
              },
            )
              .on("error", fail)
              .end();
          });
          assert.equal(status, 403);
        },
      );

      await behaviour("a new pod is made from a person's name", async () => {
        for (const made of [true, false])
          assert.deepEqual(
            await api(server, "makePod", { person: "Ada  Lovelace" }),
            { pod: "ada-lovelace", made },
          );
        const page = await opened(await tab(), server, "/pods/ada-lovelace/");
        assert.equal(await heading(page), "Ada Lovelace");
        assert.ok(
          (await readable(page)).includes("Nothing here yet"),
          "Ada's pod is not empty",
        );
        await page.close();
        for (const [typed, folder] of [
          ["Tamsin at North", "tamsin-at-north"],
          ["O'Brien McDonald", "o-brien-mcdonald"],
        ]) {
          assert.equal(
            (await api(server, "makePod", { person: typed })).pod,
            folder,
          );
          assert.equal(
            (await api(server, "pod", { pod: folder })).title,
            typed,
          );
        }
      });

      await behaviour(
        "an encrypted pod's six words say what encryption hides and what it does not",
        async () => {
          const page = await opened(await tab(), server, "/#new-pod");
          await page.getByLabel("Encrypt this pod with six words").check();
          await page.getByLabel("A person's name").fill("Edith Clarke");
          await page.getByRole("button", { name: "Make the pod" }).click();
          await page.locator(".words li").nth(5).waitFor();
          saysWhatEncryptionHides(await page.locator("main").innerText());
          await page.close();
        },
      );

      await behaviour(
        "an encrypted pod with a file gone says in words that it was changed outside the app",
        async () => {
          const { pod } = await api(server, "makePod", {
            person: "Annie Easley",
            encrypt: true,
          });
          const { words } = await api(server, "waitingWords", { pod });
          const six = words.split(" ");
          await api(server, "confirmWords", {
            pod,
            word2: six[1],
            word5: six[4],
            password: words,
            username: pod,
          });
          await api(server, "lock");
          const stored = join(app, "pods", pod);
          // What the pod keeps that is no person's data: its header and the plaintext files beside it, the sealed index
          // (`sealed/index`, and under it one file for each commit) and the mark of the last commit, a sealed counter
          // under a keyed name like a data file's, which the runtime accepts as gone. The mark is a few bytes, so the
          // data file is the largest of the rest, a pick that does not depend on the order the folder is listed in.
          const kept = new Set([
            "settings/encryption.json",
            "README.md",
            "provenance/egress-log.jsonl",
          ]);
          const MARK_BYTES = 64;
          const held = await Promise.all(
            (await readdir(stored, { withFileTypes: true, recursive: true }))
              .filter((entry) => entry.isFile())
              .map(async (entry) => {
                const path = join(entry.parentPath, entry.name);
                return {
                  file: relative(stored, path).split(sep).join("/"),
                  bytes: (await stat(path)).size,
                };
              }),
          );
          const [gone] = held
            .filter(
              ({ file }) =>
                !kept.has(file) &&
                file !== "sealed/index" &&
                !file.startsWith("sealed/index/"),
            )
            .sort((a, b) => b.bytes - a.bytes || a.file.localeCompare(b.file));
          assert.ok(
            gone && gone.bytes > MARK_BYTES,
            `the encrypted pod holds no data file: ${JSON.stringify(held)}`,
          );
          await rm(join(stored, gone.file));
          const restarted = await started();
          try {
            const page = await opened(await tab(), restarted, `/pods/${pod}/`);
            await page.getByLabel("Your six words").fill(words);
            await page.getByRole("button", { name: "Open this pod" }).click();
            await page
              .locator("main", { hasText: /changed outside/ })
              .waitFor();
            const said = (await readable(page)).replace(/\s+/g, " ");
            assert.match(
              said,
              /changed outside the app.*Restore the pod from a copy/,
            );
            assert.doesNotMatch(said, /outside the runtime|Unopened/);
            assert.equal(await page.getByLabel("Your six words").count(), 0);
            await page.close();
          } finally {
            await restarted.stop();
            await rm(stored, { recursive: true, force: true });
            await rm(join(app, "pods", ".answers", pod), {
              recursive: true,
              force: true,
            });
          }
        },
      );

      /** Whether the new-pod box over the pod's page, open in `page`, offers the demo person listed as `choice`. */
      const offers = async (page, choice) =>
        (await page.locator("#new-pod button", { hasText: choice }).count()) >
        0;

      await behaviour(
        "a demo person's pod brings in their records from both hospitals, and one entry holds a record from each",
        async () => {
          const page = await opened(await tab(), server, "/pods/hospital/");
          assert.ok(
            await offers(page, expected.choices.rowan),
            `the new-pod box does not offer ${ROWAN}`,
          );
          const { pod } = await api(server, "makePod", { person: ROWAN });
          await opened(page, server, `/pods/${pod}/`);
          const signIns = (
            await page
              .getByRole("button", { name: /^Sign in at / })
              .allTextContents()
          ).map((said) => said.trim());
          assert.equal(signIns.length, expected.rowan.length);
          for (const { hospital } of expected.rowan)
            assert.ok(
              signIns.some((said) => names(said, hospital)),
              `${ROWAN}'s pod offers no sign-in at ${hospital}: ${signIns}`,
            );
          for (const { hospital, fhirBase, patient } of expected.rowan) {
            const box = await settledConnection(
              pod,
              await signIn(pod, fhirBase, patient, "allow"),
            );
            assert.ok(
              box.step === "pulled" &&
                box.sources.length > 0 &&
                names(box.row.name, hospital),
              `the connection of ${ROWAN}'s pod does not say what ${hospital} has`,
            );
            const done = await bringIn(pod, box.n);
            assert.ok(
              names(done.row.name, hospital),
              `not brought in from ${hospital}`,
            );
          }
          await opened(page, server, `/pods/${pod}/`);
          assert.ok(
            !(await offers(page, expected.choices.rowan)),
            `the new-pod box still offers ${ROWAN}`,
          );
          const hypertension = (
            await storedAll("entries", pod, {
              kind: "condition",
              fields: ["id", "sources"],
            })
          ).find(
            ({ name, sources }) =>
              /hypertension/i.test(name ?? "") && sources > 1,
          );
          assert.ok(
            hypertension !== undefined,
            "no entry of hypertension holds a record from each hospital",
          );
          await opened(
            page,
            server,
            `/pods/${pod}/kinds?entry=${encodeURIComponent(hypertension.id)}`,
          );
          assert.equal(
            new Set(await linked(page, "import")).size,
            expected.rowan.length,
            "hypertension's entry does not name the import from each hospital",
          );
          await page.close();
        },
      );

      await behaviour(
        "a story patient's pod lists what changed after a medication was prescribed, opens its trend, and every link under the pod opens",
        async () => {
          const shown = await opened(await tab(), server, "/pods/hospital/");
          assert.ok(
            await offers(shown, expected.choices.ines),
            `the new-pod box does not offer ${INES}`,
          );
          const { pod } = await api(server, "makePod", { person: INES });
          const page = `/pods/${pod}/`;
          const connection = await settledConnection(
            pod,
            await signIn(
              pod,
              expected.ines.fhirBase,
              expected.ines.patient,
              "allow",
            ),
          );
          await bringIn(pod, connection.n);
          const { series } = await api(server, "trend", {
            pod,
            test: "18262-6",
            medication: "617310",
          });
          assert.equal(
            series.results.length,
            6,
            "the trend's series is not the six results",
          );
          await opened(shown, server, page);
          assert.equal(await heading(shown), INES);
          const row = shown.locator("table.changes tr", {
            has: shown.locator('a[href*="test=18262-6"]'),
          });
          assert.match(
            (await row.first().textContent()) ?? "",
            /after start.*down.*161\.67.*98\.33/,
            "no lab change says the test was lower after the medication was prescribed, with both means",
          );
          const trend = new URL(
            (await row.first().locator("a").getAttribute("href")) ?? "",
            server.address,
          );
          assert.deepEqual(
            [
              trend.searchParams.get("test"),
              trend.searchParams.get("medication"),
            ],
            ["18262-6", "617310"],
          );
          await opened(shown, server, trend.pathname + trend.search);
          assert.equal(
            await shown.locator(".marker").count(),
            6,
            "the trend does not mark each of the six results",
          );
          assert.ok(
            (await shown.locator(".mark.written").count()) > 0,
            "the day the prescription was written is not marked",
          );

          const { dead, links, pages } = await crawled(server, [page]);
          stdout.write(`followed ${links} links over ${pages.size} pages\n`);
          assert.equal(dead.length, 0, `dead links:\n${dead.join("\n")}`);
          assert.ok(
            [...pages.keys()].some((address) =>
              new URL(address).pathname.endsWith("/trend"),
            ),
            "the crawl reached no trend",
          );

          await shown.close();
        },
      );

      await addOnBehaviour(
        "the File menu deletes every pod and says how many, and resets to the kits' pods",
        async () => {
          const before = await podsOf();
          const page = await opened(await tab(), server, `/pods/${before[0]}/`);
          const tables = join(app, "pods", ".tables");
          const held = await readdir(tables);
          const tablesKept = async (after) => {
            assert.ok(
              (await hrefsOf(page, "aside .tables a[href]")).length > 0,
              `the page lists no reference table after ${after}`,
            );
            const now = new Set(await readdir(tables).catch(() => []));
            assert.deepEqual(
              held.filter((file) => !now.has(file)),
              [],
              `${after} removed reference tables`,
            );
          };
          /** Picks `item` from the File menu, and its box's button. */
          const fromFile = async (item) => {
            await page
              .locator("details.menu summary", { hasText: "File" })
              .click();
            await page.getByRole("link", { name: item }).click();
            await page
              .locator(".dialog:target")
              .getByRole("button", { name: item })
              .click(SUBMIT);
          };
          const podsNow = async () =>
            (await api(server, "pods")).pods.map(({ name }) => name).sort();

          await fromFile("Delete all data");
          await page.locator("h1", { hasText: /^No pods yet$/ }).waitFor();
          await drawn(page);
          assert.deepEqual(await podsOf().catch(() => []), []);
          assert.deepEqual(await podsNow(), []);
          assert.ok(
            (await readable(page)).includes(`Deleted ${before.length} pods.`),
            "the page does not say how many pods went",
          );
          await tablesKept("Delete all data");
          assert.deepEqual(
            (await api(server, "resetAll")).pods.sort(),
            [...KITS].sort(),
          );
          assert.deepEqual(await podsNow(), [...KITS].sort());
          assert.deepEqual(
            (await api(server, "deleteAll")).deleted.sort(),
            [...KITS].sort(),
          );
          await opened(page, server, "/");
          await fromFile("Reset all data");
          await page.locator("h1", { hasText: /^Alex Rivera$/ }).waitFor({
            timeout: 5 * MINUTES,
          });
          await drawn(page);
          assert.deepEqual(await podsOf(), [...KITS].sort());
          assert.ok(
            (await readable(page)).includes(
              "Reset: Alex Rivera, Priya Natarajan, Martin Okafor and Tamsin Vale are back.",
            ),
            "the page does not say which pods are back",
          );
          await tablesKept("Reset all data");
          await page.close();
          assert.equal(
            (await called(server, "deleteAll", {}, "http://elsewhere.example"))
              .status,
            403,
          );
        },
      );
    } finally {
      await server.stop();
    }
  }

  await behaviour(
    "a hospital of the app's hospitals/ gets a patient from a checked file, once, as a person of the app's people/, and signs them in",
    async () => {
      const folder = join(app, "hospitals", "mercy-test");
      await mkdir(folder, { recursive: true });
      const fhirBase = "https://mercy-test.demo.invalid/fhir";
      await writeFile(
        join(folder, "hospital.json"),
        JSON.stringify({
          name: "Mercy Test Hospital",
          fhirBase,
          places: ["Springfield, WA"],
          pageSize: 50,
          key: "mercy-test-key-public-not-a-secret",
          types: ["Patient", "MedicationStatement"],
          hiddenFromSearch: [],
        }),
      );
      const file = join(work, "hedda-shorthand.json");
      await writeFile(
        file,
        JSON.stringify({
          resourceType: "Bundle",
          type: "collection",
          entry: [
            {
              resource: {
                resourceType: "Patient",
                id: "hedda-quill",
                name: [{ family: "Quill", given: ["Hedda"] }],
                birthDate: "1971-05-02",
                gender: "female",
              },
            },
            {
              resource: {
                resourceType: "MedicationStatement",
                id: "metformin",
                status: "active",
                medicationCodeableConcept: { text: "Metformin" },
              },
              shorthand: { active: "2022-03-01", stopped: "2024-04-15" },
            },
          ],
        }),
      );
      const add = () => npm("run", "patient:add", "--", "mercy-test", file);
      assert.equal((await add()).code, 0, "the patient was not added");
      const person = join(app, "people", "hedda-quill");
      const written = JSON.parse(
        await readFile(
          join(person, "sources", "mercy-test", "fhir.json"),
          "utf8",
        ),
      );
      assert.equal(written.type, "history", "the shorthand was not compiled");
      const { name, birthDate } = JSON.parse(
        await readFile(join(person, "person.json"), "utf8"),
      );
      assert.deepEqual(
        { name, birthDate },
        {
          name: { family: "Quill", given: ["Hedda"] },
          birthDate: "1971-05-02",
        },
        "the person is not who the Patient says",
      );
      const again = await add();
      assert.notEqual(again.code, 0, "the same patient was added twice");
      assert.ok(again.err.includes("is already at this hospital"), again.err);
      assert.equal((await npm("run", "pod:new", "own-hospital")).code, 0);

      const server = await started();
      try {
        const found = async (q) =>
          (await api(server, "hospitals", { q })).rows.map(
            (row) => row.fhirBase,
          );
        assert.deepEqual(await found("mercy"), [fhirBase]);
        assert.equal((await found("north")).length, 1, "North is not listed");
        assert.equal(
          (await found("smart")).length,
          1,
          "the SMART sandbox is not listed",
        );
        const { authorize } = await api(server, "connect", {
          pod: "own-hospital",
          fhirBase,
        });
        assert.ok(authorize, "the sign-in goes to no hospital's page");
        const picker = await (await fetch(authorize)).text();
        assert.ok(picker.includes('value="hedda-quill"'), "no Hedda to pick");
      } finally {
        await server.stop();
      }
    },
  );

  await behaviour("reset puts the app back", async () => {
    const script = join(app, "bring-in.mjs");
    await writeFile(
      script,
      `import { openPod } from "cascade-runtime";
const importClaimingEveryProfile = ${importClaimingEveryProfile};
const pod = await openPod("pods/alex-rivera", { app: ${JSON.stringify(APP)} });
const answer = await importClaimingEveryProfile(pod, ${JSON.stringify(C_CDA)});
await pod.close();
if ("written" in answer) throw new Error(JSON.stringify(answer));
`,
    );
    assert.equal((await run(execPath, [script])).code, 0, "no record in");
    assert.ok(
      (await storedAll("imports", "alex-rivera")).length > fresh.imports,
    );
    assert.equal((await npm("run", "pod:new", "scratch")).code, 0);
    assert.ok((await podsOf()).length > KITS.length, "no pod was made");
    assert.equal((await npm("run", "reset")).code, 0, "npm run reset failed");
    assert.deepEqual(await podsOf(), [...KITS].sort());
    assert.equal(
      (await storedAll("imports", "alex-rivera")).length,
      fresh.imports,
    );
    assert.deepEqual(
      multiset(await stored("counts", "alex-rivera")),
      multiset(fresh.counts),
    );
  });
}

// Last, so that a broken browser build does not hide the results above it: the check stops at its first failure.
await addOnBehaviour(
  "npm run browser builds the app to run in a browser alone, the demo hospitals' worker with it, and a first visit copies Alex's pod from its sample and draws its kinds from its store, with no request to /api",
  async () => {
    const served = await started({}, "browser");
    try {
      const worker = await fetch(
        new URL("demo-hospital-worker.js", served.address),
      );
      assert.equal(
        worker.status,
        200,
        "the demo hospitals' worker is not served",
      );
      const page = await tab();
      const apiCalls = [];
      page.on("request", (sent) => {
        if (new URL(sent.url()).pathname.startsWith("/api/"))
          apiCalls.push(sent.url());
      });
      await page.goto(served.address);
      await settled(page);
      assert.equal(
        new URL(page.url()).pathname,
        "/pods/alex-rivera/",
        `the first visit opened no copy of Alex's pod: ${await heading(page)}`,
      );
      assert.equal(await heading(page), "Alex Rivera");
      assert.deepEqual(
        await kindsShown(page),
        await countedKinds("alex-rivera"),
        "the kinds table of the browser's copy of Alex's pod",
      );
      assert.deepEqual(apiCalls, [], "the browser's app asked a server");
      await page.close();
    } finally {
      await served.stop();
    }
  },
);

await browser?.close();
stdout.write(`\nthe starter's check passed, in ${work}\n`);
