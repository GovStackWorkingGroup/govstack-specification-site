// Source model of a framework-format specification: toc.yml structure, the core and
// extensions (ARCH-ADR-7), capabilities (ARCH-TDR-1), options and conditions
// (ARCH-ADR-6), and the verification method that follows from a requirement's
// interaction (ARCH-ADR-8).
//
// Nothing here changes normative content. It reads front matter, checks the
// structural rules the renderer depends on, and reports the rest as warnings.

import path from 'node:path';

import GithubSlugger from 'github-slugger';
import YAML from 'yaml';

// The core and extensions live under modules/ (ARCH-ADR-7, as closed). Earlier drafts
// of the decision put them in conformance-profiles/, which still renders with a warning.
export const MODULE_SECTION = 'modules';
export const PROFILE_SECTION = 'conformance-profiles';
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROFILE_TYPES = new Set(['CORE', 'EXTENSION']);
export const LIFECYCLE_STATUSES = ['DRAFT', 'WITHDRAWN', 'CANDIDATE', 'ACCEPTED', 'PUBLISHED', 'DEPRECATED'];
const CORE_KEY = 'core';
const EXTENSION_KEY = /^extensions\/(.+)$/;

function assertSafeEntry(entry, where) {
  if (typeof entry !== 'string' || !entry.trim()) {
    throw new Error(`toc.yml: ${where}: every entry must be a file or folder name`);
  }
  if (path.posix.isAbsolute(entry) || entry.split('/').includes('..')) {
    throw new Error(`toc.yml: ${where}: entry must stay inside its section: ${entry}`);
  }
}

