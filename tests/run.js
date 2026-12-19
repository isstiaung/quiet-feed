/**
 * Runs every test suite: the engine, each site's own site.test.js, then the
 * extension. A new folder in sites/ is picked up without editing this file.
 *
 * Suites run side by side, a few at a time: each starts its own browsers and
 * shares nothing with the others that it writes to. A suite that runs in
 * two browsers is started once for each. Each suite's output is
 * printed whole when it finishes, so two suites never interleave.
 * TEST_JOBS=1 runs them one after another.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, siteIds } = require('../scripts/shared-bundle');

const only = process.argv[2];
const BROWSERS = ['chromium', 'webkit'];
const suites = [
  ['registry', 'tests/registry.test.js'],
  ['engine', 'tests/engine.test.js'],
  ['reporting', 'tests/report.test.js'],
  ['collector', 'tests/collector.test.js'],
  ...siteIds().map(id => [id, `sites/${id}/site.test.js`]).filter(([, file]) => fs.existsSync(path.join(ROOT, file))),
  ['extension', 'tests/extension.test.js'],
].filter(([name]) => !only || name === only)
  // A suite that runs in more than one browser is started once per browser.
  .flatMap(([name, file]) => (fs.readFileSync(path.join(ROOT, file), 'utf8').includes('browsersToTest(')
    ? BROWSERS.map(browser => [`${name} in ${browser}`, file, browser])
    : [[name, file, '']]));

if (!suites.length) {
  console.error(`No suite called '${only}'.`);
  process.exit(1);
}

// One more than the processors: the suites spend much of their time waiting
// on a page, but too many at once makes those waits run out.
const cores = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
const asked = Number(process.env.TEST_JOBS);
const jobs = Math.max(1, Math.min(suites.length, asked > 0 ? Math.floor(asked) : cores + 1));

function run([name, file, browser]) {
  return new Promise(resolve => {
    const started = Date.now();
    const chunks = [];
    const env = browser ? { ...process.env, TEST_BROWSER: browser } : process.env;
    const child = spawn(process.execPath, [file], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stderr.on('data', chunk => chunks.push(chunk));
    const done = status => {
      const seconds = Math.round((Date.now() - started) / 1000);
      process.stdout.write(`\n── ${name} (${file}) ──\n${Buffer.concat(chunks).toString()}`);
      resolve({ name, ok: status === 0, seconds });
    };
    child.on('error', error => { chunks.push(Buffer.from(`${error.message}\n`)); done(1); });
    child.on('close', done);
  });
}

async function main() {
  const started = Date.now();
  const waiting = suites.slice();
  const results = [];
  const worker = async () => {
    while (waiting.length) results.push(await run(waiting.shift()));
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  const failed = results.filter(r => !r.ok);
  const times = suites.map(([name]) => results.find(r => r.name === name)).map(r => `${r.name} ${r.seconds}s`).join(', ');
  console.log(`\n${suites.length} suites, ${jobs} at a time, ${Math.round((Date.now() - started) / 1000)}s in all (${times})`);
  if (failed.length) console.log(`Failed: ${failed.map(r => r.name).join(', ')}`);
  process.exit(failed.length ? 1 : 0);
}

main();
