// A pod's page, as a person reads it: the person's name, what the store says the pod holds (its kinds, what waits on
// review and the latest imports), and a way to bring in more, with the connection a hospital's sign-in is on in a box
// over it. Rows in tables, as the store's calls give them (#1124).
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useRevalidator, type LoaderFunctionArgs } from "react-router";
import { personName, Refusal, slug, type Person } from "cascade-runtime/app";
import { BRINGING, hospitalName } from "../said.ts";
import { useAddress } from "./address.tsx";
import { useHost, type ConnectionNow, type PodApi } from "./api.tsx";
import { type Stored, StoredPod, storedOf } from "./kinds.tsx";
import { Connection, SignIn, WorldDate } from "./hospitals.tsx";
import { buttonQuiet, card, note, row } from "./look.ts";
import { screen, useApp, useRead } from "./screen.tsx";

/** What a pod's page is drawn from: the store's calls, the hospitals' date, and the connection in a box over it. */
interface PodRead {
  readonly pod: string;
  readonly stored: Stored;
  /** The world's date the hospitals answer as of; none for everything they hold. */
  readonly asOf?: string;
  /** The hospital a record was just brought in from. */
  readonly from?: string;
  /** The connection whose box is over the page. */
  readonly connection?: ConnectionNow;
}

/**
 * The card that brings in more: the world's date the hospitals answer as of, a sign-in button per hospital holding the
 * demo person, and Find a hospital. It says nothing of what a hospital holds: nothing here asks it.
 */
function BringIn({
  empty,
  person,
  asOf,
  findHospital,
}: {
  empty: boolean;
  person: Person | undefined;
  asOf: string | undefined;
  findHospital: string;
}) {
  return (
    <div className={card}>
      <h2>{empty ? "Bring in records" : "Bring in more"}</h2>
      <p>Sign in at a hospital, see what it has, and bring it into this pod.</p>
      <WorldDate asOf={asOf} />
      <div className={row}>
        {(person?.at ?? []).map((hospital) => (
          <SignIn key={hospital.fhirBase} fhirBase={hospital.fhirBase}>
            Sign in at {hospitalName(hospital.name)}
          </SignIn>
        ))}
        <a className={buttonQuiet} href={findHospital}>
          Find a hospital
        </a>
      </div>
    </div>
  );
}

/** The pod's connection numbered `n` in the address, as `connection` gives it; none for no number, or one it has not. */
async function connectionAt(
  api: PodApi,
  pod: string,
  n: string | null,
): Promise<ConnectionNow | undefined> {
  if (n === null || !/^\d+$/.test(n)) return undefined;
  try {
    return await api.connection({ pod, connection: Number(n) });
  } catch (error) {
    if (error instanceof Error && error.name === "Refusal") return undefined;
    throw error;
  }
}

/**
 * Reads the pod the address names, with the connection its `connection` names in a box over it: while that connection
 * signs in, fetches or brings its record in, the page is busy with it, and once it failed where Try again can help, it
 * went wrong.
 */
export const podLoader = (api: PodApi) =>
  screen<PodRead>(async ({ params, request }: LoaderFunctionArgs) => {
    const pod = params.pod ?? "";
    // The pods are read beside the store's calls, not before them: a pod this app does not keep is refused by name,
    // whatever its store's calls said.
    const [{ pods }, stored, { asOf }, connection] = await Promise.all([
      api.pods(),
      storedOf(api, pod).catch((error: unknown) => ({ unread: error })),
      api.hospitals({}),
      connectionAt(
        api,
        pod,
        new URL(request.url).searchParams.get("connection"),
      ),
    ]);
    if (!pods.some(({ name }) => name === pod))
      throw new Refusal(`This app keeps no pod named ${pod}.`);
    if ("unread" in stored) throw stored.unread;
    const titles = new Map(pods.map(({ name, title }) => [name, title]));
    return {
      value: {
        pod,
        stored,
        ...(asOf !== undefined && { asOf }),
        ...(connection?.broughtIn
          ? { from: connection.row.name }
          : connection !== undefined && { connection }),
      } satisfies PodRead,
      title: personName(pod, titles),
      ...(connection !== undefined &&
        !connection.broughtIn &&
        !connection.settled && {
          busy: connection.step === "bringing in" ? BRINGING : "Signing in…",
        }),
      ...(connection?.retry === true && {
        failed: `the connection failed: ${connection.failed ?? connection.step}`,
      }),
    };
  });

/**
 * The connection `read` as it moves on: while it is under way, each change is drawn as it comes, and once it has
 * settled or brought its record in, the page is read again.
 */
function useFollowed(
  pod: string,
  read: ConnectionNow | undefined,
): ConnectionNow | undefined {
  const { api } = useHost();
  const { revalidate } = useRevalidator();
  const [now, setNow] = useState<{ of: ConnectionNow; now: ConnectionNow }>();
  useEffect(() => {
    if (read === undefined || read.settled) return;
    const stop = new AbortController();
    void (async () => {
      for (let wait: "change" | undefined; ; wait = "change") {
        const next: ConnectionNow = await api.connection({
          pod,
          connection: read.n,
          wait,
        });

        if (stop.signal.aborted) return;
        if (next.broughtIn === true) return revalidate();
        flushSync(() => setNow({ of: read, now: next }));
        if (next.settled) return revalidate();
      }
    })().catch(() => {
      if (!stop.signal.aborted) void revalidate();
    });
    return () => stop.abort();
  }, [api, pod, read, revalidate]);
  return now !== undefined && now.of === read ? now.now : read;
}

/** The pod the address names, as the store gives it. */
export function PodScreen() {
  const read = useRead<PodRead>();
  const { titles, people } = useApp();
  const address = useAddress();
  const connection = useFollowed(read.pod, read.connection);
  const records = read.stored.kinds.reduce(
    (sum, { records }) => sum + records,
    0,
  );
  return (
    <>
      <h1>{personName(read.pod, titles)}</h1>
      {read.from !== undefined && (
        <p className={note}>
          Brought in the record from {hospitalName(read.from)}.
        </p>
      )}
      <StoredPod pod={read.pod} stored={read.stored} />
      <BringIn
        empty={records === 0}
        person={people.find((each) => slug(each.name) === read.pod)}
        asOf={read.asOf}
        findHospital={address.hospitals(read.pod)}
      />
      {connection !== undefined && (
        <Connection
          key={connection.n}
          pod={read.pod}
          titles={titles}
          connection={connection}
        />
      )}
    </>
  );
}
