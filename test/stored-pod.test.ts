import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linksOf, screens, textOf } from "./render.js";

// A pod's page on a host that keeps a store (the-cascade-protocol/cascade-runtime-js#1124): the store's counts, review
// and imports as rows, names the store's own.

const drawn = await screens<{ storedPod(props: object): string }>(`
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { HostProvider } from "./api.tsx";
import { StoredPod } from "./kinds.tsx";

const host = { api: {}, about: {}, samples: [], store: true };
export const storedPod = (props) =>
  renderToStaticMarkup(
    <HostProvider value={host}>
      <RouterProvider
        router={createMemoryRouter([{ path: "*", element: <StoredPod {...props} /> }])}
      />
    </HostProvider>,
  );
`);

const stored = {
  kinds: [
    { kind: "allergy", records: 3, current: 3, entries: 2 },
    { kind: "condition", records: 0, current: 0, entries: 0 },
  ],
  review: [
    {
      kind: "possibly-same-medication",
      about: "urn:cascade:finding:1",
      names: ["urn:a", "urn:b"],
    },
  ],
  imports: [
    {
      id: "urn:cascade:import:1",
      kind: "import",
      started: "2025-03-29T18:45:04Z",
      adapter: "FHIR R4",
      documents: ["documents/one.json"],
      added: 3,
      changed: 0,
    },
  ],
  changes: [
    {
      key: "stop:1:2",
      kind: "after stop",
      medication: { name: "metformin 500 MG Oral Tablet", date: "2024-04-15" },
      test: { code: "http://loinc.org/rdf/4548-4", name: "Hemoglobin A1c" },
      unit: "%",
      direction: "up",
      before: { count: 3, mean: 6.6 },
      after: { count: 2, mean: 7.8 },
    },
  ],
  agreement: [
    {
      report: "urn:cascade:entry:r1",
      row: "https://identifiers.org/clinvar:1",
      origin: "urn:x:version",
      verdict: "differs",
    },
  ],
  said: [{ code: "https://identifiers.org/clinvar:1", name: "NM_1(G):c.1A>T" }],
  failed: [],
};

describe("A pod's page from its store · StoredPod", () => {
  const markup = drawn.storedPod({ pod: "alex-rivera", stored });

  it("lists each kind the pod has entries of, linking that kind's entries", () => {
    const kinds = linksOf(markup).filter(({ href }) =>
      href?.includes("/kinds?kind="),
    );
    assert.deepEqual(
      kinds.map(({ text, href }) => [text, href]),
      [["allergy", "/pods/alex-rivera/kinds?kind=allergy"]],
    );
  });

  it("lists what waits on review and the imports, as the store gives them", () => {
    const text = textOf(markup);
    assert.match(text, /To review/);
    assert.match(text, /possibly-same-medication/);
    assert.match(text, /urn:cascade:finding:1/);
    assert.match(text, /Imports/);
    assert.match(text, /FHIR R4/);
  });

  it("lists each lab change: its test, medication, when, direction and means", () => {
    const text = textOf(markup);
    for (const said of [
      "Lab changes",
      "Hemoglobin A1c",
      "metformin 500 MG Oral Tablet",
      "after stop 2024-04-15",
      "up",
      "6.6",
      "7.8",
    ])
      assert.ok(text.includes(said), `${said} is not in ${text}`);
  });

  it("lists each report against ClinVar: the row by the name the tables give it, the verdict, a link to the report", () => {
    const text = textOf(markup);
    for (const said of ["Reports against ClinVar", "NM_1(G):c.1A>T", "differs"])
      assert.ok(text.includes(said), `${said} is not in ${text}`);
    assert.ok(
      linksOf(markup).some(({ href }) =>
        href?.includes(encodeURIComponent("urn:cascade:entry:r1")),
      ),
    );
  });

  it("says what it could not read", () => {
    const text = textOf(
      drawn.storedPod({
        pod: "alex-rivera",
        stored: { ...stored, failed: ["lab changes: no store"] },
      }),
    );
    assert.match(text, /Not read/);
    assert.match(text, /lab changes: no store/);
  });

  it("lists no review and no imports when the store has none", () => {
    const text = textOf(
      drawn.storedPod({
        pod: "alex-rivera",
        stored: { ...stored, review: [], imports: [] },
      }),
    );
    assert.doesNotMatch(text, /To review/);
    assert.doesNotMatch(text, /Imports/);
  });
});
