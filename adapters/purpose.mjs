// Renders the GovStack Purpose Document: its chapters and story, and the pages generated
// from the value register and the index. The data comes from purpose-model.mjs; the HTML
// is written here and styled in src/styles/purpose.css.

import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

import GithubSlugger, { slug } from 'github-slugger';
import { visit } from 'unist-util-visit';
import YAML from 'yaml';

import { robotsContent } from '../scripts/publication.mjs';
import {
  HTML_REFERENCE,
  applyReplacements,
  assertReferencedSupportPathsAllowed,
  baseUrl,
  collectReferencedSupportPaths,
  copySupportFiles,
  decodedPathname,
  destinationRange,
  gitSourceState,
  headingDetails,
  htmlEscape,
  isExternalReference,
  localTarget,
  normalizeBase,
  offset,
  parser,
  rewriteReference,
  routeFor,
  sectionLabel,
  sourceDigest,
  sourceFrontmatter,
  splitReference,
  textContent,
} from './framework.mjs';
import { parseToc } from './framework-model.mjs';
import {
  GROUPS,
  INVOLVED_CHAPTER,
  OFFER_CHAPTER,
  REGISTER,
  SERVE_CHAPTER,
  STORY,
  WHY_CHAPTER,
  checkOfferChapter,
  collapse,
  groupsModel,
  identifierElements,
  joinModel,
  kindOf,
  loadIndex,
  loadRegister,
  offeringSections,
  promiseHint,
  readTags,
  storySteps,
  valueBlocks,
  visionAndMission,
} from './purpose-model.mjs';

const REMARKS_CHAPTER = 'chapters/remarks_and_open_questions.md';
const REQUIRED_PAGES = [STORY, WHY_CHAPTER, SERVE_CHAPTER, OFFER_CHAPTER, INVOLVED_CHAPTER, REGISTER];

// --- Markup -------------------------------------------------------------------
//
// Generated markup sits in Markdown files. A blank line ends an HTML block, so the
// templates contain none, except around Markdown that is to be rendered.

/** Text for an HTML block or a table cell of the generated Markdown. */
const text = (value) => htmlEscape(value).replaceAll('|', '&#124;');
const lowerFirst = (value) => `${value[0].toLowerCase()}${value.slice(1)}`;

/**
 * The attributes of a link to an identifier. An address of `#` is a placeholder: the link
 * then has no `href`, so that a click does not jump to the top of the page.
 */
function identifierLink(urn, className, { index }) {
  const { url } = index.get(urn);
  const target = url === '#' ? 'role="link" aria-disabled="true"' : `href="${text(url)}"`;
  return `class="${className}" ${target} title="${text(urn)}"`;
}

const identifierName = (urn, context) =>
  `<a ${identifierLink(urn, 'purpose-reference', context)}>${text(context.index.get(urn).name)}</a>`;

// Simple line drawings, 20 by 20, in the colour of the text.
const ICONS = {
  Specification: 'M6 3h6l4 4v10H6z M12 3v4h4 M8.5 11h5 M8.5 14h5',
  'Building Block specifications': 'M4 4h5v5H4z M11 4h5v5h-5z M4 11h5v5H4z M11 11h5v5h-5z',
  'Reference architecture': 'M10 3l7 3.5-7 3.5-7-3.5z M3 10l7 3.5 7-3.5 M3 13.5l7 3.5 7-3.5',
  Guide: 'M4 4.5c2-1 4-1 6 .5 2-1.5 4-1.5 6-.5v11c-2-1-4-1-6 .5-2-1.5-4-1.5-6-.5z M10 5v11',
  Offering: 'M3.5 8h13v8.5h-13z M2.5 4.5h15V8h-15z M8 11.5h4',
};
const ARROW = '<svg class="purpose-arrow" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9l6-6M4.5 3H9v4.5"/></svg>';

/** One offering or publication: icon, name, kind and arrow. */
function entryLink(urn, className, context) {
  const kind = kindOf(urn);
  return `<a ${identifierLink(urn, className, context)}><svg class="purpose-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="${ICONS[kind]}"/></svg><span class="purpose-entry-text"><span class="purpose-entry-name">${text(context.index.get(urn).name)}</span> <span class="purpose-entry-kind">${kind}</span></span>${ARROW}</a>`;
}

const chip = (href, label) => `<a class="purpose-chip" href="${text(href)}">${text(label)}</a>`;
const chipList = (label, chips) => `<ul class="purpose-chips" aria-label="${text(label)}">${chips.map((item) => `<li>${item}</li>`).join('')}</ul>`;
const valueChip = (value, context) => chip(context.valueHref(value.id), value.label);
const identifierLine = (urn) => `<p class="purpose-identifier"><span>Identifier</span> <code>${text(urn)}</code></p>`;
const goToButton = (offering, context) =>
  `<p class="purpose-go-to"><a ${identifierLink(offering.urn, 'purpose-button purpose-button-line', context)}>Go to the ${text(lowerFirst(offering.name))}${ARROW}</a></p>`;

