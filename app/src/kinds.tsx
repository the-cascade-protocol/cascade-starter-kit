// A pod's entries by kind, as the store gives them (#1124): the kinds the pod holds with how many entries and records of
// each, one kind's entries a page at a time, or one entry with the records it joins. Rows in tables, as the store's
// calls give them. A kind's entry is named by the first of its codes the current tables name, else by its records' own
// name, and tagged when that code, or with none the first of its codes the tables retire, is retired.
import type { LoaderFunctionArgs } from "react-router";
import { useAddress } from "./address.tsx";
import type {
  AgreementRow,
  CodeSaid,
  EntryListed,
  EntryShown,
  ImportListed,
  KindCount,
  LabChangeListed,
  PodApi,
  ReviewListed,
} from "./api.tsx";
import { card, muted } from "./look.ts";
import { Back, screen, useApp, useRead } from "./screen.tsx";

/** What the screen shows: the kinds, one kind's page of entries, or one entry. */
type KindsAsked =
  | { readonly pod: string; readonly kinds: readonly KindCount[] }
  | {
      readonly pod: string;
      readonly kind: string;
      readonly entries: readonly EntryListed[];
      readonly said: readonly CodeSaid[];
      readonly next?: string;
    }
  | { readonly pod: string; readonly entry: EntryShown };

export const kindsLoader = (api: PodApi) =>
  screen<KindsAsked>(async ({ params, request }: LoaderFunctionArgs) => {
    const pod = params.pod ?? "";
    const asked = new URL(request.url).searchParams;
    const entry = asked.get("entry");
    if (entry !== null) {
      const shown = (await api.entry({ pod, entry })) as EntryShown;
      return {
        value: { pod, entry: shown } satisfies KindsAsked,
        title: shown.name ?? "An entry",
      };
    }
    const kind = asked.get("kind");
    if (kind !== null) {
      const cursor = asked.get("cursor");
      const page = (await api.entries({
        pod,
        kind,
        ...(cursor !== null && { cursor }),
      })) as { entries: EntryListed[]; next?: string };
      return {
        value: {
          pod,
          kind,
          entries: page.entries,
          said: await codesSaid(
            api,
            pod,
            page.entries.flatMap(({ codes }) => codes),
          ),
          ...(page.next !== undefined && { next: page.next }),
        } satisfies KindsAsked,
        title: kind,
      };
    }
    const { kinds } = (await api.counts({ pod })) as {
      kinds: KindCount[];
    };
    return {
      value: { pod, kinds } satisfies KindsAsked,
      title: "Entries by kind",
    };
  });

/** What the current tables say of `codes`; none when the pod's tables cannot say. */
async function codesSaid(
  api: PodApi,
  pod: string,
  codes: readonly string[],
): Promise<CodeSaid[]> {
  if (codes.length === 0) return [];
  try {
    return (await api.codes({ pod, codes: [...codes] })).codes;
  } catch {
    return [];
  }
}

export const RETIRED = "Retired code";

/** An entry's name, by the first of `codes` the tables name, else its own; and its tags. */
export function namedBy(
  entry: { readonly name: string | null; readonly codes: readonly string[] },
  said: readonly CodeSaid[],
): { name: string | null; tags: string[] } {
  const of = new Map(said.map((each) => [each.code, each]));
  const known = entry.codes.map((code) => of.get(code));
  const naming = known.find((each) => each?.name !== undefined);
  const status = naming ?? known.find((each) => each?.retired !== undefined);
  return {
    name: naming?.name ?? entry.name,
    tags: status?.retired === undefined ? [] : [RETIRED],
  };
}

const round = (value: number): string =>
  Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "—";

const cell = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === "" ? "—" : value;

