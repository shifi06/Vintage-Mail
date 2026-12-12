// admin — aksi panel admin dengan verifikasi role di server.
//
// Body: { action: 'stats'|'list_users'|'set_role'|'set_banned'|'list_letters'|'delete_letter',
//         ...args }
import {
  clean,
  handleError,
  HttpError,
  isUuid,
  json,
  preflight,
  readJson,
  requireAdmin,
} from '../_shared/mod.ts';

Deno.serve(async (req: Request) => {

    const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      json(body, status, extra, req);
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  try {
    const auth = await requireAdmin(req);
    const body = await readJson(req);
    const action = clean(body.action, 40);
    const client = auth.client;

    switch (action) {
      case 'stats': {
        const { data, error } = await client.rpc('get_admin_stats');
        if (error) throw new HttpError(500, 'stats_failed');
        return reply({ stats: data });
      }

      case 'list_users': {
        const { data, error } = await client.rpc('admin_list_users', {
          p_q: clean(body.q, 80),
          p_limit: Math.min(Math.max(parseInt(String(body.limit ?? '50'), 10) || 50, 1), 200),
          p_offset: Math.max(parseInt(String(body.offset ?? '0'), 10) || 0, 0),
        });
        if (error) throw new HttpError(500, 'list_users_failed');
        return reply(data ?? { total: 0, items: [] });
      }

      case 'set_role': {
        const user = clean(body.user_id, 40);
        const role = clean(body.role, 20);
        if (!isUuid(user)) throw new HttpError(400, 'invalid_user_id');
        if (role !== 'admin' && role !== 'user') throw new HttpError(400, 'invalid_role');
        if (user === auth.id && role !== 'admin') throw new HttpError(400, 'cannot_demote_self');
        const { data, error } = await client.rpc('admin_set_role', { p_user: user, p_role: role });
        if (error) throw new HttpError(400, error.message || 'set_role_failed');
        return reply({ result: data });
      }

      case 'set_banned': {
        const user = clean(body.user_id, 40);
        if (!isUuid(user)) throw new HttpError(400, 'invalid_user_id');
        if (user === auth.id) throw new HttpError(400, 'cannot_ban_self');
        const { data, error } = await client.rpc('admin_set_banned', {
          p_user: user,
          p_banned: body.banned === true || body.banned === '1',
        });
        if (error) throw new HttpError(400, error.message || 'set_banned_failed');
        return reply({ result: data });
      }

      case 'list_letters': {
        const { data, error } = await client.rpc('admin_list_letters', {
          p_q: clean(body.q, 80),
          p_limit: Math.min(Math.max(parseInt(String(body.limit ?? '50'), 10) || 50, 1), 200),
          p_offset: Math.max(parseInt(String(body.offset ?? '0'), 10) || 0, 0),
        });
        if (error) throw new HttpError(500, 'list_letters_failed');
        return reply(data ?? { total: 0, items: [] });
      }

      case 'delete_letter': {
        const id = clean(body.letter_id, 40);
        if (!isUuid(id)) throw new HttpError(400, 'invalid_letter_id');
        const { data, error } = await client.rpc('admin_delete_letter', { p_id: id });
        if (error) throw new HttpError(400, error.message || 'delete_failed');
        return reply({ result: data });
      }

      default:
        throw new HttpError(400, 'unknown_action');
    }
  } catch (err) {
    return handleError(err, req);
  }
});
