// A pod's entries by kind, as the store gives them (#1124): the kinds the pod holds with how many entries and records of
// each, one kind's entries a page at a time, one entry with the records it joins (a lab result's with the LOINC panels
// its test is in, each linking the pod's results in it), one record with its revisions, or one
// import with the records it wrote. Rows in tables, as the store's calls give them, never an IRI: a record or a
// document is named by what the pod says of it and linked to its own page. An entry is named by the first of its codes
// the current tables name, else by its records' own name, and tagged when that code, or with none the first of its
// codes the tables retire, is retired; a table that names by the tables credits each series it names from.
import { useRouteLoaderData, type LoaderFunctionArgs } from "react-router";
import {
  heldAt,
  notationOf,
  sourcesOf,
  tableId,
  type Series,
} from "cascade-runtime/app";
import type { Agreement, CompactLabChange } from "cascade-runtime";
import { useAddress } from "./address.tsx";

import type {
  CodeSaid,
  EntryListed,
  EntryShown,
  ImportListed,
  ImportShown,
  KindCount,
  PodApi,
  RecordShown,
  ReviewListed,
} from "./api.tsx";
import { card, muted, note } from "./look.ts";
import {
  type AppRead,
  Back,
  screen,
  useApp,
  useLate,
  useRead,
} from "./screen.tsx";

/** What the current tables say of some codes, and why they said nothing when they could not be read. */
interface Said {
  readonly said: readonly CodeSaid[];
  readonly failed?: string;
}

/** What the screen shows: the kinds, one kind's page of entries, one entry, one record, or one import. */
type KindsAsked =
  | { readonly pod: string; readonly kinds: readonly KindCount[] }
  | ({
      readonly pod: string;
      readonly kind: string;
      readonly entries: readonly EntryListed[];
      readonly next?: string;
    } & Said)
  | ({
      readonly pod: string;
      readonly entry: EntryShown;
      readonly imports: readonly ImportListed[];
      /** A lab result's: the LOINC panels the tables list its test in, read once the page is drawn. */
      readonly panels?: InPanels | Promise<InPanels>;
    } & Said)
  | {
      readonly pod: string;
      readonly record: RecordShown;
      readonly imports: readonly ImportListed[];
    }
  | { readonly pod: string; readonly import: ImportShown };

/** An entry's page, with what the tables say of its codes and the imports that name its documents. */
async function entryPage(api: PodApi, pod: string, entry: string) {
  const [shown, imports] = await Promise.all([
    api.entry({ pod, entry }),
    importsOf(api, pod),
  ]);
  const said = await codesSaid(api, pod, shown.codes);
  return {
    value: {
      pod,
      entry: shown,
      imports,
      ...said,
      ...(shown.kind === "lab-result" && {
        panels: panelsOf(api, shown.codes),
      }),
    } satisfies KindsAsked,
    title: entryName(shown, said.said, shown.kind),
  };
}

/** The LOINC panels a test is in, each by its code, short code and name, and how many more the page leaves out. */
export interface InPanels {
  readonly listed: readonly {
    readonly code: string;
    readonly notation: string;
    readonly name?: string | undefined;
  }[];
  readonly more: number;
}

/** The most panels an entry's page lists; the rest it counts. */
const PANELS_SHOWN = 10;

/** The panels the tables list any of `codes` in; a code the tables do not hold is in none. */
export async function panelsOf(
  api: Pick<PodApi, "table">,
  codes: readonly string[],
): Promise<InPanels> {
  const read = await Promise.all(
    codes.flatMap((code) => {
      const notation = notationOf(code);
      if (notation === undefined) return [];
      return [
        api.table({ code: notation }).then(
          ({ facts }) => (facts?.panels ?? []).map(({ heldBy }) => heldBy),
          () => [],
        ),
      ];
    }),
  );
  const heldBy = read.flat();
  const all = [
    ...new Map(
      heldBy
        .flatMap(({ panels }) => panels)
        .map(({ code, notation, about }) => [
          code,
          { code, notation, name: about?.name?.label },
        ]),
    ).values(),
  ];
  const unread = heldBy.reduce(
    (sum, { total, panels }) => sum + total - panels.length,
    0,
  );
  return {
    listed: all.slice(0, PANELS_SHOWN),
    more: Math.max(0, all.length - PANELS_SHOWN) + unread,
  };
}

