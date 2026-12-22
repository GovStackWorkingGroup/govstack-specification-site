# Changelog

All notable changes to the GovStack specification renderer are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- **Purpose profile.** `--profile purpose` renders the GovStack Purpose Document: a front page with the story as a cycle, a short version, the story and chapters with their `{% … %}` tags, the value propositions with what delivers them, the offerings and publications, and a page per group. Data comes from the value register and the index of offerings; warnings report where *What we offer* differs from them. `examples/purpose` is a fictional source. `check-built` refuses a raw `{%` outside code in this profile.
- **Profile stylesheets.** A profile can bring its own stylesheets, loaded after the shared ones. The purpose profile loads self-hosted IBM Plex Sans; the other profiles are unchanged.
- **Profile per published specification.** An entry of `publish/specifications.yml` can name its `profile`. The default is `framework`.

## 0.3.0 - 2026-12-17

This release renders the Specification Framework as it stands on its `development` branch, after ARCH-ADR-7 was closed: the core and extensions move from `conformance-profiles/` to `modules/`, extensions have a lifecycle status, functionalities realise capabilities (ARCH-TDR-1), and `terminology.yml` takes the one format set in GovStack Terminologies. The Wallet Building Block 2.0 draft and the Building Block template already use this layout. It also adds a beta build mode, so the combined site can be published as an official GovStack beta at https://beta.specs.govstack.global/.

### Added

- **Modules (ARCH-ADR-7).**
  - `toc.yml` accepts a `modules` section: the core first, with the key `core`, then one subsection per extension, with the key `extensions/<id>`. Pages resolve relative to `modules/core/` and `modules/extensions/<id>/`, and each introduction is served at its folder's route.
  - The folder says whether a module is the core or an extension; `type` is no longer read. An extension's `id`, `status`, `title`, `description`, `requires`, `role` and `reference_architecture` come from the front matter of its introduction.
  - An extension's page shows its status and whether it can be claimed. The home page's *Modules* table has a status column, and the sidebar badge names an extension's status until it is published.
  - Functionality pages name their module. The build manifest records each extension's status.
  - Generation fails when the core is not listed first, a key is neither `core` nor `extensions/<id>`, an extension id is not kebab-case or is `core`, or `toc.yml` has both `modules` and `conformance-profiles`.
  - Warnings report a functionality whose `conformance` or `extension` disagrees with its folder, an extension `id` other than its folder name, an unknown `status`, a published extension that requires an unpublished one, a `type` field, and an `id` or `status` on the core.
- **Capabilities (ARCH-TDR-1).** Each capability on the home page lists the functionalities that realise it, and functionality pages link to the capabilities they realise. Warnings report a capability that nothing realises and a functionality in a module that realises none.
- **Publishing the Specification Framework.** `publish/specifications.yml` has a `core_specifications` list next to `building_blocks`. A core specification is built under `<base><id>/` rather than `<base>bb/<id>/`, and the landing page lists it under *Core specifications*. The Specification Framework is listed, from its `development` branch.
- **Beta deployments.** `--beta` (or `DOCS_BETA=1`) builds an official GovStack preview: a "Beta preview" banner with the specification version and a link to specs.govstack.global, the preview label "Beta preview", and a `robots.txt` that disallows all crawlers. Pages keep `noindex, follow`. `npm run publish -- --beta` builds every specification this way, adds the banner to the landing page and writes `robots.txt` at the site root. `check-built` and `test-served` require the banner and `robots.txt`; `--beta` and `--unofficial` cannot be combined. The build manifest records `beta`.
- **Custom domain for GitHub Pages.** The Pages workflow reads two repository variables. `PAGES_DOMAIN` names the custom domain set in **Settings → Pages**, and the site is then built with the base `/`. `PAGES_BETA=true` builds with `--beta` instead of `--unofficial`. With both set, the site is published at https://beta.specs.govstack.global/.

### Changed

