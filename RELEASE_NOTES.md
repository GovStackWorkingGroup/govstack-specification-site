# Release Notes

This file says what a developer does when the renderer's version goes up: the steps for releasing a version, and, for each version, the actions that maintainers, Building Block authors, renderer consumers and Pages publishers take to move to it. [CHANGELOG.md](CHANGELOG.md) lists every change in detail.

## Releasing a version

1. **Choose the number.** The renderer follows [Semantic Versioning](https://semver.org/). Until 1.0.0, the minor number marks changes that need action from anyone. The numbers go up as follows:
   - **Major:** a specification source that built before now fails, or the command line, the composite action's inputs or the build manifest change incompatibly.
   - **Minor:** the renderer accepts new source structures or renders more of them.
   - **Patch:** fixes only.
2. **Set the version** in `package.json` and `package-lock.json` together, without creating a tag yet:

   ```sh
   npm version <x.y.z> --no-git-tag-version
   ```

3. **Update [CHANGELOG.md](CHANGELOG.md).** Move the entries under *Unreleased* to a new `## <x.y.z> - <yyyy-mm-dd>` heading, and leave *Unreleased* empty above it.
4. **Add a section to this file** for the version, with the actions each kind of user takes, as for 0.2.0 below. Leave out a group that has nothing to do.
5. **Check the release** against the tests and every published specification:

   ```sh
   npm ci --ignore-scripts
   npm test
   npm run publish -- --output /absolute/path/to/scratch-site --base / --unofficial
   ```

   The publish run fetches each specification in `publish/specifications.yml` at its ref, then builds and checks it. Read the warnings in each `.generated/framework-*/publication.json`, and note in this file the ones Building Block authors need to act on.
6. **Commit and tag** on a branch, then merge into `main`:

   ```sh
   git commit -m "chore: release <x.y.z>"
   git tag -a v<x.y.z> -m "Release <x.y.z>"
   git push <remote> <branch> v<x.y.z>
   ```

   Push to the repository you publish the renderer from.
7. **Publish the site.** Where `PUBLISH_PAGES` is set, merging into `main` runs the Pages workflow and deploys the release. Check that the run in the **Actions** tab succeeded.
8. **Tell consumers** the full commit of the release, which they pin as `GOVSTACK_SITE_RENDERER_REF`, and point them to this file.

***

## Version 0.3.0

*Version date: 17 December 2026*

### Overview

The renderer now renders the Specification Framework as it stands on its `development` branch, after ARCH-ADR-7 was closed:

- the core and extensions move from `conformance-profiles/` to `modules/`, and extensions have a lifecycle status (ARCH-ADR-7);
- functionalities realise capabilities (ARCH-TDR-1);
- `terminology.yml` takes the one format set in GovStack Terminologies.

The Specification Framework itself is now published next to the Building Blocks, and the combined site can be published as an official GovStack beta at https://beta.specs.govstack.global/. Sources that still use `conformance-profiles/` render as before, with warnings, so nothing has to migrate at once.

### Renderer maintainers

- Run `npm ci --ignore-scripts` after pulling. Only the version in the lockfile changed.
- `publish/building-blocks.yml` is now `publish/specifications.yml`, with a `core_specifications` list next to `building_blocks`.
- A build is official (the default), `--unofficial` or `--beta`. The banner, preview label and crawler policy follow from `publication.unofficial` and `publication.beta`, and `check-built` and `test-served` check each mode's markers.

### Building Block authors

Migrating is optional in this version, but the warnings tell you what to change. To move a specification to the new layout:

1. **Modules.**
   - Move `conformance-profiles/<profile-id>/` to `modules/core/` for the core, and to `modules/extensions/<id>/` for each extension. The extension's folder name is its permanent id, in kebab-case, and cannot be `core`.
   - In each introduction's front matter, remove `type`: the folder now says whether a module is the core or an extension. The core keeps `title` and `description`, with no `id` or `status`. An extension declares `id`, `status` (`DRAFT` when missing), `title`, `description`, `requires`, and optionally `role` and `reference_architecture`.
2. **toc.yml.** Replace the `conformance-profiles` section with `modules`. List the core first, with the key `core`, then one subsection per extension with the key `extensions/<id>`, each with `introduction.md` first:

   ```yaml
   modules:
     - core:
         - introduction.md
         - functionalities/functionality-a.md
     - extensions/extension-b:
         - introduction.md
         - functionalities/functionality-b.md
   ```

   A `toc.yml` with both `modules` and `conformance-profiles` fails to build.
3. **Capabilities.** In each functionality's front matter, list in `realises` the ids of the capabilities it realises, as declared in `metadata.yml`. The home page then lists the functionalities under each capability. The warnings name a capability that nothing realises, a functionality that realises none, and an id that is not a capability in `metadata.yml`.
4. **Terminology.** Rewrite `terminology.yml` as a `terms` list in the format of GovStack Terminologies: each entry has `term`, `definition` and `urn`, and optionally `abbreviation`, `origin` (`adopted`, `adapted` or `govstack`), `source`, `notes` and `related`. The earlier `entry` list with `designation`, `description` and `designated_at` still renders, with a warning that gives the new field names. Other shapes (`entries`, `terminology`, a plain list of terms) now display their source with a warning.

After building, read `warnings` in `.generated/framework-*/publication.json`. It names each source line to correct.

The release was checked against every specification in `publish/specifications.yml`. All build and pass their checks; these warnings need action from their authors:

- **Specification Framework** (`development`): none.
- **Wallet** (`feat/v2.0`): 34 terms in `terminology.yml` have no `urn` key (add it, empty until term identifiers are defined), and 4 have no `definition`. `ADR/WALLET-TDR-2026-10-3.md` is not listed in `toc.yml`; it is published under *Resources* because `README.md` links to it.
- **Document Management** (`v0.6`): `terminology.yml` uses the earlier `entry` format. 15 requirements still declare `observability`, and 4 declare an `observability` that disagrees with their `interaction`.

### Renderer consumers

These steps apply to CI that pins the renderer or uses `action.yml`:

- **Pin the new commit.** Set `GOVSTACK_SITE_RENDERER_REF` to the full commit of the 0.3.0 release. The action's inputs are unchanged, and its builds stay unofficial previews.
- **Update anything that reads the build manifest (`publication.json`):** it records each extension's status and has a `beta` field next to `unofficial`.

### Pages publishers

- **The list moved.** Specifications are listed in `publish/specifications.yml`. Building Blocks go under `building_blocks`; core specifications, such as the Specification Framework, go under `core_specifications` and are published at `<base><id>/` instead of `<base>bb/<id>/`.
- **Official beta on a custom domain.** To publish at https://beta.specs.govstack.global/:
  1. Point a DNS `CNAME` record for the domain at `<owner>.github.io`. For GovStack this is already done.
  2. In **Settings → Pages**, set **Source** to **GitHub Actions**, enter the domain under **Custom domain**, and turn on **Enforce HTTPS** once the certificate is issued.
  3. In **Settings → Secrets and variables → Actions → Variables**, set `PUBLISH_PAGES` to `true`, `PAGES_DOMAIN` to `beta.specs.govstack.global` and `PAGES_BETA` to `true`.
  4. Optionally verify the parent domain in the organisation's **Settings → Pages → Verified domains**, so no other repository can claim it.

  The site is then built with the base `/` and published with the beta banner and a `robots.txt` that blocks crawlers. Set the variables before merging the release: without them, the merge deploys the unofficial preview at `/<repository>/`.
- **Forks** that set neither variable keep publishing the unofficial preview at `https://<owner>.github.io/<repository>/`.

***

## Version 0.2.0

*Version date: 24 November 2026*

### Overview

The renderer now renders the Specification Framework changes proposed for the Architecture Working Group meeting of 25 November 2026:

- conformance profiles (ARCH-ADR-7);
- options and conditional requirements (ARCH-ADR-6);
- the verification method that follows from `interaction` (ARCH-ADR-8).

It also publishes several Building Blocks to GitHub Pages as one site. The Wallet Building Block 2.0 draft is the first specification to use all three changes. Sources that still use `requirements/` render as before, with warnings, so nothing has to migrate at once.

### Renderer maintainers

- Use Node 24.11 or later, with npm. If your Node install has no npm, reinstall Node, or use `corepack npm@11.6.2`.
- Run `npm ci --ignore-scripts` after pulling. Only the version in the lockfile changed, but this keeps `node_modules` matched to it.
- The source model now lives in `adapters/framework-model.mjs`. Toc parsing, profiles, conditions, verification and YAML pages belong there. Rendering stays in `adapters/framework.mjs`.

### Building Block authors

Migrating is optional in this version, but the warnings tell you what to change. To move a specification to the new layout:

1. **Conformance profiles.**
   - Replace `requirements/` with `conformance-profiles/<profile-id>/functionalities/`, one folder per profile. The folder name is the profile's permanent id, in kebab-case.
   - Give each profile an `introduction.md` whose front matter declares `title`, `type` (`CORE` or `EXTENSION`), `description`, `requires`, and optionally `role` and `reference_architecture`. A specification has exactly one `CORE`.
   - Link every functionality of the profile from its introduction.
2. **toc.yml.** Replace the `requirements` section with `conformance-profiles`, one subsection per profile folder, with `introduction.md` first:

   ```yaml
   conformance-profiles:
     - core-profile:
         - introduction.md
         - functionalities/functionality-a.md
   ```

3. **Remove** the `conformance` and `extension` fields from functionality files, and the `extensions` block from `metadata.yml`. They are now ignored.
4. **Options.**
   - List options under their variation point's `options`, with `level: OPTION` and ids `n.m`.
   - Give a `key` to each option that other requirements name in `applies_when`, and an `extension` to each option met by claiming an extension profile.
   - Replace `option_of` and file-level `cardinality` with `select` on the variation point.
5. **Verification.**
   - Set `interaction` on every requirement except variation points, and remove `observability`.
   - Use `INTERNAL` only for what cannot be seen at any boundary, and list the evidence in `documentation`.
   - When any requirement declares `interaction`, the renderer uses the same verification model throughout the specification. A requirement without an interaction shows as *Unclassified* unless it is a variation point or an option verified through an extension.

Also check these behaviour changes, whether or not you migrate:

- **Root paths.** A link or image path starting with `/` now means the specification's root. A site built with `--base /bb/wallet/` turns `/assets/x.png` into `/bb/wallet/assets/x.png`. Write links to other Building Blocks or to `specs.govstack.global` as full `https://` URLs.
- **Folder entries.** A `toc.yml` entry ending in `/` names a folder relative to its section, so `resources: [tests/]` means `resources/tests/`. A missing folder now fails the build instead of being skipped.
- **Decision records.** A link to an unlisted Markdown page under `ADR/` publishes the record under *Resources* at `resources/adr/`. List other Markdown pages in `toc.yml`.
- **Terminology and references.** `terminology.yml` and `references.yml` render as readable pages. References can be flat or grouped by subject.
- **Former URLs.** Add mappings to `redirects` in the root `.gitbook.yaml` to preserve links when pages move. The renderer verifies that each target resolves to a published page, anchor, or support file.
- **Contracts and tests.** A URN in `contract` or `test`, such as `govstack:spec:bb:information-mediator`, is shown as text instead of a broken link.

After building, read `warnings` in `.generated/framework-*/publication.json`. It names each source line to correct.

### Renderer consumers

These steps apply to CI that pins the renderer or uses `action.yml`:

- **Pin the new commit.** Set `GOVSTACK_SITE_RENDERER_REF` to the full commit of the 0.2.0 release in the renderer repository you use. The action's inputs are unchanged.
- **Update anything that reads the build manifest (`publication.json`):**
  - `requirementCount` now includes options;
  - `profiles` lists the conformance profiles;
  - a generated page is marked `generated: true` and has no source file;
  - `.yml` pages have no legacy `.html` redirect.
- **Update anything that reads rendered requirement cards:**
  - options are `requirement-card option` elements nested inside their variation point's card;
  - conditions are labelled *Applies when*, *Applies when any of* and *Applies when all of*, instead of *Any of* and *All of*;
  - *Verification* is a new row.

### Pages publishers

- **Enable GitHub Actions once.** On a fork they start disabled: open the **Actions** tab and enable workflows.
- **Enable deployments.** In **Settings → Secrets and variables → Actions → Variables**, set `PUBLISH_PAGES` to `true` to enable deployment from `main` and the daily run.
- **Set the Pages source:** in **Settings → Pages**, set **Source** to **GitHub Actions**.
- **List the Building Blocks** in `publish/building-blocks.yml`. Each needs an `id`, `title`, `repository` and `ref`, and its repository must be public. A Building Block that fails its checks stops the whole deploy.
- **Check before merging.** Pull requests build and check every configured Building Block. Pushes to `main` and manual runs also build the site. With deployment enabled, the daily run starts at 04:17 UTC and the unofficial preview is published at `https://<owner>.github.io/<repository>/bb/<id>/`.
- **Publishing a Building Block change sooner.** Building Block repositories do not trigger the workflow, so their changes otherwise wait for the next daily run. To publish one sooner, go to **Actions → Publish specifications to GitHub Pages → Run workflow** on `main`.
- **Re-enabling the schedule.** GitHub disables a scheduled workflow after 60 days without activity in this repository. If that happens, re-enable it from the **Actions** tab.