export function KindsScreen() {
  const read = useRead<KindsAsked>();
  const { titles } = useApp();
  const address = useAddress();
  const { pod } = read;
  if ("entry" in read) {
    const { entry } = read;
    return (
      <>
        <p>
          <a href={address.kinds(pod, { kind: entry.kind })}>{entry.kind}</a>
        </p>
        <h1>{entry.name ?? entry.id}</h1>
        <p className={muted}>
          {cell(entry.status)} · {cell(entry.date)} ·{" "}
          {entry.sources === 1 ? "one record" : `${entry.sources} records`}
        </p>
        <div className={card}>
          <table>
            <thead>
              <tr>
                <th>record</th>
                <th>lead</th>
                <th>name</th>
                <th>status</th>
                <th>documents</th>
              </tr>
            </thead>
            <tbody>
              {entry.members.map((member) => (
                <tr key={member.record}>
                  <td>
                    <code>{member.record}</code>
                  </td>
                  <td>{member.lead ? "lead" : "—"}</td>
                  <td>{cell(member.name)}</td>
                  <td>{cell(member.status)}</td>
                  <td>
                    {member.documents.map((document) => (
                      <div key={document}>
                        <code>{document}</code>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }
  if ("kind" in read) {
    const { kind, entries, said, next } = read;
    return (
      <>
        <p>
          <a href={address.kinds(pod)}>Entries by kind</a>
        </p>
        <h1>{kind}</h1>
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
                {entries.map((entry) => {
                  const { name, tags } = namedBy(entry, said);
                  return (
                    <tr key={entry.id}>
                      <td>
                        <a href={address.kinds(pod, { entry: entry.id })}>
                          {name ?? entry.id}
                        </a>
                      </td>
                      <td>{cell(entry.status)}</td>
                      <td>{cell(entry.criticality)}</td>
                      <td>{cell(entry.date)}</td>
                      <td>{entry.sources}</td>
                      <td>{cell(tags.join(", "))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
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
  readonly changes: readonly LabChangeListed[];
  readonly agreement: readonly AgreementRow[];
  readonly said: readonly CodeSaid[];
  /** What could not be read, with why: a page draws the rest. */
  readonly failed: readonly string[];
}

/** The most imports a pod's page lists. */
const IMPORTS = 10;

/** Reads what a pod's page shows from the store's calls. */
export async function storedOf(api: PodApi, pod: string): Promise<Stored> {
  const [counts, review, imports] = await Promise.all([
    api.counts({ pod }) as Promise<{ kinds: KindCount[] }>,
    api.review({ pod }) as Promise<{ items: ReviewListed[] }>,
    api.imports({ pod, limit: IMPORTS }) as Promise<{
      items: ImportListed[];
    }>,
  ]);
  const holds = (kind: string): boolean =>
    counts.kinds.some((each) => each.kind === kind && each.entries > 0);
  const failed: string[] = [];
  const noted =
    (what: string) =>
    (error: unknown): [] => {
      failed.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    };
  const [changes, agreement] = await Promise.all([
    holds("medication") && holds("lab-result")
      ? api
          .tool({ pod, tool: "find_changes" })
          .then(({ value }) => value as LabChangeListed[])
          .catch(noted("lab changes"))
      : [],
    holds("variant") || holds("variant-interpretation")
      ? api
          .agreement({ pod })
          .then(({ rows }) => rows as unknown as AgreementRow[])
          .catch(noted("reports against ClinVar"))
      : [],
  ]);
  return {
    kinds: counts.kinds,
    review: review.items,
    imports: imports.items,
    changes: changes.filter(
      ({ direction }) => direction !== "not enough results",
    ),
    agreement,
    said: await codesSaid(
      api,
      pod,
      agreement.map(({ row }) => row),
    ),
    failed,
  };
}

/** A pod's page on a host with a store: its kinds, what waits on review, and its latest imports, as rows. */
export function StoredPod({ pod, stored }: { pod: string; stored: Stored }) {
  const address = useAddress();
  return (
    <>
      <Kinds pod={pod} kinds={stored.kinds} />
      {stored.review.length > 0 && (
        <div className={card}>
          <h2>To review</h2>
          <table>
            <thead>
              <tr>
                <th>kind</th>
                <th>about</th>
                <th>records</th>
              </tr>
            </thead>
            <tbody>
              {stored.review.map((item) => (
                <tr key={`${item.kind} ${item.about}`}>
                  <td>{item.kind}</td>
                  <td>
                    <code>{item.about}</code>
                  </td>
                  <td>{item.names.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {stored.failed.length > 0 && (
        <div className={card}>
          <h2>Not read</h2>
          <ul className="failed">
            {stored.failed.map((each) => (
              <li key={each}>{each}</li>
            ))}
          </ul>
        </div>
      )}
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
              {stored.changes.map((change) => (
                <tr key={change.key}>
                  <td>{change.test.name ?? change.test.code}</td>
                  <td>{change.medication.name}</td>
                  <td>
                    {change.kind} {change.medication.date}
                  </td>
                  <td>{change.direction}</td>
                  <td>{round(change.before.mean)}</td>
                  <td>{round(change.after.mean)}</td>
                  <td>{change.unit}</td>
                </tr>
              ))}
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
                  <td>
                    {namedBy({ name: row.row, codes: [row.row] }, stored.said)
                      .name ?? row.row}
                  </td>
                  <td>{row.verdict}</td>
                  <td>
                    <a href={address.kinds(pod, { entry: row.report })}>
                      entry
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {stored.imports.length > 0 && (
        <div className={card}>
          <h2>Imports</h2>
          <table>
            <thead>
              <tr>
                <th>started</th>
                <th>kind</th>
                <th>adapter</th>
                <th>added</th>
                <th>changed</th>
              </tr>
            </thead>
            <tbody>
              {stored.imports.map((each) => (
                <tr key={each.id}>
                  <td>{cell(each.started)}</td>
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
