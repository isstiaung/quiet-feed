/**
 * Popup script — renders filter toggles and syncs with chrome.storage.
 */

(function () {
  'use strict';

  const FILTERS = window.__INSTA_FILTERS;
  const listEl = document.getElementById('filters-list');
  const toggleAllBtn = document.getElementById('toggle-all');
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
  });

  function render() {
    listEl.innerHTML = '';
    for (const site of SITES) {
      const heading = document.createElement('h2');
      heading.className = 'site-heading';
      heading.textContent = site.label;
      listEl.appendChild(heading);
      for (const filter of FILTERS) {
        if ((filter.site || 'instagram') === site.id) renderFilter(filter);
      }
    }
    updateToggleAllBtn();
  }

  function renderFilter(filter) {
    controls[filter.id] = {};
    const row = document.createElement('div');
    row.className = 'filter-row';

    const info = document.createElement('div');
    info.className = 'filter-info';

    const label = document.createElement('div');
    label.className = 'filter-label';
    label.textContent = filter.label;

    const desc = document.createElement('div');
    desc.className = 'filter-desc';
    desc.textContent = filter.description;

    info.appendChild(label);
    info.appendChild(desc);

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
    listEl.appendChild(row);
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
    chrome.storage.sync.set({ enabledFilters: enabledMap, filterSettings: settings });
  }
})();
