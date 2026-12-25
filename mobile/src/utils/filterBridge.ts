import { ENGINE_SOURCE } from '../generated/sharedEngine';
import { EnabledMap, SITE_HOSTS, SettingsMap } from './filters';
import { onSiteExpr, onSiteOnly, strictly } from './pageGuard';

// Every script here runs only on the sites' own pages, and as a strict
// function: see pageGuard.ts for why. A page a link led to gets nothing.
const ENGINE = 'window.__INSTA_INJECTOR';

/**
 * Builds the JavaScript injected into the WebView: the shared engine from
 * /shared (bundled by scripts/sync-shared.js) plus a call that starts it.
 *
 * The WebView runs this twice, before and after the page loads. The engine
 * ignores the second start and only applies the latest settings.
 *
 * `pass` is the path of a page opened from a link someone sent (see
 * incomingLink.ts). The engine is told before it starts, so that page is
 * never judged without it.
 */
export function buildInjectScript(enabledMap: EnabledMap, settings: SettingsMap, pass?: string | null): string {
  return `
if (${onSiteExpr(SITE_HOSTS)}) (function () {
  'use strict';
  try {
${ENGINE_SOURCE}
    var api = ${ENGINE};
    var defs = window.__INSTA_FILTERS;${pass ? `
    if (api) api.setPass(${JSON.stringify(pass)});` : ''}
    if (api && defs) api.initFilters(defs, ${JSON.stringify(enabledMap)}, ${JSON.stringify(settings)});
  } catch (e) { /* never let injection throw into the page */ }
})();
true;
`;
}

/**
 * Tells a page that is already open which page was opened from a link
 * (null: none). A page still loading is told by the inject script instead.
 */
export function buildPassScript(pass: string | null): string {
  return onSiteOnly(SITE_HOSTS, `var api = ${ENGINE}; if (api) api.setPass(${JSON.stringify(pass)});`);
}

/** Shows the engine's toast inside the page. */
export function buildToastScript(message: string): string {
  return onSiteOnly(SITE_HOSTS, `var api = ${ENGINE}; if (api) api.notify(${JSON.stringify(message)});`);
}

/**
 * Applies changed choices to a page that is already open, without reloading
 * it. A page still loading picks them up from the inject script instead.
 */
export function buildUpdateScript(enabledMap: EnabledMap, settings: SettingsMap): string {
  return onSiteOnly(SITE_HOSTS, `var api = ${ENGINE}; if (api) api.updateFilters(${JSON.stringify(enabledMap)}, ${JSON.stringify(settings)});`);
}

/**
 * Tells a page whether the user can see it. A site kept loaded behind
 * Settings, or behind the other site, still believes it is visible, so
 * without this its daily limit would keep counting and its videos could
 * keep playing.
 */
export function buildForegroundScript(onScreen: boolean): string {
  const pause = onScreen
    ? ''
    : `document.querySelectorAll('video, audio').forEach(function (m) { m.pause(); });`;
  // Sound stops on any page; the engine is told only on a site's own.
  return strictly(`if (${onSiteExpr(SITE_HOSTS)}) { var api = ${ENGINE}; if (api) api.setForeground(${onScreen}); } ${pause}`);
}

/**
 * Asks the engine in a page what it is doing: what it has hidden, and how
 * much of today's limit is used. The page answers with one message, which
 * `readState` in settingsView checks before anything is shown from it.
 */
export function buildStateScript(report = 'null'): string {
  return onSiteOnly(SITE_HOSTS, `var s = ${ENGINE} && ${ENGINE}.inspect(); if (s) window.ReactNativeWebView.postMessage(JSON.stringify({ qf: 1, kind: 'state', state: s, report: ${report} }));`);
}
