/**
 * The scripts that run Rot Report's collector inside a site's page, and the
 * few calls this app makes to it afterwards.
 *
 * The collector is given a device id, settings and site definitions. It is
 * never given the token or the server address: it only posts each record to
 * the app, which does the sending.
 */
import { COLLECTOR_SOURCE } from '../../generated/rotReport';
import type { CollectorConfig } from './reporter';

const HANDLE = '__QF_RR';

/**
 * Save in One at a Time. Once the collector can keep a save (recordSave,
 * from Rot Report core 0.1.8), the engine offers each saved post to it; the
 * collector answers true only when it has recorded the save, and the engine
 * presses the site's own bookmark otherwise. A collector that can take a
 * save back (`recordUnsave`, from 0.1.9) also gets Undo. With an older collector, or
 * none running, the engine is told there is no one to offer saves to.
 */
function saverCall(): string {
  // The save is recorded under the collector's own id for the post, asked
  // for with the post's element, so the two never disagree about which post
  // it is; the engine's id is used only if the collector has none for it.
  // The collector learns of a post a moment after the page draws it, so if
  // the save is turned down it is asked to look at the page again and the
  // save is offered once more. A collector that still can't take the post
  // answers 'declined', so the engine tells you where the save went instead.
  // How it went is told to the app for diagnostics as one word (never the
  // post), and nothing about it is left on the page.
  return `try {
    var inj = window.__INSTA_INJECTOR;
    var rr = window.${HANDLE};
    if (inj && inj.setSaver) inj.setSaver(rr && typeof rr.recordSave === 'function' ? function (post) {
      var c = window.${HANDLE};
      if (!c || typeof c.recordSave !== 'function') return Promise.resolve(false);
      var known = function () {
        try {
          var hit = post.el ? c.itemFor(post.el) : null;
          return hit && typeof hit.platform_item_id === 'string' && hit.platform_item_id ? hit.platform_item_id : null;
        } catch (e) { return null; }
      };
      var at = Date.now();
      var offer = function () {
        var own = known();
        var id = own || post.id;
        // A post with no id either way (an ad has no page of its own) can't be kept.
        return { own: own, kept: !!id && c.recordSave({ item_id: id, url: post.url || '', at: at }) === true };
      };
      var note = 'kept';
      var tried = offer();
      if (!tried.kept) {
        try { c.flush('save'); } catch (e) {}
        tried = offer();
        note = 'kept-on-second-look';
      }
      if (!tried.kept) {
        note = 'unknown';
        try {
          var d = c.debug();
          if (d.excluded) note = 'page-excluded';
          else if (!d.adapter) note = 'no-site-rules';
          else if (!d.visit) note = 'no-visit';
          else if (!tried.own) note = 'not-a-post-to-collector';
          else note = 'refused-known-post';
        } catch (e) { note = 'error'; }
      } else if (tried.own && tried.own !== post.id) {
        note += '-under-collector-id';
      }
      // Told to the app, not left on the page where the site could read it.
      try { window.ReactNativeWebView.postMessage(JSON.stringify({ qf: 1, kind: 'save', how: note })); } catch (e) {}
      return Promise.resolve(tried.kept ? true : 'declined');
    } : null, rr && typeof rr.recordUnsave === 'function' ? function (post) {
      // Undo: the collector takes back the save it kept, under the same id.
      var c = window.${HANDLE};
      var undone = false;
      try {
        var hit = post.el ? c.itemFor(post.el) : null;
        var id = (hit && typeof hit.platform_item_id === 'string' && hit.platform_item_id) || post.id;
        undone = !!id && c.recordUnsave({ item_id: id, at: Date.now() }) === true;
      } catch (e) {}
      try { window.ReactNativeWebView.postMessage(JSON.stringify({ qf: 1, kind: 'save', how: undone ? 'undone' : 'undo-refused' })); } catch (e) {}
      return Promise.resolve(undone);
    } : null);
  } catch (e) {}`;
}

/**
 * An expression for diagnostics: whether a collector runs in this page and
 * how it reads the page (`postsSeen` counts posts it has seen or found
 * hidden, not every post it tracks). Counts and names of states only; no post, author,
 * text or address.
 */