// Reads toc.yml into ordered sections. A section's items are pages, folders (an
// entry ending in "/"), titled subsections, or, under modules, one subsection per
// module (the core, then each extension) whose pages resolve relative to the
// module's folder. The legacy conformance-profiles section works the same way.
export function parseToc(toc) {
  const sections = [];
  const ordered = ['README.md'];
  const seen = new Set(ordered);
  const folders = [];
  const profiles = [];
  if (Object.hasOwn(toc, MODULE_SECTION) && Object.hasOwn(toc, PROFILE_SECTION)) {
    throw new Error(`toc.yml: list the core and extensions under ${MODULE_SECTION} only; ${PROFILE_SECTION} is its former name`);
  }
  const moduleSection = Object.hasOwn(toc, PROFILE_SECTION) ? PROFILE_SECTION : MODULE_SECTION;
  const layout = moduleSection === MODULE_SECTION ? 'modules' : 'profiles';
  const noun = layout === 'modules' ? 'module' : 'conformance profile';

  function entryItem(directory, entry, where) {
    assertSafeEntry(entry, where);
    const source = path.posix.join(directory, entry);
    if (entry.endsWith('/')) {
      const folder = source.replace(/\/+$/, '');
      folders.push(folder);
      return { kind: 'folder', source: folder };
    }
    if (seen.has(source)) throw new Error(`toc.yml: ${source} is listed twice`);
    seen.add(source);
    ordered.push(source);
    return { kind: 'page', source };
  }

  for (const [section, entries] of Object.entries(toc)) {
    if (entries === null || entries === undefined) {
      sections.push({ key: section, items: [] });
      continue;
    }
    if (!Array.isArray(entries)) throw new Error(`toc.yml: ${section} must be a list`);
    const items = entries.map((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        if (section === moduleSection) {
          throw new Error(
            `toc.yml: ${moduleSection} lists one subsection per ${noun} folder, not the page ${JSON.stringify(entry)}`,
          );
        }
        return entryItem(section, entry, section);
      }
      const names = Object.keys(entry);
      if (names.length !== 1 || !names[0].trim()) {
        throw new Error(`toc.yml: ${section}: a subsection has exactly one non-empty title`);
      }
      const [name] = names;
      const children = entry[name];
      if (!Array.isArray(children) || !children.length) {
        throw new Error(`toc.yml: ${section}: subsection ${name} has no pages`);
      }
      for (const child of children) {
        if (child && typeof child === 'object') {
          throw new Error(`toc.yml: ${section}: subsection ${name} contains another subsection; subsections are one level deep`);
        }
      }
      if (section !== moduleSection) {
        return {
          kind: 'group',
          label: name,
          items: children.map((child) => entryItem(section, child, `${section}/${name}`)),
        };
      }
      let id = name;
      let type;
      if (layout === 'modules') {
        const extension = EXTENSION_KEY.exec(name);
        if (name === CORE_KEY) {
          type = 'CORE';
          if (profiles.length) throw new Error(`toc.yml: ${MODULE_SECTION} lists the core first`);
        } else if (extension) {
          type = 'EXTENSION';
          id = extension[1];
          if (!KEBAB.test(id)) {
            throw new Error(`toc.yml: extension folder ${id} must be kebab-case; the folder name is the extension id`);
          }
          if (id === CORE_KEY) throw new Error(`toc.yml: ${name}: an extension cannot be named ${CORE_KEY}`);
        } else {
          throw new Error(`toc.yml: ${MODULE_SECTION} lists ${CORE_KEY} and extensions/<id>, not ${name}`);
        }
      } else if (!KEBAB.test(name)) {
        throw new Error(`toc.yml: conformance profile folder ${name} must be kebab-case; the folder name is the profile id`);
      }
      if (profiles.some((profile) => profile.id === id)) {
        throw new Error(`toc.yml: ${noun} ${name} is listed twice`);
      }
      if (children[0] !== 'introduction.md') {
        throw new Error(`toc.yml: ${noun} ${name} must list introduction.md first`);
      }
      const directory = path.posix.join(section, name);
      const profileItems = children.map((child) => entryItem(directory, child, directory));
      const pages = profileItems.filter((item) => item.kind === 'page').map((item) => item.source);
      profiles.push({ id, type, layout, directory, introduction: pages[0], pages });
      return { kind: 'profile', id, items: profileItems };
    });
    sections.push({ key: section, items });
  }
  if (layout === 'modules' && profiles.length && profiles[0].type !== 'CORE') {
    throw new Error(`toc.yml: ${MODULE_SECTION} lists the core first, under the key ${CORE_KEY}`);
  }
  return { sections, ordered, pageSources: new Set(ordered), folders, profiles, moduleSection, layout, noun };
}

// The profile that a page belongs to, by where its file is.
export function profileForSource(profiles, source) {
  return profiles.find((profile) => source.startsWith(`${profile.directory}/`));
}

function asList(value) {
  if (value === undefined || value === null || value === '') return [];
  return Array.isArray(value) ? value.map(String) : [String(value)];
}

// The front matter of a module's introduction: the folder says whether it is the core
// or an extension, the core is not declared, and an extension declares its id and
// lifecycle status (ARCH-ADR-7, ARCH-ADR-5).
function moduleDeclaration(profile, frontmatter, warnings) {
  const where = profile.introduction;
  if (frontmatter.type !== undefined) {
    warnings.push(`${where}: type is ignored; the folder of a module says whether it is the core or an extension`);
  }
  if (profile.type === 'CORE') {
    for (const field of ['id', 'status']) {
      if (frontmatter[field] !== undefined) warnings.push(`${where}: the core is not declared; ${field} is ignored`);
    }
    return { status: '' };
  }
  if (frontmatter.id === undefined || frontmatter.id === null || frontmatter.id === '') {
    warnings.push(`${where}: an extension declares its id, ${profile.id}, the name of its folder`);
  } else if (String(frontmatter.id) !== profile.id) {
    warnings.push(`${where}: id ${frontmatter.id} must be the name of the extension's folder, ${profile.id}; the folder name is used`);
  }
  let status = frontmatter.status === undefined || frontmatter.status === null || frontmatter.status === '' ? 'DRAFT' : String(frontmatter.status);
  if (!LIFECYCLE_STATUSES.includes(status)) {
    warnings.push(`${where}: status must be one of ${LIFECYCLE_STATUSES.join(', ')}, found ${status}`);
  }
  return { status };
}

