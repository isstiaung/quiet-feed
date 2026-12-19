import { ENGINE_SOURCE } from '../generated/sharedEngine';
import { EnabledMap, SettingsMap } from './filters';

/**
 * Builds the JavaScript injected into the WebView: the shared engine from
 * /shared (bundled by scripts/sync-shared.js) plus a call that starts it.
 *
 * The WebView runs this twice, before and after the page loads. The engine
 * ignores the second start and only applies the latest settings.
 */
export function buildInjectScript(enabledMap: EnabledMap, settings: SettingsMap): string {
  return `
(function () {
  try {
${ENGINE_SOURCE}
    var api = window.__INSTA_INJECTOR;
    var defs = window.__INSTA_FILTERS;
    if (api && defs) api.initFilters(defs, ${JSON.stringify(enabledMap)}, ${JSON.stringify(settings)});
  } catch (e) { /* never let injection throw into the page */ }
})();
true;
`;
}

/** Shows the engine's toast inside the page. */
export function buildToastScript(message: string): string {
  return `window.__INSTA_INJECTOR && window.__INSTA_INJECTOR.notify(${JSON.stringify(message)}); true;`;
}

/**
 * Applies changed choices to a page that is already open, without reloading
 * it. A page still loading picks them up from the inject script instead.
 */
export function buildUpdateScript(enabledMap: EnabledMap, settings: SettingsMap): string {
  return `window.__INSTA_INJECTOR && window.__INSTA_INJECTOR.updateFilters(${JSON.stringify(enabledMap)}, ${JSON.stringify(settings)}); true;`;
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
  return `try { window.__INSTA_INJECTOR && window.__INSTA_INJECTOR.setForeground(${onScreen}); ${pause} } catch (e) {} true;`;
}

/**
 * Asks the engine in a page what it is doing: what it has hidden, and how
 * much of today's limit is used. The page answers with one message, which
 * `readState` in settingsView checks before anything is shown from it.
 */
export function buildStateScript(report = 'null'): string {
  return `try { var s = window.__INSTA_INJECTOR && window.__INSTA_INJECTOR.inspect(); if (s) window.ReactNativeWebView.postMessage(JSON.stringify({ qf: 1, kind: 'state', state: s, report: ${report} })); } catch (e) {} true;`;
}