export function collectorSummaryExpr(): string {
  return `(function () {
    try {
      var c = window.${HANDLE};
      if (!c) return { running: false };
      var d = c.debug();
      return {
        running: true, site: d.adapter, surface: d.surface, layout: d.layout, pageType: d.page_type,
        excluded: d.excluded, reason: d.reason, visit: !!d.visit, postsSeen: (d.items || []).length,
        refusedDefinitions: (d.rejected_definitions || []).length
      };
    } catch (e) { return { running: 'error' }; }
  })()`;
}

function literal(value: unknown): string {
  // Line separator characters end a line in older script parsers.
  return JSON.stringify(value)
    .split(String.fromCharCode(0x2028)).join('\\u2028')
    .split(String.fromCharCode(0x2029)).join('\\u2029');
}

function hostsOf(config: CollectorConfig): string[] {
  const hosts: string[] = [];
  for (const definition of config.definitions) {
    const named = (definition as { hosts?: unknown }).hosts;
    if (Array.isArray(named)) for (const host of named) if (typeof host === 'string' && host) hosts.push(host.toLowerCase());
  }
  return hosts;
}

/**
 * An expression that is true only on an https page whose host is one of
 * `hosts`, or under one. The WebView runs the app's scripts in every page it
 * loads, and a link can lead off the sites to a page that has replaced the
 * language's own functions to pass a check or to read the script that calls
 * them. So this uses nothing a page can replace: `location` is fixed by the
 * browser, and the comparison is done with operators alone. It carries
 * nothing worth reading, and nothing else of a script runs unless it is true.
 */
function onSite(hosts: string[]): string {
  return `(function () {
    'use strict';
    try {
      var hosts = ${literal(hosts)};
      var here = location.hostname;
      if (location.protocol !== 'https:' || typeof here !== 'string') return false;
      for (var i = 0; i < hosts.length; i++) {
        var host = hosts[i];
        var at = here.length - host.length;
        if (at < 0 || (at > 0 && here[at - 1] !== '.')) continue;
        var same = true;
        for (var j = 0; j < host.length; j++) { if (here[at + j] !== host[j]) { same = false; break; } }
        if (same) return true;
      }
    } catch (e) {}
    return false;
  })()`;
}

/**
 * Starts the collector. The WebView runs its scripts twice per page (before
 * and after load); the second run finds the collector and leaves it alone.
 */
export function buildCollectorScript(config: CollectorConfig, onScreen: boolean): string {
  // Only a page on a host some definition names gets a collector; anywhere
  // else gets nothing: no device id, no settings, no handle. The check comes
  // first and alone (see onSite).
  return `
if (${onSite(hostsOf(config))}) (function () {
  'use strict';
  try {
    // The engine may load after the collector: each run tells it again.
    if (window.${HANDLE}) { ${saverCall()} return; }
    var send = function (message) {
      try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {}
    };
    var api = (function () {
${COLLECTOR_SOURCE}
      return RotReportCollector;
    })();
    // A press on the site's own bookmark shows in the records as a save. You
    // are told once per save: the same record comes again as it grows.
    var told = {};
    var tellSaved = function (record) {
      try {
        if (record.type !== 'item' || typeof record.saved_at !== 'number') return;
        var mark = record.platform_item_id + ':' + record.saved_at;
        if (told[mark]) return;
        told[mark] = true;
        var inj = window.__INSTA_INJECTOR;
        if (inj && inj.noteSaved) inj.noteSaved(record.platform_item_id);
      } catch (e) {}
    };
    var collector = api.createCollector({
      source: 'quietfeed-android',
      deviceId: ${literal(config.deviceId)},
      sink: function (record) { send({ rr: 1, kind: 'record', record: record }); tellSaved(record); },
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
        ${saverCall()}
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

/**
 * Hands a running collector new settings and definitions. Like the start
 * script, it does nothing on a page that isn't on one of the sites.
 */
export function buildCollectorUpdateScript(config: CollectorConfig): string {
  return `if (${onSite(hostsOf(config))}) (function () { 'use strict'; try { var c = window.${HANDLE}; if (c) { c.updateSettings(${literal(config.settings)}); c.updateDefinitions(${literal(config.definitions)}); } } catch (e) {} })(); true;`;
}

/** Stops collecting on a page that is already open. */
export function buildCollectorStopScript(): string {
  return `try { var c = window.${HANDLE}; if (c) { c.stop(); delete window.${HANDLE}; } } catch (e) {} ${saverCall()} true;`;
}