/** The LOINC panels a lab result's test is in, each linking the pod's results in it. */
function Panels({
  pod,
  panels,
}: {
  pod: string;
  panels: InPanels | Promise<InPanels>;
}) {
  const address = useAddress();
  const read = useLate(panels);
  if (read === undefined || read.listed.length === 0) return null;
  return (
    <div className={card}>
      <h2>In LOINC panels</h2>
      <p className={muted}>
        A panel's page shows the results you have in it; it does not say this
        result was drawn as part of one.
      </p>
      <ul>
        {read.listed.map(({ code, notation, name }) => (
          <li key={code}>
            <a href={address.panel(pod, code)}>{name ?? notation}</a>
          </li>
        ))}
      </ul>
      {read.more > 0 && (
        <p className={muted}>and {read.more.toLocaleString("en")} more.</p>
      )}
    </div>
  );
}

export const kindsLoader = (api: PodApi) =>
  screen<KindsAsked>(async ({ params, request }: LoaderFunctionArgs) => {
    const pod = params.pod ?? "";
    const asked = new URL(request.url).searchParams;
    const entry = asked.get("entry");
    if (entry !== null) return entryPage(api, pod, entry);
    const record = asked.get("record");
    if (record !== null) {
      const [shown, imports] = await Promise.all([
        api.record({ pod, record, history: true }),
        importsOf(api, pod),
      ]);
      return {
        value: { pod, record: shown, imports } satisfies KindsAsked,
        title: recordTitle(shown.kind),
      };
    }
    const id = asked.get("import");
    if (id !== null) {
      const shown = await api.import({ pod, import: id });
      return {
        value: { pod, import: shown } satisfies KindsAsked,
        title: importName(shown),
      };
    }
    const kind = asked.get("kind");
    if (kind !== null) {
      const cursor = asked.get("cursor");
      const page = await api.entries({
        pod,
        kind,
        fields: ["id", "status", "criticality", "date", "sources", "codes"],
        ...(cursor !== null && { cursor }),
      });
      return {
        value: {
          pod,
          kind,
          entries: page.items,
          ...(await codesSaid(
            api,
            pod,
            page.items.flatMap(({ codes }) => codes ?? []),
          )),
          ...(page.next !== undefined && { next: page.next }),
        } satisfies KindsAsked,
        title: kindsTitle(kind),
      };
    }
    const { kinds } = await api.counts({ pod });
    return {
      value: { pod, kinds } satisfies KindsAsked,
      title: "Entries by kind",
    };
  });

/** The most items a page of the store's list calls holds. */
const PAGE = 500;

/**
 * The pod's imports and entry sessions, oldest first as the store gives them, every page of them: they name the
 * documents its records were read from.
 */
async function importsOf(api: PodApi, pod: string): Promise<ImportListed[]> {
  const all: ImportListed[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.imports({ pod, limit: PAGE, cursor });
    all.push(...page.items);
    cursor = page.next;
  } while (cursor !== undefined);
  return all;
}

