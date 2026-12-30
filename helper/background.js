/**
 * Quiet Feed helper: the part that runs in the background.
 *
 * It has no script in any page, and it never talks to a server. From the
 * browser it learns a tab's address and width (only for Instagram and X, the
 * sites it has permission for), which window is in front, whether a tab is
 * playing sound and whether the computer is idle. That permission would also
 * give a tab's title; nothing here reads one, and a test checks that. All it
 * can do about a tab of those sites is send it somewhere else; the one other
 * thing it does is open the browser's list settings when the popup asks. The
 * decisions are in sites.js.
 *
 *   page loads         the browser's own rules, set from the settings (syncRules)
 *   moves inside a site  tabs.onUpdated gives the new address (onAddress)
 *   the time limit     counted from which tab is in front, and its address (tick)
 */
'use strict';
importScripts('sites.js');
const { SITES, withDefaults, siteOf, usageFor, overLimit, decide, pageLoadRules, addTime } = self.QuietFeedHelper;

const TICK_SECONDS = 30;
// Time between two looks counts in full only up to this; a longer gap means
// the computer slept or the browser stopped the helper.
const CAP_SECONDS = 65;
// No key press or mouse move for this long, and no sound from the tab: not counted.
const IDLE_SECONDS = 120;
const STOP_PAGE = chrome.runtime.getURL('stop.html');
// Below this width Instagram shows its narrow layout.
const NARROW_PX = 768;

const local = chrome.storage.local;
const session = chrome.storage.session;

async function readSettings() {
  return withDefaults((await local.get('settings')).settings);
}

async function readUsage(now) {
  return usageFor((await local.get('usage')).usage, now);
}

// ---- page loads -----------------------------------------------------------

async function syncRules(settings, usage) {
  const stopped = Object.keys(SITES).filter(id => overLimit(id, settings, usage));
  const want = pageLoadRules(settings, stopped);
  const have = await chrome.declarativeNetRequest.getDynamicRules();
  // The browser hands rules back with their parts in its own order, so
  // compare them with the parts sorted.
  const sorted = v => (v && typeof v === 'object' && !Array.isArray(v))
    ? Object.keys(v).sort().reduce((o, k) => { o[k] = sorted(v[k]); return o; }, {})
    : Array.isArray(v) ? v.map(sorted) : v;
  const key = rules => JSON.stringify(rules.map(r => sorted({ id: r.id, priority: r.priority, action: r.action, condition: r.condition })));
  if (key(have.slice().sort((a, b) => a.id - b.id)) === key(want)) return false;
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: have.map(r => r.id), addRules: want });
  for (const id of Object.keys(SITES)) {
    if (stops(have, id) && !stops(want, id)) lifted.set(id, { at: Date.now(), tabs: new Set() });
  }
  return true;
}

const stops = (rules, id) => rules.some(r => r.action.type === 'block' && r.condition.regexFilter.startsWith(SITES[id].hostPattern));

/** Whether the browser is still turning away page loads of a site. */
async function hasStopRule(id) {
  return stops(await chrome.declarativeNetRequest.getDynamicRules(), id);
}

// When each site's stop rule was last taken out, and the tabs loaded again
// since. A page load turned away a moment before the rule went is only
// heard of a moment after.
const lifted = new Map();
const LIFTED_MS = 1500;

/**
 * Whether the page load a tab has just reported may have been turned away by
 * a stop rule that no longer applies: the limit is not reached, and the rule
 * is still there or has only just gone. True once for each tab.
 */
async function turnedAwayByOldRule(tabId, id, now) {
  const was = lifted.get(id);
  const justGone = !!was && now - was.at < LIFTED_MS && !was.tabs.has(tabId);
  return justGone || await hasStopRule(id);
}

// ---- moves inside a site --------------------------------------------------

const stopUrl = id => STOP_PAGE + '?site=' + id;

async function tabState() {
  return (await session.get('tabs')).tabs || {};
}

