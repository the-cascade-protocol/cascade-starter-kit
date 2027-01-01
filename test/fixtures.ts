import assert from "node:assert/strict";
import { loadHospital, loadStories } from "@the-cascade-protocol/sandbox/node";
import {
  changesIn,
  type LabChange,
  openPod,
  type Pod,
  pullFiles,
  type Row,
} from "cascade-runtime";
import * as runtime from "cascade-runtime/app";
import { APP, importClaimingEveryProfile } from "./claiming.js";
import { pulled } from "./hospitals.js";

const app = await import(new URL("../../app/said.ts", import.meta.url).href);

/** What the tests read of the app's words: `cascade-runtime/app`'s, and the app's own (`didNote`, `suggestedQuestions`, ...). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const said: Record<string, any> = { ...runtime, ...app };

/** PodApi as the app builds it: how a test builds one. */
export type AppPodApi = ReturnType<typeof runtime.podApi>;
export function appPodApi(host: object): AppPodApi;
export function appPodApi<Api>(host: object): Api;
export function appPodApi(host: object): unknown {
  return runtime.podApi(host as never);
}

export const GROUPS = {
  iri: "urn:uuid:c1a6678c-2b4d-4287-b852-9039e6a71afd",
  label: "Example vaccine groups",
  licence: "http://creativecommons.org/publicdomain/zero/1.0/",
  publisher: "https://publisher.example/",
  credit: "Source: an example publisher",
  current: { iri: "ni:///v2", label: "2", issued: "2026-10-08T19:22:23Z" },
  versions: [
    { iri: "ni:///v2", label: "2", issued: "2026-10-08T19:22:23Z" },
    { iri: "ni:///v1", label: "1", issued: "2026-10-01T00:00:00Z" },
  ],
  checked: "2026-10-08T21:55:00Z",
  watched: { at: "2026-10-08T20:00:00Z", found: "nothing new" },
};

export interface Story {
  pod: Pod;
  /** The pod's lab result rows, as its store gives them. */
  labs: Row[];
  /** The pod's medication rows, as its store gives them. */
  medications: Row[];
  changes: LabChange[];
}

/** A store row's text and text-list columns as a `Row`: a lab result also carries a number (`rangeCount`) and a medication a yes or no (`listedAsTaken`), which no screen or test reads. */
function textColumns(row: object): Row {
  return Object.fromEntries(
    Object.entries(row).filter(
      (column): column is [string, string | readonly string[]] =>
        typeof column[1] === "string" ||
        (Array.isArray(column[1]) &&
          column[1].every((each) => typeof each === "string")),
    ),
  );
}

let built: Promise<Map<string, Story>> | undefined;

/** The five story patients' pods, brought in from North once and shared by the tests that need them. */
export function storyPods(): Promise<Map<string, Story>> {
  built ??= (async () => {
    const north = await loadHospital("cascade-north");
    const stories = new Map<string, Story>();
    for (const { patient } of await loadStories()) {
      const { pull } = await pulled(north, patient);
      const pod = await openPod(undefined, { app: APP });
      const imported = await importClaimingEveryProfile(
        pod,
        pullFiles(pull, "north"),
      );
      assert.equal("written" in imported, false, JSON.stringify(imported));
      const labs = [...pod.store!.labResults!()].map(textColumns);
      const medications = [...pod.store!.medicationHistory!()].map(textColumns);
      stories.set(patient, {
        pod,
        labs,
        medications,
        changes: changesIn(medications, labs, { limit: 20 }),
      });
    }
    return stories;
  })();
  return built;
}

/** Closes the story pods, if a test opened them. */
export async function closeStoryPods(): Promise<void> {
  for (const { pod } of (await built)?.values() ?? []) await pod.close();
}