/**
 * A value proposition as a wide row. The heading has no id, because the row carries the
 * anchor and Starlight gives a permalink only to Markdown headings.
 */
function valueRow(value, level, context) {
  const draft = value.status === 'draft' ? ' <span class="purpose-badge">Draft</span>' : '';
  const groups = value.beneficiaries.map((id) => chip(context.href(`for/${id}`), GROUPS.find((group) => group.id === id).name));
  return [
    `<article class="purpose-row not-content" id="${value.id}" data-offerings="${value.offering_ids.join(' ')}" data-groups="${value.beneficiaries.join(' ')}">`,
    '<div class="purpose-row-value">',
    `<h${level} class="purpose-row-title">${text(value.label)}${draft}</h${level}>`,
    `<p class="purpose-row-statement">${text(value.statement)}</p>`,
    chipList('Who gains it', groups),
    identifierLine(value.urn),
    '</div>',
    '<div class="purpose-row-delivery">',
    '<p class="purpose-row-label">Delivered by</p>',
    `<ul>${value.offerings.map((urn) => `<li>${entryLink(urn, 'purpose-entry', context)}</li>`).join('')}</ul>`,
    '</div>',
    '</article>',
  ].join('\n');
}

const valueRows = (values, level, context) => values.map((value) => valueRow(value, level, context)).join('\n');

// --- Pages of the source --------------------------------------------------------

const HINT_TITLES = { info: 'Note', success: 'Tip', warning: 'Caution', danger: 'Danger' };

function tagMarkup(tag, body) {
  const { attributes } = tag;
  if (tag.name === 'hint') {
    const title = text(attributes.label ?? HINT_TITLES[attributes.style]);
    return `<aside class="purpose-hint purpose-hint-${attributes.style}" aria-label="${title}">\n<p class="purpose-hint-title">${title}</p>\n\n${body}\n\n</aside>`;
  }
  if (tag.name === 'status') return '<p class="purpose-status">In development</p>';
  if (tag.name === 'myths') return `<div class="purpose-myths">\n\n${body}\n\n</div>`;
  if (tag.name === 'myth') {
    return `<article class="purpose-myth">\n<p class="purpose-myth-claim"><span>Myth</span> <s>${text(attributes.claim)}</s></p>\n<div class="purpose-myth-fact">\n<p class="purpose-myth-label">Fact</p>\n\n${body}\n\n</div>\n</article>`;
  }
  if (tag.name === 'stepper') return `<ol class="purpose-steps">\n\n${body}\n\n</ol>`;
  return `<li class="purpose-step">\n\n${body}\n\n</li>`;
}

/** The source with every tag replaced by its markup; the Markdown in the tags stays Markdown. */
function expandTags(source, tags, markup) {
  const write = (start, end, children) => {
    let output = '';
    let position = start;
    for (const child of children) {
      const body = write(child.bodyStart, child.bodyEnd, child.children).trim();
      output += `${source.slice(position, child.start)}\n\n${markup(child, body)}\n\n`;
      position = child.end;
    }
    return output + source.slice(position, end);
  };
  return write(0, source.length, tags);
}

/**
 * The tag markup of a page. In "What we offer", the promise of each offering is that of the
 * index, which applies where the chapter differs, and a button to the offering follows it.
 */
function tagWriter(page, context) {
  if (page.sourceName !== OFFER_CHAPTER) return tagMarkup;
  const sections = offeringSections(page.tree, context.offerings, page.sourceName);
  const promises = new Map(context.offerings.map((offering) => [promiseHint(page.tags, sections.get(offering.urn)), offering]));
  return (tag, body) => {
    const offering = promises.get(tag);
    return offering ? `${tagMarkup(tag, `<p>${text(offering.promise)}</p>`)}\n\n${goToButton(offering, context)}` : tagMarkup(tag, body);
  };
}

/** The `Value propositions:` line of a story step as chips, followed by the offerings that deliver them. */
function storyChips(paragraph, page, context) {
  const written = collapse(textContent(paragraph));
  if (!/^Value propositions?:/.test(written)) return undefined;
  const values = paragraph.children.filter((node) => node.type === 'link').map(({ url }) => {
    const { pathname, fragment } = splitReference(url);
    const value = pathname && localTarget(page.sourceName, decodedPathname(page.sourceName, pathname)) === OFFER_CHAPTER
      ? context.valuesById.get(fragment.slice(1))
      : undefined;
    if (!value) throw new Error(`${page.sourceName}: ${url} is not a value proposition in ${REGISTER}`);
    return value;
  });
  if (!values.length) throw new Error(`${page.sourceName}: "${written}" links to no value proposition`);
  const offerings = context.offerings.filter(({ id }) => values.some((value) => value.offering_ids.includes(id)));
  const row = (label, chips) => `<div class="purpose-step-links not-content"><span>${label}${chips.length === 1 ? '' : 's'}:</span>${chipList(`${label}${chips.length === 1 ? '' : 's'}`, chips)}</div>`;
  return [
    row('Value proposition', values.map((value) => valueChip(value, context))),
    row('Offering', offerings.map((offering) => chip(context.href('resources/offerings', offering.id), offering.name))),
  ].join('\n');
}

