# GovStack specification renderer

One Astro/Starlight project renders GovStack specification sources with the
same branding, navigation, search, heading links, and verification tools. Each
kind of source has its own input adapter; the renderer is shared. Rendering must
not change normative meaning: adapters carry requirement text, identifiers, and
classifications through unchanged, and the canonical source repositories stay
authoritative.

## Profiles

| Profile | Input |
| --- | --- |
| `api-guide` | The API design guide: `SUMMARY.md`, Markdown, `rules.yaml`, and linter coverage |
| `framework` | A framework-format specification: `metadata.yml`, `authors.yml`, `toc.yml`, and Markdown |
| `purpose` | The GovStack Purpose Document: `metadata.yml`, `authors.yml`, `toc.yml`, Markdown chapters, the value register and the index of offerings |

Every profile requires an explicit source, either `--source` or the
`DOCS_SOURCE_ROOT` environment variable. There is no default, so a build cannot
silently pick up a different or dirty checkout.

## Modules, capabilities, options and verification

Framework sources can use the layout of the Specification Framework's ARCH-ADR-7, ARCH-TDR-1, ARCH-ADR-6 and ARCH-ADR-8. Sources that still use `requirements/` render as before, with warnings, so Building Blocks can migrate one at a time.

- **Core and extensions (ARCH-ADR-7).** `toc.yml` lists them under `modules`: the core first, with the key `core`, then one subsection per extension, with the key `extensions/<id>`. Each subsection lists `introduction.md` first, and its pages resolve relative to `modules/core/` or `modules/extensions/<id>/`. Each introduction is served at its folder's route (`/modules/core/`, `/modules/extensions/<id>/`). The folder says whether a module is the core or an extension. The core's introduction has a `title` and a `description`. An extension's introduction declares its `id` (the folder name), lifecycle `status` (`DRAFT` when missing), `title`, `description`, `requires`, `role` and `reference_architecture`, which become a summary above the page, with whether the extension can be claimed. Functionality pages name their module, the home page lists the modules with each extension's status, and the sidebar groups each module with a Core or Extension badge that also names an extension's status until it is published. Generation fails unless the core comes first, `requires` names only extensions without cycles, and the core requires nothing. These are reported as warnings: a functionality's `conformance` and `extension` fields that disagree with its folder, an extension `id` that is not its folder name, an unknown `status`, a published extension that requires an unpublished one, a `type` field, an `id` or `status` on the core, a functionality missing from its introduction's links, and `metadata.yml` `extensions`.
- **Capabilities (ARCH-TDR-1).** The capabilities in `metadata.yml` are listed on the home page, each with the functionalities whose `realises` names it. A functionality page links to the capabilities it realises. A capability that nothing realises, a functionality in a module that realises none, and an unknown capability id are reported as warnings.
- **Conformance profiles (earlier drafts of ARCH-ADR-7).** A `conformance-profiles` section, with one subsection per profile folder and a `type` of `CORE` or `EXTENSION` in each introduction, still renders at `/conformance-profiles/<id>/`, with a warning that `modules` replaces it.
- **Options and conditions (ARCH-ADR-6).** Options listed under a variation point's `options` render as cards nested beneath it, with `select`, `key`, `extension` (linked to the profile that meets the option), `presented_by`, `applies_when` and `applies_when_all`. A generated *Options and conditions* page lists, for every option key and every extension profile used in a condition, the requirements that apply when it holds. Conditions link to it. Options count towards the requirement total. Structural rules (at least two options, `select.min`, `n.m` ids, no `interaction` on a variation point, the core meeting `min` without extensions) are reported as warnings.
- **Verification (ARCH-ADR-8).** A card identifies the boundary to test or the evidence to audit for `INTERNAL`. When any requirement declares `interaction`, requirements without it appear as unclassified, except variation points and options verified through an extension. The renderer warns about `observability` in that mode. It displays `observability` for specifications where no requirement declares `interaction`, such as the cross-functional requirements.

A local link or image path that starts with `/` resolves against the specification's root, and is published under the build's `--base`. With `--base /bb/wallet/`, `/assets/cover.svg` becomes `/bb/wallet/assets/cover.svg`, so a specification only ever refers to its own assets. A path that escapes the root fails.

