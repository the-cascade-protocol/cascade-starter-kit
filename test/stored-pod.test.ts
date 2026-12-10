import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linksOf, screens, textOf } from "./render.js";

// A pod's page on a host that keeps a store (the-cascade-protocol/cascade-runtime-js#1124): the store's counts, review
// and imports as rows, names the store's own.

const drawn = await screens<{
  storedPod(props: object, held?: object[]): string;
  kindsScreen(value: object, held?: object[]): string;
}>(`
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { HostProvider } from "./api.tsx";
import { KindsScreen, StoredPod } from "./kinds.tsx";

const host = { api: {}, about: {}, samples: [] };
export const storedPod = (props, held = []) =>
  renderToStaticMarkup(
    <HostProvider value={host}>
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              id: "root",
              path: "/",
              loader: () => null,
              element: <Outlet />,
              children: [{ path: "*", element: <StoredPod {...props} /> }],
            },
          ],
          {
            initialEntries: ["/pod"],
            hydrationData: { loaderData: { root: { pods: [], people: [], held: { held } } } },
          },
        )}
      />
    </HostProvider>,
  );
export const kindsScreen = (value, held = []) =>
  renderToStaticMarkup(
    <HostProvider value={host}>
      <RouterProvider
        router={createMemoryRouter(
          [
            {
              id: "root",
              path: "/",
              loader: () => null,
              element: <Outlet />,
              children: [
                { id: "kinds", path: "*", loader: () => null, element: <KindsScreen /> },
              ],
            },
          ],
          {
            initialEntries: ["/pods/x/kinds"],
            hydrationData: {
              loaderData: {
                root: { pods: [], people: [], held: { held } },
                kinds: { value },
              },
            },
          },
        )}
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
      names: [
        { iri: "urn:a", is: "record" },
        { iri: "urn:b", is: "record" },
      ],
    },
    {
      kind: "source-went-back",
      about: "urn:cascade:finding:2",
      names: [
        { iri: "urn:a", is: "record" },
        { iri: "ni:///sha-256;revision", is: "revision" },
      ],
    },
  ],
  imports: [
    {
      id: "urn:cascade:import:1",
      kind: "import",
      started: "2025-03-29T18:45:04Z",
      label: "Harbourline download",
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
      medication: {
        name: "metformin 500 MG Oral Tablet",
        notation: "861007",
        date: "2024-04-15",
        dateIs: "end of use",
      },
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
  said: [
    {
      code: "https://identifiers.org/clinvar:1",
      name: "NM_1(G):c.1A>T",
      nameFrom: "urn:x:clinvar:2025-01",
    },
  ],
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

  it("lists what waits on review, each with links to the records it names, and the imports, as the store gives them", () => {
    const text = textOf(markup);
    assert.match(text, /To review/);
    assert.match(text, /possibly-same-medication/);
    assert.match(text, /Imports/);
    assert.match(text, /Harbourline download/);
    assert.match(text, /FHIR R4/);
    assert.deepEqual(
      linksOf(markup)
        .filter(({ href }) => href?.includes("record="))
        .map(({ text, href }) => [text, href]),
      [
        ["record 1", "/pods/alex-rivera/kinds?record=urn%3Aa"],
        ["record 2", "/pods/alex-rivera/kinds?record=urn%3Ab"],
        ["record 1", "/pods/alex-rivera/kinds?record=urn%3Aa"],
      ],
    );
    assert.match(
      text,
      /1 revision or profile/,
      "a name the record page does not open is counted, not linked",
    );
    assert.ok(
      linksOf(markup).some(
        ({ text, href }) =>
          text?.startsWith("Harbourline download") &&
          href === "/pods/alex-rivera/kinds?import=urn%3Acascade%3Aimport%3A1",
      ),
      "the import does not link its own page",
    );
  });

  it("shows no IRI", () => {
    assert.doesNotMatch(textOf(markup), /urn:|ni:|https?:\/\//);
  });

  it("links each lab change to its test's trend beside the medication, by their codes", () => {
    assert.ok(
      linksOf(markup).some(
        ({ text, href }) =>
          text === "Hemoglobin A1c" &&
          href === "/pods/alex-rivera/trend?test=4548-4&medication=861007",
      ),
      JSON.stringify(linksOf(markup)),
    );
  });

  it("credits once each series that named a row on it, and no series that named none", () => {
    const series = (name: string, credit: string) => ({
      iri: `urn:x:${name}`,
      label: name,
      credit,
      current: { iri: `urn:x:${name}:2025-01` },
      versions: [{ iri: `urn:x:${name}:2025-01` }],
    });
    const text = textOf(
      drawn.storedPod({ pod: "alex-rivera", stored }, [
        series("clinvar", "Names from ClinVar, NCBI."),
        series("loinc", "This material contains content from LOINC."),
      ]),
    );
    assert.equal(text.split("Names from ClinVar, NCBI.").length - 1, 1);
    assert.doesNotMatch(text, /LOINC/);
  });

  it("lists each lab change: its test, medication, when and which of its dates that is, direction and means", () => {
    const text = textOf(markup);
    for (const said of [
      "Lab changes",
      "Hemoglobin A1c",
      "metformin 500 MG Oral Tablet",
      "after stop 2024-04-15 (end of use)",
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

describe("An entry's page from its store · KindsScreen", () => {
  const loinc = {
    iri: "urn:x:loinc",
    label: "LOINC",
    credit: "This material contains content from LOINC.",
    current: { iri: "urn:x:loinc:2.80" },
    versions: [{ iri: "urn:x:loinc:2.80" }],
  };
  const value = {
    pod: "priya-natarajan",
    entry: {
      id: "urn:cascade:entry:k",
      kind: "lab-result",
      name: "K",
      status: "final",
      criticality: null,
      date: "2025-03-01",
      sources: 2,
      codes: ["http://loinc.org/rdf/2823-3"],
      members: [
        {
          record: "urn:cascade:record:1",
          lead: true,
          name: "Potassium",
          status: "final",
          version: "urn:v:1",
          documents: ["ni:///sha-256;one"],
        },
      ],
    },
    imports: [
      {
        id: "urn:cascade:import:1",
        kind: "import",
        started: "2025-03-29T18:45:04Z",
        label: "Harbourline download",
        adapter: "C-CDA",
        documents: ["ni:///sha-256;one"],
        added: 3,
        changed: 0,
      },
    ],
    said: [
      {
        code: "http://loinc.org/rdf/2823-3",
        name: "Potassium [Moles/volume] in Serum or Plasma",
        nameFrom: "urn:x:loinc:2.80",
      },
    ],
  };
  const markup = drawn.kindsScreen(value, [loinc]);

  it("is headed by the name the tables give the entry's code", () => {
    assert.match(
      markup,
      /<h1>Potassium \[Moles\/volume\] in Serum or Plasma<\/h1>/,
    );
  });

  it("names each record and the import its document came from, linking each, and shows no IRI", () => {
    const links = linksOf(markup).map(({ text, href }) => [text, href]);
    assert.ok(
      links.some(
        ([text, href]) =>
          text === "Potassium" &&
          href ===
            "/pods/priya-natarajan/kinds?record=urn%3Acascade%3Arecord%3A1",
      ),
      JSON.stringify(links),
    );
    assert.ok(
      links.some(
        ([text, href]) =>
          text === "Harbourline download, 2025-03-29T18:45:04Z" &&
          href ===
            "/pods/priya-natarajan/kinds?import=urn%3Acascade%3Aimport%3A1",
      ),
      JSON.stringify(links),
    );
    assert.doesNotMatch(textOf(markup), /urn:|ni:|https?:\/\//);
  });

  it("links a lab result's test to its trend", () => {
    assert.ok(
      linksOf(markup).some(
        ({ href }) => href === "/pods/priya-natarajan/trend?test=2823-3",
      ),
    );
  });

  it("credits the series that named it", () => {
    assert.match(textOf(markup), /This material contains content from LOINC\./);
  });

  it("says why the tables could not name it, and is headed by the entry's own name", () => {
    const unnamed = drawn.kindsScreen({
      ...value,
      said: [],
      failed: "codes: no tables",
    });
    assert.match(textOf(unnamed), /Not read/);
    assert.match(textOf(unnamed), /codes: no tables/);
    assert.match(unnamed, /<h1>K<\/h1>/);
  });
});

describe("A record's page from its store · KindsScreen", () => {
  const markup = drawn.kindsScreen({
    pod: "alex-rivera",
    record: {
      id: "urn:cascade:record:1",
      kind: "allergy",
      sourceRecordId: null,
      heads: ["ni:///sha-256;one"],
      current: { revision: "ni:///sha-256;one", version: "urn:v:1" },
      entry: "urn:cascade:entry:1",
      revisions: [
        {
          id: "ni:///sha-256;one",
          written: "2025-03-29T18:45:04Z",
          documents: [],
          follows: [],
        },
      ],
      judgments: [
        {
          id: "urn:cascade:judgment:1",
          verdict: "https://ns.cascadeprotocol.org/cascade#Same",
          by: null,
          at: "2025-03-29T18:45:05Z",
          stands: true,
        },
      ],
    },
    imports: [],
  });

  it("names each judgment's verdict by its plain name, and shows no IRI", () => {
    assert.match(textOf(markup), /same/);
    assert.doesNotMatch(textOf(markup), /urn:|ni:|https?:\/\//);
  });
});