/** The body of a source page. `resolve` turns a reference of the source into its address on the site. */
function pageBody(page, context, resolve) {
  const { sourceName, frontmatter } = page;
  const source = expandTags(page.source, page.tags, tagWriter(page, context));
  const tree = parser.parse(source);
  const range = (node) => ({ start: offset(node.position.start, sourceName), end: offset(node.position.end, sourceName) });
  const replacements = [];
  const replaced = [];
  const replace = (start, end, value) => {
    replacements.push({ start, end, value });
    replaced.push([start, end]);
  };
  const isReplaced = (node) => {
    const { start } = range(node);
    return replaced.some(([from, to]) => start >= from && start < to);
  };

  const { node: yaml } = sourceFrontmatter(tree);
  if (yaml) replace(range(yaml).start, range(yaml).end, '');
  const first = tree.children.find((node) => node !== yaml);
  if (frontmatter.abstract && first?.type === 'paragraph' && collapse(textContent(first)) === collapse(frontmatter.abstract)) {
    replace(range(first).start, range(first).end, '');
  }

  // A block that presents a value proposition becomes its row, with the text of the register.
  const rowIds = new Set();
  if (sourceName === OFFER_CHAPTER) {
    for (const block of valueBlocks(tree, source, sourceName)) {
      const value = context.valuesByUrn.get(block.urn);
      if (value && block.anchor && !rowIds.has(value.id)) {
        rowIds.add(value.id);
        replace(block.start, block.end, valueRow(value, 4, context));
      } else {
        replace(range(block.identifier).start, range(block.identifier).end, identifierLine(block.urn));
      }
    }
  }
  // Another heading with the name of a row must not take the id of the row.
  const slugger = new GithubSlugger();
  visit(tree, 'heading', (node) => {
    if (isReplaced(node) || !rowIds.has(slug(collapse(textContent(node))))) return;
    const id = slugger.slug(`${collapse(textContent(node))} section`);
    const { start } = range(node.children[0]);
    replacements.push({ start, end: start, value: `<a id="${id}" href="#${id}"></a>` });
  });
  if (sourceName === STORY) {
    visit(tree, 'paragraph', (node) => {
      const chips = storyChips(node, page, context);
      if (chips) replace(range(node).start, range(node).end, chips);
    });
  }

  const elements = identifierElements(tree, sourceName, context.index);
  elements.forEach((element, position) => {
    replace(element.start, element.end, identifierName(element.urn, context));
    // Several identifiers in one table cell go on a line each.
    const next = elements[position + 1];
    if (next?.parent === element.parent && element.parent.type === 'tableCell' && /^,\s*$/.test(source.slice(element.end, next.start))) {
      replace(element.end, next.start, '<br>');
    }
  });

  visit(tree, (node) => {
    if (!['link', 'image', 'html'].includes(node.type) || isReplaced(node)) return;
    if (node.type === 'html') {
      const value = node.value.replace(HTML_REFERENCE, (...match) => {
        const { attribute, quote, url } = match.at(-1);
        return `${attribute}=${quote}${resolve(url)}${quote}`;
      });
      if (value !== node.value) replacements.push({ ...range(node), value });
      return;
    }
    const url = resolve(node.url);
    if (url !== node.url) replacements.push({ ...destinationRange(source, node, sourceName), value: url });
  });
  return applyReplacements(source, replacements, sourceName).trim();
}

/** Every id a generated Markdown body gives its page. */
function bodyAnchors(body, sourceName) {
  const tree = parser.parse(body);
  const ids = headingDetails(tree, sourceName).map((heading) => heading.id);
  visit(tree, 'html', (node) => {
    for (const match of node.value.matchAll(/\sid="([^"]+)"/g)) ids.push(match[1]);
  });
  return new Set(ids);
}

function loadChapter(sourceName, buffer) {
  const source = buffer.toString('utf8');
  const tree = parser.parse(source);
  const { value: frontmatter } = sourceFrontmatter(tree);
  if (typeof frontmatter.title !== 'string' || !frontmatter.title.trim()) throw new Error(`${sourceName}: title is required in the front matter`);
  if (frontmatter.abstract !== undefined && typeof frontmatter.abstract !== 'string') throw new Error(`${sourceName}: abstract must be text`);
  const top = tree.children.find((node) => node.type === 'heading' && node.depth === 1);
  if (top) throw new Error(`${sourceName}:${top.position.start.line}: the title is in the front matter; start headings at ##`);
  return { sourceName, source, tree, frontmatter, title: frontmatter.title.trim(), route: routeFor(sourceName), tags: readTags(source, sourceName) };
}

// --- Generated pages --------------------------------------------------------------

