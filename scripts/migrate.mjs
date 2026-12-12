#!/usr/bin/env node
/**
 * migrate.mjs
 * ---------------------------------------------------------------
 * Menjalankan migrasi database/migrations/*.sql secara berurutan dan
 * mencatatnya di tabel public.schema_migrations (idempotent, aman
 * diulang). Setiap migrasi dijalankan dalam transaksi sendiri.
 *
 *   DATABASE_URL="postgres://user:pass@host:5432/db" node scripts/migrate.mjs
 *   node scripts/migrate.mjs --dry-run
 *   node scripts/migrate.mjs --status
 *
 * DATABASE_URL Supabase ada di Dashboard -> Settings -> Database ->
 * Connection string (pakai "Session pooler" / port 5432).
 * JANGAN commit DATABASE_URL ke git.
 */
import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(root, 'database', 'migrations');

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const statusOnly = args.has('--status');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    'DATABASE_URL belum diset.\n' +
      'Contoh:\n' +
      '  export DATABASE_URL="postgresql://postgres:PASSWORD@db.xxxx.supabase.co:5432/postgres"\n' +
      'Lalu jalankan ulang: node scripts/migrate.mjs'
  );
  process.exit(1);
}

function psql(sql, { quiet = true } = {}) {
  const res = spawnSync(
    'psql',
    [
      databaseUrl,
      '-v', 'ON_ERROR_STOP=1',
      '--no-psqlrc',
      '-X',
      ...(quiet ? ['-q'] : []),
      '-tA',
      '-c', sql
    ],
    { encoding: 'utf8' }
  );
  if (res.error) {
    if (res.error.code === 'ENOENT') {
      console.error('psql tidak ditemukan. Install postgresql-client.');
    } else {
      console.error(res.error.message);
    }
    process.exit(1);
  }
  if (res.status !== 0) {
    console.error(res.stderr.trim());
    process.exit(res.status ?? 1);
  }
  return res.stdout.trim();
}

function psqlFile(file) {
  const res = spawnSync(
    'psql',
    [databaseUrl, '-v', 'ON_ERROR_STOP=1', '--no-psqlrc', '-X', '-q', '-f', file],
    { encoding: 'utf8' }
  );
  if (res.status !== 0) {
    process.stderr.write(res.stderr);
    process.exit(res.status ?? 1);
  }
}

psql(`
  create table if not exists public.schema_migrations (
    version    text primary key,
    applied_at timestamptz not null default now()
  );
`);

const files = (await readdir(migrationsDir))
  .filter((f) => f.endsWith('.sql'))
  .sort((a, b) => a.localeCompare(b, 'en'));

const applied = new Set(
  psql('select version from public.schema_migrations;')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
);

const pending = files.filter((f) => !applied.has(f));

if (statusOnly) {
  console.log('Migrasi:');
  for (const f of files) {
    console.log(`  ${applied.has(f) ? '[x]' : '[ ]'} ${f}`);
  }
  console.log(`\n${applied.size}/${files.length} diterapkan, ${pending.length} menunggu.`);
  process.exit(0);
}

if (pending.length === 0) {
  console.log('Semua migrasi sudah diterapkan. Tidak ada yang perlu dilakukan.');
  process.exit(0);
}

console.log(`${pending.length} migrasi menunggu:`);
for (const f of pending) console.log('  -', f);

if (dryRun) {
  console.log('\n--dry-run: tidak ada yang dieksekusi.');
  process.exit(0);
}

for (const f of pending) {
  process.stdout.write(`\n>> ${f} ... `);
  const sql = await readFile(path.join(migrationsDir, f), 'utf8');
  // Jalankan migrasi + pencatatan versi dalam satu transaksi.
  const tmp = path.join(root, 'database', `.apply-${f}`);
  const wrapped =
    'begin;\n' +
    sql +
    `\ninsert into public.schema_migrations (version) values (${psqlQuote(f)}) ` +
    'on conflict (version) do nothing;\ncommit;\n';
  await (await import('node:fs/promises')).writeFile(tmp, wrapped, 'utf8');
  psqlFile(tmp);
  await (await import('node:fs/promises')).unlink(tmp);
  console.log('OK');
}

console.log('\nSelesai. Semua migrasi diterapkan.');
console.log('Catatan: jika proyek Supabase baru, pastikan juga Edge Functions');
console.log('dan bucket storage "letter-assets" sudah dibuat (lihat docs/deploy.md).');

function psqlQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}
