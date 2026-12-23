import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linksOf, screens, textOf } from "./render.js";

// A pod's page on a host that keeps a store (the-cascade-protocol/cascade-runtime-js#1124): the store's counts, review
// and imports as rows, names the store's own.

const drawn = await screens<{
  storedPod(props: object, held?: object[]): string;
  kindsScreen(value: object, held?: object[]): string;
  kindsLoader(api: object): (args: object) => Promise<unknown>;
  panelsOf(api: object, codes: string[]): Promise<unknown>;
  storedOf(
    api: object,
    pod: string,
  ): Promise<{ imports: { id: string }[]; unheld: string[] }>;
}>(`
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { HostProvider } from "./api.tsx";
import { KindsScreen, StoredPod } from "./kinds.tsx";
export { kindsLoader, panelsOf, storedOf } from "./kinds.tsx";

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
    {
      kind: "again-says-marked-wrong",
      about: "urn:cascade:judgment:1",
      names: [
        { iri: "urn:a", is: "record" },
        { iri: "ni:///sha-256;one", is: "document" },
        { iri: "ni:///sha-256;two", is: "document" },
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
  unheld: [],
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
        ["record 1", "/pods/alex-rivera/kinds?record=urn%3Aa"],
      ],
    );
    assert.match(
      text,
      /1 revision/,
      "a name the record page does not open is counted, not linked",
    );
    assert.match(
      text,
      /again-says-marked-wrong.*2 documents/,
      "the documents a review item names are counted as documents",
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

  it("says nothing of reference tables when the app holds every version the pod was matched with", () => {
    assert.doesNotMatch(textOf(markup), /reference table/);
  });

  for (const [unheld, said] of [
    [
      ["urn:x:map-2"],
      "This pod was matched with a reference table version this app does not hold, and is matched without it.",
    ],
    [
      ["urn:x:map-2", "urn:x:names-3"],
      "This pod was matched with 2 reference table versions this app does not hold, and is matched without them.",
    ],
  ] as const)
    it(`says the pod was matched with ${unheld.length} table version${unheld.length === 1 ? "" : "s"} the app does not hold`, () => {
      const text = textOf(
        drawn.storedPod({ pod: "alex-rivera", stored: { ...stored, unheld } }),
      );
      assert.ok(text.includes(said), text);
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
      linksOf(markup).some(
        ({ text, href }) =>
          text === "The report" &&
          href === "/pods/alex-rivera/kinds?entry=urn%3Acascade%3Aentry%3Ar1",
      ),
    );
  });

  it("names a ClinVar row the tables do not name by its ClinVar id", () => {
    const text = textOf(
      drawn.storedPod({ pod: "alex-rivera", stored: { ...stored, said: [] } }),
    );
    assert.match(text, /ClinVar 1 differs/);
    assert.doesNotMatch(text, /identifiers\.org/);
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

describe("What a pod's page reads from its store · storedOf", () => {
  /** A store whose pod holds an entry of each kind named, and `imports` imports, as the store pages them. */
  function storeOf(kinds: string[], imports = 0, unheld: string[] = []) {
    const called: string[] = [];
    const asked: object[] = [];
    const all = Array.from({ length: imports }, (_, at) => ({
      id: `urn:cascade:import:${at + 1}`,
      kind: "import",
      started: `2025-03-${String(at + 1).padStart(2, "0")}T00:00:00Z`,
      label: null,
      adapter: "FHIR R4",
      documents: [],
      added: 1,
      changed: 0,
    }));
    const api = {
      counts: () =>
        Promise.resolve({
          kinds: kinds.map((kind) => ({
            kind,
            records: 1,
            current: 1,
            entries: 1,
          })),
        }),
      review: () => Promise.resolve({ items: [] }),
      imports: (input: { order?: string; limit?: number; cursor?: string }) => {
        asked.push(input);
        const from = Number(input.cursor ?? 0);
        const limit = input.limit ?? 50;
        const listed = input.order === "desc" ? [...all].reverse() : all;
        return Promise.resolve({
          items: listed.slice(from, from + limit),
          ...(from + limit < all.length && { next: String(from + limit) }),
        });
      },
      unheldTables: () => Promise.resolve({ versions: unheld }),
      tool: ({ tool }: { tool: string }) => {
        called.push(tool);
        return Promise.resolve({ value: [] });
      },
      agreement: () => {
        called.push("agreement");
        return Promise.resolve({ rows: [] });
      },
      codes: () => Promise.resolve({ codes: [] }),
    };
    return { api, called, asked };
  }

  it("lists the pod's ten newest imports, newest first, asked of the store in one call", async () => {
    const { api, asked } = storeOf([], 12);
    const { imports } = await drawn.storedOf(api, "alex-rivera");
    assert.deepEqual(
      imports.map(({ id }) => id.slice("urn:cascade:import:".length)),
      ["12", "11", "10", "9", "8", "7", "6", "5", "4", "3"],
    );
    assert.deepEqual(asked, [{ pod: "alex-rivera", order: "desc", limit: 10 }]);
  });

  it("reads the table versions the pod was matched with that the app does not hold", async () => {
    const { api } = storeOf([], 0, ["urn:x:map-2"]);
    const { unheld } = await drawn.storedOf(api, "alex-rivera");
    assert.deepEqual(unheld, ["urn:x:map-2"]);
  });

  for (const [kinds, calls] of [
    [["medication", "lab-result"], ["find_changes"]],
    [["medication"], []],
    [["lab-result"], []],
    [["variant"], ["agreement"]],
    [["variant-interpretation"], ["agreement"]],
  ] as const)
    it(`for a pod of ${kinds.join(" and ")}, reads ${calls.length === 0 ? "neither the lab changes nor the reports against ClinVar" : calls[0] === "agreement" ? "the reports against ClinVar" : "the lab changes"}`, async () => {
      const { api, called } = storeOf([...kinds]);
      await drawn.storedOf(api, "alex-rivera");
      assert.deepEqual(called, calls);
    });
});

describe("An import's page from its store · KindsScreen", () => {
  const markup = drawn.kindsScreen({
    pod: "alex-rivera",
    import: {
      id: "urn:cascade:import:1",
      kind: "import",
      started: "2025-03-29T18:45:04Z",
      label: "Harbourline download",
      adapter: "FHIR R4",
      documents: ["documents/one.json"],
      added: 1,
      changed: 1,
      records: [
        {
          record: "urn:cascade:record:1",
          kind: "allergy",
          revision: "ni:///sha-256;one",
          arrived: "added",
        },
        {
          record: "urn:cascade:record:2",
          kind: "condition",
          revision: "ni:///sha-256;two",
          arrived: "changed",
        },
      ],
      notCarried: [],
      findings: [],
    },
  });

  it("is headed by the import's name, and says what it added and changed", () => {
    assert.match(
      markup,
      /<h1>Harbourline download, 2025-03-29T18:45:04Z<\/h1>/,
    );
    assert.match(textOf(markup), /an import · 1 added · 1 changed/);
  });

  it("lists each record it wrote by its kind and how it arrived, linking the record's page, and shows no IRI", () => {
    assert.deepEqual(
      linksOf(markup)
        .filter(({ href }) => href?.includes("record="))
        .map(({ href }) => href),
      [
        "/pods/alex-rivera/kinds?record=urn%3Acascade%3Arecord%3A1",
        "/pods/alex-rivera/kinds?record=urn%3Acascade%3Arecord%3A2",
      ],
    );
    const text = textOf(markup);
    assert.match(text, /allergy\s*added/);
    assert.match(text, /condition\s*changed/);
    assert.doesNotMatch(text, /urn:|ni:|https?:\/\//);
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

  it("links back to the person's pod and to the entries of its kind, by the kind's name", () => {
    const links = linksOf(markup).map(({ text, href }) => [text, href]);
    assert.ok(
      links.some(
        ([text, href]) =>
          text?.startsWith("Back to ") && href === "/pods/priya-natarajan/",
      ),
      JSON.stringify(links),
    );
    assert.ok(
      links.some(
        ([text, href]) =>
          text === "Lab results" &&
          href === "/pods/priya-natarajan/kinds?kind=lab-result",
      ),
      JSON.stringify(links),
    );
  });

  it("links each LOINC panel its test is in to the pod's results in that panel, by the panel's full code", () => {
    const panels = drawn.kindsScreen(
      {
        ...value,
        panels: {
          listed: [
            {
              code: "http://loinc.org/rdf/24326-1",
              notation: "24326-1",
              name: "Electrolytes panel",
            },
            { code: "http://loinc.org/rdf/24320-4", notation: "24320-4" },
          ],
          more: 0,
        },
      },
      [loinc],
    );
    const at = (code: string) =>
      `/pods/priya-natarajan/panel?${new URLSearchParams({ panel: code })}`;
    assert.deepEqual(
      linksOf(panels)
        .filter(({ href }) => href?.includes("/panel?"))
        .map(({ text, href }) => [text, href]),
      [
        ["Electrolytes panel", at("http://loinc.org/rdf/24326-1")],
        ["24320-4", at("http://loinc.org/rdf/24320-4")],
      ],
    );
    assert.doesNotMatch(markup, /In LOINC panels/, "an entry in no panel");
    assert.doesNotMatch(textOf(panels), /more\./, "no panel left out");
  });

  it("says how many panels it leaves out", () => {
    const cut = drawn.kindsScreen(
      {
        ...value,
        panels: {
          listed: [
            { code: "http://loinc.org/rdf/24326-1", notation: "24326-1" },
          ],
          more: 1234,
        },
      },
      [loinc],
    );
    assert.match(textOf(cut), /and 1,234 more\./);
  });

  it("reads the panels each code is in from the tables by its short code, lists each panel once by its full code, and counts the ones the tables leave out; a code the tables cannot read is in none", async () => {
    const asked: object[] = [];
    const placed = (n: string, label?: string) => ({
      code: `http://loinc.org/rdf/${n}`,
      notation: n,
      ...(label !== undefined && { about: { name: { label } } }),
    });
    const api = {
      table: (input: { code: string }) => {
        asked.push(input);
        if (input.code === "9999-9") return Promise.reject(new Error("none"));
        return Promise.resolve({
          facts: {
            panels: [
              {
                heldBy: {
                  total: 3,
                  panels: [
                    placed("24326-1", "Electrolytes panel"),
                    placed("24320-4"),
                  ],
                },
              },
            ],
          },
        });
      },
    };
    const read = await drawn.panelsOf(api, [
      "http://loinc.org/rdf/2823-3",
      "http://loinc.org/rdf/2951-2",
      "http://loinc.org/rdf/9999-9",
    ]);
    assert.deepEqual(asked, [
      { code: "2823-3" },
      { code: "2951-2" },
      { code: "9999-9" },
    ]);
    assert.deepEqual(read, {
      listed: [
        {
          code: "http://loinc.org/rdf/24326-1",
          notation: "24326-1",
          name: "Electrolytes panel",
        },
        {
          code: "http://loinc.org/rdf/24320-4",
          notation: "24320-4",
          name: undefined,
        },
      ],
      more: 2,
    });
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

  it("is headed by its kind's name", () => {
    assert.match(markup, /<h1>Allergy record<\/h1>/);
  });
});