/** A Markdown heading with a given id, for a page whose anchors come from its data. */
const headingWithId = (level, id, title) => `${'#'.repeat(level)} <a id="${id}" href="#${id}"></a>${markdownText(title)}`;
const markdownText = (value) => String(value).replace(/[\\`*_{}[\]<>#|~&:!]/g, '\\$&');

// Without this script the page is complete and the filters stay hidden.
const FILTER_SCRIPT = `<script>
(() => {
  const filters = document.querySelector('[data-purpose-filters]');
  const rows = [...document.querySelectorAll('.purpose-row')];
  const count = document.querySelector('[data-purpose-count]');
  const chosen = { offerings: '', groups: '' };
  filters.hidden = false;
  filters.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { filter, value } = button.dataset;
    chosen[filter] = value;
    for (const other of filters.querySelectorAll('button')) {
      if (other.dataset.filter === filter) other.setAttribute('aria-pressed', String(other === button));
    }
    for (const row of rows) {
      row.hidden = !Object.entries(chosen).every(([key, id]) => !id || row.dataset[key].split(' ').includes(id));
    }
    count.textContent = 'Showing ' + rows.filter((row) => !row.hidden).length + ' of ' + rows.length + ' value propositions';
  });
})();
</script>`;

function filterRow(label, filter, choices) {
  const button = ({ id, name }, pressed) => `<button type="button" class="purpose-chip" data-filter="${filter}" data-value="${id}" aria-pressed="${pressed}">${text(name)}</button>`;
  return `<fieldset><legend>${label}</legend>${button({ id: '', name: 'All' }, true)}${choices.map((choice) => button(choice, false)).join('')}</fieldset>`;
}

function registerPage(context) {
  const { values, offerings, groups } = context;
  return {
    sourceName: REGISTER,
    route: routeFor(REGISTER),
    title: 'Value propositions',
    lead: "What GovStack's offerings deliver, and to whom.",
    settings: { tableOfContents: false },
    body: [
      '<div class="purpose-filters not-content" data-purpose-filters hidden>',
      filterRow('Offering', 'offerings', offerings.filter((offering) => offering.values.length)),
      filterRow('For', 'groups', groups.filter((group) => group.values.length)),
      '</div>',
      `<p class="purpose-note">Writing a GovStack publication? Each row shows the identifier to cite: see <a href="${text(context.href('for/contributors', slug(CITE_HEADING)))}">${CITE_HEADING}</a>.</p>`,
      `<p class="purpose-count" data-purpose-count aria-live="polite">${values.length} value propositions</p>`,
      `<div class="purpose-rows">\n${valueRows(values, 2, context)}\n</div>`,
      FILTER_SCRIPT,
    ].join('\n'),
  };
}

// The kinds of publication, in the order in which the offerings page lists them.
const PUBLICATION_KINDS = [
  ['Specification', 'Specifications'],
  ['Building Block specifications', 'Building Block specifications'],
  ['Reference architecture', 'Reference architecture'],
  ['Guide', 'Guides'],
];

function offeringsPage(context) {
  const { offerings, valuesByUrn, valuesById } = context;
  const sections = offerings.map((offering) => {
    const published = PUBLICATION_KINDS.flatMap(([kind, title]) => {
      const items = offering.publications.filter((publication) => kindOf(publication.urn) === kind);
      if (!items.length) return [];
      const rows = items.map((publication) => {
        const chips = publication.values.map((id) => valueChip(valuesById.get(id), context));
        return `<li>${entryLink(publication.urn, 'purpose-publication', context)}${chips.length ? `<div class="purpose-delivers"><span>Delivers</span>${chipList(`Value propositions that ${publication.name} delivers`, chips)}</div>` : ''}</li>`;
      });
      return [`### ${title}`, `<ul class="purpose-publications not-content">\n${rows.join('\n')}\n</ul>`];
    });
    const chips = offering.values.map((urn) => valueChip(valuesByUrn.get(urn), context));
    return [
      headingWithId(2, offering.id, offering.name),
      [
        '<div class="purpose-offering not-content">',
        `<p class="purpose-promise">${text(offering.promise)}</p>`,
        goToButton(offering, context),
        identifierLine(offering.urn),
        chips.length ? `<p class="purpose-label">Value propositions</p>\n${chipList(`Value propositions that ${offering.name} delivers`, chips)}` : '',
        '</div>',
      ].filter(Boolean).join('\n'),
      ...published,
    ].join('\n\n');
  });
  return {
    sourceName: 'resources/offerings.md',
    route: 'resources/offerings',
    title: 'Offerings',
    lead: 'Everything GovStack offers, and where to find it.',
    generated: true,
    body: `${sections.join('\n\n')}\n\n<p class="purpose-note">This page is generated from the GovStack index and the value propositions.</p>`,
  };
}

