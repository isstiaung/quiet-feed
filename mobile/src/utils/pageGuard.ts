/**
 * What keeps the app's scripts to the sites' own pages.
 *
 * The WebView runs the app's scripts in every page it loads, and a link can
 * lead off the sites to a page that has replaced the language's own
 * functions, or the names the app's scripts look for, in order to read the
 * script that calls them (and with it the choices and ids written into it).
 * Two things stop that:
 *
 *   - `onSiteExpr`: an expression that is true only on an https page whose
 *     host is one of `hosts`, or under one. It uses nothing a page can
 *     replace: `location` is fixed by the browser, and the comparison is
 *     done with operators alone. Nothing else of a script runs unless it is
 *     true.
 *   - Every script is a strict-mode function. A function a page has planted
 *     can ask who called it only when the caller is not strict.
 */

function literal(value: unknown): string {
  // Line separator characters end a line in older script parsers.
  return JSON.stringify(value)
    .split(String.fromCharCode(0x2028)).join('\\u2028')
    .split(String.fromCharCode(0x2029)).join('\\u2029');
}

export function onSiteExpr(hosts: readonly string[]): string {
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

/** A script that runs `body` on the sites' own pages and nowhere else. */
export function onSiteOnly(hosts: readonly string[], body: string): string {
  return `if (${onSiteExpr(hosts)}) (function () { 'use strict'; try { ${body} } catch (e) {} })(); true;`;
}

/** A script that runs `body` on any page, as a strict function. */
export function strictly(body: string): string {
  return `(function () { 'use strict'; try { ${body} } catch (e) {} })(); true;`;
}
