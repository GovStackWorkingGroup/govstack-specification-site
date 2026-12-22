// The data of the purpose profile: the value register joined with the index of
// offerings and publications, and what the generated pages read from the chapters.
//
// Pure functions: no HTML and no file writes. The field names follow the bundle that
// publications-compiler may supply later, in place of this file.

import { visit } from 'unist-util-visit';
import YAML from 'yaml';

import { headingDetails, offset, parser, textContent } from './framework.mjs';

export const REGISTER = 'resources/value_propositions.yml';
export const OFFER_CHAPTER = 'chapters/what_we_offer.md';
export const WHY_CHAPTER = 'chapters/why_govstack_exists.md';
export const SERVE_CHAPTER = 'chapters/who_we_serve.md';
export const INVOLVED_CHAPTER = 'chapters/get_involved.md';
export const STORY = 'introduction/story.md';

/** The groups in "Who we serve", by the group ID that the register uses. */
export const GROUPS = [
  { id: 'deciders', name: 'Deciders' },
  { id: 'funders', name: 'Funders' },
  { id: 'implementers', name: 'Implementers' },
  { id: 'practitioners', name: 'Practitioners' },
  { id: 'providers', name: 'Software and service providers' },
  { id: 'standards-organisations', name: 'Standards and market-shaping organisations' },
  { id: 'academia', name: 'Academia' },
  { id: 'contributors', name: 'Contributors' },
];