/** The steps of the story on a ring, with an ordered list in its place on small screens. */
function cyclePicture({ steps, href }) {
  const radius = Math.max(172, 20 * steps.length);
  const node = 27;
  const width = 556 + 2 * radius;
  const height = 216 + 2 * radius;
  const [cx, cy] = [width / 2, height / 2];
  const at = (angle, distance = radius) => [cx + distance * Math.cos(angle), cy + distance * Math.sin(angle)].map((value) => Number(value.toFixed(1)));
  const angleOf = (position) => -Math.PI / 2 + (2 * Math.PI * position) / steps.length;
  const gap = (node + 9) / radius; // kept free on both sides of a node
  const story = href(routeFor(STORY));
  const arrows = steps.length < 2 ? [] : steps.map((_, position) => {
    const [x1, y1] = at(angleOf(position) + gap);
    const [x2, y2] = at(angleOf(position + 1) - gap);
    const last = position === steps.length - 1 ? ' purpose-cycle-again' : '';
    return `<path class="purpose-cycle-arrow${last}" d="M${x1} ${y1} A${radius} ${radius} 0 0 1 ${x2} ${y2}" marker-end="url(#purpose-cycle-head)"/>`;
  });
  const nodes = steps.map((step, position) => {
    const angle = angleOf(position);
    const [x, y] = at(angle);
    const side = Math.cos(angle);
    const anchor = side > 0.25 ? 'start' : side < -0.25 ? 'end' : 'middle';
    const [labelX, beside] = at(angle, radius + node + 18);
    const room = anchor === 'middle' ? width : anchor === 'start' ? width - labelX : labelX;
    const lines = labelLines(step.short, room / 14); // about 14 units a character
    const above = anchor === 'middle' ? (Math.sin(angle) < 0 ? -34 : 30) : 2;
    const top = beside + above - 15 * (lines.length - 1);
    const who = step.everyone ? 'All four groups' : step.groups.map((id) => (id === 'providers' ? 'Providers' : GROUPS.find((group) => group.id === id).name)).join(', ');
    const label = lines.map((line, at) => `<tspan x="${labelX}" dy="${at ? 28 : 0}">${text(line)}</tspan>`).join('');
    return [
      `<a class="purpose-node purpose-node-${step.everyone ? 'everyone' : (step.groups[0] ?? 'other')}" href="${text(href(routeFor(STORY), step.id))}">`,
      `<circle cx="${x}" cy="${y}" r="${node}"/>`,
      `<text class="purpose-node-number" x="${x}" y="${y + 8}" text-anchor="middle">${position + 1}</text>`,
      `<text class="purpose-node-label" y="${top}" text-anchor="${anchor}">${label}</text>`,
      `<text class="purpose-node-groups" x="${labelX}" y="${top + 26 + 28 * (lines.length - 1)}" text-anchor="${anchor}">${text(who)}</text>`,
      '</a>',
    ].join('');
  });
  return [
    '<figure class="purpose-cycle not-content">',
    `<svg viewBox="0 0 ${width} ${height}" role="group" aria-labelledby="purpose-cycle-title">`,
    `<title id="purpose-cycle-title">The story as a cycle of ${steps.length} steps. Our offerings support all phases.</title>`,
    '<defs><marker id="purpose-cycle-head" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1 L8 5 L1 9"/></marker></defs>',
    ...arrows,
    ...nodes,
    `<circle class="purpose-cycle-centre" cx="${cx}" cy="${cy}" r="${radius - node - 24}"/>`,
    `<text class="purpose-cycle-statement" text-anchor="middle"><tspan x="${cx}" y="${cy - 20}">Our offerings support</tspan><tspan x="${cx}" y="${cy + 8}">all phases</tspan></text>`,
    `<a class="purpose-cycle-more" href="${text(story)}"><text x="${cx}" y="${cy + 42}" text-anchor="middle">See how</text></a>`,
    '</svg>',
    '<div class="purpose-cycle-small">',
    `<ol>${steps.map((step) => `<li><a href="${text(href(routeFor(STORY), step.id))}">${text(step.heading)}</a></li>`).join('')}</ol>`,
    `<p>Our offerings support all phases. <a href="${text(story)}">See how</a></p>`,
    '</div>',
    '</figure>',
  ].join('\n');
}

