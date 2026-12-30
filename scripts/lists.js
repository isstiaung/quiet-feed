/**
 * Reads the lists in lists/ and checks every line against the rule forms this
 * project allows. Used by the tests and by scripts/build-lists.js.
 *
 * The allowed forms are the ones that were tried in Brave and found to work
 * (see CONTRIBUTING.md, "Rule forms"):
 *
 *   site##selector
 *   site##selector:has-text(/words/)             hide what holds these words
 *   site##selector:has-text(/words/):upward(n)   ...or the block n levels above it
 *   site##selector:has-text(/words/):upward(selector)
 *   site##selector:matches-css(property: value)
 *
 * The plain selector may use :has(), :is(), :not(), :where() and the
 * child-position classes, and nothing else. The words must be anchored
 * (/^...$/). Any other form is refused, most of all anything written after a
 * text test: in Brave, "span:has-text(/x/):upward(1) ~ div" hid a whole feed.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const LISTS_DIR = path.join(__dirname, '..', 'lists');
const HOMEPAGE = 'https://github.com/isstiaung/quiet-feed';
// People's browsers read the lists from the `live` branch, which only a
// release moves (.github/workflows/release.yml). A release download address
// would not do: GitHub serves those as files to save, and Brave ignores a
// list that does not arrive as plain text (tried).
const RAW_BASE = 'https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/';

// Which sites a list may name, by the start of its file name.
const SITES = {
  instagram: { label: 'Instagram', domains: 'www.instagram.com' },
  x: { label: 'X', domains: 'x.com,twitter.com' },
};

// The only "! Word: value" lines a list may have.
const HEADER = ['Title', 'Description', 'Homepage', 'License', 'Expires'];
const OPERATORS = [':has-text(', ':upward(', ':matches-css('];
// The only pseudo-classes a plain selector may use. Anything else is refused,
// so a rule form nobody has tried cannot slip in under a new name.
const PSEUDO = new Set([
  'has', 'is', 'not', 'where', 'empty',
  'first-child', 'last-child', 'only-child', 'nth-child', 'nth-last-child',
  'first-of-type', 'last-of-type', 'only-of-type', 'nth-of-type', 'nth-last-of-type',
]);
// This project does not hide ads, paid offers or app promotions. A tripwire,
// not a proof: it catches the obvious, a reviewer catches the rest.
const NOT_OURS = [
  /sponsor/i, /promoted/i, /placementTracking/i, /\/i\/premium/i, /\/i\/verified/i, /Premium/i,
  /meta_verified/i, /subscribe/i, /threads\.(net|com)/i, /\bads?\b/i, /Get the app/i, /Open (the )?app/i,
];

function topicFiles() {
  return fs.readdirSync(LISTS_DIR).filter(f => f.endsWith('.txt')).sort();
}

function siteOf(file) {
  const id = file.split('-')[0];
  return SITES[id] ? id : null;
}

/** Where the [ at `from` closes, minding quotes. -1 if it never does. */
function closingBracket(selector, from) {
  let quote = false;
  for (let i = from + 1; i < selector.length; i++) {
    if (selector[i] === '"') quote = !quote;
    else if (!quote && selector[i] === ']') return i;
    else if (!quote && selector[i] === '[') return -1;
  }
  return -1;
}

/** What is wrong with the words of a text test, given as the pattern's source. */
function wordErrors(source, flags) {
  const errors = [];
  if (!source.startsWith('^') || !source.endsWith('$')) errors.push('has words that are not anchored: write /^the words$/ so a sentence that merely contains them cannot match');
  let re = null;
  try { re = new RegExp(source, flags); } catch (e) { errors.push('has words that are not a valid pattern: ' + e.message); }
  // Outside (...) and [...], a | splits the pattern into halves that are each
  // anchored at one end only, and a . matches anything.
  let depth = 0;
  let cls = false;
  for (const [at, c] of [...source].entries()) {
    if (cls) { if (c === ']') cls = false; continue; }
    if (c === '[') { cls = true; if (source[at + 1] === '^') errors.push('has a [^...], which matches almost anything; name the characters you mean'); }
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '|' && depth === 0) errors.push('has a | outside brackets, which undoes the anchors; write /^(this|that)$/');
    else if (c === '.') errors.push('has a "." that matches any character; write [.] for a full stop');
  }
  if (re && re.test('')) errors.push('has words that match nothing at all, so every element would match');
  return errors;
}

