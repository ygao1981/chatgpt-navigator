import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

function files(path) { return readdirSync(path).flatMap(name => { const p = join(path, name); return statSync(p).isDirectory() ? files(p) : [p]; }); }
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions, ['storage', 'activeTab']);
for (const key of ['content_scripts', 'host_permissions', 'optional_host_permissions', 'externally_connectable', 'web_accessible_resources']) assert.equal(manifest[key], undefined);
assert.equal(manifest.commands._execute_action.suggested_key, undefined);
assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none'/u);
const codeFiles = files('src').filter(p => p.endsWith('.js'));
for (const path of [...codeFiles, ...files('tests').filter(p => /\.[jm]s$/u.test(p)), ...files('scripts').filter(p => p.endsWith('.mjs'))]) execFileSync(process.execPath, ['--check', path], {stdio: 'pipe'});
for (const path of codeFiles) {
  const text = readFileSync(path, 'utf8');
  assert.doesNotMatch(text, /\b(?:eval|fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML\s*\(|chrome\.(?:cookies|history|scripting|webRequest|debugger|bookmarks)\b/u, path);
  if (path !== join('src', 'background.js') && path !== join('src', 'lib', 'store.js')) assert.doesNotMatch(text, /chrome\.storage\.local\.set\s*\(/u, path);
}
for (const path of [manifest.action.default_popup, manifest.background.service_worker, ...Object.values(manifest.icons)]) assert.ok(statSync(path).isFile(), path);
for (const path of files('src').filter(p => p.endsWith('.html'))) {
  const html = readFileSync(path, 'utf8'); assert.doesNotMatch(html, /\son\w+=|<script[^>]*>\s*[^<\s]/iu, path);
}
console.log(`PASS: ${codeFiles.length} runtime JS files syntax checked; manifest, permissions, network and injection checks passed.`);