/** One line, or two of about the same length if one would leave the picture. */
function labelLines(label, characters) {
  const words = label.split(' ');
  if (label.length <= characters || words.length < 2) return [label];
  const splits = words.slice(1).map((_, position) => [words.slice(0, position + 1).join(' '), words.slice(position + 1).join(' ')]);
  return splits.toSorted((left, right) => Math.abs(left[0].length - left[1].length) - Math.abs(right[0].length - right[1].length))[0];
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const numberWord = (value) => NUMBERS[value] ?? String(value);
const counted = (value, noun) => `${value} ${noun}${value === 1 ? '' : 's'}`;
const band = (className, blocks) => `<section class="purpose-band${className}">\n\n${blocks.join('\n\n')}\n\n</section>`;
const button = (href, label) => `<a class="purpose-button" href="${text(href)}">${text(label)}</a>`;

function frontPage(context) {
  const { metadata, version, authors, groups, offerings, values, mission, href } = context;
  // An owner that is still a placeholder, such as govstack:team:<owner>, is not a name.
  const owner = /^[^<>]+$/.test(metadata.owner_group ?? '') ? `<code>${text(metadata.owner_group)}</code>` : 'to be decided';
  const facts = [
    ['Identifier', `<code>${text(metadata.urn ?? '')}</code>`],
    ['Version', text([version.version, version.release_date].filter(Boolean).join(' · '))],
    ['Owner', owner],
    ['Authors', text(authors.map(({ name, roles = [] }) => (roles.length ? `${name} (${roles.join(', ')})` : name)).join(', '))],
  ];
  const cards = groups.map((group) => [
    `<li><a class="purpose-card" href="${text(href(`for/${group.id}`))}">`,
    `<h3>${text(group.name)}</h3>`,
    `<p>${text(group.examples)}</p>`,
    group.values.length ? `<p class="purpose-card-count">${counted(group.values.length, 'value proposition')}</p>` : '',
    `<p class="purpose-card-more">${group.values.length ? 'See what you gain' : 'See what GovStack offers you'}</p>`,
    '</a></li>',
  ].join(''));
  const promises = offerings.map((offering) =>
    `<li><h3>${text(offering.name)}</h3><p>${text(offering.promise)}</p><p class="purpose-promises-more"><a href="${text(href('resources/offerings', offering.id))}" aria-label="See the offering ${text(offering.name)}">See the offering</a></p></li>`);
  return {
    sourceName: 'index.md',
    route: '',
    title: metadata.name,
    description: metadata.abstract,
    generated: true,
    settings: {
      template: 'splash',
      hero: {
        title: text(mission),
        tagline: text(collapse(metadata.abstract)),
        image: { html: cyclePicture(context) },
        actions: [
          { text: 'Read the story', link: href(routeFor(STORY)), variant: 'primary', attrs: { class: 'purpose-button' } },
          { text: 'The short version', link: href('short-version'), variant: 'secondary', attrs: { class: 'purpose-button purpose-button-line' } },
          { text: 'Find your role', link: '#who-are-you', variant: 'minimal', attrs: { class: 'purpose-button purpose-button-link' } },
        ],
      },
    },
    body: [
      `<dl class="purpose-facts not-content">${facts.map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`).join('')}</dl>`,
      band('', [
        '## Who are you?',
        `GovStack serves ${numberWord(groups.length).toLowerCase()} groups. Choose yours to see what GovStack offers you, the value propositions that name you, and where to start.`,
        `<ul class="purpose-cards not-content">\n${cards.join('\n')}\n</ul>`,
      ]),
      band(' purpose-band-blue', [
        `## ${numberWord(offerings.length)} offerings, one promise each`,
        `<ul class="purpose-promises not-content">\n${promises.join('\n')}\n</ul>`,
      ]),
      band(' purpose-band-light', [
        '## What deciders, funders and implementers gain',
        "The value propositions of GovStack's offerings: what each delivers, who gains it, and which offering delivers it.",
        `<div class="purpose-rows">\n${valueRows(values.filter((value) => value.status === 'active'), 3, context)}\n</div>`,
        `<p class="purpose-go-to">${button(context.valueHref(), 'See all value propositions')}</p>`,
      ]),
    ].join('\n\n'),
  };
}

function shortPage(context) {
  const { chapters, offerings, groups, valuesByUrn, vision, mission, href } = context;
  const summary = (title, sentence, extra, link, label) =>
    `<li><h3>${text(title)}</h3><p>${text(sentence)}</p>${extra}<p class="purpose-summary-more"><a href="${text(link)}" aria-label="${text(`${label}: ${title}`)}">${label}</a></p></li>`;
  const list = (items) => `<ul class="purpose-summaries not-content">\n${items.join('\n')}\n</ul>`;
  return {
    sourceName: 'short-version.md',
    route: 'short-version',
    title: 'The short version',
    lead: 'The whole Purpose Document in a few minutes: one sentence per chapter, and the promise of each offering.',
    generated: true,
    settings: { pagefind: false },
    body: [
      `<blockquote><p><strong>Vision:</strong> ${text(vision)}</p><p><strong>Mission:</strong> ${text(mission)}</p></blockquote>`,
      '## Chapters',
      list(chapters
        .filter(({ sourceName }) => sourceName.startsWith('chapters/') && sourceName !== REMARKS_CHAPTER)
        .map((page) => summary(page.title, collapse(page.frontmatter.abstract), '', href(page.route), 'Read the chapter'))),
      '## Offerings and their value propositions',
      list(offerings.map((offering) => summary(
        offering.name,
        offering.promise,
        offering.values.length ? chipList(`Value propositions that ${offering.name} delivers`, offering.values.map((urn) => valueChip(valuesByUrn.get(urn), context))) : '',
        href('resources/offerings', offering.id),
        'See the offering',
      ))),
      '## Where to start',
      `<p>Choose your group:</p>\n<div class="not-content">${chipList('Groups', groups.map((group) => chip(href(`for/${group.id}`), group.name)))}</div>`,
    ].join('\n\n'),
  };
}

