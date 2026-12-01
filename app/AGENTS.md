# For an agent building on this app

To add a screen:

1. Give it an address in `addresses.ts`. A path that starts with none of
   `pods/`, `tables/` and `encrypted-pods/` also goes in `SCREENS` there, or
   a link to it loads the page again instead of moving in place.
2. Write it in a file of `src/`: its loader in `screen(…)`, its `…Screen` and
   its `…Page`, as above.
3. Give it a route in `App.tsx`, `leaf(path, loader, Screen)`, which gives it
   the steps and the shell. A step of its own is one more entry of `steps`.
4. An operation of PodApi it needs that the screens do not call yet: its line
   in `PodApi` of `src/api.tsx`. A new operation is a change to PodApi
   in the runtime (`cascade-runtime/app`), which carries its input's schema and
   its route; the Node target's typed client then knows its input and output,
   and the browser target calls it in the page.

Without Preflight, what Tailwind's docs assume is not so here: every `<button>`
starts as the accent button of `@layer base`, so a utility-styled button keeps
a 1 px accent border unless it says `border-0` or another `border-*`; `ul` and
`ol` keep their bullets and padding; `p`, `h3` and `dl` keep the browser's
margins and sizes. A semantic class the tests
select by must not be a utility's name (`grid`, `table`, `hidden`, `block`):
`.filter` on the pod page's filter box already collides, harmlessly because
the utility's variables are empty, and stays because the tests select it.

Stop the app's server
with Ctrl+C in its terminal, or by the process you started, never by killing
every Node process.

Before changing the app, read the full guide, the version matching the package
installed: `node_modules/cascade-runtime/guide/AGENTS.md`.

An app never:

- writes a pod's files, or reads them but through `ask`;
- parses Turtle: it asks a question instead;
- names a thing: it uses the guide's placeholders and the IRIs calls return;
- imports or claims what the person has not said is theirs.

## The starter

- `npm start` with `CASCADE_WORLD_DATE` set (`YYYY-MM-DD`, or an instant with
  its timezone) makes the demo hospitals answer with their records as they
  stood at the end of that day, and say so on their sign-in page; without it
  they answer with everything they hold. The variable is read once, when the
  app starts. While it runs, a pod's page and the page that finds a hospital say
  what the hospitals answer as of, and offer "Change the world's date"
  (`WorldDate` in `src/hospitals.tsx`), which moves the date, or takes it back
  to everything with Today; `/world-date?back=<path>` opens that form on the
  app's page at `path`. The next sign-in
  and bring-in answer as of it, and a connection's box says what its pull
  answered as of.
- `npm start` serves the demo hospitals on a loopback port of their own, which
  the console line `The demo hospitals are listening at http://127.0.0.1:<port>/`
  names, and the app reaches them over it, through the sandbox's
  `demoRemapFetch`; a hospital's sign-in page is at
  `http://127.0.0.1:<port>/<hospital>/authorize`.
  The records are the same, still named under `https://<hospital>.demo.invalid`.
  Another tool reaches a hospital only by sending a `Forwarded: host=<hospital>.demo.invalid`
  header; called directly, the port answers the sign-in page and a 404.

## WebMCP, the doors and the tiers

On both targets the page offers a browser agent the same tools on every screen, through the browser's
`document.modelContext` where it has one (`useTools` in `src/tools.ts`, mounted once in `App.tsx`; with none, the page
offers nothing). The tools are the whole of `TOOLS`, every tool by its tier:

- **free** tools run at once: the reads, and the `open_*` tools, which move the app in place through the router, as a
  click does, and answer once the screen they open is drawn.
- **ask** tools (`make_pod`, `check_tables`, `set_world_date`) show the page's own box (`useConfirm` in
  `src/confirm.tsx`), one at a time, which the chat's writes use too when it is added. Allow runs the write as the
  route's action, which reads the screen again; Cancel, or leaving the pod, answers `{ refused: "The person said no" }`
  and writes nothing.
- the **never** list (`NEVER` of `cascade-runtime/app`) is no tool in any door.

The list is one, whatever door offers it: WebMCP (`src/tools.ts`) offers every tool, and each add-on that is a door
(the chat, the MCP server) says below which it offers. The Node page
runs no PodApi, so it gets the reads from the server: `GET /tools` lists them and `POST /tools/<name>` runs
one (the handler's), while the browser target runs them in the page (`reads` of `src/hosts/browser.ts`).

To add a tool:

The list is `cascade-runtime/app`'s, so a tool is added there: a page tool (it moves the app, or writes after the
person's Allow) in `PAGE_TOOLS`, with the `kind` of act it takes (its tier follows) and `run(api, input, door)` calling
only PodApi's operations and moving through `door.open`; a read in `TOOLS` of `cascade-runtime/tools` or of
`cascade-runtime/app`. A write also needs an entry in `ACTIONS` in `src/confirm.tsx`. Every door then offers it.
