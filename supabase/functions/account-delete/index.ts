// account-delete — hapus akun pemanggil beserta seluruh datanya.
//
// Body: { confirm: "DELETE" }
// Surat & lampiran dihapus lewat cascade; objek storage dibersihkan manual.
import {
  handleError,
  HttpError,
  json,
  preflight,
  readJson,
  requireUser,
  serviceClient,
} from '../_shared/mod.ts';

Deno.serve(async (req: Request) => {

    const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      json(body, status, extra, req);
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  try {
    const auth = await requireUser(req);
    const body = await readJson(req);

    if (body.confirm !== 'DELETE') throw new HttpError(400, 'confirmation_required');

    // Jangan izinkan admin terakhir menghapus akunnya sendiri.
    const admin = serviceClient();
    const { data: profile } = await admin
      .from('profiles')
      .select('role')
      .eq('id', auth.id)
      .maybeSingle();

    if (profile?.role === 'admin') {
      const { count } = await admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');
      if ((count ?? 0) <= 1) throw new HttpError(409, 'last_admin');
    }

    // Bersihkan objek storage milik user (folder <uid>/...).
    try {
      const { data: folders } = await admin.storage.from('letter-assets').list(auth.id, { limit: 100 });
      if (folders?.length) {
        await admin.storage
          .from('letter-assets')
          .remove(folders.map((f) => auth.id + '/' + f.name));
      }
    } catch (err) {
      console.warn('[vm] storage cleanup skipped', err);
    }

    // Hapus baris profil dulu (opsional; cascade dari auth.users akan menanganinya).
    await admin.from('profiles').delete().eq('id', auth.id);

    const { error } = await admin.auth.admin.deleteUser(auth.id);
    if (error) throw new HttpError(500, 'delete_failed');

    return reply({ ok: true });
  } catch (err) {
    return handleError(err, req);
  }
});