const CITE_HEADING = 'Value propositions you can cite';

/** Why and how to cite a value proposition: only contributors are asked to. */
function citingSection({ values, valueHref }) {
  const rows = values.map((value) => `<tr><td><a href="${text(valueHref(value.id))}">${text(value.label)}</a></td><td><code>${text(value.urn)}</code></td><td>${text(value.status)}</td></tr>`);
  return [
    `## ${CITE_HEADING}`,
    'When you write or review a GovStack publication, refer to a value proposition by its identifier, not by its label or its position. An identifier never changes and is never reused, so a reference stays valid when the wording of a value proposition changes.',
    `Write it as \`govstack:value:<name>\`${values.length ? `, for example \`${values[0].urn}\`` : ''}. Every row of the [value propositions page](${valueHref()}) shows its identifier.`,
    `<table><thead><tr><th>Value proposition</th><th>Identifier</th><th>Status</th></tr></thead><tbody>${rows.join('')}</tbody></table>`,
  ];
}

function groupPage(group, context) {
  const { values, href } = context;
  const own = values.filter((value) => value.beneficiaries.includes(group.id));
  const facts = [['What GovStack offers you', group.offer], ['What you gain', group.their_benefit], ['Where to start', group.start]];
  const serve = href(routeFor(SERVE_CHAPTER));
  return {
    sourceName: `for/${group.id}.md`,
    route: `for/${group.id}`,
    title: `For ${lowerFirst(group.name)}`,
    label: group.name,
    lead: group.examples,
    generated: true,
    settings: { pagefind: false },
    body: [
      ...(group.id === 'contributors' ? citingSection(context) : []),
      '## Value propositions for you',
      own.length
        ? `<div class="purpose-rows">\n${valueRows(own, 3, context)}\n</div>`
        : `<p>No value proposition names this group yet. <a href="${text(serve)}">Who we serve</a> describes what GovStack offers it.</p>`,
      ...facts.filter(([, fact]) => fact).flatMap(([title, fact]) => [`## ${title}`, `<p>${text(fact)}</p>`]),
      `<p class="purpose-go-to">${button(href(routeFor(INVOLVED_CHAPTER)), 'Get involved')}</p>`,
      `<p class="purpose-note">This page is generated from the value propositions and from the tables in <a href="${text(serve)}">Who we serve</a> and Get involved.</p>`,
    ].join('\n\n'),
  };
}

// --- The publication ----------------------------------------------------------------

function pageFile(page, unofficial) {
  const frontmatter = YAML.stringify({
    title: page.title,
    description: collapse(page.description ?? page.lead ?? page.title),
    ...page.settings,
    head: [{ tag: 'meta', attrs: { name: 'robots', content: robotsContent(unofficial) } }],
  });
  const lead = page.lead && !page.settings?.hero ? `<p class="purpose-lead">${text(collapse(page.lead))}</p>\n\n` : '';
  return `---\n${frontmatter}---\n\n<div class="purpose-page">\n\n${lead}${page.body}\n\n</div>\n`;
}

function sidebarOf(toc, bySource, views) {
  const item = (entry) => entry.kind === 'group'
    ? { label: entry.label, items: entry.items.map(item) }
    : { label: bySource.get(entry.source).title, slug: bySource.get(entry.source).route };
  return [
    { label: 'Start here', items: [{ label: 'Front page', slug: '' }, { label: 'Short version', slug: 'short-version' }] },
    ...toc.sections.map(({ key, items }) => ({
      label: sectionLabel(key),
      items: [...items.map(item), ...(key === 'resources' ? [{ label: 'Offerings', slug: 'resources/offerings' }] : [])],
    })),
    { label: 'Views by group', items: views.map(({ label, route }) => ({ label, slug: route })) },
  ];
}

