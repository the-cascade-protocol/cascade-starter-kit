// A pod's entries by kind, as the store gives them (#1124): the kinds the pod holds with how many entries and records of
// each, one kind's entries a page at a time, or one entry with the records it joins. Rows in tables, as the store's
// calls give them; names are the records' own.
import type { LoaderFunctionArgs } from "react-router";
import { useAddress } from "./address.tsx";
import type { EntryListed, EntryShown, KindCount, PodApi } from "./api.tsx";
import { card, muted } from "./look.ts";
import { Back, screen, useApp, useRead } from "./screen.tsx";

/** What the screen shows: the kinds, one kind's page of entries, or one entry. */
type KindsAsked =
  | { readonly pod: string; readonly kinds: readonly KindCount[] }
  | {
      readonly pod: string;
      readonly kind: string;
      readonly entries: readonly EntryListed[];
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
    const { kind, entries, next } = read;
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
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <a href={address.kinds(pod, { entry: entry.id })}>
                        {entry.name ?? entry.id}
                      </a>
                    </td>
                    <td>{cell(entry.status)}</td>
                    <td>{cell(entry.criticality)}</td>
                    <td>{cell(entry.date)}</td>
                    <td>{entry.sources}</td>
                  </tr>
                ))}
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
  const shown = read.kinds.filter(({ entries }) => entries > 0);
  return (
    <>
      <Back pod={pod} titles={titles} />
      <h1>Entries by kind</h1>
      {shown.length === 0 ? (
        <p>Nothing here yet.</p>
      ) : (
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
      )}
    </>
  );
}
