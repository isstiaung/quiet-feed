/**
 * The scripts that run Rot Report's collector inside a site's page, and the
 * few calls this app makes to it afterwards.
 *
 * The collector is given a device id, settings and site definitions. It is
 * never given the token or the server address: it only posts each record to
 * the app, which does the sending.
 */
import { COLLECTOR_SOURCE, COLLECTOR_VERSION } from '../../generated/rotReport';
import type { CollectorConfig } from './reporter';

const HANDLE = '__QF_RR';

/**
 * Save in One at a Time goes to Rot Report only once the collector keeps a
 * saved post's address and sends it at once: core 0.1.8. Before that, Save
 * keeps pressing the site's own bookmark, so no save is lost.
 */
export function collectorKeepsSaves(version: string = COLLECTOR_VERSION): boolean {
  const [major, minor, patch] = version.split('.').map(part => parseInt(part, 10) || 0);
  return major > 0 || minor > 1 || (minor === 1 && patch >= 8);
}

/** Tells the engine in the page whether this app is recording it. */
function recorderCall(on: boolean): string {
  return `try { window.__INSTA_INJECTOR && window.__INSTA_INJECTOR.setRecorder && window.__INSTA_INJECTOR.setRecorder(${on ? 'true' : 'false'}); } catch (e) {}`;
}

function literal(value: unknown): string {
  // Line separator characters end a line in older script parsers.
  return JSON.stringify(value)
    .split(String.fromCharCode(0x2028)).join('\\u2028')
    .split(String.fromCharCode(0x2029)).join('\\u2029');
}

/**
 * Starts the collector. The WebView runs its scripts twice per page (before
 * and after load); the second run finds the collector and leaves it alone.
 */
export function buildCollectorScript(config: CollectorConfig, onScreen: boolean): string {
  // The WebView runs this in every page it loads, and a link can lead off
  // the sites. Only a page on a host some definition names gets a collector;
  // anywhere else gets nothing: no device id, no settings, no handle.
  const hosts: string[] = [];
  for (const definition of config.definitions) {
    const named = (definition as { hosts?: unknown }).hosts;
    if (Array.isArray(named)) for (const host of named) if (typeof host === 'string' && host) hosts.push(host.toLowerCase());
  }
  return `
(function () {
  try {
    if (window.${HANDLE}) return;
    var hosts = ${literal(hosts)};
    var here = String(location.hostname || '').toLowerCase();
    var onSite = location.protocol === 'https:' && hosts.some(function (host) {
      return here === host || here.slice(-(host.length + 1)) === '.' + host;
    });
    if (!onSite) return;
    var send = function (message) {
      try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {}
    };
    var api = (function () {
${COLLECTOR_SOURCE}
      return RotReportCollector;
    })();
    var collector = api.createCollector({
      source: 'quietfeed-android',
      deviceId: ${literal(config.deviceId)},
      sink: function (record) { send({ rr: 1, kind: 'record', record: record }); },
      settings: ${literal(config.settings)},
      definitions: ${literal(config.definitions)},
      hints: { windowFocused: ${onScreen ? 'true' : 'false'} }
    });
    Object.defineProperty(window, '${HANDLE}', { value: collector, configurable: true, enumerable: false });
    // This can run before the page has an <html> element, which the
    // collector needs in order to start.
    var begin = function () {
      if (!document.documentElement) return false;
      try {
        collector.start();
        ${collectorKeepsSaves() ? recorderCall(true) : ''}
        var refused = (collector.debug().rejected_definitions || []).map(function (r) { return r.id; });
        if (refused.length) send({ rr: 1, kind: 'rejected', ids: refused });
      } catch (e) {
        // Let the run after page load try again.
        delete window.${HANDLE};
      }
      return true;
    };
    if (!begin()) {
      var waiting = new MutationObserver(function () { if (begin()) waiting.disconnect(); });
      waiting.observe(document, { childList: true });
    }
  } catch (e) { /* never let injection throw into the page */ }
})();
true;
`;
}

function call(body: string): string {
  return `try { var c = window.${HANDLE}; if (c) { ${body} } } catch (e) {} true;`;
}

/** Tells the collector whether the user can see this page. */
export function buildCollectorFocusScript(onScreen: boolean): string {
  return call(`c.setHints({ windowFocused: ${onScreen ? 'true' : 'false'} });`);
}

/** Asks for the current visit and items now, before the app is put away. */
export function buildCollectorFlushScript(): string {
  return call(`c.flush('pagehide');`);
}

/** Hands a running collector new settings and definitions. */
export function buildCollectorUpdateScript(config: CollectorConfig): string {
  return call(`c.updateSettings(${literal(config.settings)}); c.updateDefinitions(${literal(config.definitions)});`);
}

/** Stops collecting on a page that is already open. */
export function buildCollectorStopScript(): string {
  return call(`c.stop(); delete window.${HANDLE};`) + ' ' + recorderCall(false) + ' true;';
}