const GROUP_IDS = new Set(GROUPS.map((group) => group.id));
const STATUSES = ['draft', 'active', 'retired'];
const VALUE_URN = /^govstack:value:([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export const collapse = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const lastSegment = (urn) => urn.split(':').at(-1);
const lineAt = (source, index) => source.slice(0, index).split('\n').length;

function parseYaml(contents, sourceName) {
  try {
    return YAML.parse(contents.toString('utf8'));
  } catch (error) {
    throw new Error(`${sourceName}: invalid YAML: ${error.message}`);
  }
}

// --- The two data files -----------------------------------------------------

/**
 * Offerings and publications by identifier, in file order. `read` returns the bytes of a
 * source file. The file is a stand-in until the govstack-index repository exists: its
 * name and format are known only here.
 */
export async function loadIndex(read) {
  const name = 'resources/mock_index.yml';
  const listed = parseYaml(await read(name), name)?.entries;
  if (!Array.isArray(listed)) throw new Error(`${name}: entries must be a list`);
  const index = new Map();
  for (const [position, raw] of listed.entries()) {
    if (!isText(raw?.urn)) throw new Error(`${name}: entries[${position}] has no urn`);
    const { urn } = raw;
    if (index.has(urn)) throw new Error(`${name}: ${urn} is listed twice`);
    if (!['offering', 'publication'].includes(raw.type)) throw new Error(`${name}: ${urn} must have the type offering or publication`);
    for (const field of ['name', 'url', raw.type === 'offering' ? 'promise' : 'offering']) {
      if (!isText(raw[field])) throw new Error(`${name}: ${urn} has no ${field}`);
    }
    if (raw.url !== '#' && !/^https?:\/\//.test(raw.url)) throw new Error(`${name}: ${urn} must have a web address or # as its url`);
    index.set(urn, {
      urn,
      type: raw.type,
      name: collapse(raw.name),
      url: raw.url,
      ...(raw.type === 'offering' ? { promise: collapse(raw.promise) } : { offering: raw.offering }),
    });
  }
  for (const entry of index.values()) {
    if (entry.type === 'publication' && index.get(entry.offering)?.type !== 'offering') {
      throw new Error(`${name}: ${entry.urn} belongs to ${entry.offering}, which is not an offering of the index`);
    }
  }
  return index;
}

/** The entries of the value register, in file order, checked but not yet joined. */
export async function loadRegister(read) {
  const listed = parseYaml(await read(REGISTER), REGISTER)?.value_propositions;
  if (!Array.isArray(listed)) throw new Error(`${REGISTER}: value_propositions must be a list`);
  const seen = new Set();
  return listed.map((raw, position) => {
    if (!isText(raw?.urn)) throw new Error(`${REGISTER}: value_propositions[${position}] has no urn`);
    const { urn } = raw;
    const id = VALUE_URN.exec(urn)?.[1];
    if (!id) throw new Error(`${REGISTER}: ${urn} must have the form govstack:value:<name>`);
    if (seen.has(urn)) throw new Error(`${REGISTER}: ${urn} is listed twice`);
    seen.add(urn);
    for (const field of ['label', 'statement', 'status']) {
      if (!isText(raw[field])) throw new Error(`${REGISTER}: ${urn} has no ${field}`);
    }
    if (!STATUSES.includes(raw.status)) throw new Error(`${REGISTER}: ${urn} has the unknown status ${raw.status}; use ${STATUSES.join(', ')}`);
    for (const field of ['beneficiaries', 'offerings']) {
      const list = raw[field];
      if (!Array.isArray(list) || !list.every(isText) || (!list.length && raw.status !== 'retired')) {
        throw new Error(`${REGISTER}: ${urn} has no ${field}`);
      }
    }
    for (const group of raw.beneficiaries) {
      if (!GROUP_IDS.has(group)) throw new Error(`${REGISTER}: ${urn} names the unknown group ${group}`);
    }
    return {
      urn,
      id,
      label: collapse(raw.label),
      statement: collapse(raw.statement),
      beneficiaries: raw.beneficiaries,
      status: raw.status,
      offerings: raw.offerings,
    };
  });
}

/** What an identifier names, taken from its class. */
export function kindOf(urn) {
  if (urn.startsWith('govstack:offering:')) return 'Offering';
  if (urn.startsWith('govstack:guide')) return 'Guide';
  if (urn.startsWith('govstack:ra:')) return 'Reference architecture';
  if (urn.startsWith('govstack:spec:bb')) return 'Building Block specifications';
  if (urn.startsWith('govstack:spec')) return 'Specification';
  throw new Error(`${urn}: no kind is known for this class of identifier`);
}

/**
 * Join the register with the index. An offering delivers a value proposition if the entry
 * lists the offering itself, or a publication that belongs to it. Retired entries are
 * checked like the others and then left out.
 */
export function joinModel(register, index) {
  const joined = register.map((value) => {
    for (const urn of value.offerings) {
      if (!index.has(urn)) throw new Error(`${REGISTER}: ${value.urn} is delivered by ${urn}, which the index does not list`);
    }
    const parents = new Set(value.offerings.map((urn) => index.get(urn).offering ?? urn));
    return {
      ...value,
      delivered_by: value.offerings.map((urn) => ({ urn, name: index.get(urn).name })),
      offering_ids: [...index.keys()].filter((urn) => parents.has(urn)).map(lastSegment),
    };
  });
  const values = joined.filter((value) => value.status !== 'retired');
  const entries = [...index.values()];
  const offerings = entries.filter((entry) => entry.type === 'offering').map((entry) => {
    const id = lastSegment(entry.urn);
    return {
      id,
      urn: entry.urn,
      name: entry.name,
      promise: entry.promise,
      values: values.filter((value) => value.offering_ids.includes(id)).map((value) => value.urn),
      publications: entries.filter((item) => item.offering === entry.urn).map((item) => ({
        urn: item.urn,
        name: item.name,
        values: values.filter((value) => value.offerings.includes(item.urn)).map((value) => value.id),
      })),
    };
  });
  return { values, offerings };
}

// --- Tags -------------------------------------------------------------------

const TAG = /\{%\s*([a-z][a-z-]*)((?:\s+[a-z][a-z-]*="[^"]*")*)\s*%\}/y;
const TAGS = {
  hint: { attributes: ['style', 'label'], required: ['style'], values: { style: ['info', 'success', 'warning', 'danger'] } },
  status: { attributes: ['value'], required: ['value'], values: { value: ['in-development'] }, empty: true },
  myths: { only: 'myth' },
  myth: { attributes: ['claim'], required: ['claim'], parent: 'myths' },
  stepper: { only: 'step' },
  step: { parent: 'stepper' },
};

/** Source ranges in which a tag is text: code, HTML comments and the front matter. */
function literalRanges(source, sourceName) {
  const ranges = [];
  visit(parser.parse(source), (node) => {
    if (['code', 'inlineCode', 'yaml'].includes(node.type) || (node.type === 'html' && node.value.startsWith('<!--'))) {
      ranges.push([offset(node.position.start, sourceName), offset(node.position.end, sourceName)]);
    }
  });
  return ranges;
}

/**
 * Read the tags of a page as a tree. Each tag has its name, attributes, line, children and
 * two source ranges: the whole tag (start, end) and its body (bodyStart, bodyEnd).
 */
export function readTags(source, sourceName) {
  const literals = literalRanges(source, sourceName);
  const root = { children: [] };
  const open = [root];
  const fail = (line, message) => { throw new Error(`${sourceName}:${line}: ${message}`); };

  for (let start = source.indexOf('{%'); start >= 0; start = source.indexOf('{%', start)) {
    const literal = literals.find(([from, to]) => start >= from && start < to);
    if (literal) {
      start = literal[1];
      continue;
    }
    const line = lineAt(source, start);
    TAG.lastIndex = start;
    const match = TAG.exec(source);
    if (!match) fail(line, 'malformed tag; write {% name attribute="value" %}');
    const [text, written, attributeText] = match;
    const end = start + text.length;
    const lineStart = source.lastIndexOf('\n', start - 1) + 1;
    const nextBreak = source.indexOf('\n', end);
    if (!/^ {0,3}$/.test(source.slice(lineStart, start)) || source.slice(end, nextBreak < 0 ? undefined : nextBreak).trim()) {
      fail(line, `{% ${written} %} must stand alone on its line`);
    }

    const closing = written.startsWith('end') && Object.hasOwn(TAGS, written.slice(3));
    const name = closing ? written.slice(3) : written;
    if (!Object.hasOwn(TAGS, name)) fail(line, `unknown tag {% ${written} %}`);
    const rule = TAGS[name];
    const parent = open.at(-1);

    if (closing) {
      if (rule.empty) fail(line, `{% ${name} %} has no closing tag`);
      if (parent.name !== name) {
        fail(line, parent === root
          ? `{% end${name} %} closes no open tag`
          : `{% end${name} %} does not close {% ${parent.name} %} of line ${parent.line}`);
      }
      open.pop();
      Object.assign(parent, { end, bodyEnd: start });
      checkBody(parent, source, fail);
      start = end;
      continue;
    }

    const attributes = {};
    for (const [, key, value] of attributeText.matchAll(/([a-z][a-z-]*)="([^"]*)"/g)) {
      if (!rule.attributes?.includes(key)) fail(line, `{% ${name} %} has no attribute ${key}`);
      if (Object.hasOwn(attributes, key)) fail(line, `{% ${name} %} repeats the attribute ${key}`);
      if (rule.values?.[key] && !rule.values[key].includes(value)) {
        fail(line, `{% ${name} %} does not know ${key}="${value}"; use ${rule.values[key].join(', ')}`);
      }
      attributes[key] = value;
    }
    for (const key of rule.required ?? []) {
      if (!attributes[key]?.trim()) fail(line, `{% ${name} %} needs the attribute ${key}`);
    }
    if (rule.parent && parent.name !== rule.parent) fail(line, `{% ${name} %} belongs directly inside {% ${rule.parent} %}`);
    const container = TAGS[parent.name]?.only;
    if (container && container !== name) fail(line, `{% ${parent.name} %} holds only {% ${container} %} tags, not {% ${name} %}`);

    const tag = { name, attributes, line, start, end, bodyStart: end, bodyEnd: end, children: [] };
    parent.children.push(tag);
    if (!rule.empty) open.push(tag);
    start = end;
  }
  if (open.length > 1) fail(open.at(-1).line, `{% ${open.at(-1).name} %} is not closed`);
  return root.children;
}

function checkBody(tag, source, fail) {
  const { only } = TAGS[tag.name];
  if (!only) {
    if (!source.slice(tag.bodyStart, tag.bodyEnd).trim()) fail(tag.line, `{% ${tag.name} %} is empty`);
    return;
  }
  if (!tag.children.length) fail(tag.line, `{% ${tag.name} %} holds no {% ${only} %}`);
  let position = tag.bodyStart;
  for (const { start, end } of [...tag.children, { start: tag.bodyEnd }]) {
    const between = source.slice(position, start);
    if (between.trim()) {
      const at = position + between.search(/\S/);
      fail(lineAt(source, at), `{% ${tag.name} %} holds only {% ${only} %} tags, not text`);
    }
    position = end;
  }
}

// --- Identifiers in the chapters ----------------------------------------------

const unescapeHtml = (value) => value.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');

/** Inline elements that carry a `data-urn`: the identifier, the written name and the source range. */
export function identifierElements(tree, sourceName, index) {
  const found = [];
  visit(tree, 'html', (node, position, parent) => {
    if (node.value.startsWith('<!--') || !/\sdata-urn\s*=/.test(node.value)) return;
    const fail = (message) => { throw new Error(`${sourceName}:${node.position.start.line}: ${message}`); };
    const opening = /^<([a-z][a-z0-9-]*)((?:\s+[a-z][\w:-]*="[^"]*")*)\s*>$/i.exec(node.value);
    const written = opening && /\sdata-urn="([^"]*)"/.exec(opening[2]);
    const closing = opening
      ? parent.children.findIndex((child, at) => at > position && child.type === 'html' && child.value.toLowerCase() === `</${opening[1].toLowerCase()}>`)
      : -1;
    if (!written || closing < 0) fail('write a data-urn element inline, as <span data-urn="identifier">Name</span>');
    const urn = unescapeHtml(written[1]);
    if (!index.has(urn)) fail(`data-urn names ${urn}, which the index does not list`);
    found.push({
      urn,
      name: collapse(parent.children.slice(position + 1, closing).map(textContent).join('')),
      line: node.position.start.line,
      parent,
      first: position,
      last: closing,
      start: offset(node.position.start, sourceName),
      end: offset(parent.children[closing].position.end, sourceName),
    });
  });
  return found;
}

/**
 * The value proposition blocks of a chapter: a heading followed by an `Identifier:` line.
 * With an anchor before the heading, the block presents the value proposition; without
 * one, it refers to a block elsewhere.
 */
export function valueBlocks(tree, source, sourceName) {
  const range = (node) => [offset(node.position.start, sourceName), offset(node.position.end, sourceName)];
  const blocks = [];
  tree.children.forEach((heading, position) => {
    const identifier = tree.children[position + 1];
    if (heading.type !== 'heading' || identifier?.type !== 'paragraph') return;
    const urn = /^Identifier:\s*(govstack:value:\S+)$/.exec(collapse(textContent(identifier)))?.[1];
    if (!urn) return;
    const before = tree.children[position - 1];
    const anchor = before && /^<a\s+id="([^"]+)"\s*>\s*<\/a>$/.exec(source.slice(...range(before)).trim())?.[1];
    const statement = tree.children[position + 2];
    const paragraph = statement?.type === 'paragraph' ? statement : undefined;
    blocks.push({
      urn,
      anchor,
      label: collapse(textContent(heading)),
      statement: paragraph && collapse(textContent(paragraph)),
      identifier,
      start: range(anchor ? before : heading)[0],
      end: range(paragraph ?? identifier)[1],
    });
  });
  return blocks;
}

/** The section of "What we offer" for each offering: from the heading that names it to the next one of its level. */
export function offeringSections(tree, offerings, sourceName) {
  const headings = tree.children.filter((node) => node.type === 'heading');
  const sections = new Map();
  headings.forEach((heading, position) => {
    const title = /^value propositions? of (?:the )?(.+)$/i.exec(collapse(textContent(heading)))?.[1].toLowerCase();
    if (!title) return;
    const offering = offerings.find(({ name }) => title === name.toLowerCase() || title.startsWith(`${name.toLowerCase()} `));
    if (!offering || sections.has(offering.urn)) return;
    const next = headings.slice(position + 1).find((candidate) => candidate.depth <= heading.depth);
    sections.set(offering.urn, {
      start: offset(heading.position.end, sourceName),
      end: next ? offset(next.position.start, sourceName) : Infinity,
    });
  });
  return sections;
}

/** The hint that states the promise of a section: its first one in the style `success`. */
export const promiseHint = (tags, section) =>
  section && tags.find((tag) => tag.name === 'hint' && tag.attributes.style === 'success' && tag.start >= section.start && tag.start < section.end);

/** Where "What we offer" differs from the register and the index. The two files apply. */
export function checkOfferChapter({ source, tree, tags, index, values, offerings }) {
  const warnings = [];
  const warn = (message) => warnings.push(`${OFFER_CHAPTER}: ${message}`);
  const blocks = valueBlocks(tree, source, OFFER_CHAPTER);
  for (const value of values) {
    const block = blocks.find((candidate) => candidate.urn === value.urn && candidate.anchor);
    if (!block) {
      warn(`the statement of ${value.urn} is missing; the register applies`);
      continue;
    }
    if (block.anchor !== value.id) warn(`${value.urn} has the anchor ${block.anchor} instead of ${value.id}`);
    if (block.label !== value.label) warn(`${value.urn} is called "${block.label}", and "${value.label}" in the register, which applies`);
    if (block.statement !== value.statement) warn(`the statement of ${value.urn} is "${block.statement ?? ''}", and "${value.statement}" in the register, which applies`);
  }
  const sections = offeringSections(tree, offerings, OFFER_CHAPTER);
  for (const offering of offerings) {
    const hint = promiseHint(tags, sections.get(offering.urn));
    const promise = hint && collapse(textContent(parser.parse(source.slice(hint.bodyStart, hint.bodyEnd))));
    if (!hint) warn(`the promise of ${offering.urn} is missing; the index applies`);
    else if (promise !== offering.promise) warn(`the promise of ${offering.urn} is "${promise}", and "${offering.promise}" in the index, which applies`);
  }
  const elements = identifierElements(tree, OFFER_CHAPTER, index);
  for (const { urn, name } of elements) {
    if (name !== index.get(urn).name) warn(`${urn} is called "${name}", and "${index.get(urn).name}" in the index, which applies`);
  }
  const linked = new Map(values.map((value) => [value.id, new Set()]));
  visit(tree, 'tableRow', (row) => {
    const from = offset(row.position.start, OFFER_CHAPTER);
    const to = offset(row.position.end, OFFER_CHAPTER);
    const publications = elements.filter(({ urn, start }) => start >= from && start < to && index.get(urn).type === 'publication');
    visit(row, 'link', ({ url }) => {
      for (const { urn } of publications) if (url.startsWith('#')) linked.get(url.slice(1))?.add(urn);
    });
  });
  for (const value of values) {
    const table = linked.get(value.id);
    const register = new Set(value.offerings.filter((urn) => index.get(urn).type === 'publication'));
    const onlyTable = [...table.difference(register)];
    const onlyRegister = [...register.difference(table)];
    if (onlyTable.length) warn(`the table links ${onlyTable.join(', ')} to ${value.urn}, and the register, which applies, does not`);
    if (onlyRegister.length) warn(`the table does not link ${onlyRegister.join(', ')} to ${value.urn}, and the register, which applies, does`);
  }
  return warnings;
}

// --- What the generated pages read from the prose ------------------------------

/** `vision` and `mission`: the paragraphs `**Vision**: …` and `**Mission**: …` of the first chapter. */
export function visionAndMission(tree) {
  const found = {};
  visit(tree, 'paragraph', (node) => {
    const match = /^(Vision|Mission):\s*(.+)$/.exec(collapse(textContent(node)));
    if (match && node.children[0]?.type === 'strong') found[match[1].toLowerCase()] ??= match[2];
  });
  for (const key of ['vision', 'mission']) {
    if (!found[key]) throw new Error(`${WHY_CHAPTER}: no paragraph starts with **${key[0].toUpperCase()}${key.slice(1)}**:`);
  }
  return found;
}

/** What the tables of "Who we serve" and "Get involved" say about each group. */
export function groupsModel({ serveTree, involvedTree, values, warnings }) {
  const cell = (tree, group, column) => {
    let text;
    visit(tree, 'table', (table) => {
      const [head, ...rows] = table.children.map((row) => row.children.map((item) => collapse(textContent(item))));
      const at = head.indexOf(column);
      if (at > 0) text ??= rows.find((row) => row[0] === group.name)?.[at];
    });
    return text;
  };
  const columns = {
    examples: [serveTree, SERVE_CHAPTER, 'Examples'],
    offer: [serveTree, SERVE_CHAPTER, 'What GovStack offers them'],
    their_benefit: [serveTree, SERVE_CHAPTER, 'Their benefit'],
    start: [involvedTree, INVOLVED_CHAPTER, 'Where to start'],
  };
  return GROUPS.map((group) => {
    const facts = {};
    for (const [key, [tree, sourceName, column]] of Object.entries(columns)) {
      facts[key] = cell(tree, group, column) ?? '';
      if (!facts[key]) warnings.push(`${sourceName}: no table has "${column}" for ${group.name}`);
    }
    return { ...group, ...facts, values: values.filter((value) => value.beneficiaries.includes(group.id)).map((value) => value.urn) };
  });
}

const STEP_GROUPS = ['deciders', 'funders', 'implementers', 'practitioners', 'providers'];
const LEADING_GROUPS = new RegExp(`^(?:all four groups|(?:${STEP_GROUPS.join('|')})(?:(?:,| and|, and) (?:${STEP_GROUPS.join('|')}))*)\\s+`, 'i');

/**
 * The steps of the story's stepper. The groups are those the heading names, and the short
 * label is the heading without its leading group names, up to the first comma.
 */
export function storySteps(tree, tags, sourceName) {
  const steps = tags.filter((tag) => tag.name === 'stepper').flatMap((tag) => tag.children);
  const headings = headingDetails(tree, sourceName);
  return steps.map((step) => {
    const heading = headings.find(({ node }) => {
      const start = offset(node.position.start, sourceName);
      return start >= step.bodyStart && start < step.bodyEnd;
    });
    if (!heading) throw new Error(`${sourceName}:${step.line}: {% step %} has no heading`);
    const everyone = /^all four groups\b/i.test(heading.text);
    const named = heading.text.toLowerCase().match(/[a-z]+/g) ?? [];
    const groups = everyone ? STEP_GROUPS.slice(0, 4) : [...new Set(named.filter((word) => STEP_GROUPS.includes(word)))];
    const short = (heading.text.replace(LEADING_GROUPS, '') || heading.text).split(',')[0].trim();
    return { heading: heading.text, id: heading.id, groups, everyone, short: `${short[0].toUpperCase()}${short.slice(1)}` };
  });
}