export async function generateSite({ sourceRoot, siteRoot, base = '/', unofficial = false }) {
  if (!sourceRoot || !siteRoot) throw new Error('generateSite requires sourceRoot and siteRoot');
  const root = await realpath(path.resolve(sourceRoot));
  const output = path.resolve(siteRoot);
  const siteBase = normalizeBase(base);
  const warnings = [];
  // Every source file that is read goes into the digest.
  const snapshots = new Map();
  const read = async (name) => {
    if (!snapshots.has(name)) snapshots.set(name, await readFile(path.join(root, name)));
    return snapshots.get(name);
  };
  const readYaml = async (name) => YAML.parse((await read(name)).toString('utf8'));

  const toc = (await readYaml('toc.yml'))?.toc;
  const metadata = await readYaml('metadata.yml');
  const { authors } = (await readYaml('authors.yml')) ?? {};
  if (!toc || typeof toc !== 'object') throw new Error('toc.yml: toc mapping is required');
  if (!metadata?.name || !Array.isArray(metadata.versions) || !metadata.versions.length) throw new Error('metadata.yml: name and versions are required');
  if (!Array.isArray(authors)) throw new Error('authors.yml: authors list is required');
  const tocModel = parseToc(toc);
  // README.md is written for contributors to the repository, and is not published.
  const sources = tocModel.ordered.filter((name) => name !== 'README.md');
  for (const name of REQUIRED_PAGES) if (!sources.includes(name)) throw new Error(`toc.yml: the purpose profile requires ${name}`);
  if (tocModel.profiles.length || tocModel.folders.length) throw new Error('toc.yml: the purpose profile has no modules and no folders');

  const index = await loadIndex(read);
  const { values, offerings } = joinModel(await loadRegister(read), index);
  const chapters = [];
  for (const name of sources) {
    if (name === REGISTER) continue;
    if (!name.endsWith('.md')) throw new Error(`toc.yml: the purpose profile cannot render ${name}`);
    chapters.push(loadChapter(name, await read(name)));
  }
  // Checked on the source, so that an error names its line.
  for (const { tree, sourceName } of chapters) identifierElements(tree, sourceName, index);
  const chapter = (name) => chapters.find((page) => page.sourceName === name);
  warnings.push(...checkOfferChapter({ ...chapter(OFFER_CHAPTER), index, values, offerings }));
  const metadataVersion = metadata.versions.find((item) => item.latest) ?? metadata.versions[0];
  const context = {
    index,
    values,
    offerings,
    groups: groupsModel({ serveTree: chapter(SERVE_CHAPTER).tree, involvedTree: chapter(INVOLVED_CHAPTER).tree, values, warnings }),
    steps: storySteps(chapter(STORY).tree, chapter(STORY).tags, STORY),
    ...visionAndMission(chapter(WHY_CHAPTER).tree),
    metadata,
    authors,
    version: metadataVersion,
    chapters,
    valuesByUrn: new Map(values.map((value) => [value.urn, value])),
    valuesById: new Map(values.map((value) => [value.id, value])),
    href: (route, id) => `${baseUrl(siteBase, route ? `${route}/` : '')}${id ? `#${id}` : ''}`,
  };
  context.valueHref = (id) => context.href(routeFor(REGISTER), id);

  const views = context.groups.map((group) => groupPage(group, context));
  const generated = [frontPage(context), shortPage(context), registerPage(context), offeringsPage(context), ...views];
  const pages = [...chapters, ...generated];
  const routes = new Set();
  for (const { route, sourceName } of pages) {
    if (routes.has(route)) throw new Error(`${sourceName}: another page already uses the route ${route || '/'}`);
    routes.add(route);
  }

  // Anchors first, without following a link: a link may lead to any page.
  for (const page of chapters) page.body = pageBody(page, context, (url) => url);
  const pageAnchors = new Map(pages.map((page) => [page.sourceName, bodyAnchors(page.body, page.sourceName)]));
  const pageRoutes = new Map(pages.map((page) => [page.sourceName, page.route]));
  for (const page of chapters) {
    page.lead = page.frontmatter.abstract;
    page.body = pageBody(page, context, (url) => {
      if (isExternalReference(url)) return url;
      const { pathname, fragment } = splitReference(url);
      const target = pathname ? localTarget(page.sourceName, decodedPathname(page.sourceName, pathname)) : page.sourceName;
      const id = decodeURIComponent(fragment.slice(1));
      // A link to a value proposition goes to its row, except inside the chapter that presents it.
      if (target === OFFER_CHAPTER && context.valuesById.has(id) && (pathname || !pageAnchors.get(OFFER_CHAPTER).has(id))) return context.valueHref(id);
      return rewriteReference({ url, sourceName: page.sourceName, pageRoutes, pageAnchors, base: siteBase });
    });
  }

  const supportPaths = collectReferencedSupportPaths(chapters, new Set(sources));
  assertReferencedSupportPathsAllowed(supportPaths);
  const supportFiles = await copySupportFiles(root, output, new Set(sources), snapshots, supportPaths, warnings);

  for (const page of pages) {
    const file = path.join(output, 'src/content/docs', page.route ? `${page.route}.md` : 'index.md');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, pageFile(page, unofficial));
  }

  return {
    title: metadata.name,
    version: metadataVersion.version,
    repository: metadata.repository,
    canonicalUrl: metadata.url,
    sourceDigest: sourceDigest(snapshots),
    ...(await gitSourceState(root)),
    sidebar: sidebarOf(tocModel, new Map(pages.map((page) => [page.sourceName, page])), views),
    supportFiles,
    supportIndexes: [],
    redirects: [],
    warnings: [...new Set(warnings)],
    pages: pages.map((page) => ({
      source: page.sourceName,
      route: page.route,
      title: page.title,
      anchors: [...pageAnchors.get(page.sourceName)].map((id) => ({ id })),
      ...(page.generated ? { generated: true } : {}),
    })),
  };
}
