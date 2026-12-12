// notify — proses antrean notifikasi (dipanggil cron / service role).
//
// Body opsional: { limit?: number }
// Mengirim email ke pemilik surat saat balasan/reaksi baru masuk.
import {
  clean,
  handleError,
  HttpError,
  isEmail,
  json,
  letterUrl,
  preflight,
  readJson,
  sendEmail,
  serviceClient,
} from '../_shared/mod.ts';

Deno.serve(async (req: Request) => {

    const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      json(body, status, extra, req);
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  try {
    // Hanya service role / cron secret yang boleh memicu pengiriman.
    const cronSecret = Deno.env.get('CRON_SECRET');
    const provided = req.headers.get('x-cron-secret') ?? '';
    const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const trusted = (!!serviceKey && bearer === serviceKey) || (!!cronSecret && provided === cronSecret);
    if (!trusted) throw new HttpError(401, 'unauthorized');

    const body = await readJson(req);
    const limit = Math.min(Math.max(parseInt(String(body.limit ?? '50'), 10) || 50, 1), 200);

    const admin = serviceClient();
    const { data: queue, error } = await admin
      .from('notifications')
      .select('id, user_id, letter_id, kind, payload, created_at')
      .eq('status', 'queued')
      .order('created_at', { ascending: true })
      .limit(limit);

    if (error) throw new HttpError(500, 'queue_read_failed');

    let sent = 0;
    let failed = 0;
    for (const item of queue ?? []) {
      let ok = false;
      try {
        const { data: profile } = await admin
          .from('profiles')
          .select('display_name')
          .eq('id', item.user_id)
          .maybeSingle();

        const { data: authUser } = await admin.auth.admin.getUserById(item.user_id);
        const email = authUser?.user?.email ?? '';

        if (isEmail(email)) {
          const payload = (item.payload ?? {}) as Record<string, unknown>;
          const who = clean(payload.recipient_name, 80) || 'Penerima';
          let subject = 'Ada kabar dari Vintage Mail';
          let text = 'Ada aktivitas baru pada suratmu.';

          if (item.kind === 'letter_reply') {
            subject = who + ' membalas suratmu';
            text = who + ' membalas suratmu:\n\n"' + clean(payload.reply, 500) + '"';
          } else if (item.kind === 'letter_reaction') {
            subject = who + ' memberi reaksi pada suratmu';
            text = who + ' memberi reaksi: ' + clean(payload.reaction, 80);
          }

          // Cari token surat untuk link.
          const { data: letter } = await admin
            .from('letters')
            .select('public_token')
            .eq('id', item.letter_id)
            .maybeSingle();
          if (letter?.public_token) text += '\n\nLihat: ' + letterUrl(letter.public_token);

          ok = await sendEmail({
            to: email,
            subject,
            text: 'Halo ' + (profile?.display_name ?? 'Penulis') + ',\n\n' + text,
          });
        }
      } catch (err) {
        console.error('[vm] notify item failed', item.id, err);
      }

      ok ? sent++ : failed++;
      await admin
        .from('notifications')
        .update({
          status: ok ? 'sent' : 'failed',
          sent_at: ok ? new Date().toISOString() : null,
        })
        .eq('id', item.id);
    }

    return reply({ ok: true, processed: (queue ?? []).length, sent, failed });
  } catch (err) {
    return handleError(err, req);
  }
});
