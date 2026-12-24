/** Rebuilds the README's source table from the engine's list. With --check, only reports whether it is current. */
import { readFileSync, writeFileSync } from 'node:fs';
import { sourcesMarkdown } from '@gdt-stackup/engine';
const file = new URL('../README.md', import.meta.url), text = readFileSync(file, 'utf8');
const next = text.replace(/(<!-- sources:start -->)[\s\S]*(<!-- sources:end -->)/, (_, a, b) => `${a}\n${sourcesMarkdown()}\n${b}`);
if (process.argv.includes('--check')) { if (next !== text) { console.error('README sources are out of date. Run npm run readme'); process.exitCode = 1; } }
else writeFileSync(file, next);
