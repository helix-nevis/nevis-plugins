import assert from 'node:assert/strict';
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const json = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const manifest = json('plugin.json');
const legacy = json('.claude-plugin/plugin.json');
const namespace = 'io.github.helix-nevis.claude-code';
const extension = json(`${namespace}/configuration.json`);
const common = ['name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords'];
assert.equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
assert.match(manifest.name, /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/);
assert.ok(manifest.name.length <= 64);
assert.ok(Object.keys(manifest).every(key => ['$schema', ...common, 'extensions'].includes(key)));
for (const key of ['version', 'description', 'homepage', 'repository', 'license']) {
  if (manifest[key] !== undefined) assert.equal(typeof manifest[key], 'string');
}
assert.ok(Array.isArray(manifest.keywords) && manifest.keywords.every(x => typeof x === 'string'));
assert.ok(manifest.author && Object.keys(manifest.author).every(key => ['name', 'email', 'url'].includes(key) && typeof manifest.author[key] === 'string'));
assert.deepEqual(manifest.extensions, { [namespace]: { configuration: `./${namespace}/configuration.json` } });
for (const key of common) assert.deepEqual(legacy[key], manifest[key], `Metadata drift: ${key}`);
for (const [key, value] of Object.entries(extension)) assert.deepEqual(legacy[key], value, `Claude configuration drift: ${key}`);
assert.deepEqual(Object.keys(legacy).sort(), [...common, ...Object.keys(extension)].sort());
function contained(path) {
  assert.ok(path.startsWith('./'), `Expected plugin-relative path: ${path}`);
  const actual = realpathSync(resolve(root, path));
  const rel = relative(root, actual);
  assert.ok(!rel.startsWith('..') && !isAbsolute(rel), `Escaping package path: ${path}`);
  return actual;
}
for (const path of [...extension.agents, extension.hooks, extension.experimental.evals, `./${namespace}/configuration.json`]) contained(path);
// Every shipped file and symlink must remain inside the resolved package.
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    const actual = contained('./' + relative(root, path).replaceAll('\\', '/'));
    if (entry.isDirectory()) walk(actual);
  }
}
walk(root);
let count = 0;
for (const entry of readdirSync(resolve(root, 'skills'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const file = contained(`./skills/${entry.name}/SKILL.md`);
  assert.ok(statSync(file).isFile());
  const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  assert.ok(text.startsWith('---\n'));
  const frontmatter = text.split('---', 3)[1];
  const name = frontmatter.match(/^name: (.+)$/m)?.[1];
  const description = frontmatter.match(/^description: (.+)$/m)?.[1];
  assert.equal(name, entry.name);
  assert.ok(name.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name));
  assert.ok(description && description.length <= 1024);
  count++;
}
console.log(`Portable manifest, ${count} skills, package containment and Claude compatibility metadata passed. This is a repository-specific check, not a general client conformance test.`);
