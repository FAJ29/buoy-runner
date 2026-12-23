// Release stamp. Run it last, after every other change, right before the release commit:
//   node tools/stamp.mjs v68       sets the version in sw.js, src/config.js and index.html, and writes the fingerprints
//   node tools/stamp.mjs --check   changes nothing; fails if the version or a fingerprint is out of date
// Phones compare every downloaded file with its fingerprint and refuse a version that does not match.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, root));
const BLOCK = /\/\/ stamp:start[\s\S]*?\/\/ stamp:end/;
const TEXT = /\.(js|css|html|webmanifest)$/;

const check = process.argv[2] === '--check';
const version = process.argv[2];
if (!check && !/^v\d+$/.test(version || '')) { console.error('usage: node tools/stamp.mjs vNN | --check'); process.exit(2); }

let sw = read('sw.js').toString(), config = read('src/config.js').toString(), html = read('index.html').toString();
if (!check) {
  sw = sw.replace(/VERSION = 'buoy-runner-v\d+'/, `VERSION = 'buoy-runner-${version}'`);
  config = config.replace(/APP_VERSION = 'v\d+'/, `APP_VERSION = '${version}'`);
  fs.writeFileSync(new URL('src/config.js', root), config);
  html = html.replace(/data-version="v\d+"/, `data-version="${version}"`);
  fs.writeFileSync(new URL('index.html', root), html);
}
const name = sw.match(/VERSION = '(buoy-runner-v\d+)'/)[1];
const app = config.match(/APP_VERSION = '(v\d+)'/)[1];
const list = [...sw.match(/const PRECACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((u) => u !== './');

const problems = [];
if (name !== `buoy-runner-${app}`) problems.push(`sw.js is ${name}, config.js is ${app}`);
const page = html.match(/<html[^>]* data-version="(v\d+)"/)?.[1];
if (page !== app) problems.push(`index.html is ${page}, config.js is ${app}`);
const files = {};
for (const url of list) {
  let data;
  try { data = read(url); } catch { problems.push(`${url} is in PRECACHE but does not exist`); continue; }
  // A Windows checkout can hold CRLF line ends; GitHub Pages serves LF.
  if (TEXT.test(url)) data = Buffer.from(data.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
  files[url] = createHash('sha256').update(data).digest('hex').slice(0, 16);
}
// A module that is loaded but not listed would be missing offline, and could come from another version.
for (const f of fs.readdirSync(new URL('src/', root))) if (f.endsWith('.js') && !files[`./src/${f}`]) problems.push(`src/${f} is not in PRECACHE`);

const block = `// stamp:start\nconst STAMP = { version: '${name}', files: {\n${Object.entries(files).map(([f, h]) => `  '${f}': '${h}',\n`).join('')}} };\n// stamp:end`;
if (check && sw.match(BLOCK)[0] !== block) problems.push('fingerprints are out of date: run node tools/stamp.mjs vNN');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
if (!check) fs.writeFileSync(new URL('sw.js', root), sw.replace(BLOCK, block));
console.log(`${name}: ${Object.keys(files).length} files ${check ? 'match' : 'stamped'}`);
