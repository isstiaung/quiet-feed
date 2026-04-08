/**
 * Popup script — renders filter toggles and syncs with chrome.storage.
 */

(function () {
  'use strict';

  const FILTERS = window.__INSTA_FILTERS;
  const listEl = document.getElementById('filters-list');
  const toggleAllBtn = document.getElementById('toggle-all');
  let enabledMap = {};

  // Load saved state and render
  chrome.storage.sync.get('enabledFilters', (result) => {
    enabledMap = result.enabledFilters || getDefaults();
    render();
  });

  function getDefaults() {
    const defaults = {};
    for (const f of FILTERS) {
      defaults[f.id] = f.defaultEnabled;
    }
    return defaults;
  }

  function render() {
    listEl.innerHTML = '';
    for (const filter of FILTERS) {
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

      const toggle = document.createElement('label');
      toggle.className = 'toggle';

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = enabledMap[filter.id] !== false;
      input.addEventListener('change', () => {
        enabledMap[filter.id] = input.checked;
        save();
        updateToggleAllBtn();
      });

      const slider = document.createElement('span');
      slider.className = 'slider';

      toggle.appendChild(input);
      toggle.appendChild(slider);

      row.appendChild(info);
      row.appendChild(toggle);
      listEl.appendChild(row);
    }

    updateToggleAllBtn();
  }

  function updateToggleAllBtn() {
    const allEnabled = FILTERS.every(f => enabledMap[f.id] !== false);
    toggleAllBtn.textContent = allEnabled ? 'Disable All' : 'Enable All';
  }

  toggleAllBtn.addEventListener('click', () => {
    const allEnabled = FILTERS.every(f => enabledMap[f.id] !== false);
    const newState = !allEnabled;
    for (const f of FILTERS) {
      enabledMap[f.id] = newState;
    }
    save();
    render();
  });

  function save() {
    chrome.storage.sync.set({ enabledFilters: enabledMap });
  }
})();