- `publish/building-blocks.yml` is renamed `publish/specifications.yml`, since it no longer lists only Building Blocks.
- **Terminology.** `terminology.yml` is read in the format GovStack Terminologies sets in *Structure of a Term entry*, *Machine-readable form*: a `terms` list of `term`, `abbreviation`, `definition`, `urn`, `origin`, `source`, `notes` and `related`.
  - Notes are numbered *Note 1 to entry*. The line under a term gives its source, marked *modified* when `origin` is `adapted`, a GovStack publication identifier as code, links to its related terms, and its URN when set.
  - Warnings report an entry without `term`, `definition` or a `urn` key, an unknown `origin`, an adopted or adapted term without `source`, and a related term that is not in the file.
  - The earlier list of `entry` with `designation`, `description` and `designated_at`, which Document Management 0.6 still uses, renders with a warning that gives the new field names. Other shapes (`entries`, `terminology`, a plain list of terms) are no longer read, and are shown verbatim with a warning.
- The *Capabilities* heading is left out of the home page when `metadata.yml` declares none.
- `conformance-profiles` still renders, with a warning that `modules` replaces it.
- Warnings about conditions say "extension" rather than "extension profile".

## 0.2.0 - 2026-11-24

This release renders the Specification Framework changes proposed for the Architecture Working Group meeting of 25 November 2026: conformance profiles (ARCH-ADR-7), options and conditional requirements (ARCH-ADR-6) and the removal of the `observability` classifier (ARCH-ADR-8). The Wallet Building Block 2.0 draft is the first specification to use all three. Specifications that still use `requirements/` render as before, with warnings, so that Building Blocks can migrate one at a time.

### Added

- **Conformance profiles (ARCH-ADR-7).**
  - `toc.yml` accepts a `conformance-profiles` section with one subsection per profile folder. The subsection's pages resolve relative to `conformance-profiles/<id>/`, and its `introduction.md` comes first.
  - Each profile's introduction is served at `/conformance-profiles/<id>/`, since the folder name is the profile id. A summary from its front matter (`type`, `description`, `requires`, `role`, `reference_architecture`) sits above it, along with the profiles it builds on and its number of functionalities.
  - Every functionality page names the conformance profile whose folder holds it, and its capabilities by title from `metadata.yml`.
  - The home page lists the profiles in a table: profile, id, type, what it builds on, description.
  - The sidebar groups each profile, with a Core or Extension badge.
  - The build manifest records each profile's id, type, title, `requires`, route and functionalities.
  - Generation fails when:
    - there is not exactly one `CORE` profile;
    - a `type` is neither `CORE` nor `EXTENSION`;
    - the core requires an extension;
    - `requires` names something that is not an extension profile, or forms a cycle;
    - a profile folder is not kebab-case, is listed twice, or does not list `introduction.md` first.
  - Warnings report:
    - functionalities that a profile's introduction does not link to, or that it links to in another profile;
    - pages outside a profile's `functionalities/` folder;
    - a remaining `requirements` section;
    - ignored `conformance` and `extension` fields, and an ignored `extensions` block in `metadata.yml`.
- **Options and conditional requirements (ARCH-ADR-6).**
  - Options listed under a variation point's `options` render as cards nested beneath it, each with its own id (such as `30.1`), level `OPTION`, key, badges, verification and test.
  - A variation point shows its selection ("Meet at least *min* of its *n* options", plus *max* when set).
  - An option met by claiming an extension links to that profile.
  - `presented_by`, `applies_when` and `applies_when_all` (on a requirement, or on a functionality as a whole) show their keys, each linked to the key's view.
  - A generated *Options and conditions* page is the "views by key" of ARCH-ADR-6. For every option key and every extension profile named in a condition, it lists the requirements that apply when it holds, grouped by functionality, with the option and its variation point at the top. It is in the sidebar under *Conformance profiles*.
  - Options count towards the requirement total that the served checks compare.
  - Warnings report:
    - variation points with fewer than two options, an invalid `select`, or an `interaction`, `test` or `api_operation_id`;
    - options without level `OPTION`, or with nested `select` or `options`;
    - option ids not numbered `n.m` after their variation point;
    - core variation points that cannot meet `min` without an extension;
    - duplicate keys;
    - conditions naming an unknown key or profile;
    - options met by an unknown extension or declaring their own interaction, operation, or test while met by an extension;
    - `option_of`.
