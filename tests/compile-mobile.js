/**
 * Compiles the mobile app's pure TypeScript helpers to tests/.compiled so the
 * tests can exercise the real mobile injection script and URL checks.
 * Needs the mobile app's dependencies: run `npm install` in mobile/ first.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const mobile = path.resolve(__dirname, '../mobile');
const out = path.join(__dirname, '.compiled');
const tsc = path.join(mobile, 'node_modules/.bin/tsc');

if (!fs.existsSync(tsc)) {
  console.error('TypeScript not found. Run `npm install` in mobile/ first.');
  process.exit(1);
}

fs.rmSync(out, { recursive: true, force: true });
execFileSync(tsc, [
  // The files are named here, so the app's own tsconfig is not the one to use.
  '--ignoreConfig',
  // For `require`, which TypeScript no longer picks up from installed types unasked.
  '--types', 'node',
  '--outDir', out,
  '--module', 'commonjs',
  '--target', 'es2019',
  '--skipLibCheck',
  '--esModuleInterop',
  '--allowJs',
  'src/utils/filterBridge.ts',
  'src/utils/filters.ts',
  'src/utils/theme.ts',
  'src/utils/settingsView.ts',
  'src/utils/incomingLink.ts',
  'src/generated/sharedEngine.ts',
  'src/generated/filters.js',
  'src/generated/rotReport.ts',
  'src/utils/report/reporter.ts',
  'src/utils/report/collectorBridge.ts',
  'src/utils/report/text.ts',
  'src/utils/report/background.ts',
], { cwd: mobile, stdio: 'inherit' });
console.log('compiled mobile helpers to tests/.compiled');
