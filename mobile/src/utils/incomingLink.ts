import { siteForHost } from '../generated/filters';

/**
 * A link handed to the app from outside: tapped in another app, or sent with
 * Share. It is someone else's text, so nothing in it is trusted. Only a
 * plain https address on one of this app's sites comes out of here, rebuilt
 * from its parts; anything else is dropped.
 */
export interface IncomingLink {
  siteId: string;
  /** The address to load: the site's own origin, the link's path and query. */
  url: string;
  /** The path alone, for the engine's pass (see setPass in the engine). */
  path: string;
}

const MAX_TEXT = 4000;
const MAX_URL = 2000;
// Visible ASCII only: no spaces, control characters or anything a page
// address has to write as %XX anyway.
const PLAIN = /^[\x21-\x7e]*$/;

function one(address: string): IncomingLink | null {
  // An address inside a sentence often drags its punctuation along.
  const trimmed = address.replace(/[).,;:!?\]}'"]+$/, '');
  // No name-and-password part, no port, no backslash anywhere.
  const parts = /^https:\/\/([a-z0-9.-]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i.exec(trimmed);
  if (!parts || trimmed.indexOf('\\') !== -1) return null;
  const site = siteForHost(parts[1].toLowerCase());
  if (!site) return null;
  const path = parts[2] || '/';
  // What only says who shared the link is left off.
  const kept = (parts[3] || '')
    .split('&')
    .filter(pair => pair !== '' && !(site.linkDrop && site.linkDrop.test(pair.split('=')[0])));
  const query = kept.length ? '?' + kept.join('&') : '';
  const url = site.origin + path + query;
  if (url.length > MAX_URL || !PLAIN.test(path + query)) return null;
  return { siteId: site.id, url, path };
}

/**
 * The first link to one of the app's sites in a piece of text, or null.
 * Shared text is often a sentence with an address in it.
 */
export function readLink(text: unknown): IncomingLink | null {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
  const found = text.match(/https:\/\/[^\s<>"'`]+/gi) || [];
  for (const candidate of found.slice(0, 5)) {
    const link = one(candidate);
    if (link) return link;
  }
  return null;
}