/** Shows for a moment, on the helper's button, that it stepped in. */
function flag(tabId, what) {
  chrome.action.setBadgeBackgroundColor({ color: '#0F766E' }).catch(() => {});
  chrome.action.setBadgeText({ tabId, text: '×' }).catch(() => {});
  chrome.action.setTitle({ tabId, title: what + ' (Quiet Feed helper)' }).catch(() => {});
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    chrome.action.setTitle({ tabId, title: 'Quiet Feed helper' }).catch(() => {});
  }, 4000);
}

async function send(tabId, url) {
  try { await chrome.tabs.update(tabId, { url }); } catch (e) { /* the tab is gone */ }
}

// The newest address event of each tab, so a check that runs a moment later
// can tell whether the tab has moved since.
const latest = new Map();
let stamps = 0;
// Tabs that were told to step back and have not been seen to arrive yet:
// { site, good, at }. Two things depend on it. A site may show a blocked
// address and correct it a moment later; that is two address changes, and
// must lead to one step back, not two. And if the blocked address had
// replaced the page before it, one step back leaves the site altogether;
// the tab is then put back on the last good page.
const steppingBack = new Map();
const STEP_BACK_MS = 3000;
// When each tab was last put back on its good page after a step too far. If
// that page itself leads straight to a blocked address, putting the tab back
// on it again would go round for ever; the second time in a row the tab goes
// to the safe page instead.
const recovered = new Map();
const RECOVER_MS = 10000;
function recover(tabId, good, safe, now) {
  const last = recovered.get(tabId);
  recovered.set(tabId, now);
  return send(tabId, last && now - last < RECOVER_MS ? safe : good);
}

/** One step back in a tab's history. False if the browser refuses, or does not answer. */
function stepBack(tabId) {
  return Promise.race([
    chrome.tabs.goBack(tabId).then(() => true, () => false),
    new Promise(done => setTimeout(() => done(true), 1000)),
  ]);
}

/** A tab on one of our sites shows a new address. */
async function onAddress(tabId, url) {
  const now = Date.now();
  const stamp = ++stamps;
  latest.set(tabId, stamp);
  const [settings, usage, tabs] = await Promise.all([readSettings(), readUsage(now), tabState()]);
  const verdict = decide(url, settings, usage);
  if (!verdict.site) return;
  const mine = tabs[tabId] || {};
  const stepping = steppingBack.get(tabId);
  if (stepping && now - stepping.at > STEP_BACK_MS) steppingBack.delete(tabId);
  else if (stepping && verdict.kind !== 'block') {
    steppingBack.delete(tabId);
    // The step back ended on the other site: it was a step too far.
    if (verdict.site !== stepping.site) { await recover(tabId, stepping.good, stepping.to, now); return; }
  }

  // Messages and sign-in pages are never turned away by a stop rule, so there
  // is nothing to load again there (and a half-written message to lose).
  if (!verdict.exempt && !overLimit(verdict.site, settings, usage) && await turnedAwayByOldRule(tabId, verdict.site, now)) {
    // A stop rule from an earlier day is still in place (the computer slept
    // past midnight, or the browser has only just started), or went a moment
    // ago, and may have turned this page load away. Take the rule out and
    // load the page again, once.
    await syncRules(settings, usage);
    const was = lifted.get(verdict.site);
    if (was) was.tabs.add(tabId);
    await send(tabId, url);
    return;
  }
  if (verdict.kind === 'ok') {
    tabs[tabId] = { good: url, site: verdict.site, sent: mine.sent || [] };
    await session.set({ tabs });
    return;
  }
  if (verdict.kind === 'limit') {
    // The same address again in a tab that already got the stop page for it:
    // the person pressed Back from the stop page. Showing it again would trap
    // them there, so step back once more, past this address.
    if (mine.stopped === url) {
      tabs[tabId] = Object.assign({}, mine, { stopped: null, onStop: false });
      await session.set({ tabs });
      if (!await stepBack(tabId)) { await send(tabId, stopUrl(verdict.site)); return; }
      setTimeout(async () => {
        if (latest.get(tabId) !== stamp) return;
        try {
          const tab = await chrome.tabs.get(tabId);
          if (tab.url === url) await send(tabId, stopUrl(verdict.site));
        } catch (e) { /* the tab is gone */ }
      }, 1200);
      return;
    }
    tabs[tabId] = Object.assign({}, mine, { stopped: url, onStop: false });
    await session.set({ tabs });
    await send(tabId, stopUrl(verdict.site));
    return;
  }
  if (verdict.kind === 'block') {
    if (verdict.narrowTo) {
      let width = NARROW_PX;
      try { width = (await chrome.tabs.get(tabId)).width || NARROW_PX; } catch (e) { /* the tab is gone */ }
      if (width < NARROW_PX) { await send(tabId, verdict.narrowTo); return; }
    }
    flag(tabId, verdict.what);
    // The page was reached from inside the site (a page load would have been
    // turned away before it started), so the place the person came from is
    // one step back. Going back leaves no blocked page in the tab's history.
    if (mine.good && mine.site === verdict.site) {
      if (!steppingBack.has(tabId)) {
        steppingBack.set(tabId, { site: verdict.site, good: mine.good, to: verdict.to, at: now });
        if (!await stepBack(tabId)) { steppingBack.delete(tabId); await send(tabId, verdict.to); return; }
      }
      setTimeout(async () => {
        // The tab has shown another address of ours since (the step back
        // worked, or the person moved on): nothing more to do.
        if (latest.get(tabId) !== stamp) return;
        try {
          const tab = await chrome.tabs.get(tabId);
          // Still on the blocked page: going back did nothing. Off the site
          // altogether: the blocked address had replaced the one before it,
          // so one step back was a step too far.
          if (tab.url && decide(tab.url, settings, usage).kind === 'block') await send(tabId, verdict.to);
          else if (siteOf(tab.url || '') !== verdict.site) await recover(tabId, mine.good, verdict.to, Date.now());
        } catch (e) { /* the tab is gone */ }
      }, 1200);
    } else {
      await send(tabId, verdict.to);
    }
    return;
  }
  if (verdict.kind === 'following') {
    // A site that puts the plain home address back after we change it must not
    // make the tab reload for ever: twice in a minute, then leave it be.
    const recent = (mine.sent || []).filter(t => now - t < 60000);
    if (recent.length >= 2) return;
    tabs[tabId] = { good: mine.good, site: verdict.site, sent: recent.concat(now) };
    await session.set({ tabs });
    await send(tabId, verdict.to);
  }
}