- **Verification method (ARCH-ADR-8).** A requirement with an `interaction` identifies the boundary to test or the evidence to audit for `INTERNAL`. Variation points count the options that pass. Options met by claiming an extension use the extension's tests. Other requirements without a verification method appear as unclassified.
- `toc.yml` entries ending in `/` publish that folder's files, relative to their section, with a download index and a sidebar link. A listed folder that does not exist fails the build.
- `terminology.yml` renders as a page with one heading per term. It shows the definition, abbreviation, notes, source, origin and related terms, and accepts both the `terms` (`term`/`definition`) and the `entry` (`designation`/`description`) forms. `references.yml` supports both flat and grouped citations. Other YAML pages display their source.
- Decision records: a Markdown page under `ADR/` that a published page links to is published under *Resources*, with a warning, and its links to other decision records are followed. Unlinked records are not published.
- Publishing several Building Blocks:
  - [`publish/building-blocks.yml`](publish/building-blocks.yml) lists the Building Blocks to publish: Wallet (`feat/v2.0`) and Document Management (`v0.6`).
  - [`scripts/publish.mjs`](scripts/publish.mjs) (`npm run publish`) builds and checks the full site in staging, then moves it into a new or empty output directory. The landing page shows the fetched revision or the local checkout and any uncommitted changes.
  - [`.github/workflows/pages.yml`](.github/workflows/pages.yml) runs the tests and builds every configured Building Block on pull requests, pushes to `main`, and manual runs. Setting `PUBLISH_PAGES` to `true` enables deployment from `main` and daily builds.
- Tests: [`tests/conformance-profiles.test.mjs`](tests/conformance-profiles.test.mjs) covers profiles, options, conditions, verification, folder entries, YAML pages, root paths and decision records with an abstract Building Block. [`tests/publish.test.mjs`](tests/publish.test.mjs) covers the publish list and landing page.
- README sections on conformance profiles, options and verification, and on publishing several Building Blocks.
- [`RELEASE_NOTES.md`](RELEASE_NOTES.md), with the steps for releasing a version of the renderer and the actions each kind of user takes when moving to it.

### Changed

- Version 0.2.0, up from 0.1.0.
- A local link or image path starting with `/` resolves against the specification's root and is published under the build base. For example, `/assets/cover.svg` built with `--base /bb/wallet/` becomes `/bb/wallet/assets/cover.svg`. A path that escapes the root fails. Previously such paths were left unchanged and their targets were not published.
- The renderer displays legacy `observability` when no requirement in the specification declares `interaction`. Once a requirement declares `interaction`, the renderer reports any legacy `observability` with a warning.
- Conditions are labelled *Applies when*, *Applies when any of* and *Applies when all of*, instead of *Any of* and *All of*.
- The requirements introduction counts options, and mentions "Unnumbered draft" only when a requirement has no id. It no longer calls every requirement an authoring draft.
- Sidebar section labels replace hyphens with spaces, so the section reads *Conformance profiles*, not *Conformance-profiles*.
- The adapter's source model (toc parsing, profiles, conditions, verification and YAML pages) moved into [`adapters/framework-model.mjs`](adapters/framework-model.mjs).

### Fixed

- Former routes defined in `.gitbook.yaml` can continue to serve moved pages, including their links to anchors.
- Linked decision records use `resources/adr/` so both the canonical page and the source-shaped alias build on case-insensitive filesystems.
- Functionality pages with empty requirements retain their profile and capabilities.
- `toc.yml` with subsections under any section, and an empty section such as `resources:` with no entries, no longer crash generation.
- Folder entries such as `api/` and `tests/` no longer fail with `EISDIR`, so `bb-template` builds again.
- `terminology.yml` and `references.yml` are no longer published as raw YAML under a Markdown page. They no longer get an HTML redirect written in place of the YAML file.
- An empty `documentation:` field no longer renders the text "null".
- A functionality description written as a YAML block scalar no longer ends with a stray line break.
- A `contract` or `test` given as a URN, such as `govstack:spec:bb:information-mediator`, is shown as written instead of becoming a broken local link. A web URL links as written. This fixes the Document Management build.

## 0.1.0

First version: the shared Astro/Starlight renderer with the `api-guide` and `framework` profiles, native Scalar OpenAPI references, built-output and HTTP checks, and the composite build action.
