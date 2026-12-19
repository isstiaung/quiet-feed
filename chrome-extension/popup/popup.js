/**
 * Popup script — the settings for one site at a time, and what the engine is
 * doing on the open tab.
 *
 * Opened on Instagram it shows Instagram's settings; on X, X's. Anywhere
 * else it shows the site you looked at last. The switch at the top changes
 * site by hand.
 */

(function () {
  'use strict';

  const FILTERS = window.__INSTA_FILTERS;
  const { resolveEnabled, resolveSettings, siteForHost, SITES, GROUPS } = window.__INSTA_FILTER_STATE;

  const listEl = document.getElementById('filters-list');
  const sitesEl = document.getElementById('sites');
  const statusEl = document.getElementById('status');
  const copyBtn = document.getElementById('copy-report');
  const defaultsBtn = document.getElementById('defaults');
  const allOffBtn = document.getElementById('all-off');
  const COPY_LABEL = copyBtn.textContent;

  // The engine's last snapshot for the open tab, or null when it gave none.
  let snapshot = null;
  // The site the open tab is on, whether or not the engine answered there.
  let tabSite = null;
  // The site whose settings are showing.
  let shown = null;
  // Why the Following feed isn't being opened, when it isn't.
  const REDIRECT_NOTES = {
    tripped: 'Paused until you close this tab: Instagram kept sending you back to For You.',
    unavailable: 'Off on this page: the browser is blocking the storage it needs.',
  };
  let saveFailed = false;
  let enabledMap = {};
  let settings = {};
  // Controls per filter id, so toggles update in place and the list keeps
  // its scroll position.
  const controls = {};
  const panels = {};
  const tabs = {};

  document.getElementById('version').textContent = 'v' + chrome.runtime.getManifest().version;

  // Nothing is drawn until both the saved choices and the open tab are
  // known, so the popup opens on the right site and doesn't jump.
  let stored = null;
  let tabKnown = false;
  chrome.storage.sync.get(['enabledFilters', 'filterSettings'], (result) => {
    stored = chrome.runtime.lastError ? {} : (result || {});
    begin();
  });
  askTab((reply, site) => {
    snapshot = reply;
    tabSite = site;
    tabKnown = true;
    begin();
  });

  function begin() {
    if (!stored || !tabKnown || shown) return;
    enabledMap = resolveEnabled(stored.enabledFilters);
    settings = resolveSettings(stored.filterSettings);
    render();
    show(tabSite || remembered() || SITES[0].id);
  }

  function remembered() {
    try {
      const id = localStorage.getItem('site');
      return SITES.some(s => s.id === id) ? id : null;
    } catch (e) {
      return null;
    }
  }

  function siteOf(id) {
    return SITES.find(s => s.id === id) || null;
  }

  function filtersOf(siteId) {
    return FILTERS.filter(f => f.site === siteId);
  }

  // ── Building the list ──

  function render() {
    listEl.innerHTML = '';
    sitesEl.innerHTML = '';
    for (const site of SITES) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'site-tab';
      tab.id = 'tab-' + site.id;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', 'panel-' + site.id);
      tab.textContent = site.label;
      tab.addEventListener('click', () => show(site.id));
      tab.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const at = SITES.indexOf(site) + (e.key === 'ArrowRight' ? 1 : -1);
        const next = SITES[(at + SITES.length) % SITES.length];
        show(next.id);
        tabs[next.id].focus();
      });
      tabs[site.id] = tab;
      sitesEl.appendChild(tab);

      const panel = document.createElement('div');
      panel.className = 'site-panel';
      panel.id = 'panel-' + site.id;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      panels[site.id] = panel;
      for (const group of GROUPS) {
        const own = filtersOf(site.id).filter(f => f.group === group.id);
        if (!own.length) continue;
        const section = document.createElement('section');
        section.className = 'group';
        const heading = document.createElement('h2');
        heading.className = 'group-heading';
        heading.textContent = group.label;
        section.appendChild(heading);
        const card = document.createElement('div');
        card.className = 'group-card';
        for (const filter of own) renderFilter(filter, card);
        section.appendChild(card);
        panel.appendChild(section);
      }
      listEl.appendChild(panel);
    }
  }

  function renderFilter(filter, group) {
    controls[filter.id] = {};
    const row = document.createElement('div');
    row.className = 'filter-row';

    // The whole line switches the filter, not only the small switch.
    const main = document.createElement('label');
    main.className = 'filter-main';

    const info = document.createElement('span');
    info.className = 'filter-info';

    const label = document.createElement('span');
    label.className = 'filter-label';
    label.textContent = filter.label;

    const count = document.createElement('span');
    count.className = 'filter-count';
    count.hidden = true;
    label.appendChild(count);
    controls[filter.id].count = count;

    const desc = document.createElement('span');
    desc.className = 'filter-desc';
    desc.textContent = filter.description;

    info.appendChild(label);
    info.appendChild(desc);

    const toggle = document.createElement('span');
    toggle.className = 'toggle';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.checked = !!enabledMap[filter.id];
    input.setAttribute('aria-label', filter.label);
    controls[filter.id].input = input;
    input.addEventListener('change', () => {
      enabledMap[filter.id] = input.checked;
      save();
      sync();
    });

    const slider = document.createElement('span');
    slider.className = 'slider';

    toggle.appendChild(input);
    toggle.appendChild(slider);

    main.appendChild(info);
    main.appendChild(toggle);
    row.appendChild(main);

    const note = document.createElement('div');
    note.className = 'filter-note';
    note.hidden = true;
    controls[filter.id].note = note;
    row.appendChild(note);

    if (filter.setting) {
      const setting = renderSetting(filter);
      controls[filter.id].select = setting.querySelector('select');
      controls[filter.id].setting = setting;
      row.appendChild(setting);
    }
    group.appendChild(row);
  }

  function renderSetting(filter) {
    const { key, label, choices } = filter.setting;
    const wrap = document.createElement('label');
    wrap.className = 'filter-setting';

    const text = document.createElement('span');
    text.textContent = label;

    const select = document.createElement('select');
    for (const choice of choices) {
      const option = document.createElement('option');
      option.value = String(choice);
      option.textContent = String(choice);
      select.appendChild(option);
    }
    select.addEventListener('change', () => {
      settings[key] = Number(select.value);
      save();
    });

    wrap.appendChild(text);
    wrap.appendChild(select);
    return wrap;
  }

  // ── Which site is showing ──

  function show(siteId) {
    shown = siteId;
    try { localStorage.setItem('site', siteId); } catch (e) { /* not remembered */ }
    for (const site of SITES) {
      const on = site.id === siteId;
      tabs[site.id].setAttribute('aria-selected', String(on));
      tabs[site.id].tabIndex = on ? 0 : -1;
      panels[site.id].hidden = !on;
    }
    listEl.scrollTop = 0;
    sync();
  }

  // Reflect enabledMap and settings in the existing controls.
  function sync() {
    for (const filter of FILTERS) {
      const { input, select, setting } = controls[filter.id] || {};
      if (input) input.checked = !!enabledMap[filter.id];
      if (select) {
        select.value = String(settings[filter.setting.key]);
        select.disabled = !enabledMap[filter.id];
        setting.classList.toggle('off', !enabledMap[filter.id]);
      }
    }
    const own = filtersOf(shown);
    allOffBtn.disabled = own.every(f => !enabledMap[f.id]);
    defaultsBtn.disabled = own.every(f => enabledMap[f.id] === !!f.defaultEnabled &&
      (!f.setting || settings[f.setting.key] === f.setting.default));
    renderStatus();
  }

  // Both buttons act on the site that is showing, and only on it.
  allOffBtn.addEventListener('click', () => {
    for (const f of filtersOf(shown)) enabledMap[f.id] = false;
    save();
    sync();
  });

  defaultsBtn.addEventListener('click', () => {
    for (const f of filtersOf(shown)) {
      enabledMap[f.id] = !!f.defaultEnabled;
      if (f.setting) settings[f.setting.key] = f.setting.default;
    }
    save();
    sync();
  });

  function save() {
    chrome.storage.sync.set({ enabledFilters: enabledMap, filterSettings: settings }, () => {
      saveFailed = !!chrome.runtime.lastError;
      if (saveFailed) renderStatus();
      // Give the page a moment to apply the change before asking again.
      setTimeout(refreshStatus, 400);
    });
  }

  // ── Status of the open tab ──

  function siteForUrl(url) {
    try {
      const site = siteForHost(new URL(url).hostname);
      return site ? site.id : null;
    } catch (e) {
      return null;
    }
  }

  // Asks the content script on the open tab for the engine's snapshot. Calls
  // back with the snapshot (null when there is none) and the site the tab is
  // on. `?tab=<id>` picks a tab and `?url=` says where it is, for the tests.
  function askTab(done) {
    const params = new URLSearchParams(location.search);
    const ask = (tabId, url) => {
      chrome.tabs.sendMessage(tabId, { type: 'quiet-feed:inspect' }, reply => {
        const answer = chrome.runtime.lastError || !reply || !reply.site ? null : reply;
        done(answer, answer ? answer.site : siteForUrl(url));
      });
    };
    const forced = Number(params.get('tab'));
    if (forced) {
      ask(forced, params.get('url'));
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, found => {
      if (chrome.runtime.lastError || !found || !found[0] || found[0].id == null) done(null, siteForUrl(params.get('url')));
      else ask(found[0].id, found[0].url || params.get('url'));
    });
  }

  function refreshStatus() {
    askTab((reply, site) => {
      snapshot = reply;
      tabSite = site;
      renderStatus();
    });
  }

  function minutes(seconds) {
    return Math.floor(seconds / 60);
  }

  function line(className, text) {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    return el;
  }

  function renderStatus() {
    if (!shown) return;
    // Counts belong to the open tab; they show only beside its own site.
    const live = snapshot && snapshot.site === shown ? snapshot : null;
    for (const filter of FILTERS) {
      const { count, note } = controls[filter.id] || {};
      // A filter just switched off here stops showing its count at once,
      // before the page has answered.
      const state = live && enabledMap[filter.id] ? live.filters[filter.id] : null;
      if (count) {
        count.hidden = !(state && state.enabled && state.hidden > 0);
        count.textContent = state ? state.hidden + ' hidden' : '';
      }
      if (note) {
        const reason = state && state.enabled && (filter.features || []).includes('followingFeed')
          ? REDIRECT_NOTES[live.redirects.following] : '';
        note.hidden = !reason;
        note.textContent = reason || '';
      }
    }

    copyBtn.hidden = !live;
    const label = siteOf(shown).label;
    const parts = [];
    let tone = 'idle';
    if (saveFailed) {
      tone = 'warn';
      parts.push(line('status-main', "Couldn't save that change"));
      parts.push(line('status-sub', 'The browser refused to store it. Try again in a moment.'));
    } else if (live) {
      tone = 'live';
      const total = live.hiddenTotal;
      const main = document.createElement('div');
      main.className = 'status-main';
      const number = document.createElement('span');
      number.className = 'status-number';
      number.textContent = String(total);
      main.appendChild(number);
      main.appendChild(document.createTextNode((total === 1 ? ' thing' : ' things') + ' hidden on this page'));
      parts.push(main);

      const limit = live.limit;
      if (limit.state !== 'off') {
        const reached = limit.state === 'reached';
        parts.push(line('status-sub', reached
          ? "Today's " + minutes(limit.allowedSeconds) + ' minutes are used up'
          : minutes(limit.usedSeconds) + ' of ' + minutes(limit.allowedSeconds) + ' minutes used today'));
        const bar = document.createElement('div');
        bar.className = 'meter';
        const fill = document.createElement('div');
        fill.className = 'meter-fill';
        const share = limit.allowedSeconds ? limit.usedSeconds / limit.allowedSeconds : 0;
        fill.style.width = Math.max(0, Math.min(100, Math.round(share * 100))) + '%';
        bar.appendChild(fill);
        parts.push(bar);
        if (reached) tone = 'warn';
      }
    } else if (tabSite === shown) {
      // The tab is on this site but the engine isn't answering: the tab was
      // open before the extension was installed or updated.
      tone = 'warn';
      parts.push(line('status-main', 'Reload this tab to start'));
      parts.push(line('status-sub', 'It was open before Quiet Feed was installed or updated.'));
    } else {
      parts.push(line('status-main', label + ' settings'));
      parts.push(line('status-sub', 'Open ' + label + ' in a tab to see what gets hidden.'));
    }
    statusEl.className = 'status ' + tone;
    statusEl.replaceChildren(...parts);
  }

  copyBtn.addEventListener('click', () => {
    if (!snapshot) return;
    const report = {
      quietFeed: chrome.runtime.getManifest().version,
      browser: navigator.userAgent,
      state: snapshot,
    };
    const said = text => {
      copyBtn.textContent = text;
      setTimeout(() => { copyBtn.textContent = COPY_LABEL; }, 4000);
    };
    navigator.clipboard.writeText(JSON.stringify(report, null, 2)).then(
      () => said('Copied. Check for anything private'),
      () => said("Couldn't copy"));
  });
})();
