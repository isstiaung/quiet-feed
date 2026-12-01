/**
 * Popup script — renders filter toggles and syncs with chrome.storage.
 */

(function () {
  'use strict';

  const FILTERS = window.__INSTA_FILTERS;
  const listEl = document.getElementById('filters-list');
  const toggleAllBtn = document.getElementById('toggle-all');
  const statusEl = document.getElementById('status');
  const copyBtn = document.getElementById('copy-report');
  // The engine's last snapshot for the open tab, or null off Instagram and X.
  let snapshot = null;
  // One block of rows per site, so the open tab's site can be listed first.
  const groups = {};
  // Why the Following feed isn't being opened, when it isn't.
  const REDIRECT_NOTES = {
    tripped: 'Paused until you close this tab: Instagram kept sending you back to For You.',
    unavailable: 'Off on this page: the browser is blocking the storage it needs.',
  };
  let enabledMap = {};
  let settings = {};
  // Controls per filter id, so toggles update in place and the list keeps
  // its scroll position.
  const controls = {};

  const { resolveEnabled, resolveSettings, SITES } = window.__INSTA_FILTER_STATE;

  chrome.storage.sync.get(['enabledFilters', 'filterSettings'], (result) => {
    enabledMap = resolveEnabled(result.enabledFilters);
    settings = resolveSettings(result.filterSettings);
    render();
    refreshStatus();
  });

  function render() {
    listEl.innerHTML = '';
    for (const site of SITES) {
      const group = document.createElement('section');
      group.className = 'site-group';
      groups[site.id] = group;
      const heading = document.createElement('h2');
      heading.className = 'site-heading';
      heading.textContent = site.label;
      group.appendChild(heading);
      for (const filter of FILTERS) {
        if ((filter.site || 'instagram') === site.id) renderFilter(filter, group);
      }
      listEl.appendChild(group);
    }
    updateToggleAllBtn();
  }

  function renderFilter(filter, group) {
    controls[filter.id] = {};
    const row = document.createElement('div');
    row.className = 'filter-row';

    const info = document.createElement('div');
    info.className = 'filter-info';

    const label = document.createElement('div');
    label.className = 'filter-label';
    label.textContent = filter.label;

    const count = document.createElement('span');
    count.className = 'filter-count';
    count.hidden = true;
    label.appendChild(count);
    controls[filter.id].count = count;

    const desc = document.createElement('div');
    desc.className = 'filter-desc';
    desc.textContent = filter.description;

    const note = document.createElement('div');
    note.className = 'filter-note';
    note.hidden = true;
    controls[filter.id].note = note;

    info.appendChild(label);
    info.appendChild(desc);
    info.appendChild(note);

    if (filter.setting) {
      const setting = renderSetting(filter);
      controls[filter.id].select = setting.querySelector('select');
      info.appendChild(setting);
    }

    const toggle = document.createElement('label');
    toggle.className = 'toggle';

    const input = document.createElement('input');
    input.type = 'checkbox';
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

    row.appendChild(info);
    row.appendChild(toggle);
    group.appendChild(row);
  }

  function renderSetting(filter) {
    const { key, label, choices } = filter.setting;
    const wrap = document.createElement('label');
    wrap.className = 'filter-setting';

    const text = document.createElement('span');
    text.textContent = label;

    const select = document.createElement('select');
    select.disabled = !enabledMap[filter.id];
    for (const choice of choices) {
      const option = document.createElement('option');
      option.value = String(choice);
      option.textContent = String(choice);
      option.selected = settings[key] === choice;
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

  // Reflect enabledMap in the existing controls.
  function sync() {
    for (const filter of FILTERS) {
      const { input, select } = controls[filter.id] || {};
      if (input) input.checked = !!enabledMap[filter.id];
      if (select) select.disabled = !enabledMap[filter.id];
    }
    updateToggleAllBtn();
    renderStatus();
  }

  function allEnabled() {
    return FILTERS.every(f => enabledMap[f.id]);
  }

  function updateToggleAllBtn() {
    toggleAllBtn.textContent = allEnabled() ? 'Disable All' : 'Enable All';
  }

  toggleAllBtn.addEventListener('click', () => {
    const newState = !allEnabled();
    for (const f of FILTERS) {
      enabledMap[f.id] = newState;
    }
    save();
    sync();
  });

  function save() {
    chrome.storage.sync.set({ enabledFilters: enabledMap, filterSettings: settings }, () => {
      // Give the page a moment to apply the change before asking again.
      setTimeout(refreshStatus, 400);
    });
  }

  // ── Status of the open tab ──

  // Asks the content script on the open tab for the engine's snapshot. Calls
  // back with null on any other page. `?tab=<id>` picks a tab for the tests.
  function askTab(done) {
    const ask = tabId => {
      chrome.tabs.sendMessage(tabId, { type: 'quiet-feed:inspect' }, reply => {
        done(chrome.runtime.lastError || !reply ? null : reply);
      });
    };
    const forced = Number(new URLSearchParams(location.search).get('tab'));
    if (forced) {
      ask(forced);
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (chrome.runtime.lastError || !tabs || !tabs[0] || tabs[0].id == null) done(null);
      else ask(tabs[0].id);
    });
  }

  function refreshStatus() {
    askTab(reply => {
      snapshot = reply && reply.site ? reply : null;
      renderStatus();
    });
  }

  function minutes(seconds) {
    return Math.floor(seconds / 60);
  }

  function hiddenText(total) {
    if (!total) return 'Nothing hidden on this page';
    return total === 1 ? '1 thing hidden on this page' : total + ' things hidden on this page';
  }

  function renderStatus() {
    for (const filter of FILTERS) {
      const { count, note } = controls[filter.id] || {};
      // A filter just switched off here stops showing its count at once,
      // before the page has answered.
      const state = snapshot && enabledMap[filter.id] ? snapshot.filters[filter.id] : null;
      if (count) {
        count.hidden = !(state && state.enabled && state.hidden > 0);
        count.textContent = state ? state.hidden + ' hidden' : '';
      }
      if (note) {
        const reason = state && state.enabled && (filter.features || []).includes('followingFeed')
          ? REDIRECT_NOTES[snapshot.redirects.following] : '';
        note.hidden = !reason;
        note.textContent = reason || '';
      }
    }

    copyBtn.hidden = !snapshot;
    statusEl.hidden = !snapshot;
    if (!snapshot) return;

    // The site you are looking at is listed first.
    const group = groups[snapshot.site];
    if (group && listEl.firstChild !== group) listEl.prepend(group);

    const site = SITES.find(s => s.id === snapshot.site);
    const main = document.createElement('div');
    main.className = 'status-main';
    main.textContent = (site ? site.label : snapshot.site) + ' · ' + hiddenText(snapshot.hiddenTotal);
    statusEl.replaceChildren(main);

    const limit = snapshot.limit;
    if (limit.state !== 'off') {
      const time = document.createElement('div');
      time.textContent = limit.state === 'reached'
        ? "Today's " + minutes(limit.allowedSeconds) + ' minutes are used up'
        : minutes(limit.usedSeconds) + ' of ' + minutes(limit.allowedSeconds) + ' minutes used today';
      statusEl.appendChild(time);
    }
    statusEl.classList.toggle('warn', limit.state === 'reached');
  }

  copyBtn.addEventListener('click', () => {
    if (!snapshot) return;
    const report = {
      quietFeed: chrome.runtime.getManifest().version,
      browser: navigator.userAgent,
      state: snapshot,
    };
    navigator.clipboard.writeText(JSON.stringify(report, null, 2)).then(() => {
      copyBtn.textContent = 'Copied. Check it for anything private before pasting';
    }, () => {
      copyBtn.textContent = "Couldn't copy";
    });
  });
})();
