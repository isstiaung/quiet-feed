/** The helper's settings: a switch for each thing it does, per site. */
'use strict';
const { SITES, MINUTE_CHOICES, withDefaults, usageFor } = self.QuietFeedHelper;

function el(tag, props, ...kids) {
  const node = Object.assign(document.createElement(tag), props || {});
  for (const kid of kids) node.append(kid);
  return node;
}

async function save(change) {
  const settings = withDefaults((await chrome.storage.local.get('settings')).settings);
  change(settings);
  await chrome.storage.local.set({ settings });
}

function toggle(id, option, label, note, checked) {
  const box = el('input', { type: 'checkbox', checked, id: id + '-' + option });
  box.addEventListener('change', () => save(s => { s[id][option] = box.checked; }));
  return el('label', { className: 'row' }, box, el('span', {}, el('b', {}, label), note ? el('small', {}, note) : ''));
}

async function draw() {
  const stored = await chrome.storage.local.get(['settings', 'usage']);
  const settings = withDefaults(stored.settings);
  const usage = usageFor(stored.usage, Date.now());
  const root = document.getElementById('sites');
  // The controls are made again, so put the keyboard back where it was.
  const focused = root.contains(document.activeElement) ? document.activeElement.id : '';
  root.textContent = '';
  for (const [id, site] of Object.entries(SITES)) {
    const section = el('section', {}, el('h2', {}, site.label));
    for (const block of site.blocks) {
      if (block.label) section.append(toggle(id, block.option, block.label, block.note, settings[id][block.option]));
    }
    if (site.following) section.append(toggle(id, site.following.option, site.following.label, site.following.note, settings[id][site.following.option]));

    const minutes = el('select', { id: id + '-limitMinutes', ariaLabel: 'Minutes a day on ' + site.label });
    for (const n of MINUTE_CHOICES) minutes.append(el('option', { value: String(n), textContent: n + ' minutes', selected: n === settings[id].limitMinutes }));
    minutes.addEventListener('change', async () => { await save(s => { s[id].limitMinutes = Number(minutes.value); }); draw(); });
    const used = Math.floor(usage.seconds[id] / 60);
    const note = settings[id].limit
      ? used + ' of ' + settings[id].limitMinutes + ' minutes used today. Messages do not count and stay open after that'
      : 'Shows a stop page once the day\'s time is used. Messages do not count and stay open';
    section.append(toggle(id, 'limit', 'Daily time limit', note, settings[id].limit));
    section.append(el('div', { className: 'row indent' }, minutes));
    root.append(section);
  }
  if (focused && document.getElementById(focused)) document.getElementById(focused).focus();
}

// The lists: one press for each. In Brave it copies the list's link and
// opens Brave's page for lists, where the link is pasted; the helper cannot
// add a list itself. Elsewhere it copies the link, for the blocker's own page.
const IN_BRAVE = typeof navigator.brave !== 'undefined';

/** Asks the background part to open Brave's page for lists: this popup closes when a tab opens. */
function openListsPage() {
  chrome.runtime.sendMessage({ open: 'lists' }).catch(() => {});
}

async function drawLists() {
  const open = document.getElementById('open-lists');
  // Only Brave has a page of its own for lists; elsewhere a blocker has it.
  open.hidden = !IN_BRAVE;
  open.addEventListener('click', openListsPage);
  document.getElementById('lists-how').textContent = IN_BRAVE
    ? 'Press Add beside a thing to hide. Its link is copied and Brave\'s list settings open: paste it under "Add custom filter lists" and press Enter. Each list you add gets its own switch there.'
    : 'Hiding is done by lists you add to a blocker such as uBlock Origin Lite or AdGuard, one for each thing. Copy a link, then paste it where your blocker takes lists.';
  const copied = (await chrome.storage.local.get('listsCopied')).listsCopied || {};
  const rows = document.getElementById('list-rows');
  let site = null;
  for (const list of self.QuietFeedLists) {
    if (list.site !== site) { site = list.site; rows.append(el('h3', {}, SITES[site].label)); }
    const idle = () => IN_BRAVE ? (copied[list.file] ? 'Add again' : 'Add') : 'Copy link';
    const copy = el('button', { type: 'button', textContent: idle(), className: 'copy' });
    copy.dataset.file = list.file;
    const note = el('small', { className: 'done', textContent: 'Link copied before', hidden: !copied[list.file] });
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(list.url);
      copied[list.file] = true;
      await chrome.storage.local.set({ listsCopied: copied });
      note.hidden = false;
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = idle(); }, 1500);
      if (IN_BRAVE) openListsPage();
    });
    rows.append(el('div', { className: 'list' }, el('span', {}, el('b', {}, list.name.replace(/^[^,]+, /, '')), el('small', {}, list.what), note), copy));
  }
}
drawLists();

chrome.storage.onChanged.addListener((changes, area) => {
  // Redraw for a new count, but not while someone is using a control.
  if (area === 'local' && !document.activeElement.matches('select')) draw();
});
draw();
