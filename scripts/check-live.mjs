#!/usr/bin/env node
// ============================================================
// check-live.mjs — verifikasi cepat project Supabase setelah deploy.
// Tidak butuh kredensial database; cukup URL + anon key.
//
//   node scripts/check-live.mjs https://<ref>.supabase.co <anon_key>
//   # atau lewat env:
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/check-live.mjs
// ============================================================

import { promises as dns } from 'node:dns';

const url = (process.argv[2] || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = process.argv[3] || process.env.SUPABASE_ANON_KEY || '';

if (!url || !key) {
  console.error('Pakai: node scripts/check-live.mjs <supabase_url> <anon_key>');
  process.exit(2);
}

const results = [];
const add = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'OK   ' : 'GAGAL'} | ${name}${detail ? ' — ' + detail : ''}`);
};

const host = new URL(url).hostname;
const headers = { apikey: key, Authorization: 'Bearer ' + key };

async function get(path, opts = {}) {
  const res = await fetch(url + path, {
    ...opts,
    headers: { ...headers, ...(opts.headers || {}) },
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let body = text;
  try { body = JSON.parse(text); } catch { /* biarkan teks */ }
  return { status: res.status, body };
}

// 1. DNS
try {
  const addrs = await dns.resolve4(host);
  add('DNS resolve', addrs.length > 0, addrs.join(', '));
} catch (err) {
  add('DNS resolve', false, err.code || err.message);
  console.log('\nProject tidak aktif: ref kemungkinan salah, di-pause, atau sudah dihapus.');
  process.exit(1);
}

// 2. REST dasar
try {
  const r = await get('/rest/v1/');
  add('REST API hidup', r.status === 200, 'HTTP ' + r.status);
} catch (err) {
  add('REST API hidup', false, err.message);
}

// 3. Skema v2
try {
  const r = await get('/rest/v1/rpc/app_capabilities', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const schema = r.body && typeof r.body === 'object' ? r.body.schema : null;
  add('RPC app_capabilities', r.status === 200 && schema === 2, 'schema=' + schema);
  if (schema !== 2) console.log('      -> migrasi v2 belum diterapkan (jalankan database/schema.sql di SQL Editor)');
} catch (err) {
  add('RPC app_capabilities', false, err.message);
}

// 4. Anon tidak boleh membaca tabel letters
try {
  const r = await get('/rest/v1/letters?select=id&limit=1');
  const empty = Array.isArray(r.body) && r.body.length === 0;
  const denied = r.status === 401 || r.status === 403;
  add('anon ditolak dari tabel letters', empty || denied, 'HTTP ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 60));
} catch (err) {
  add('anon ditolak dari tabel letters', false, err.message);
}

// 5. Bucket storage tidak publik
try {
  const r = await fetch(url + '/storage/v1/object/public/letter-assets/__probe__', {
    signal: AbortSignal.timeout(15000),
  });
  add('bucket letter-assets privat', r.status !== 200, 'HTTP ' + r.status);
} catch (err) {
  add('bucket letter-assets privat', false, err.message);
}

// 6. Edge Functions (opsional)
try {
  const r = await get('/functions/v1/health');
  const ok = r.status === 200 && r.body && r.body.ok === true;
  add('Edge Function health', ok, 'HTTP ' + r.status + (ok ? '' : ' (belum di-deploy?)'));
} catch (err) {
  add('Edge Function health', false, err.message);
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} pemeriksaan lulus.`);
process.exit(failed ? 1 : 0);