// Completes each module from the front matter of its introduction and checks the
// rules of ARCH-ADR-7 that the rendered navigation and links depend on.
export function resolveProfiles(tocProfiles, pagesBySource, warnings) {
  const profiles = tocProfiles.map((profile) => {
    const page = pagesBySource.get(profile.introduction);
    const frontmatter = page.frontmatter;
    const modules = profile.layout === 'modules';
    const noun = modules ? 'module' : 'conformance profile';
    let type = profile.type;
    let status = '';
    if (modules) {
      ({ status } = moduleDeclaration(profile, frontmatter, warnings));
    } else {
      if (!PROFILE_TYPES.has(frontmatter.type)) {
        throw new Error(`${profile.introduction}: type must be CORE or EXTENSION, found ${JSON.stringify(frontmatter.type ?? null)}`);
      }
      type = frontmatter.type;
    }
    const functionalities = profile.pages.filter((source) => source !== profile.introduction);
    for (const source of functionalities) {
      if (!source.startsWith(`${profile.directory}/functionalities/`)) {
        warnings.push(`${source}: pages of a ${noun} other than its introduction belong in its functionalities/ folder`);
      }
    }
    if (!functionalities.length) warnings.push(`${profile.introduction}: ${noun} ${profile.id} lists no functionality`);
    return {
      ...profile,
      noun,
      title: page.title,
      type,
      status,
      description: typeof frontmatter.description === 'string' ? frontmatter.description.trim() : '',
      requires: asList(frontmatter.requires),
      role: frontmatter.role ? String(frontmatter.role) : '',
      referenceArchitecture: frontmatter.reference_architecture ? String(frontmatter.reference_architecture) : '',
      functionalities,
    };
  });
  if (!profiles.length) return profiles;
  const cores = profiles.filter((profile) => profile.type === 'CORE');
  if (cores.length !== 1) {
    const noun = profiles[0].layout === 'modules' ? 'core module' : 'CORE conformance profile';
    throw new Error(
      `toc.yml: a specification has exactly one ${noun}, found ${cores.length}${cores.length ? ` (${cores.map((profile) => profile.id).join(', ')})` : ''}`,
    );
  }
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  for (const profile of profiles) {
    if (profile.type === 'CORE' && profile.requires.length) {
      throw new Error(`${profile.introduction}: the core never depends on an extension, but requires ${profile.requires.join(', ')}`);
    }
    for (const id of profile.requires) {
      if (byId.get(id)?.type !== 'EXTENSION') {
        throw new Error(`${profile.introduction}: requires ${id}, which is not an extension${profile.layout === 'modules' ? '' : ' profile'} in toc.yml`);
      }
      // A published extension can always be claimed, so it requires only published ones.
      if (profile.status === 'PUBLISHED' && byId.get(id).status !== 'PUBLISHED') {
        warnings.push(`${profile.introduction}: a PUBLISHED extension requires only PUBLISHED extensions, but ${id} is ${byId.get(id).status}`);
      }
    }
  }
  const visiting = new Set();
  const done = new Set();
  function visit(profile, trail) {
    if (done.has(profile.id)) return;
    if (visiting.has(profile.id)) {
      throw new Error(`toc.yml: ${profile.layout === 'modules' ? 'extensions' : 'conformance profiles'} require each other in a cycle: ${[...trail, profile.id].join(' → ')}`);
    }
    visiting.add(profile.id);
    for (const id of profile.requires) visit(byId.get(id), [...trail, profile.id]);
    visiting.delete(profile.id);
    done.add(profile.id);
  }
  for (const profile of profiles) visit(profile, []);
  return profiles;
}