/** The stop page has come up in a tab (the page says so itself). */
async function onStopShown(tabId) {
  const tabs = await tabState();
  if (!tabs[tabId] || !tabs[tabId].stopped) return;
  tabs[tabId].onStop = true;
  await session.set({ tabs });
}

/**
 * A tab starts loading a page. `url` is empty unless the page is on one of
 * our sites; the browser gives no address for other sites, nor for the
 * helper's own pages.
 */
async function onLoading(tabId, url) {
  const stored = await session.get(['tabs', 'listsTab']);
  const tabs = stored.tabs || {};
  // From the stop page to somewhere that is not ours: the stop page is behind
  // the tab now, and coming back to the same address later is not a press of
  // Back from it.
  if (!url && tabs[tabId] && tabs[tabId].stopped && tabs[tabId].onStop) {
    tabs[tabId].stopped = null;
    tabs[tabId].onStop = false;
    await session.set({ tabs });
  }
  // The tab opened for the browser's list settings: its first load is that
  // page. After another, it may show anything, and is left alone from then on.
  const lists = stored.listsTab;
  if (lists && lists.id === tabId) {
    if (lists.loaded) await session.remove('listsTab');
    else await session.set({ listsTab: { id: tabId, loaded: true } });
  }
}

// ---- the page where lists are added ---------------------------------------

const LISTS_PAGE = 'brave://settings/shields/filters';

