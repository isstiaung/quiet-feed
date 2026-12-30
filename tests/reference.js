/**
 * A small stand-in for an ad blocker's hiding engine, so the lists can be
 * tried in any browser without one installed. It reads the same rules, in
 * the forms scripts/lists.js allows, and hides what they match.
 *
 * It is a reference, not the real thing: `npm run test:brave` runs the same
 * expectations through Brave itself, and the two must agree.
 */
'use strict';

/** Runs in the page. `rules` come from scripts/lists.js readList(). */
function applyRules(rules) {
  const problems = [];
  const hosts = location.hostname;
  for (const rule of rules) {
    const applies = rule.domains.split(',').some(d => hosts === d || hosts.endsWith('.' + d));
    if (!applies) continue;
    let found;
    try { found = [...document.querySelectorAll(rule.base)]; } catch (e) { problems.push(rule.selector + ' :: ' + e.message); continue; }
    if (rule.text) {
      const re = new RegExp(rule.text.source, rule.text.flags);
      found = found.filter(el => re.test(el.textContent));
    }
    if (rule.css) {
      found = found.filter(el => getComputedStyle(el).getPropertyValue(rule.css.property) === rule.css.value);
    }
    if (typeof rule.upward === 'number') {
      found = found.map(el => { for (let i = 0; i < rule.upward && el; i++) el = el.parentElement; return el; });
    } else if (rule.upward) {
      try { found = found.map(el => el.parentElement && el.parentElement.closest(rule.upward)); } catch (e) { problems.push(rule.selector + ' :: ' + e.message); continue; }
    }
    for (const el of found) if (el) el.style.setProperty('display', 'none', 'important');
  }
  return problems;
}

module.exports = { applyRules };