// Each functionality listed in an introduction's Functionalities table is a file of
// that module, and each file of the module is listed (ARCH-ADR-7, compiler checks).
export function checkProfileFunctionalityLinks(profile, linkedTargets, warnings) {
  const listed = new Set(linkedTargets.filter((target) => target.startsWith(`${profile.directory}/functionalities/`)));
  for (const target of linkedTargets) {
    if (/\/functionalities\/[^/]+\.md$/.test(target) && !target.startsWith(`${profile.directory}/`)) {
      warnings.push(`${profile.introduction}: links to ${target}, a functionality of another ${profile.noun}`);
    }
  }
  for (const source of profile.functionalities) {
    if (!listed.has(source)) warnings.push(`${profile.introduction}: does not link to its functionality ${source}`);
  }
}

// In the modules layout, a functionality's conformance and extension fields say again
// what the folder of its file says. The two must agree (ARCH-ADR-7); the official
// compiler fails when they do not, and this preview renders by the folder and warns.
export function checkFunctionalityModule(page, profile, warnings) {
  if (profile?.layout !== 'modules' || page.sourceName === profile.introduction) return;
  const { conformance = 'CORE', extension } = page.frontmatter;
  const hasExtension = extension !== undefined && extension !== null && extension !== '';
  if (!PROFILE_TYPES.has(conformance)) {
    warnings.push(`${page.sourceName}: conformance must be CORE or EXTENSION, found ${conformance}`);
  } else if (conformance !== profile.type) {
    warnings.push(`${page.sourceName}: conformance is ${conformance}, but the file sits in ${profile.directory}/; the two must agree`);
  }
  if (profile.type === 'EXTENSION' && conformance === 'EXTENSION' && String(extension ?? '') !== profile.id) {
    warnings.push(`${page.sourceName}: extension must be ${profile.id}, the folder the file sits in${hasExtension ? `, not ${extension}` : ''}`);
  }
  if (profile.type === 'CORE' && conformance !== 'EXTENSION' && hasExtension) {
    warnings.push(`${page.sourceName}: a core functionality names no extension, found ${extension}`);
  }
}

// The capabilities declared in metadata.yml and the functionalities that realise
// them (ARCH-TDR-1). Every capability is realised, and in the modules layout every
// functionality realises at least one capability.
export function collectCapabilities(metadata, functionalityPages, profiles, warnings) {
  const declared = Array.isArray(metadata.capabilities) ? metadata.capabilities : [];
  if (metadata.capabilities !== undefined && metadata.capabilities !== null && !Array.isArray(metadata.capabilities)) {
    warnings.push('metadata.yml: capabilities must be a list');
  }
  const capabilities = new Map();
  for (const capability of declared) {
    const id = capability?.id === undefined || capability?.id === null ? '' : String(capability.id);
    if (!id) {
      warnings.push(`metadata.yml: capability ${capability?.title ?? '(untitled)'} has no id`);
      continue;
    }
    if (capabilities.has(id)) {
      warnings.push(`metadata.yml: capability ${id} is declared twice`);
      continue;
    }
    capabilities.set(id, { ...capability, id, realisedBy: [] });
  }
  for (const page of functionalityPages) {
    const profile = profileForSource(profiles, page.sourceName);
    const realises = asList(page.frontmatter.realises);
    if (!realises.length && profile?.layout === 'modules' && capabilities.size) {
      warnings.push(`${page.sourceName}: realises no capability; every functionality realises at least one`);
    }
    for (const id of realises) capabilities.get(id)?.realisedBy.push(page);
  }
  if (functionalityPages.length) {
    for (const capability of capabilities.values()) {
      if (!capability.realisedBy.length) warnings.push(`metadata.yml: capability ${capability.id} is realised by no functionality`);
    }
  }
  return capabilities;
}

