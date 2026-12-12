// ============================================================
// Pencocokan origin CORS — modul murni (tanpa Deno API)
// Dipakai _shared/mod.ts, dan bisa diuji lewat `deno test` maupun `node`.
// ============================================================
//
// Aturan:
//  - Daftar origin diambil dari `APP_ORIGINS` (dipisah koma).
//  - Semua pola dicocokkan PENUH (^...$), case-insensitive pada skema/host.
//  - `*` hanya boleh muncul sebagai satu label utuh dan TIDAK boleh melewati
//    titik — jadi `https://proyek-*-team.vercel.app` cocok dengan
//    `proyek-abc123-team.vercel.app`, tapi tidak dengan
//    `proyek-x.hasil-team.vercel.app` maupun `proyek-abc-team-lain.vercel.app`.
//  - Pola `*` sendirian (izinkan semua) hanya aktif kalau ditulis eksplisit.
//  - Tanpa konfigurasi = tolak semua origin lintas-domain (tidak ada ACAO).

const ALLOW_ALL = '*';

/** Pola valid: http(s)://host[:port], boleh mengandung `*` di label host. */
const PATTERN_RE = /^https?:\/\/[a-z0-9.*:-]+$/;

export function parseOrigins(raw: string | null | undefined): string[] {
  const list = (raw ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);

  const accepted: string[] = [];
  for (const item of list) {
    if (item === ALLOW_ALL || PATTERN_RE.test(item)) accepted.push(item);
  }
  return accepted;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Satu `*` = satu label host (tanpa titik), minimal 1 karakter. */
export function originMatches(pattern: string, origin: string): boolean {
  if (pattern === ALLOW_ALL) return true;
  const target = origin.trim().toLowerCase();
  if (pattern === target) return true;
  if (!pattern.includes('*')) return false;
  const rx = new RegExp(
    '^' + pattern.split('*').map(escapeRegex).join('[^.]+') + '$',
    'i',
  );
  return rx.test(target);
}

/**
 * Origin yang boleh dipantulkan di `Access-Control-Allow-Origin`.
 * `null` = tidak ada header CORS (browser menolak permintaan lintas-origin).
 */
export function pickOrigin(
  patterns: readonly string[],
  requestOrigin: string | null | undefined,
): string | null {
  const origin = (requestOrigin ?? '').trim();
  if (!origin) return null;
  if (patterns.some((p) => originMatches(p, origin))) return origin;
  return null;
}