/** Opens Brave's page for lists, or goes to the tab already opened for it. */
async function openListsPage() {
  const { listsTab } = await session.get('listsTab');
  if (listsTab) {
    try {
      const tab = await chrome.tabs.update(listsTab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      return;
    } catch (e) { /* that tab is gone */ }
  }
  const tab = await chrome.tabs.create({ url: LISTS_PAGE });
  await session.set({ listsTab: { id: tab.id, loaded: false } });
}

// ---- the time limit -------------------------------------------------------

// Windows whose tab in front counts: ordinary ones, and a site installed as an app.
const WINDOWS = { windowTypes: ['normal', 'popup', 'app'] };

/** The site whose time is running right now, or null. */
async function countingNow(settings, usage) {
  let win;
  try { win = await chrome.windows.getLastFocused(WINDOWS); } catch (e) { return null; }
  if (!win || !win.focused) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  if (!tab || !tab.url) return null;
  const verdict = decide(tab.url, settings, usage);
  if (!verdict.site || !verdict.counts) return null;
  // Reading or scrolling counts; so does watching something with its sound on.
  const state = await chrome.idle.queryState(IDLE_SECONDS);
  if (state === 'locked') return null;
  if (state !== 'active' && !tab.audible) return null;
  return verdict.site;
}

/** Replaces every open page of a stopped site with the stop page. */
async function sweep(settings, usage) {
  for (const id of Object.keys(SITES)) {
    if (!overLimit(id, settings, usage)) continue;
    const tabs = await chrome.tabs.query({ url: SITES[id].hosts.map(h => '*://' + h + '/*') });
    for (const tab of tabs) {
      if (tab.url && decide(tab.url, settings, usage).kind === 'limit') await send(tab.id, stopUrl(id));
    }
  }
}

/**
 * Adds the time since the last look, then looks again. `now` is for tests.
 * `fromAddress` says a tab's new address caused this look; that tab is dealt
 * with by onAddress, and replacing it here as well would get in its way.
 */
async function tickOnce(now, fromAddress) {
  now = now || Date.now();
  const settings = await readSettings();
  const stored = (await local.get('usage')).usage;
  let usage = usageFor(stored, now);
  const counting = (await session.get('counting')).counting || null;
  // Time from before midnight belongs to yesterday and is dropped with it.
  if (counting && stored && stored.day === usage.day) usage = addTime(usage, counting, now, CAP_SECONDS);
  const site = await countingNow(settings, usage);
  await local.set({ usage });
  await session.set({ counting: site ? { site, since: now } : null });
  const changed = await syncRules(settings, usage);
  if (changed || !fromAddress) await sweep(settings, usage);
}

// One job at a time, in order, however many events arrive together. A job
// the browser never answers is given up on, so it cannot hold up the rest.
let queue = Promise.resolve();
function inTurn(job) {
  queue = queue
    .then(() => Promise.race([job(), new Promise(done => setTimeout(done, 5000))]))
    .catch(e => console.warn('Quiet Feed helper:', e));
  return queue;
}
function tick(now, fromAddress) {
  return inTurn(() => tickOnce(now, fromAddress));
}

// ---- events ---------------------------------------------------------------

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  // `url` is only given for the sites the helper has permission for.
  if (change.url) { inTurn(() => onAddress(tabId, change.url)); tick(undefined, true); }
  else if (change.audible !== undefined && tab.url) tick();
  if (change.status === 'loading') inTurn(() => onLoading(tabId, tab.url));
});
chrome.tabs.onActivated.addListener(() => tick());
chrome.tabs.onRemoved.addListener(tabId => {
  inTurn(async () => {
    const tabs = await tabState();
    if (tabs[tabId]) { delete tabs[tabId]; await session.set({ tabs }); }
  });
  latest.delete(tabId);
  steppingBack.delete(tabId);
  recovered.delete(tabId);
  tick();
});
chrome.windows.onFocusChanged.addListener(() => tick(), WINDOWS);
// The helper's own pages speak to this part: the popup asks for the browser's
// list settings, and the stop page says it has come up. Nobody else can.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || !message) return;
  if (message.open === 'lists') inTurn(openListsPage);
  else if (message.shown === 'stop' && sender.tab) inTurn(() => onStopShown(sender.tab.id));
});
chrome.idle.onStateChanged.addListener(() => tick());
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'tick') tick(); });
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.settings) tick(); });

function start() {
  chrome.idle.setDetectionInterval(60);
  chrome.alarms.create('tick', { periodInMinutes: TICK_SECONDS / 60 });
  tick();
}
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