// All requirements of a functionality, with options flattened after their
// variation point, each with the anchor its card is rendered under.
export function flattenRequirements(requirements = []) {
  const flat = [];
  requirements.forEach((requirement, index) => {
    const anchor = `requirement-${index + 1}`;
    flat.push({ requirement, anchor, parent: undefined });
    (Array.isArray(requirement?.options) ? requirement.options : []).forEach((option, optionIndex) => {
      flat.push({ requirement: option, anchor: `${anchor}-option-${optionIndex + 1}`, parent: requirement });
    });
  });
  return flat;
}

// Indexes the keys of options and the ids of extensions, which are the
// names applies_when, applies_when_all and presented_by may use, and collects the
// requirements that each name makes apply (the views by key of ARCH-ADR-6).
export function collectConditions(functionalityPages, profiles, warnings) {
  const names = new Map();
  for (const profile of profiles) {
    if (profile.type === 'EXTENSION') names.set(profile.id, { kind: 'extension', name: profile.id, profile, uses: [] });
  }
  for (const page of functionalityPages) {
    for (const entry of flattenRequirements(page.frontmatter.requirements)) {
      const key = entry.requirement?.key;
      if (!entry.parent || key === undefined || key === null || key === '') continue;
      const name = String(key);
      if (names.has(name)) {
        warnings.push(`${page.sourceName}: option key ${name} is not unique across the options and extensions of the specification`);
        continue;
      }
      names.set(name, { kind: 'option', name, page, ...entry, uses: [] });
    }
  }
  const profileIds = new Set(profiles.map((profile) => profile.id));
  for (const page of functionalityPages) {
    const fileConditions = asList(page.frontmatter.applies_when);
    const fileAllConditions = asList(page.frontmatter.applies_when_all);
    for (const name of [...fileConditions, ...fileAllConditions]) {
      if (!names.has(name)) warnings.push(`${page.sourceName}: applies_when names ${name}, which is neither an option key nor an extension`);
      else names.get(name).uses.push({ page, anchor: undefined, requirement: undefined, mode: fileAllConditions.includes(name) ? 'all' : 'any' });
    }
    for (const entry of flattenRequirements(page.frontmatter.requirements)) {
      const requirement = entry.requirement ?? {};
      for (const [field, mode] of [['applies_when', 'any'], ['applies_when_all', 'all']]) {
        for (const name of asList(requirement[field])) {
          if (!names.has(name)) {
            warnings.push(`${page.sourceName}: ${field} names ${name}, which is neither an option key nor an extension`);
            continue;
          }
          names.get(name).uses.push({ page, ...entry, mode });
        }
      }
      for (const name of asList(requirement.presented_by)) {
        if (!names.has(name)) warnings.push(`${page.sourceName}: presented_by names ${name}, which is neither an option key nor an extension`);
      }
      if (requirement.extension !== undefined && requirement.extension !== null && requirement.extension !== '') {
        const extension = String(requirement.extension);
        if (!entry.parent) {
          // A requirement-level `extension` is the legacy ARCH-ADR-7 Option 3 field, handled by the caller.
        } else if (!profileIds.size) {
          warnings.push(`${page.sourceName}: option is met by claiming ${extension}, but the specification declares no extensions`);
        } else if (names.get(extension)?.kind !== 'extension') {
          warnings.push(`${page.sourceName}: option is met by claiming ${extension}, which is not an extension in toc.yml`);
        }
      }
    }
  }
  return names;
}