/** What the current tables say of `codes`, or why they could not say. */
async function codesSaid(
  api: PodApi,
  pod: string,
  codes: readonly string[],
): Promise<Said> {
  if (codes.length === 0) return { said: [] };
  try {
    return { said: (await api.codes({ pod, codes: [...codes] })).codes };
  } catch (error) {
    return {
      said: [],
      failed: `what the tables call these codes: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

const RETIRED = "Retired code";

/** An entry's name, by the first of `codes` the tables name, else its own; its tags; and the version that named it. */
function namedBy(
  entry: { readonly name: string | null; readonly codes?: readonly string[] },
  said: readonly CodeSaid[],
): { name: string | null; tags: string[]; from?: string } {
  const of = new Map(said.map((each) => [each.code, each]));
  const known = (entry.codes ?? []).map((code) => of.get(code));
  const naming = known.find((each) => each?.name !== undefined);
  const status = naming ?? known.find((each) => each?.retired !== undefined);
  return {
    name: naming?.name ?? entry.name,
    tags: status?.retired === undefined ? [] : [RETIRED],
    ...(naming?.nameFrom !== undefined && { from: naming.nameFrom }),
  };
}

/** The one name an entry goes by on every screen: the tables', else its own, else its kind's. */
const entryName = (
  entry: Pick<EntryListed, "name" | "codes">,
  said: readonly CodeSaid[],
  kind: string,
): string => namedBy(entry, said).name ?? `An entry of kind ${kind}`;

/** What a link to a listed entry names: its reference, or its full name for an entry whose reference two share. */
const entryAt = ({ ref, id }: EntryListed): string => ref ?? id ?? "";

const capitalised = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** A kind's entries as a heading: `lab-result` is "Lab results", `allergy` "Allergies". */
const kindsTitle = (kind: string): string => {
  const name = kind.replaceAll("-", " ");
  return capitalised(
    /[^aeiou]y$/.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`,
  );
};

/** A record of `kind` that has no name of its own: "Allergy record". */
const recordTitle = (kind: string): string =>
  `${capitalised(kind.replaceAll("-", " "))} record`;

/** A ClinVar row the tables do not name, by its ClinVar id: `https://identifiers.org/clinvar:1` is "ClinVar 1". */
const clinVarRow = (row: string): string =>
  `ClinVar ${row.slice(row.lastIndexOf(":") + 1)}`;

/** An import's name: its label, else its adapter, with when it started. */
const importName = (each: ImportListed): string =>
  [
    each.label ??
      each.adapter ??
      (each.kind === "entry" ? "Entered" : "An import"),
    ...(each.started === null ? [] : [each.started]),
  ].join(", ");

const round = (value: number): string =>
  Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "—";

const cell = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === "" ? "—" : value;

/** A judgment's verdict by its plain name, as a model proposes it: the term's local name, lower-cased (`same`). */
const verdictName = (verdict: string | null): string | null =>
  verdict === null
    ? null
    : verdict
        .slice(verdict.lastIndexOf("#") + 1)
        .replace(/^./, (first) => first.toLowerCase());

const NONE_HELD: readonly Series[] = [];

/** The reference tables the app holds, as the root route read them; none until they come, or where none was read. */
function useHeld(): readonly Series[] {
  const root = useRouteLoaderData("root") as AppRead | undefined;
  return useLate(root?.held ?? { held: NONE_HELD })?.held ?? NONE_HELD;
}

/** The credit each series asks for that named something on the screen, by the versions `from` it was named from. */
function Credits({ from }: { from: readonly (string | undefined)[] }) {
  const held = useHeld();
  const credits = [
    ...new Set(
      from.flatMap((version) => heldAt(version, held)?.series.credit ?? []),
    ),
  ];
  return credits.map((credit) => (
    <p key={credit} className={`${muted} credit`}>
      {credit}
    </p>
  ));
}

/** What could not be read, with why: the screen draws the rest. */
function NotRead({ failed }: { failed: readonly string[] }) {
  if (failed.length === 0) return null;
  return (
    <div className={card}>
      <h2>Not read</h2>
      <ul className="failed">
        {failed.map((each) => (
          <li key={each}>{each}</li>
        ))}
      </ul>
    </div>
  );
}

/** The documents a record was read from, each by the import that brought it in, linking that import. */
function Documents({
  pod,
  documents,
  imports,
}: {
  pod: string;
  documents: readonly string[];
  imports: readonly ImportListed[];
}) {
  const address = useAddress();
  if (documents.length === 0) return "—";
  const from = [
    ...new Map(
      documents.flatMap((document) =>
        imports
          .filter((each) => each.documents.includes(document))
          .map((each) => [each.id, each] as const),
      ),
    ).values(),
  ];
  if (from.length === 0)
    return documents.length === 1
      ? "one document"
      : `${documents.length} documents`;
  return from.map((each) => (
    <div key={each.id}>
      <a href={address.kinds(pod, { import: each.id })}>{importName(each)}</a>
    </div>
  ));
}

/** Where a kind's entries lead beyond the store: a medication's classes. */
function KindLinks({ pod, kind }: { pod: string; kind: string }) {
  const address = useAddress();
  if (kind !== "medication") return null;
  return (
    <p>
      <a href={address.classes(pod)}>Medicines by class</a>
    </p>
  );
}

/** A lab result's codes, each with its trend and the table page that lists the LOINC panels it is in. */
function TestLinks({
  pod,
  codes,
  said,
}: {
  pod: string;
  codes: readonly string[];
  said: readonly CodeSaid[];
}) {
  const address = useAddress();
  const holding = useHeld();
  const sources = sourcesOf(holding);
  const lines = codes.flatMap((code) => {
    const notation = notationOf(code);
    if (notation === undefined) return [];
    const found = heldAt(
      said.find((each) => each.code === code)?.nameFrom,
      holding,
    );
    const source =
      found === undefined
        ? undefined
        : sources.find((each) =>
            each.series.some(({ iri }) => iri === found.series.iri),
          );
    return [{ code, notation, source }];
  });
  if (lines.length === 0) return null;
  return (
    <div className={card}>
      <h2>This test</h2>
      <ul>
        {lines.map(({ code, notation, source }) => (
          <li key={code}>
            <a href={address.trend(pod, { test: notation })}>
              Your results of {notation} over time
            </a>
            {source !== undefined && (
              <>
                {" · "}
                <a
                  href={address.table(tableId(source.iri), { code: notation })}
                >
                  {notation} in the tables, with the LOINC panels it is in
                </a>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function KindsScreen() {
  const read = useRead<KindsAsked>();
  const { titles } = useApp();
  const address = useAddress();
  const { pod } = read;
  if ("import" in read) {
    const shown = read.import;
    return (
      <>
        <Back pod={pod} titles={titles} />
        <h1>{importName(shown)}</h1>
        <p className={muted}>
          {shown.kind === "entry" ? "an entry session" : "an import"} ·{" "}
          {shown.added} added · {shown.changed} changed
        </p>
        <div className={card}>
          <table>
            <thead>
              <tr>
                <th>kind</th>
                <th>arrived</th>
                <th>record</th>
              </tr>
            </thead>
            <tbody>
              {shown.records.map((each) => (
                <tr key={each.revision}>
                  <td>{each.kind}</td>
                  <td>{each.arrived}</td>
                  <td>
                    <a href={address.kinds(pod, { record: each.record })}>
                      Open
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }
  if ("record" in read) {
    const { record, imports } = read;
    const revisions = record.revisions ?? [];
    return (
      <>
        <Back pod={pod} titles={titles} />
        {record.entry !== null && (
          <p>
            <a href={address.entry(pod, record.entry)}>Its entry</a>
          </p>
        )}
        <h1>{recordTitle(record.kind)}</h1>
        <p className={muted}>
          {record.current === null ? "no current version" : "current"} ·{" "}
          {revisions.length === 1
            ? "one revision"
            : `${revisions.length} revisions`}
        </p>
        <div className={card}>
          <table>
            <thead>
              <tr>
                <th>written</th>
                <th>from</th>
              </tr>
            </thead>
            <tbody>
              {revisions.map((revision) => (
                <tr key={revision.id}>
                  <td>{cell(revision.written)}</td>
                  <td>
                    <Documents
                      pod={pod}
                      documents={revision.documents}
                      imports={imports}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {record.judgments.length > 0 && (
          <div className={card}>
            <h2>Judgments</h2>
            <table>
              <thead>
                <tr>
                  <th>verdict</th>
                  <th>when</th>
                  <th>stands</th>
                </tr>
              </thead>
              <tbody>
                {record.judgments.map((judgment) => (
                  <tr key={judgment.id}>
                    <td>{cell(verdictName(judgment.verdict))}</td>
                    <td>{cell(judgment.at)}</td>
                    <td>{judgment.stands ? "yes" : "no"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  }
  if ("entry" in read) {
    const { entry, imports, said, failed } = read;
    const { tags, from } = namedBy(entry, said);
    return (
      <>
        <Back pod={pod} titles={titles} />
        <p>
          <a href={address.kinds(pod, { kind: entry.kind })}>
            {kindsTitle(entry.kind)}
          </a>
        </p>
        <h1>{entryName(entry, said, entry.kind)}</h1>
        <p className={muted}>
          {[
            cell(entry.status),
            cell(entry.date),
            entry.sources === 1 ? "one record" : `${entry.sources} records`,
            ...tags,
          ].join(" · ")}
        </p>
        <NotRead failed={failed === undefined ? [] : [failed]} />
        <div className={card}>
          <table>
            <thead>
              <tr>
                <th>name</th>
                <th>lead</th>
                <th>status</th>
                <th>from</th>
              </tr>
            </thead>
            <tbody>
              {entry.members.map((member) => (
                <tr key={member.record}>
                  <td>
                    <a href={address.kinds(pod, { record: member.record })}>
                      {member.name ?? recordTitle(entry.kind)}
                    </a>
                  </td>
                  <td>{member.lead ? "lead" : "—"}</td>
                  <td>{cell(member.status)}</td>
                  <td>
                    <Documents
                      pod={pod}
                      documents={member.documents}
                      imports={imports}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {entry.kind === "lab-result" && (
          <TestLinks pod={pod} codes={entry.codes} said={said} />
        )}
        {read.panels !== undefined && <Panels pod={pod} panels={read.panels} />}
        <KindLinks pod={pod} kind={entry.kind} />
        <Credits from={[from]} />
      </>
    );
  }
  if ("kind" in read) {
    const { kind, entries, said, failed, next } = read;
    return (
      <>
        <p>
          <a href={address.kinds(pod)}>Entries by kind</a>
        </p>
        <h1>{kindsTitle(kind)}</h1>
        <KindLinks pod={pod} kind={kind} />
        <NotRead failed={failed === undefined ? [] : [failed]} />
        {entries.length === 0 ? (
          <p>None.</p>
        ) : (
          <div className={card}>
            <table>
              <thead>
                <tr>
                  <th>name</th>
                  <th>status</th>
                  <th>criticality</th>
                  <th>date</th>
                  <th>sources</th>
                  <th>tags</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entryAt(entry)}>
                    <td>
                      <a href={address.entry(pod, entryAt(entry))}>
                        {entryName(entry, said, kind)}
                      </a>
                    </td>
                    <td>{cell(entry.status)}</td>
                    <td>{cell(entry.criticality)}</td>
                    <td>{cell(entry.date)}</td>
                    <td>{entry.sources}</td>
                    <td>{cell(namedBy(entry, said).tags.join(", "))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Credits from={entries.map((entry) => namedBy(entry, said).from)} />
        {next !== undefined && (
          <p>
            <a href={address.kinds(pod, { kind, cursor: next })}>More</a>
          </p>
        )}
      </>
    );
  }
  return (
    <>
      <Back pod={pod} titles={titles} />
      <h1>Entries by kind</h1>
      <Kinds pod={pod} kinds={read.kinds} />
    </>
  );
}

/** The kinds a pod holds, each with how many entries and records, linking its entries. */
function Kinds({ pod, kinds }: { pod: string; kinds: readonly KindCount[] }) {
  const address = useAddress();
  const shown = kinds.filter(({ entries }) => entries > 0);
  if (shown.length === 0) return <p>Nothing here yet.</p>;
  return (
    <div className={card}>
      <table>
        <thead>
          <tr>
            <th>kind</th>
            <th>entries</th>
            <th>records</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ kind, entries, records }) => (
            <tr key={kind}>
              <td>
                <a href={address.kinds(pod, { kind })}>{kind}</a>
              </td>
              <td>{entries}</td>
              <td>{records}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * What a pod's page shows on a host with a store: the store's counts, review and latest imports; the lab changes
 * `find_changes` finds, when the pod holds medications and lab results; and each report's verdict against ClinVar, with
 * what the tables call each row, when it holds variant reports.
 */
export interface Stored {
  readonly kinds: readonly KindCount[];
  readonly review: readonly ReviewListed[];
  readonly imports: readonly ImportListed[];
  readonly changes: readonly CompactLabChange[];
  readonly agreement: readonly Agreement[];
  readonly said: readonly CodeSaid[];
  /** The table versions the pod was matched with that the app does not hold. */
  readonly unheld: readonly string[];
  /** What could not be read, with why: a page draws the rest. */
  readonly failed: readonly string[];
}

/** The most imports a pod's page lists, the newest. */
const IMPORTS = 10;

/**
 * Reads what a pod's page shows from the store's calls: the counts, review, newest imports and the table versions the
 * app does not hold at once, then what the kinds the pod holds call for, each as soon as it can be: the lab changes,
 * and the ClinVar rows with what the tables call them.
 */
export async function storedOf(api: PodApi, pod: string): Promise<Stored> {
  const [counts, review, imports, unheld] = await Promise.all([
    api.counts({ pod }),
    api.review({ pod }),
    api.imports({ pod, order: "desc", limit: IMPORTS }),
    api.unheldTables({ pod }),
  ]);
  const holds = (kind: string): boolean =>
    counts.kinds.some((each) => each.kind === kind && each.entries > 0);
  const failed: string[] = [];
  const noted = (what: string, error: unknown): void => {
    failed.push(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  };
  const none: { rows: readonly Agreement[]; said: Said } = {
    rows: [],
    said: { said: [] },
  };
  const [changes, agreement] = await Promise.all([
    holds("medication") && holds("lab-result")
      ? api
          .tool({ pod, tool: "find_changes" })
          .then(({ value }) => value as CompactLabChange[])
          .catch((error: unknown) => {
            noted("lab changes", error);
            return [];
          })
      : [],
    holds("variant") || holds("variant-interpretation")
      ? api
          .agreement({ pod })
          .then(async ({ rows }) => ({
            rows,
            said: await codesSaid(
              api,
              pod,
              rows.map(({ row }) => row),
            ),
          }))
          .catch((error: unknown) => {
            noted("reports against ClinVar", error);
            return none;
          })
      : none,
  ]);
  if (agreement.said.failed !== undefined) failed.push(agreement.said.failed);
  return {
    kinds: counts.kinds,
    review: review.items,
    imports: imports.items,
    changes: changes.filter(
      ({ direction }) => direction !== "not enough results",
    ),
    agreement: agreement.rows,
    said: agreement.said.said,
    unheld: unheld.versions,
    failed,
  };
}

/** The records a review item names, each linking its record page; the revisions, documents and profiles it names, each counted. */
function ReviewNames({
  pod,
  names,
}: {
  pod: string;
  names: ReviewListed["names"];
}) {
  const address = useAddress();
  const records = names
    .filter(({ is }) => is === "record")
    .map(({ iri }) => iri);
  const counted = new Map<string, number>();
  for (const { is } of names)
    if (is !== "record") counted.set(is, (counted.get(is) ?? 0) + 1);
  const others = [...counted].map(
    ([is, count]) => `${count} ${count === 1 ? is : `${is}s`}`,
  );
  if (names.length === 0) return <>—</>;
  return (
    <>
      {records.map((record, index) => (
        <span key={record}>
          {index > 0 && " · "}
          <a href={address.kinds(pod, { record })}>record {index + 1}</a>
        </span>
      ))}
      {others.length > 0 &&
        `${records.length > 0 ? " · " : ""}${others.join(" · ")}`}
    </>
  );
}

/** A pod's page on a host with a store: its kinds, what waits on review, and its latest imports, as rows. */
export function StoredPod({ pod, stored }: { pod: string; stored: Stored }) {
  const address = useAddress();
  const rowNamed = (row: Agreement) =>
    namedBy({ name: clinVarRow(row.row), codes: [row.row] }, stored.said);
  const unheld = stored.unheld.length;
  return (
    <>
      {unheld > 0 && (
        <p className={note}>
          This pod was matched with{" "}
          {unheld === 1
            ? "a reference table version"
            : `${unheld} reference table versions`}{" "}
          this app does not hold, and is matched without{" "}
          {unheld === 1 ? "it" : "them"}.
        </p>
      )}
      <Kinds pod={pod} kinds={stored.kinds} />
      {stored.review.length > 0 && (
        <div className={card}>
          <h2>To review</h2>
          <table className="review">
            <thead>
              <tr>
                <th>reason</th>
                <th>records</th>
              </tr>
            </thead>
            <tbody>
              {stored.review.map((item) => (
                <tr key={`${item.kind} ${item.about}`}>
                  <td>{item.kind}</td>
                  <td>
                    <ReviewNames pod={pod} names={item.names} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <NotRead failed={stored.failed} />
      {stored.changes.length > 0 && (
        <div className={card}>
          <h2>Lab changes</h2>
          <table className="changes">
            <thead>
              <tr>
                <th>test</th>
                <th>medication</th>
                <th>when</th>
                <th>direction</th>
                <th>mean before</th>
                <th>mean after</th>
                <th>unit</th>
              </tr>
            </thead>
            <tbody>
              {stored.changes.map((change) => {
                const test =
                  change.test.notation ??
                  notationOf(change.test.code) ??
                  change.test.code;
                return (
                  <tr key={change.key}>
                    <td>
                      <a
                        href={address.trend(pod, {
                          test,
                          medication:
                            change.medication.notation ??
                            change.medication.name,
                        })}
                      >
                        {change.test.name ?? test}
                      </a>
                    </td>
                    <td>{change.medication.name}</td>
                    <td>{`${change.kind} ${change.medication.date} (${change.medication.dateIs})`}</td>
                    <td>{change.direction}</td>
                    <td>{round(change.before.mean)}</td>
                    <td>{round(change.after.mean)}</td>
                    <td>{change.unit}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {stored.agreement.length > 0 && (
        <div className={card}>
          <h2>Reports against ClinVar</h2>
          <table className="agreement">
            <thead>
              <tr>
                <th>ClinVar row</th>
                <th>verdict</th>
                <th>report</th>
              </tr>
            </thead>
            <tbody>
              {stored.agreement.map((row) => (
                <tr key={`${row.report} ${row.origin}`}>
                  <td>{rowNamed(row).name}</td>
                  <td>{row.verdict}</td>
                  <td>
                    <a href={address.entry(pod, row.report)}>The report</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Credits from={stored.agreement.map((row) => rowNamed(row).from)} />
        </div>
      )}
      {stored.imports.length > 0 && (
        <div className={card}>
          <h2>Imports</h2>
          <table>
            <thead>
              <tr>
                <th>import</th>
                <th>kind</th>
                <th>adapter</th>
                <th>added</th>
                <th>changed</th>
              </tr>
            </thead>
            <tbody>
              {stored.imports.map((each) => (
                <tr key={each.id}>
                  <td>
                    <a href={address.kinds(pod, { import: each.id })}>
                      {importName(each)}
                    </a>
                  </td>
                  <td>{each.kind}</td>
                  <td>{cell(each.adapter)}</td>
                  <td>{each.added}</td>
                  <td>{each.changed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