describe("An entry's and a record's page when the pod's imports fill more than one page · kindsLoader", () => {
  /** 501 imports, as the store pages them; only the last, on the second page, brought in the document. */
  const imports = Array.from({ length: 501 }, (_, at) => ({
    id: `urn:cascade:import:${at + 1}`,
    kind: "import",
    started: "2025-03-29T18:45:04Z",
    label: at === 500 ? "Late download" : null,
    adapter: "FHIR R4",
    documents: at === 500 ? ["ni:///sha-256;late"] : [],
    added: 1,
    changed: 0,
  }));
  const api = {
    imports: ({ limit = 50, cursor }: { limit?: number; cursor?: string }) => {
      const from = Number(cursor ?? 0);
      return Promise.resolve({
        items: imports.slice(from, from + limit),
        ...(from + limit < imports.length && { next: String(from + limit) }),
      });
    },
    entry: () =>
      Promise.resolve({
        id: "urn:cascade:entry:1",
        kind: "allergy",
        name: "Penicillin",
        status: "active",
        criticality: null,
        date: null,
        sources: 1,
        codes: [],
        members: [
          {
            record: "urn:cascade:record:1",
            lead: true,
            name: "Penicillin",
            status: "active",
            version: "urn:v:1",
            documents: ["ni:///sha-256;late"],
          },
        ],
      }),
    record: () =>
      Promise.resolve({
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
            documents: ["ni:///sha-256;late"],
            follows: [],
          },
        ],
        judgments: [],
      }),
  };

  for (const asked of [
    "entry=urn%3Acascade%3Aentry%3A1",
    "record=urn%3Acascade%3Arecord%3A1",
  ])
    it(`the ${asked.split("=")[0]}'s page links the import on the second page its document came from`, async () => {
      const read = (await drawn.kindsLoader(api)({
        params: { pod: "alex-rivera" },
        request: new Request(`http://app/pods/alex-rivera/kinds?${asked}`),
      })) as { value: object };
      const markup = drawn.kindsScreen(read.value);
      assert.ok(
        linksOf(markup).some(
          ({ text, href }) =>
            text === "Late download, 2025-03-29T18:45:04Z" &&
            href ===
              "/pods/alex-rivera/kinds?import=urn%3Acascade%3Aimport%3A501",
        ),
        JSON.stringify(linksOf(markup)),
      );
      assert.doesNotMatch(textOf(markup), /one document/);
    });
});