// Structural checks on variation points and options (ARCH-ADR-6). They are warnings:
// drafts are rendered as written so that Working Groups can see what to correct.
export function checkOptions(page, profile, warnings) {
  for (const requirement of page.frontmatter.requirements ?? []) {
    if (!requirement || typeof requirement !== 'object') continue;
    if (requirement.option_of !== undefined) {
      warnings.push(`${page.sourceName}: option_of is replaced by listing options beneath their variation point (ARCH-ADR-6)`);
    }
    const options = Array.isArray(requirement.options) ? requirement.options : undefined;
    if (requirement.level === 'OPTION' && !options) {
      warnings.push(`${page.sourceName}: a requirement with level OPTION sits in the options list of a variation point`);
    }
    if (!requirement.select && !options) continue;
    if (!requirement.select || !options) {
      warnings.push(`${page.sourceName}: a variation point needs both select and options`);
      continue;
    }
    const min = requirement.select.min ?? 1;
    if (options.length < 2) warnings.push(`${page.sourceName}: a variation point has at least two options`);
    if (!(Number.isInteger(min) && min >= 1 && min <= options.length)) {
      warnings.push(`${page.sourceName}: select.min must be at least 1 and no greater than the number of options`);
    }
    if (requirement.select.max !== undefined && !(Number.isInteger(requirement.select.max) && requirement.select.max >= min)) {
      warnings.push(`${page.sourceName}: select.max must be at least select.min`);
    }
    if (Number.isInteger(requirement.select.max) && requirement.select.max > options.length) {
      warnings.push(`${page.sourceName}: select.max must be no greater than the number of options`);
    }
    for (const field of ['interaction', 'test', 'api_operation_id']) {
      if (requirement[field]) warnings.push(`${page.sourceName}: a variation point carries no ${field}; it is verified by counting the options that pass`);
    }
    const parentId = requirement.id ? String(requirement.id) : '';
    for (const option of options) {
      if (option?.level !== 'OPTION') warnings.push(`${page.sourceName}: option ${option?.key || option?.id || '(unnamed)'} must have level OPTION`);
      if (option?.select || option?.options) warnings.push(`${page.sourceName}: an option has no select and no options`);
      if (option?.extension) {
        for (const field of ['interaction', 'api_operation_id', 'test']) {
          if (option[field] !== undefined) {
            warnings.push(`${page.sourceName}: extension-backed option ${option.key || option.id || option.extension} must not declare ${field}; the extension profile supplies its verification`);
          }
        }
      }
      const optionId = option?.id ? String(option.id) : '';
      if (optionId && (!parentId || !optionId.startsWith(`${parentId}.`) || !/^\d+$/.test(optionId.slice(parentId.length + 1)))) {
        warnings.push(`${page.sourceName}: option ${optionId} must be numbered ${parentId || 'n'}.m after its variation point`);
      }
    }
    if (profile?.type === 'CORE') {
      const withoutExtension = options.filter((option) => !option?.extension).length;
      if (withoutExtension < min) {
        warnings.push(`${page.sourceName}: in the core, at least select.min options of a variation point are met without an extension`);
      }
    }
  }
}

const BOUNDARY = {
  SERVICE_API: 'Service API',
  CONSUMED_API: 'consumed API',
  PROTOCOL: 'protocol',
  EVENT: 'event',
  USER_INTERFACE: 'user interface',
  DEVICE: 'device',
  FILE: 'file',
};

// ARCH-ADR-8 derives verification from interaction. Legacy observability
// applies when no requirement in the specification declares an interaction.
export function verificationOf(requirement, { isVariationPoint, isExtensionOption, legacyObservability = false }) {
  if (isVariationPoint) return { method: 'counted', label: 'Counts the options that pass' };
  if (isExtensionOption) return { method: 'extension', label: "By the extension's tests" };
  const interaction = requirement.interaction;
  if (interaction === 'INTERNAL') {
    return { method: 'auditable', label: 'Audited against evidence' };
  }
  if (BOUNDARY[interaction]) {
    return { method: 'observable', label: `Tested at the ${BOUNDARY[interaction]} boundary` };
  }
  if (interaction) return { method: 'unknown', label: `Unknown interaction ${interaction}` };
  if (legacyObservability && requirement.observability) return { method: 'legacy', label: undefined };
  return { method: 'unclassified', label: 'Unclassified' };
}

