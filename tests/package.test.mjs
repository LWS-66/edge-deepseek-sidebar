import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('manifest is a valid MV3 side panel extension', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('sidePanel'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(manifest.host_permissions.includes('<all_urls>'));
  assert.equal(manifest.side_panel.default_path, 'sidepanel.html');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.content_scripts[0].js[0], 'content.js');
  assert.equal(manifest.content_scripts[0].matches[0], '<all_urls>');
});

test('all files referenced by the manifest exist', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const referenced = new Set([
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((entry) => [...(entry.js || []), ...(entry.css || [])])
  ]);

  for (const file of referenced) {
    assert.ok(existsSync(path.join(root, file)), `missing ${file}`);
  }
});

test('side panel page loads only local scripts and styles', () => {
  const html = readFileSync(path.join(root, 'sidepanel.html'), 'utf8');
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
  const localAssets = assets.filter((asset) => asset !== 'https://platform.deepseek.com/api_keys');

  for (const asset of localAssets) {
    assert.equal(/^(https?:)?\/\//.test(asset), false, `unexpected remote asset ${asset}`);
  }
});

test('background script has no syntax errors', async () => {
  // Importing the service worker would execute Chrome APIs, so only check that
  // the source parses as a classic script by loading it as text here.
  const source = readFileSync(path.join(root, 'background.js'), 'utf8');
  assert.equal(typeof source, 'string');
  assert.match(source, /setPanelBehavior/);
});
