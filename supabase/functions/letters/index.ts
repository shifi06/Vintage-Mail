// letters — buat & daftar surat (server-side, RLS tetap berlaku).
//
//  POST /functions/v1/letters   { recipient_name, recipient_email?, subject?,
//                                 body, paper_style?, prangko_img?, wax_img?,
//                                 send_method?, token_expires_at?, max_reads?,
//                                 scheduled_at?, attachment? }
//  GET  /functions/v1/letters?q=&from=&to=&limit=&offset=
import {
  clean,
  clientIp,
  handleError,
  HttpError,
  isEmail,
  json,
  letterUrl,
  multiline,
  preflight,
  rateLimit,
  readJson,
  requireUser,
  safeHttpUrl,
  sendEmail,
} from '../_shared/mod.ts';

const PAPER_STYLES = new Set(['scroll', 'classic', 'rose', 'pink', 'ink']);
const MAX_BODY = 2000;

function normalizeDate(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  const d = new Date(String(value));
  if (isNaN(d.getTime())) throw new HttpError(400, 'invalid_' + field);
  return d.toISOString();
}

Deno.serve(async (req: Request) => {

    const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      json(body, status, extra, req);
  if (req.method === 'OPTIONS') return preflight(req);

  try {
    const auth = await requireUser(req);

    // ---------------- GET: daftar surat ----------------
    if (req.method === 'GET') {
      const url = new URL(req.url);
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') ?? '20', 10) || 20, 1), 100);
      const offset = Math.max(parseInt(url.searchParams.get('offset') ?? '0', 10) || 0, 0);
      const q = clean(url.searchParams.get('q') ?? '', 80);
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');

      const { data, error } = await auth.client.rpc('search_letters', {
        p_q: q,
        p_from: from || null,
        p_to: to || null,
        p_limit: limit,
        p_offset: offset,
      });
      if (error) throw new HttpError(500, 'list_failed');
      return reply(data ?? { total: 0, items: [] });
    }

    if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

    // ---------------- POST: buat surat ----------------
    const ip = clientIp(req);
    const allowed = (await rateLimit('edge:create:' + auth.id, 20, 3600)) &&
      (await rateLimit('edge:create-ip:' + ip, 60, 3600));
    if (!allowed) throw new HttpError(429, 'rate_limited');

    const body = await readJson(req);

    const recipientName = clean(body.recipient_name, 120) || 'Seseorang';
    const recipientEmail = clean(body.recipient_email, 254);
    const subject = clean(body.subject, 160);
    const letterBody = multiline(body.body, MAX_BODY);
    const paperStyle = PAPER_STYLES.has(String(body.paper_style)) ? String(body.paper_style) : 'scroll';
    const sendMethod = body.send_method === 'qr' ? 'qr' : 'link';

    if (!letterBody) throw new HttpError(400, 'empty_body');
    if (recipientEmail && !isEmail(recipientEmail)) throw new HttpError(400, 'invalid_email');

    const tokenExpiresAt = normalizeDate(body.token_expires_at, 'token_expires_at');
    const scheduledAt = normalizeDate(body.scheduled_at, 'scheduled_at');
    const maxReads = body.max_reads == null ? null : Math.min(Math.max(parseInt(String(body.max_reads), 10) || 1, 1), 1000);

    const attachment = (body.attachment ?? null) as Record<string, unknown> | null;
    const payload: Record<string, unknown> = {
      sender_id: auth.id,
      recipient_name: recipientName,
      body: letterBody,
      paper_style: paperStyle,
      send_method: sendMethod,
      prangko_img: safeHttpUrl(body.prangko_img) ?? (clean(body.prangko_img, 500) || null),
      wax_img: safeHttpUrl(body.wax_img) ?? (clean(body.wax_img, 500) || null),
    };
    if (recipientEmail) payload.recipient_email = recipientEmail;
    if (subject) payload.subject = subject;
    if (tokenExpiresAt) payload.token_expires_at = tokenExpiresAt;
    if (scheduledAt) payload.scheduled_at = scheduledAt;
    if (maxReads !== null) payload.max_reads = maxReads;
    if (attachment && typeof attachment === 'object') {
      const url = safeHttpUrl(attachment.url);
      if (!url) throw new HttpError(400, 'invalid_attachment');
      payload.attachment_url = url;
      payload.attachment_name = clean(attachment.name, 200) || 'Lampiran';
      payload.attachment_type = clean(attachment.type, 100);
      const size = parseInt(String(attachment.size ?? '0'), 10);
      payload.attachment_size = Number.isFinite(size) && size > 0 ? size : null;
    }

    const { data, error } = await auth.client
      .from('letters')
      .insert(payload)
      .select()
      .single();

    if (error) {
      console.error('[vm] insert letter failed', error);
      throw new HttpError(400, 'insert_failed');
    }

    // Kirim email ke penerima (best-effort, tidak menggagalkan request).
    if (recipientEmail) {
      const link = letterUrl(data.public_token);
      const ok = await sendEmail({
        to: recipientEmail,
        subject: (subject ? subject + ' — ' : '') + 'Sepucuk surat untukmu',
        text:
          (recipientName ? 'Halo ' + recipientName + ',\n\n' : 'Halo,\n\n') +
          'Seseorang menulis surat untukmu di Vintage Mail.\n' +
          'Buka di sini: ' + link + '\n\n' +
          'Surat ini hanya bisa dibuka lewat link tersebut.',
        html:
          '<p>Halo ' + escapeHtml(recipientName || '') + ',</p>' +
          '<p>Seseorang menulis surat untukmu di <strong>Vintage Mail</strong>.</p>' +
          '<p><a href="' + escapeHtml(link) + '">Buka suratnya &rarr;</a></p>' +
          '<p style="color:#777;font-size:12px">Kalau kamu tidak mengenal pengirimnya, abaikan email ini.</p>',
      });
      try {
        await auth.client
          .from('letters')
          .update({ delivery_status: ok ? 'sent' : 'failed', sent_at: ok ? new Date().toISOString() : null })
          .eq('id', data.id);
      } catch (_) { /* kolom mungkin belum ada pada skema v1 */ }
    }

    return reply({ letter: data }, 201);
  } catch (err) {
    return handleError(err, req);
  }
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
