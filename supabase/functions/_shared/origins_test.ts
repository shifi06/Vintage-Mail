// Uji pencocokan origin CORS.
// Jalankan salah satu:
//   deno test supabase/functions/_shared/origins_test.ts
//   node supabase/functions/_shared/origins_test.ts
// (file ini tidak memakai API khusus Deno/Node).
import { originMatches, parseOrigins, pickOrigin } from './origins.ts';

const eq = (actual: unknown, expected: unknown, label: string) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: harap ${e}, dapat ${a}`);
};

const PROD = 'https://vintage-mail.example.com';
const PREVIEW = 'https://vintage-mail-*-teamku.vercel.app';
const PATTERNS = parseOrigins(
  `${PROD},${PREVIEW},http://localhost:5501,http://127.0.0.1:5501`,
);

const cases: Array<[string, string, boolean, string]> = [
  // produksi persis
  [PROD, PROD, true, 'origin produksi diterima'],
  ['https://vintage-mail.example.com:443', PROD, false, 'port tak terdaftar ditolak'],
  ['http://vintage-mail.example.com', PROD, false, 'skema http untuk domain produksi ditolak'],
  ['https://vintage-mail.example.com.evil.com', PROD, false, 'domain tempelan ditolak'],
  ['https://evil-vintage-mail.example.com', PROD, false, 'subdomain liar ditolak'],
  ['https://vintage-mail.example.com/', PROD, false, 'origin dengan trailing slash ditolak'],
  // localhost
  ['http://localhost:5501', 'http://localhost:5501', true, 'localhost:5501 diterima'],
  ['http://127.0.0.1:5501', 'http://127.0.0.1:5501', true, '127.0.0.1:5501 diterima'],
  ['http://localhost:9999', 'http://localhost:5501', false, 'port localhost lain ditolak'],
  ['https://localhost:5501', 'http://localhost:5501', false, 'https localhost tidak dikonfigurasi ditolak'],
  // preview milik tim sendiri
  ['https://vintage-mail-abc123-teamku.vercel.app', PREVIEW, true, 'preview tim sendiri diterima'],
  ['https://vintage-mail-git-main-teamku.vercel.app', PREVIEW, true, 'preview branch tim sendiri diterima'],
  // vercel.app milik orang lain
  ['https://vintage-mail.vercel.app', PREVIEW, false, 'domain produksi orang lain di vercel.app ditolak'],
  ['https://evil.vercel.app', PREVIEW, false, 'vercel.app acak ditolak'],
  ['https://vintage-mail-x-team-lain.vercel.app', PREVIEW, false, 'preview tim lain ditolak'],
  ['https://proyek-abc123-teamku.vercel.app', PREVIEW, false, 'proyek lain di tim yang sama ditolak'],
  ['https://vintage-mail-a.b-teamku.vercel.app', PREVIEW, false, 'wildcard tidak boleh melewati titik'],
  ['https://vintage-mail-abc123-teamku.vercel.app.evil.com', PREVIEW, false, 'suffix tempelan ditolak'],
  ['https://x-vintage-mail-abc123-teamku.vercel.app', PREVIEW, false, 'prefix liar ditolak'],
  // umum
  ['', PROD, false, 'origin kosong ditolak'],
  ['null', PROD, false, 'origin "null" (file://, sandbox) ditolak'],
  ['https://vintage-mail.example.com', '*', true, 'pola * eksplisit izinkan semua'],
];

export function runAll(): number {
  let total = 0;

  for (const [origin, pattern, expected, label] of cases) {
    eq(originMatches(pattern, origin), expected, label);

    const picked = pickOrigin(PATTERNS, origin);
    const allowedByList = PATTERNS.some((p) => originMatches(p, origin));
    eq(picked, allowedByList ? origin : null, label + ' (daftar penuh)');
    total += 2;
  }

  // Konfigurasi kosong = tolak semua (tidak ada `*` diam-diam).
  eq(pickOrigin(parseOrigins(''), PROD), null, 'tanpa APP_ORIGINS: tolak semua');
  eq(pickOrigin(parseOrigins(undefined), PROD), null, 'undefined: tolak semua');

  // Normalisasi & sanitasi konfigurasi.
  eq(parseOrigins(` ${PROD}/ , http://localhost:5501 ,,`), [PROD, 'http://localhost:5501'], 'trim, lowercase, buang slash');
  eq(parseOrigins('https://a.example.com/path'), [], 'pola dengan path dibuang');
  eq(parseOrigins('vintage-mail.example.com'), [], 'pola tanpa skema dibuang');
  eq(parseOrigins('ftp://a.example.com'), [], 'skema selain http(s) dibuang');

  // Wildcard hanya satu label, dan `*` di tengah tidak melewati titik.
  eq(originMatches('https://*.vercel.app', 'https://a.b.vercel.app'), false, 'wildcard satu label: subdomain ganda ditolak');

  total += 9;
  return total;
}

if (typeof Deno !== 'undefined' && typeof Deno.test === 'function') {
  Deno.test('cors origin matching', () => {
    const total = runAll();
    if (total < 50) throw new Error(`hanya ${total} pemeriksaan?`);
  });
} else {
  const total = runAll();
  console.log(`origins: ${total} pemeriksaan lulus`);
}