A published page can link to an unlisted Markdown decision record under `ADR/`. The renderer adds the record to Resources at `resources/adr/` and follows its links to other decision records. Unlinked records stay outside the publication. Other Markdown pages must appear in `toc.yml`.

`toc.yml` entries ending in `/` publish that folder's files with a download index, relative to their section. The build fails if the folder is missing. `terminology.yml` and `references.yml` render as pages. `references.yml` supports both lists of citations and citations grouped by subject. Other YAML pages display their source.

`terminology.yml` follows GovStack Terminologies, *Structure of a Term entry*, *Machine-readable form*: a `terms` list, each entry with `term`, `definition` and `urn`, and optionally `abbreviation`, `origin` (`adopted`, `adapted` or `govstack`, the default), `source`, `notes` and `related`. Each term gets a heading, its notes are numbered *Note 1 to entry*, and a line under it gives the source (marked *modified* when adapted), links to the related terms and the URN, when set. Warnings report an entry without `term`, `definition` or a `urn` key, an unknown `origin`, an adopted or adapted term without `source`, and a related term that is not in the file. The earlier list of `entry` with `designation`, `description` and `designated_at` renders with a warning that gives the new field names; a file in neither format displays its source, with a warning.

The root `.gitbook.yaml` can map former URLs to published pages, anchors, and
support files. A page mapping from a directory-style URL emits a directory and an
`.html` alias. The mapping sets its explicit query values and fragment, with the
incoming URL supplying other query values and a fallback fragment.

## The purpose profile

`--profile purpose` renders the GovStack Purpose Document as a book for readers. `examples/purpose` is a small fictional source with everything the profile reads.

| Page | Source |
| --- | --- |
| Front page `/`, `short-version/` | Generated from the metadata, the chapters, the story, the register and the index |
| `introduction/`, `chapters/` | The Markdown pages of `toc.yml`. `README.md` is for contributors and is not published |
| `resources/value_propositions/` | `resources/value_propositions.yml`, the register: one row per value proposition, with what delivers it |
| `resources/offerings/` | The index: every offering, and its publications by kind |
| `for/<group>/` | One page per group, from the register and the tables in *Who we serve* and *Get involved* |

- **Data.** Offerings, publications and promises come only from the index, `resources/mock_index.yml`, until a GovStack index replaces it. `loadIndex` in `adapters/purpose-model.mjs` is the only function that knows its name and format. The chapters supply prose; no other page depends on the sections of *What we offer*.
- **Identifiers.** They match exactly, including the part after `#`, and `<name>` is a literal part. An offering delivers a value proposition if the register lists the offering or one of its publications. A `data-urn` element in a chapter becomes a link to its index entry; an address of `#` is a placeholder, shown as a link without a target.
- **Tags.** `{% hint style label %}`, `{% status value="in-development" %}`, `{% myths %}` with `{% myth claim %}`, and `{% stepper %}` with `{% step %}`, each alone on its line. Tags in code stay as written.
- **Generation fails**, naming the file and the identifier or line, for an identifier that the index lacks, a repeated `urn`, a publication whose `offering` is not an offering, a register entry without a required field or with an unknown group or status, and an unknown, malformed or unclosed tag.
- **Warnings** in the build manifest report where *What we offer* differs from the register or the index: a statement, a label, a promise, a name, or what the table links. The register and the index apply. A retired value proposition is not shown.

## OpenAPI references

Framework sources can opt into Scalar references with `api-references.yml`:

```yaml
references:
  - id: consultation
    page: resources/api-reference.md
    contract: api/openapi.yaml
    role: normative
  - id: birth-registration
    page: resources/api-examples/birth-registration.md
    contract: api/examples/birth-registration.openapi.yaml
    role: example
```

Each `page` identifies a Markdown page in the source navigation. On these pages,
the renderer replaces the prose with native Scalar, a short role label, download
links, and closed technical metadata. There is no iframe or repeated introductory
response. Examples stay inside the owning contract. A missing local dependency
fails the build. An optional `operationId` and successful `response` pair can
validate a published response example; `example` selects a named example for
that pair. These selection fields are not needed to render a contract.

`role` is explicit: `normative` labels a draft transport contract, while `example`
labels an illustrative binding that adds no conformance requirements. Both the
navigation and reference page retain that distinction. Response values remain
illustrative even on a normative contract page.