/**
 * Walks a selector once. Returns what is wrong with it as a plain selector,
 * and where each test (:has-text and the like) starts outside quotes.
 */
function scan(selector) {
  const errors = [];
  const tests = [];
  let quote = false;
  let paren = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (quote) { if (c === '"') quote = false; continue; }
    if (c === '"') { quote = true; continue; }
    if (c === "'") { errors.push('uses a single quote outside a "..." value'); continue; }
    if (c === '[') {
      // An attribute test: a plain lower-case name, and a value in double
      // quotes if there is one. Some blockers read other names as tests of
      // their own ([-ext-contains="..."]).
      const end = closingBracket(selector, i);
      const inside = end === -1 ? '' : selector.slice(i + 1, end);
      if (end === -1) { errors.push('has a [ that is never closed'); break; }
      if (!/^[a-z][a-z0-9-]*(?:[~|^$*]?="[^"]*")?$/.test(inside)) errors.push('has an attribute test that is not of the form [name], [name="value"] or [name*="value"]: [' + inside + ']');
      i = end;
      continue;
    }
    if (c === ']') { errors.push('has a ] with no ['); continue; }
    if (c === ',' && paren === 0) { errors.push('has a comma outside brackets; write one rule per line, or :is(a, b)'); continue; }
    if (c === '(') { paren++; continue; }
    if (c === ')') { paren--; if (paren < 0) { errors.push('has a ) with no ('); paren = 0; } continue; }
    if (c === ':') {
      const op = OPERATORS.find(o => selector.startsWith(o, i));
      if (op) { tests.push({ at: i, op, depth: paren }); continue; }
      const m = /^:([a-z-]+)/.exec(selector.slice(i));
      if (!m) errors.push('has a ":" that starts no known form');
      else if (!PSEUDO.has(m[1])) errors.push('uses :' + m[1] + ', which is not allowed');
      continue;
    }
    if (!/[A-Za-z0-9 _.#*>+~,-]/.test(c)) errors.push('has "' + c + '" where a selector cannot have it');
  }
  if (quote) errors.push('has a " that is never closed');
  if (paren !== 0) errors.push('has a ( that is never closed');
  return { errors: [...new Set(errors)], tests };
}

/** What is wrong with a selector that must have no test in it. */
function plainErrors(selector) {
  const found = scan(selector);
  const errors = found.errors.slice();
  if (found.tests.length) errors.push('has a test where only a plain selector may be');
  if (!selector.trim() || selector !== selector.trim()) errors.push('is empty or has a space at an end');
  else if (!/^[A-Za-z*#.\[:]/.test(selector)) errors.push('does not start like a selector');
  return errors;
}

/** One selector, split into the plain part and what is tested after it. */
function parseSelector(selector) {
  const errors = [];
  if (selector.includes('\\')) errors.push('has a backslash; Brave mangles those (write [0-9], not \\d)');
  if (/[^\x20-\x7e]/.test(selector)) errors.push('has a character outside plain ASCII');
  const first = scan(selector).tests[0];
  const rule = { selector, base: first ? selector.slice(0, first.at) : selector, text: null, upward: null, css: null };
  for (const e of plainErrors(rule.base)) errors.push('before any test, the selector ' + e);
  if (first) {
    // Found by trial: AdGuard 5.6 reads :not(:has(...)) differently when a
    // test follows it, and hid a whole page. Inside :upward() it is fine.
    if (/:not\([^()]*:has\(/.test(rule.base)) errors.push('has :not(:has(...)) before a test, which AdGuard misreads; put that condition inside :upward(...)');
    const tail = selector.slice(first.at);
    let m;
    if ((m = /^:has-text\(\/([^/]+)\/(i?)\)(.*)$/.exec(tail))) {
      for (const e of wordErrors(m[1], m[2])) errors.push(e);
      rule.text = { source: m[1], flags: m[2] };
      const rest = m[3];
      if (rest) {
        const up = /^:upward\((.*)\)$/.exec(rest);
        if (!up) errors.push('has something after the text test that is not :upward(): ' + rest);
        else if (/^\d+$/.test(up[1])) {
          if (/^[1-8]$/.test(up[1])) rule.upward = Number(up[1]);
          else errors.push(':upward() takes 1 to 8 levels');
        } else {
          const bad = plainErrors(up[1]);
          for (const e of bad) errors.push('inside :upward(), the selector ' + e);
          if (!bad.length) rule.upward = up[1];
        }
      }
    } else if ((m = /^:matches-css\(([a-z-]+): ([a-z0-9#%.-]+(?:\([0-9a-z,.% -]*\))?)\)$/.exec(tail))) {
      rule.css = { property: m[1], value: m[2] };
    } else {
      errors.push('ends in a form that is not allowed: ' + tail);
    }
  }
  return { rule, errors: [...new Set(errors)] };
}

/** Reads one list. Returns its header, its rules and what is wrong with it. */
function readList(file, text) {
  const errors = [];
  const meta = {};
  const rules = [];
  const site = siteOf(file);
  const lines = (text !== undefined ? text : fs.readFileSync(path.join(LISTS_DIR, file), 'utf8')).split('\n');
  lines.forEach((line, i) => {
    const where = file + ':' + (i + 1) + ' ';
    if (line !== line.trimEnd()) errors.push(where + 'ends in a space');
    if (!line) return;
    // Every line, comments too: a stray line ending inside a comment starts a
    // new line in some readers, and that line could be a rule of any kind.
    if (/[^\x20-\x7e]/.test(line)) { errors.push(where + 'has a character outside plain ASCII'); return; }
    if (line.startsWith('!#')) { errors.push(where + 'is a directive (!#include, !#if); only comments and hiding rules are allowed'); return; }
    if (line.startsWith('!')) {
      // "! Word: value" is how a list states facts about itself, and some
      // (Redirect) change what a blocker does. Only the known ones, once
      // each, above the first rule.
      const m = /^!\s*([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
      if (m) {
        const key = m[1].toLowerCase();
        if (!HEADER.includes(m[1])) errors.push(where + '"! ' + m[1] + ':" is not one of the header lines allowed (' + HEADER.join(', ') + '); reword the comment');
        else if (rules.length) errors.push(where + 'a header line must come before the first rule');
        else if (key in meta) errors.push(where + 'repeats the header line ' + m[1]);
        else meta[key] = m[2];
      }
      return;
    }
    const at = line.indexOf('##');
    if (at === -1 || line.includes('#@#') || line.includes('#?#') || line.includes('#$#') || line.indexOf('##', at + 2) !== -1) {
      errors.push(where + 'is not a hiding rule (site##selector)');
      return;
    }
    const domains = line.slice(0, at);
    const selector = line.slice(at + 2);
    if (!site) errors.push(where + 'the file name must start with ' + Object.keys(SITES).join('- or ') + '-');
    else if (domains !== SITES[site].domains) errors.push(where + 'must start with ' + SITES[site].domains + '##');
    for (const re of NOT_OURS) if (re.test(selector)) errors.push(where + 'looks like it hides an ad, a paid offer or an app promotion (' + re + '); this project does not');
    const parsed = parseSelector(selector);
    for (const e of parsed.errors) errors.push(where + e);
    rules.push(Object.assign(parsed.rule, { domains, line: i + 1, file }));
  });
  for (const key of ['title', 'description', 'homepage', 'expires']) {
    if (!meta[key]) errors.push(file + ' has no "! ' + key[0].toUpperCase() + key.slice(1) + ':" line');
  }
  if (meta.homepage && meta.homepage !== HOMEPAGE) errors.push(file + ' has the wrong Homepage');
  if (meta.expires && meta.expires !== '1 day') errors.push(file + ': Expires must be "1 day"');
  if (meta.title && !meta.title.startsWith('Quiet Feed: ')) errors.push(file + ': the title must start with "Quiet Feed: "');
  if (!rules.length) errors.push(file + ' has no rules');
  const seen = new Set();
  for (const r of rules) {
    if (seen.has(r.selector)) errors.push(file + ':' + r.line + ' repeats a rule');
    seen.add(r.selector);
  }
  return { file, site, meta, rules, errors };
}

/**
 * Whether a list depends on the site being shown in English: 'Yes' if every
 * rule does, 'Partly' if some do, 'No' if none. A rule does when it looks for
 * words, or for a button by its spoken name (aria-label).
 */
function needsEnglish(rules) {
  const does = r => /aria-label/.test(r.selector) || !!(r.text && /[A-Za-z]{3}/.test(r.text.source.replace(/\[[^\]]*\]/g, '')));
  const n = rules.filter(does).length;
  return n === 0 ? 'No' : n === rules.length ? 'Yes' : 'Partly';
}

module.exports = { LISTS_DIR, HOMEPAGE, RAW_BASE, SITES, topicFiles, siteOf, scan, parseSelector, readList, needsEnglish };