describe("A kind's entries from its store · KindsScreen", () => {
  const value = {
    pod: "alex-rivera",
    kind: "allergy",
    entries: [
      {
        ref: "allergy@e:k3x9",
        name: "Penicillin",
        status: "active",
        criticality: "high",
        sources: 1,
      },
      { id: "urn:cascade:entry:2", name: "Latex", sources: 2 },
    ],
    said: [],
    next: "page-2",
  };
  const markup = drawn.kindsScreen(value);

  it("is headed by the kind's name", () => {
    assert.match(markup, /<h1>Allergies<\/h1>/);
  });

  it("links each entry by its reference, or by its full name when it has none, and shows the columns it was asked for", () => {
    const links = linksOf(markup);
    for (const [text, href] of [
      ["Penicillin", "/pods/alex-rivera/kinds?entry=allergy%40e%3Ak3x9"],
      ["Latex", "/pods/alex-rivera/kinds?entry=urn%3Acascade%3Aentry%3A2"],
    ])
      assert.equal(
        links.find((link) => link.text === text)?.href,
        href,
        JSON.stringify(links),
      );
    assert.match(
      markup,
      /Penicillin<\/a><\/td><td>active<\/td><td>high<\/td><td>—<\/td><td>1<\/td>/,
    );
  });

  it("links the next page when the store has more, whose address reads that page", async () => {
    const more = linksOf(markup).find(({ text }) => text === "More");
    assert.equal(
      more?.href,
      "/pods/alex-rivera/kinds?kind=allergy&cursor=page-2",
    );
    const asked: object[] = [];
    const api = {
      entries: (input: object) => {
        asked.push(input);
        return Promise.resolve({
          items: [{ ref: "allergy@e:k3x9", name: "Penicillin" }],
        });
      },
    };
    const read = (await drawn.kindsLoader(api)({
      params: { pod: "alex-rivera" },
      request: new Request(`http://app${more?.href ?? ""}`),
    })) as { title: string; value: { failed?: string } };
    assert.deepEqual(asked, [
      {
        pod: "alex-rivera",
        kind: "allergy",
        fields: ["id", "status", "criticality", "date", "sources", "codes"],
        cursor: "page-2",
      },
    ]);
    assert.equal(read.title, "Allergies");
    assert.equal(
      read.value.failed,
      undefined,
      "a row with no codes asks for none",
    );
  });

  it("links no next page on the last", () => {
    const last = { ...value, next: undefined };
    assert.ok(
      !linksOf(drawn.kindsScreen(last)).some(({ text }) => text === "More"),
    );
  });
});