Scalar 1.76.4 and bundled contracts are served locally, including project-subpath
deployments. Contract references must resolve inside the source repository;
remote references and escaping symlinks are rejected. Source contract bytes stay
unchanged and every dependency contributes to the source digest. API execution,
AI chat, and telemetry are disabled; references follow the site's theme.
Sources without this configuration retain their existing pages and navigation.
Operation-level `x-*` metadata is collected for every Building Block, without
requiring Digital Registries extensions. Built-output checks verify the native
host, role label, collapsed metadata, and bundled contract digest.

## Local use

Use Node 24.11 or later. From this directory:

```sh
npm ci --ignore-scripts
npm run check -- --profile api-guide --source /absolute/path/to/api-design-guide
npm run preview -- --profile framework --source /absolute/path/to/specification --port 4336
```

`build`, `dev`, `generate`, `check:built`, and `test:served` accept the same
`--profile`, `--source`, `--output`, and `--base` options. Use the same source,
base and output when previewing or checking an existing build. A project subpath
works as follows:

```sh
npm run check -- --profile api-guide --source /absolute/path/to/api-design-guide --base /api-guide/ --output /absolute/path/to/scratch-output
```

All previews bind to loopback. `npm run publish` builds several specifications into one site; see [Publishing several specifications](#publishing-several-specifications).
`dev` generates source content once; regenerate after editing the authoritative
input. Use a static build plus `preview` to verify the Pagefind search index.

## Publishing several specifications

[`publish/specifications.yml`](publish/specifications.yml) lists the specifications to publish in two lists: `core_specifications`, such as the Specification Framework, and `building_blocks`. Each entry has an `id`, `title`, `repository` (`owner/name` on GitHub), `ref` (branch, tag or commit), an optional `description` and an optional `profile` (default `framework`). An `id` is unique across both lists, and a core specification cannot use `bb`. `npm run publish` builds them into one static site:

```text
<output>/index.html     landing page listing the specifications and the commit each was built from
<output>/<id>/          one site per core specification, built with the base <base><id>/
<output>/bb/<id>/       one site per Building Block, built with the base <base>bb/<id>/
```

Use a new or empty output directory. The publisher builds and checks every specification in a staging directory, as in `build` and `test-served`, and moves the complete site into the output directory after all checks pass. Any failure stops the run. Root paths in a specification resolve under its own folder. The landing page identifies local checkouts and marks any uncommitted changes when you build with `--sources`.

```sh
# Fetch each source at its ref, as CI does
npm run publish -- --output /absolute/path/to/site --base / --unofficial
# Or build from local checkouts named after each repository, such as ../bb-wallet
npm run publish -- --sources .. --output /absolute/path/to/site --base /
python3 -m http.server 4336 --directory /absolute/path/to/site
```

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) tests and builds the combined site on pull requests, pushes to `main`, and manual runs. To enable deployments from `main` and the daily run at 04:17 UTC, set the repository variable `PUBLISH_PAGES` to `true` and select **GitHub Actions** in **Settings → Pages → Source**. The unofficial site has each core specification at `https://<owner>.github.io/<repository>/<id>/` and each Building Block at `https://<owner>.github.io/<repository>/bb/<id>/`. The base is `/<repository>/`, or `/` for a `<owner>.github.io` repository. Specification repositories do not trigger the workflow: to publish a change before the next daily run, start the workflow on `main` from the Actions tab. To add a specification, add it to the list. Every repository in the list must be public.

Two more repository variables configure the GovStack beta at https://beta.specs.govstack.global/:

