// cron — tugas terjadwal: promosi surat terjadwal, pembersihan, dan
// pemicu pengiriman notifikasi.
//
// Header wajib: x-cron-secret: <CRON_SECRET>
// Jadwal contoh (pg_cron / GitHub Actions): setiap 5 menit.
import {
  env,
  handleError,
  HttpError,
  json,
  preflight,
  serviceClient,
} from '../_shared/mod.ts';

Deno.serve(async (req: Request) => {

    const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      json(body, status, extra, req);
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  try {
    const secret = env('CRON_SECRET');
    if ((req.headers.get('x-cron-secret') ?? '') !== secret) {
      throw new HttpError(401, 'unauthorized');
    }

    const admin = serviceClient();
    const now = new Date().toISOString();
    const result: Record<string, unknown> = { at: now };

    // 1) Surat terjadwal yang waktunya sudah tiba -> tandai terkirim.
    // delivery_status dibatasi CHECK ke none/queued/sent/failed, jadi surat
    // terjadwal baru bernilai 'none' atau 'queued' sampai dipromosikan.
    const { data: promoted, error: promoteErr } = await admin
      .from('letters')
      .update({ delivery_status: 'sent', sent_at: now })
      .not('scheduled_at', 'is', null)
      .lte('scheduled_at', now)
      .in('delivery_status', ['none', 'queued'])
      .select('id');
    result.promoted = promoteErr ? 'skipped' : (promoted ?? []).length;

    // 2) Tandai surat kedaluwarsa (informasional; akses sudah diblokir RLS/RPC).
    const { data: expired, error: expireErr } = await admin
      .from('letters')
      .update({ status: 'expired' })
      .lt('token_expires_at', now)
      .neq('status', 'expired')
      .eq('status', 'active')
      .select('id');
    result.expired = expireErr ? 'skipped' : (expired ?? []).length;

    // 3) Bersihkan rate limit lama & event lama.
    try {
      await admin.from('rate_limits').delete().lt('window_start', new Date(Date.now() - 2 * 864e5).toISOString());
      result.rate_limits_cleaned = true;
    } catch { result.rate_limits_cleaned = 'skipped'; }

    try {
      await admin.from('letter_events').delete().lt('created_at', new Date(Date.now() - 180 * 864e5).toISOString());
      result.events_cleaned = true;
    } catch { result.events_cleaned = 'skipped'; }

    // 4) Picu pengiriman notifikasi (best-effort).
    try {
      const base = env('SUPABASE_URL').replace(/\/+$/, '');
      const res = await fetch(base + '/functions/v1/notify', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + env('SUPABASE_SERVICE_ROLE_KEY'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ limit: 100 }),
      });
      result.notify = res.ok ? 'ok' : 'http_' + res.status;
    } catch (err) {
      result.notify = 'error';
      console.warn('[vm] notify trigger failed', err);
    }

    return reply({ ok: true, ...result });
  } catch (err) {
    return handleError(err, req);
  }
});
