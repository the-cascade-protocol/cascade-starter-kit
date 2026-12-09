// What the app's own pages say: the chart's geometry, and the words of its menus, forms and chat. What any app showing
// a pod says the same way is `cascade-runtime/app`'s.

import { day, listed, personName } from "cascade-runtime/app";

/** A point of a chart: a day, as a time, and a value. */
export interface Point {
  readonly time: number;
  readonly value: number;
}
/** A day marked across a chart. */
export interface Mark {
  readonly time: number;
  readonly kind: string;
  readonly text: string;
}
/** The size of a chart. */
export interface Size {
  readonly width: number;
  readonly height: number;
  readonly margin: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly radius: number;
}
/** Where times and values fall in a chart, as `plotOf` gives it. */
export interface Plot extends Size {
  readonly from: number;
  readonly to: number;
  readonly low: number;
  readonly high: number;
  x(time: number): number;
  y(value: number): number;
}

export const DAY_MS = 86_400_000;
export const timeOf = (text: string) =>
  Date.parse(`${String(text).slice(0, 10)}T00:00:00Z`);
export const dayAt = (time: number) => day(new Date(time).toISOString());
export const monthAt = (time: number) =>
  new Date(time).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
export const near = (n: number) => Math.round(n * 10) / 10;

/** Where a time and a value fall in a drawing of `size`, over the days and numbers of `points` and `marks`. */
export function plotOf({
  points,
  marks = [],
  size,
}: {
  points: readonly Point[];
  marks?: readonly Mark[];
  size: Size;
}): Plot {
  const { width, height, margin } = size;
  const times = [
    ...points.map(({ time }) => time),
    ...marks.map(({ time }) => time),
  ];
  let from = Math.min(...times);
  let to = Math.max(...times);
  if (from === to) {
    from -= DAY_MS;
    to += DAY_MS;
  }
  const values = points.map(({ value }) => value);
  let low = Math.min(...values);
  let high = Math.max(...values);
  const pad = (high - low) * 0.1 || Math.abs(low) * 0.1 || 1;
  low -= pad;
  high += pad;
  const across = width - margin.left - margin.right;
  const down = height - margin.top - margin.bottom;
  return {
    ...size,
    from,
    to,
    low,
    high,
    x: (time) => margin.left + ((time - from) / (to - from)) * across,
    y: (value) => margin.top + (1 - (value - low) / (high - low)) * down,
  };
}

export const SMALL: Size = {
  width: 240,
  height: 84,
  margin: { top: 8, right: 8, bottom: 8, left: 8 },
  radius: 3,
};
export const LARGE: Size = {
  width: 640,
  height: 280,
  margin: { top: 30, right: 36, bottom: 34, left: 60 },
  radius: 4,
};

/** `count` values from `from` to `to`, evenly. */
export const spread = (count: number, from: number, to: number) =>
  Array.from(
    { length: count },
    (_, at) => from + ((to - from) * at) / (count - 1),
  );

/** The id of the new-pod box's checkbox, and the name of the field it adds to whichever form makes the pod. */
export const ENCRYPT_BOX = "encrypt-pod";
export const ENCRYPT_FIELD = "encrypt";

/** A hospital's name as a person says it: `Cascade North Demo Hospital` is `Cascade North`. */
export const hospitalName = (name: string) =>
  name.replace(/ Demo Hospital$/, "");

/** What a connection's box says while it brings a record in. */
export const BRINGING = "Bringing the record in…";

/**
 * What the page says after a File menu item, from its address's `query`: `deleted=<n>`, how many pods went; `reset`,
 * that the pods `kits` are back; else undefined.
 */
export function didNote(
  query: { get(name: string): string | null; has(name: string): boolean },
  kits: readonly string[],
): string | undefined {
  const deleted = query.get("deleted");
  if (deleted !== null && /^\d+$/.test(deleted)) {
    const count = Number(deleted);
    return count === 0
      ? "There was no pod to delete."
      : `Deleted ${count} ${count === 1 ? "pod" : "pods"}.`;
  }
  if (query.has("reset"))
    return `Reset: ${listed(kits.map((kit) => personName(kit)))} ${kits.length === 1 ? "is" : "are"} back.`;
  return undefined;
}

/** The question a click on an "Ask about this" button for `context` sends at once; undefined for a kind it does not know. */
export function firstQuestion(
  context: { readonly kind?: string } | undefined,
): string | undefined {
  const questions: Readonly<Record<string, string>> = {
    finding: "What does this change show?",
    trend: "What does this trend show?",
    entry: "What is this, and where did it come from?",
  };
  return Object.hasOwn(questions, context?.kind as PropertyKey)
    ? questions[context!.kind!]
    : undefined;
}

/**
 * The questions an empty chat offers, as texts, in a fixed order, each only when the pod holds what answers it: "Find
 * anything interesting in this pod" when it holds any entry, "What are my active medications?" and "Which medications
 * have I stopped?" when it holds medications. `kinds` is what the store counts of each kind (#1124).
 */
export function suggestedQuestions(
  kinds: readonly { readonly kind: string; readonly entries: number }[],
): string[] {
  const has = (kind?: string) =>
    kinds.some(
      (each) => (kind === undefined || each.kind === kind) && each.entries > 0,
    );
  return [
    ...(has() ? ["Find anything interesting in this pod"] : []),
    ...(has("medication")
      ? ["What are my active medications?", "Which medications have I stopped?"]
      : []),
  ];
}