| Variable | Effect |
| --- | --- |
| `PAGES_DOMAIN` | The custom domain set in **Settings → Pages → Custom domain**, such as `beta.specs.govstack.global`. When it is set, the site is built with the base `/`, so core specifications are at `https://<domain>/<id>/` and Building Blocks at `https://<domain>/bb/<id>/`. A `CNAME` file is not needed: a Pages site deployed from Actions takes its domain from the settings. |
| `PAGES_BETA` | `true` builds the site with `--beta` (see [Beta deployments](#beta-deployments)) instead of `--unofficial`. |

To set up the beta, point a DNS `CNAME` record for the domain at `<owner>.github.io`, enter the domain in **Settings → Pages**, turn on **Enforce HTTPS** once the certificate is issued, and set `PUBLISH_PAGES`, `PAGES_DOMAIN` and `PAGES_BETA`. Verifying the parent domain in the organisation's **Settings → Pages** stops other repositories from claiming it. A fork without these variables keeps building the unofficial preview at its `github.io` path.

## Beta deployments

Pass `--beta` (or set `DOCS_BETA=1`) for an official GovStack preview, such as the beta at https://beta.specs.govstack.global/. Every page then carries a "Beta preview" banner with the specification version, which says that the pages are built from the specification repositories, may change before release, and links to the published specifications at https://specs.govstack.global/. The preview label becomes "Beta preview", pages keep `<meta name="robots" content="noindex, follow">`, and the site root gets the same `robots.txt` as an unofficial build, which crawlers read because a custom domain serves the site from the host root. `npm run publish -- --beta` also puts the banner on the landing page and writes `robots.txt` at the root of the combined site. `check-built` and `test-served` then require the banner and `robots.txt`. `--beta` and `--unofficial` cannot be combined.

## Unofficial deployments

Pass `--unofficial` (or set `DOCS_UNOFFICIAL=1`) when a build is published
outside the GovStack process. Every page then carries a non-dismissible
"Unofficial preview" warning banner that links to https://specs.govstack.global/,
the preview label becomes "Unofficial preview", every HTML page (including
legacy redirects and download indexes) gets `<meta name="robots" content="noindex, nofollow">`,
and the site root gets a `robots.txt` with `User-agent: *` and `Disallow: /`.
`check-built` and `test-served` then also require the banner, `nofollow`, and
`robots.txt`. Without the flag, output is unchanged.

Crawlers honour `robots.txt` only at a host root. On a GitHub Pages project
subpath (for example `/govstack-api-design-guide/`) the file is not consulted,
so the meta tag is the effective control there.

`--source-url <github blob root>` (or `DOCS_SOURCE_URL`) sets where the
`api-guide` profile points "Edit page" and linter links. It must be an `https://`
URL without query or fragment, and contain `/blob/`; the edit root swaps `/blob/`
for `/edit/`. The default is the `bb-template/api-design-guide` location.
Example deploy build for a guide that lives at the root of its own repository:

```sh
npm run check -- --profile api-guide --source /absolute/path/to/govstack-api-design-guide --base /govstack-api-design-guide/ --unofficial --source-url https://github.com/jeremi/govstack-api-design-guide/blob/main
```

## Tests

`npm test` runs the fixture tests. Four tests need an external checkout and are
skipped, with the reason printed, unless these variables are set:

| Variable | Meaning |
| --- | --- |
| `GOVSTACK_API_GUIDE_SOURCE_ROOT` | The API design guide source |
| `GOVSTACK_API_GUIDE_RENDERER_ROOT` | The frozen previous API guide renderer used as the parity reference |
| `GOVSTACK_FRAMEWORK_SOURCE_ROOT` | A framework-format specification source |
| `GOVSTACK_FRAMEWORK_RENDERER_ROOT` | The frozen previous framework renderer used as the parity reference |

## Consumers

- `bb-template/api-design-guide-site` is a thin wrapper. Its npm scripts call
  this CLI with `--profile api-guide --source ../api-design-guide --output dist`.
  It finds the renderer at `../../govstack-specification-site` or at
  `GOVSTACK_SITE_RENDERER`.
- Framework-format specifications call the CLI directly with
  `--profile framework --source <specification>`.
- The template's `specification-site/` directory is a thin framework wrapper
  that can be copied into a Building Block. It checks source-format and native
  Scalar compatibility before running the shared renderer.
- [`action.yml`](action.yml) provides a build-only composite GitHub Action.
  See [Building Block integration](docs/building-block-integration.md) for local
  setup, pinned CI consumption, and activation prerequisites.

## Not yet

The repository is available at
<https://github.com/jeremi/govstack-specification-site>. Consumers can pin a
published full commit; tagged releases are not required. The native Scalar
integration and composite action must be published before hosted consumers can
select them. A local checkout works through `GOVSTACK_SITE_RENDERER` meanwhile.

## Ownership and generated files

- `adapters/api-guide.mjs` reads the existing `SUMMARY.md`, Markdown,
  `rules.yaml`, and linter coverage contract without reclassifying its rules.
- `adapters/framework.mjs` treats root `README.md` and the pages listed in
  `toc.yml` as the complete page inventory, then reads functionality frontmatter
  and explicitly referenced support material.
- `adapters/purpose-model.mjs` reads and checks the data of the Purpose Document;
  `adapters/purpose.mjs` writes its pages. Its styles are in `src/styles/purpose.css`,
  which only this profile loads.
- `src/` owns the shared presentation. It contains no hand-maintained copies
  of either publication's prose or requirements.
- `scripts/publication.mjs` normalizes adapter output into a common manifest.
- `.generated/<profile>-<hash>/` is disposable renderer-owned scratch, where the hash is the first 12 hex characters of the SHA-256 of the canonical source path, so different sources never share a workspace. It holds the
  generated Markdown, support assets, adapter manifest, and `publication.json`.
- `dist/<profile>/` contains the independent static outputs. Builds for different
  profiles do not overwrite one another. Per-publication locks (keyed by profile and source path) protect generated
  workspaces; a shared lock serializes Astro's build workspace. Interrupted
  commands release their locks, and abandoned locks recover after their heartbeat expires.

Builds are checked in renderer-owned staging before copying to the requested
output, including outputs on another volume. Promotion preserves unrelated files
and refuses symlink destinations or obsolete HTML routes. Use a fresh output
directory when a publication intentionally removes a route.

The runtime content loader uses the manifest page allowlist. For framework
sources, a relative Markdown link must target root `README.md` or a page listed
in `toc.yml`; generation fails instead of silently adding another page.
Supporting HTML and redirects must also be declared explicitly. Generated
directories are ignored; change the input or generator rather than editing
generated content.
Starlight's Markdown processing includes the generated content directory, so
native heading permalinks and asides use the same transforms as ordinary docs.

Framework support files come from an explicit publication graph: page links,
images and reference definitions; raw HTML `href` and `src` attributes;
functionality `contract` and `test` values; and the source metadata downloads
`toc.yml`, `metadata.yml`, and `authors.yml`. A linked directory publishes its
allowed non-Markdown tree. Referenced YAML and JSON files add their local
`$ref` and `$dynamicRef` dependency closure. An `api-references.yml` contract
independently publishes its original source and local dependency closure as well
as the generated bundle; the configuration file itself is not a download.
Unreferenced repository files, including lockfiles and tooling, are not
published.

Hidden operational/configuration paths, including environment files, remain
excluded. Explicit `.well-known` publication assets and `.github` references
can be published. References or symlink aliases to excluded paths fail
generation. Static checks and output promotion also reject excluded paths,
including files left in an older output directory. Choose a fresh output rather
than deleting unrelated files.

## Adapter boundary

Each adapter exports `generateSite({ sourceRoot, siteRoot, base })` and returns
its source-derived manifest. `siteRoot` is the generated workspace, never the
authoritative source tree. The common manifest contains:

| Field | Meaning |
| --- | --- |
| `schemaVersion`, `profile` | Renderer schema and selected input adapter |
| `title`, `version`, `publicationKind` | Source identity; an unassigned formal kind stays null |
| `pages` | Source path, route, title, and source anchors for every permitted page |
| `sidebar` | Ordered navigation derived by the adapter |
| `supportFiles`, `supportIndexes`, `redirects` | Explicit support and compatibility output |
| `downloads` | Source/output mappings and labels for provenance links |
| `sourceRoot`, `sourceRevision`, `sourceDirty`, `sourceDigest` | Exact source location and snapshot provenance |
| `previewLabel`, `contentWidth`, `stylesheets`, `base` | Local presentation settings, separate from publication semantics |

The renderer labels its state **Local authoring preview** and adds `noindex`.
It does not assign a formal publication kind, issue requirement IDs or URNs,
map guide M/R notation to framework classifiers, or certify official compiler
compatibility. Existing requirement fields and documentation are retained by
the adapters. A framework `test` link identifies a reference, not a passed test.

## Checks

`npm run check` runs the tests, then Astro checks, a static build,
route/anchor/link/asset and Pagefind checks, then an isolated HTTP preview. The
HTTP checks request every page, validate downloads, 404 behavior, and structured
requirement totals. Browser QA covers search interaction, theme and mobile
behavior, diagrams, and heading-link spacing. Static checks alone do not
establish those interactions. Tests compare source bytes before and after
generation, with current Git state rather than a pinned session commit.

## License

The renderer is licensed under the [Apache License 2.0](LICENSE). The GovStack
logos in `src/assets/` belong to GovStack and are not covered by this license.
