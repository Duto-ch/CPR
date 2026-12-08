// Type-checks every src/data/*.json against src/data/schema.ts.
// JSON imports widen string literals ('RED' -> string), so each file is pasted into a .ts literal
// with `satisfies <Type>` and run through tsc. Exits non-zero on any mismatch.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'src/data');
const files = {
  'cards.json': 'CardsFile', 'characters.json': 'CharactersFile', 'combos.json': 'CombosFile',
  'economy.json': 'EconomyFile', 'goods.json': 'GoodsFile', 'grading.json': 'GradingFile',
  'packs.json': 'PacksFile', 'rarities.json': 'RaritiesFile',
};

const dir = mkdtempSync(join(tmpdir(), 'check-data-'));
try {
  const names = Object.entries(files).map(([file, type]) => {
    const name = file.replace('.json', '.ts');
    const json = readFileSync(join(dataDir, file), 'utf8').trim(); // no line break before `satisfies` (ASI)
    writeFileSync(join(dir, name),
      `import type { ${type} } from ${JSON.stringify(join(dataDir, 'schema.ts'))};\n` +
      `export const data = ${json} satisfies ${type};\n`);
    return name;
  });
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, noEmit: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler',
      allowImportingTsExtensions: true, skipLibCheck: true, types: [] },
    files: names,
  }));
  execFileSync(join(root, 'node_modules/.bin/tsc'), ['-p', join(dir, 'tsconfig.json')], { stdio: 'inherit' });
  console.log(`data ok: ${names.length} files match schema.ts`);
} catch {
  console.error('data does not match src/data/schema.ts (see errors above)');
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