export function observabilityWarning(requirement, verification, sourceName) {
  if (!requirement.observability || verification.method === 'legacy') return undefined;
  const derived = { observable: 'OBSERVABLE', auditable: 'AUDITABLE' }[verification.method];
  if (derived && derived !== requirement.observability) {
    return `${sourceName}: observability ${requirement.observability} disagrees with interaction ${requirement.interaction}, which is verified as ${derived}; correct the interaction`;
  }
  return `${sourceName}: observability is no longer read in a Building Block specification; the verification method follows from interaction`;
}

function yamlText(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

const TERM_ORIGINS = ['adopted', 'adapted', 'govstack'];

// The entries of terminology.yml, in the format of GovStack Terminologies, Structure of
// a Term entry, Machine-readable form: a terms list of term, abbreviation, definition,
// urn, origin, source, notes and related. The earlier list of entry with designation,
// description and designated_at still renders, with a warning, until each publication
// has moved.
function terminologyEntries(data, sourceName, warnings) {
  let list;
  if (Array.isArray(data?.terms)) {
    list = data.terms.map((item) => ({ item: item ?? {}, legacy: false }));
  } else if (Array.isArray(data) && data.length && data.every((item) => item?.entry && typeof item.entry === 'object')) {
    warnings.push(`${sourceName}: entry with designation, description and designated_at is the earlier format; write a terms list, with term, definition and source in their place, and an empty urn`);
    list = data.map(({ entry }) => ({
      item: { ...entry, term: entry.designation, definition: entry.description, source: entry.designated_at },
      legacy: true,
    }));
  } else {
    warnings.push(`${sourceName}: is not a terms list, and is shown as written`);
    return undefined;
  }
  return list.map(({ item, legacy }, index) => {
    const entry = {
      term: yamlText(item.term),
      abbreviation: yamlText(item.abbreviation),
      definition: yamlText(item.definition),
      urn: yamlText(item.urn),
      origin: yamlText(item.origin) || 'govstack',
      source: yamlText(item.source),
      notes: asList(item.notes).map(yamlText).filter(Boolean),
      related: asList(item.related).map(yamlText).filter(Boolean),
    };
    const name = entry.term || `entry ${index + 1}`;
    if (!entry.term) warnings.push(`${sourceName}: entry ${index + 1} has no term`);
    if (!entry.definition) warnings.push(`${sourceName}: ${name} has no definition`);
    if (!legacy && !Object.hasOwn(item, 'urn')) warnings.push(`${sourceName}: ${name} has no urn; add it, left empty until term identifiers are defined`);
    if (!TERM_ORIGINS.includes(entry.origin)) {
      warnings.push(`${sourceName}: ${name} has origin ${entry.origin}; it is one of ${TERM_ORIGINS.join(', ')}`);
    } else if (entry.origin !== 'govstack' && !entry.source) {
      warnings.push(`${sourceName}: ${name} is ${entry.origin} and names no source`);
    }
    return entry;
  });
}

function termFacts(entry, termAnchors, sourceName, warnings) {
  const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  const code = (value) => `<code>${escape(value)}</code>`;
  const linkedSource = (value) => value.split(/(https?:\/\/[^\s<>"']+)/g).map((part) => {
    if (!/^https?:\/\//.test(part)) return escape(part);
    const url = part.replace(/[.,;:!?)]*$/, '');
    const punctuation = part.slice(url.length);
    return `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(url)}</a>${escape(punctuation)}`;
  }).join('');
  const facts = [];
  if (entry.source) {
    const source = /^govstack:/.test(entry.source) ? code(entry.source) : linkedSource(entry.source);
    facts.push(`Source: ${source}${entry.origin === 'adapted' ? ', modified' : ''}`);
  }
  if (entry.related.length) {
    const related = entry.related.map((term) => {
      if (termAnchors.has(term)) return `<a href="#${termAnchors.get(term)}">${escape(term)}</a>`;
      warnings.push(`${sourceName}: ${entry.term} is related to ${term}, which is not a term of this file`);
      return escape(term);
    });
    facts.push(`Related: ${related.join(', ')}`);
  }
  if (entry.urn) facts.push(`URN: ${code(entry.urn)}`);
  return facts;
}

function referenceEntry(item) {
  if (typeof item === 'string') {
    return { title: yamlText(item), url: '', date: '', abstract: '' };
  }
  return {
    title: yamlText(item?.title ?? item?.name),
    url: yamlText(item?.url ?? item?.link),
    date: yamlText(item?.date),
    abstract: yamlText(item?.abstract ?? item?.description),
  };
}

function referenceGroups(data) {
  const references = Array.isArray(data) ? data : data?.references;
  if (Array.isArray(references)) {
    return [{ title: '', entries: references.map(referenceEntry) }];
  }
  if (!references || typeof references !== 'object') return undefined;
  const groups = [];
  for (const [key, list] of Object.entries(references)) {
    if (!Array.isArray(list)) return undefined;
    const words = key.replaceAll('_', ' ').replaceAll('-', ' ');
    groups.push({
      title: words ? `${words[0].toUpperCase()}${words.slice(1)}` : '',
      entries: list.map(referenceEntry),
    });
  }
  return groups;
}

function markdownLinkText(value) {
  return value.replace(/([\\[\]])/g, '\\$1');
}

// Renders terminology.yml and references.yml as Markdown, so that they go through
// the same heading, anchor and link handling as every other page. Any other YAML
// page is shown verbatim, so that nothing it says is lost or reinterpreted.
export function yamlPage(sourceName, text, warnings = []) {
  const base = path.posix.basename(sourceName).replace(/\.ya?ml$/, '');
  const data = YAML.parse(text);
  if (base === 'terminology') {
    const entries = terminologyEntries(data, sourceName, warnings)?.filter((entry) => entry.term);
    if (entries) {
      const slugger = new GithubSlugger();
      const headings = entries.map((entry) => (entry.abbreviation ? `${entry.term} (${entry.abbreviation})` : entry.term));
      const termAnchors = new Map();
      entries.forEach((entry, index) => {
        const anchor = slugger.slug(headings[index]);
        if (!termAnchors.has(entry.term)) termAnchors.set(entry.term, anchor);
      });
      const body = entries
        .map((entry, index) => {
          const lines = [`## ${headings[index]}`, '', entry.definition || '*No definition.*'];
          entry.notes.forEach((note, noteIndex) => {
            lines.push('', `*Note ${noteIndex + 1} to entry:* ${note}`);
          });
          const facts = termFacts(entry, termAnchors, sourceName, warnings);
          if (facts.length) lines.push('', `<p class="term-source">${facts.join(' · ')}</p>`);
          return lines.join('\n');
        })
        .join('\n\n');
      return { title: 'Terminology', markdown: `${body}\n` };
    }
  }
  if (base === 'references') {
    const groups = referenceGroups(data);
    if (groups) {
      const body = groups
        .map((group) => {
          const entries = group.entries
            .filter((entry) => entry.title || entry.url)
            .map((entry) => {
              const title = markdownLinkText(entry.title || entry.url);
              const link = entry.url ? `[${title}](<${entry.url}>)` : title;
              const lines = [`- ${link}${entry.date ? ` (${entry.date})` : ''}`];
              if (entry.abstract) lines.push(`\n  ${entry.abstract.replaceAll('\n', ' ')}`);
              return lines.join('\n');
            })
            .join('\n');
          return [group.title ? `## ${markdownLinkText(group.title)}` : '', entries].filter(Boolean).join('\n\n');
        })
        .filter(Boolean)
        .join('\n\n');
      return { title: 'References', markdown: `${body}\n` };
    }
  }
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((match) => match[0].length + 1)));
  return { title: base, markdown: `${fence}yaml\n${text.replace(/\n$/, '')}\n${fence}\n` };
}
