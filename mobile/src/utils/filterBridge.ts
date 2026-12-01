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

/** Pauses anything playing in a page that just went out of view. */
export const PAUSE_MEDIA_SCRIPT =
  `try { document.querySelectorAll('video, audio').forEach(function (m) { m.pause(); }); } catch (e) {} true;`;
