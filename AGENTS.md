# cascade-starter-kit — Agent Context

The contract is the runtime's: its exports, its guide (`guide/AGENTS.md` in the installed
package) and the vocabulary behind it. This repository reaches the runtime only
through what the installed package exports.

## The pin

- **One pin: `app/package.json` `dependencies["cascade-runtime"]`,** the
  `cascade-runtime-*.tgz` of a runtime-js `build-<sha>` pre-release. Every test
  and try/ run on it, installed once at the root, and a made app runs on it
  unless `create --tarball` names another.
- **It moves by pull request, by a local script,** never by hand on main.
- **Nothing reaches into the package:** no `cascade-runtime/dist/…`, no
  `@cascade-runtime/*`, no runtime-js workspace path. A need the exports do not
  meet is a runtime-js change first.

## The reverse check

- **A breaking runtime change pairs by `Depends-On:`.** Its runtime-js PR body
  carries `Depends-On: https://github.com/the-cascade-protocol/cascade-starter-kit/pull/N`
  (the full URL; the short `owner/repo#N` form is rejected); the check then
  runs that PR's head instead of main. The runtime PR merges first, then the
  pair here moves the pin onto the new build.
- **The pair here names the runtime PR back** (`Depends-On:
https://github.com/the-cascade-protocol/cascade-runtime-js/pull/N`).

## The freeze

- **runtime-js no longer holds copies of the moved files,** so a change to one
  is made here only.
- **The app runs on `cascade-runtime/app` and `cascade-runtime/vite`,** libraries it depends on: this runtime's
  own aid to app builders, which a conforming runtime need not provide. PodApi, its hosts,
  the server's handler, the page functions and the words every app says the same way are the
  runtime's, so a change to one is a runtime-js change first, with the pull request pair above. What stays
  here is the app's own: the screens, its tiles and their words (`app/said.ts`), the demo
  hospitals' glue (`app/server/demo-hospitals.ts`, `app/src/hosts/browser.ts`) and the scripts' helpers.

## The rules

- **Bad input is a refusal, never a plain `Error` that escapes.** The app and
  PodApi throw `Refusal` from `cascade-runtime` for input they turn down: it
  writes nothing and says why. Any other error says the app is broken, never
  that an input was bad. Refusals are tested once, as a table of each input and
  the reason it is refused.
- **Tests assert meaning, never bytes.** Nothing compares bytes or whole files,
  and a test never names a run-dependent thing (an import, an entry session, a
  revision) by IRI.
- **Fewer, better, faster tests.** One test per behaviour, on the smallest input
  that shows it; before adding one, change the test that already shows the
  behaviour. Build a pod or a dataset once and share it.
- **The template is TypeScript throughout.** `app/` is what a person gets: its
  pages are React, built by Vite, and every other file is a `.ts` that Node runs
  by type stripping, so the syntax is erasable only (`erasableSyntaxOnly`) and
  imports name `.ts` files. It imports only `cascade-runtime` (and its `app`, `vite`, `tools`, `fixtures`, `terms` and `published`),
  `@the-cascade-protocol/sandbox` and its own dependencies. The sandbox is not
  in `app/package.json`: here it resolves through the root's github
  devDependency, and `npm run build:create` bundles it into the template as
  `file:demo-hospital`. A made app never depends on git: `check/starter.ts`
  checks its lock. The root pins the packages it shares with the template
  (React, Vite, TypeScript) at the template's versions.

## create-cascade-app

- **No runtime dependency.** It loads a made app's tables and kits through
  that app's own `cascade-runtime/fixtures`, resolved from the app's folder
  once it is installed.
- A change to
  the chat or the MCP server is made in its add-on folder; the repository's
  suites see it through `build/app/` (`scripts/with-add-ons.mjs`), which
  `npm test`, `npm run typecheck` and `npm run test:browser` rebuild. An npm script it
  adds needs its line in `meta.help` and its item in its `AGENTS.part.md`
  under "The starter".

## Conventions

- Dependencies are pinned exactly.
- Conventional commits: `feat(app): ...`, `fix(try): ...`.
- No comment that restates a name, a type or another file.
