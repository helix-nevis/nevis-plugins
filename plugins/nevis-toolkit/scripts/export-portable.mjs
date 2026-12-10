import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2] && resolve(process.argv[2]);
if (!output) throw new Error('Usage: node export-portable.mjs <new-output-directory>');
const rel = relative(root, output);
if (!rel.startsWith('..') && !isAbsolute(rel)) throw new Error('Output must be outside the source plugin');
if (existsSync(output)) throw new Error('Output must be a new directory');
mkdirSync(output, { recursive: true });
for (const entry of readdirSync(root)) {
  // Native compatibility bridge and generated eval outputs are not portable components.
  if (entry === '.claude-plugin') continue;
  cpSync(resolve(root, entry), resolve(output, entry), {
    recursive: true,
    filter: path => !relative(root, path).replaceAll('\\', '/').startsWith('io.github.helix-nevis.claude-code/evals/results'),
  });
}
console.log('Portable package exported without the legacy Claude manifest. Client-specific features require explicit extension support.');
