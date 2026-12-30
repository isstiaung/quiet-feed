/**
 * A web server on this machine that answers for the real host names with the
 * invented sample pages. A browser is pointed at it with
 * --host-resolver-rules, so a test can open "https://www.instagram.com/" and
 * nothing leaves the machine. Also serves the lists, as GitHub would.
 */
'use strict';
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, sample, sampleFor } = require('./pages');

const TMP = path.join(__dirname, '.tmp');
const LISTS_HOST = 'lists.quiet-feed.test';
// Where a release download ends up, as GitHub sends it on to another host.
const ASSETS_HOST = 'assets.quiet-feed.test';
// Every host a test may open. Anything else resolves as usual.
const HOSTS = ['www.instagram.com', 'instagram.com', 'x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', LISTS_HOST, ASSETS_HOST];

function certificate() {
  fs.mkdirSync(TMP, { recursive: true });
  const key = path.join(TMP, 'key.pem');
  const cert = path.join(TMP, 'cert.pem');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    // A throwaway certificate nobody trusts; the test browser is told to accept it.
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30',
      '-subj', '/CN=quiet-feed.test'], { stdio: 'ignore' });
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

/** Starts the server. Resolves to { port, requests, close, browserArgs }. */
function start() {
  const requests = [];
  const server = https.createServer(certificate(), (req, res) => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    requests.push(host + req.url);
    // A release download, the way GitHub answers one: sent on to another
    // host, and served there as a file to save, not as text.
    const release = host === LISTS_HOST && /^\/releases\/latest\/download\/([^/?]+)$/.exec(req.url);
    if (release) { res.writeHead(302, { location: 'https://' + ASSETS_HOST + '/' + release[1] + '?signed=1' }); return res.end(); }
    if (host === ASSETS_HOST) {
      const name = path.basename(req.url.split('?')[0]);
      const file = path.join(process.env.LISTS_DIR || path.join(ROOT, 'lists'), name);
      if (!fs.existsSync(file)) { res.writeHead(404); return res.end('no such file'); }
      const headers = { 'content-type': process.env.ASSET_TYPE || 'application/octet-stream' };
      if (!process.env.ASSET_INLINE) headers['content-disposition'] = 'attachment; filename=' + name;
      res.writeHead(200, headers);
      return res.end(fs.readFileSync(file));
    }
    if (host === LISTS_HOST) {
      // LISTS_DIR serves lists from somewhere else, for trying a rule out.
      const file = path.join(process.env.LISTS_DIR || path.join(ROOT, 'lists'), path.basename(req.url.split('?')[0]));
      if (!fs.existsSync(file)) { res.writeHead(404); return res.end('no such list'); }
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(fs.readFileSync(file));
    }
    const id = sampleFor(host);
    if (!id || req.url === '/favicon.ico') { res.writeHead(404); return res.end('nothing here'); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(sample(id));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    resolve({
      port,
      requests,
      listUrl: file => 'https://' + LISTS_HOST + '/' + file,
      releaseUrl: file => 'https://' + LISTS_HOST + '/releases/latest/download/' + file,
      // Brave must still reach its own servers, or it applies no list at all.
      browserArgs: [
        '--host-resolver-rules=' + HOSTS.map(h => 'MAP ' + h + ' 127.0.0.1:' + port).join(', '),
        '--ignore-certificate-errors',
      ],
      // For a browser that needs nothing from outside: every other host fails to resolve.
      offlineArgs: [
        '--host-resolver-rules=' + HOSTS.map(h => 'MAP ' + h + ' 127.0.0.1:' + port).join(', ') + ', MAP * ~NOTFOUND, EXCLUDE localhost',
        '--ignore-certificate-errors',
      ],
      close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }),
    });
  }));
}

module.exports = { start, TMP, LISTS_HOST };
