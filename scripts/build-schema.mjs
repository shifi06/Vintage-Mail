#!/usr/bin/env node
/**
 * build-schema.mjs
 * ---------------------------------------------------------------
 * Menggabungkan semua file di database/migrations/*.sql (urut nama)
 * menjadi satu database/schema.sql yang idempotent & non-destruktif.
 *
 *   node scripts/build-schema.mjs
 *   node scripts/build-schema.mjs --check   # gagal jika schema.sql basi
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(root, 'database', 'migrations');
const outFile = path.join(root, 'database', 'schema.sql');
const checkOnly = process.argv.includes('--check');

const files = (await readdir(migrationsDir))
  .filter((f) => f.endsWith('.sql'))
  .sort((a, b) => a.localeCompare(b, 'en'));

if (files.length === 0) {
  console.error('Tidak ada migrasi di', migrationsDir);
  process.exit(1);
}

const parts = [];
for (const file of files) {
  const sql = await readFile(path.join(migrationsDir, file), 'utf8');
  parts.push(`-- >>> BEGIN ${file}\n${sql.trim()}\n-- <<< END ${file}`);
}

const banner = `-- =====================================================================
--  Vintage-Mail — database/schema.sql
--  DIGENERATE OTOMATIS. JANGAN DIEDIT TANGAN.
--
--  Sumber : database/migrations/*.sql
--  Build  : node scripts/build-schema.mjs
--
--  Sifat   : idempotent (aman dijalankan berulang) dan NON-DESTRUKTIF
--            (tidak pernah DROP TABLE / DROP SCHEMA data pengguna).
--
--  Cara pakai:
--    Supabase Dashboard -> SQL Editor -> tempel seluruh file ini -> Run
--    atau: node scripts/migrate.mjs  (butuh DATABASE_URL)
-- =====================================================================

`;

const body = banner + parts.join('\n\n') + '\n';
const previous = await readFile(outFile, 'utf8').catch(() => null);

if (checkOnly) {
  if (previous !== body) {
    console.error('schema.sql BASI — jalankan: node scripts/build-schema.mjs');
    process.exit(1);
  }
  console.log('schema.sql up-to-date.');
  process.exit(0);
}

if (previous === body) {
  console.log('schema.sql tidak berubah.');
} else {
  await writeFile(outFile, body, 'utf8');
  console.log(`schema.sql ditulis dari ${files.length} migrasi (${body.length} byte).`);
  console.log('  ' + files.join('\n  '));
}
