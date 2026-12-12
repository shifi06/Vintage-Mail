// health — cek kesiapan deploy (DB, RPC, env).
import { json, preflight, serviceClient, handleError, allowedOrigins, HttpError } from '../_shared/mod.ts';

Deno.serve(async (req: Request) => {

    const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      json(body, status, extra, req);
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'GET') return reply({ error: 'method_not_allowed' }, 405);

  try {
    const admin = serviceClient();
    const { data, error } = await admin.rpc('app_capabilities');

    if (error) throw new HttpError(503, 'database_not_ready');

    return reply(
      {
        ok: true,
        service: 'vintage-mail',
        schema: (data as Record<string, unknown>)?.schema ?? null,
        capabilities: data,
        env: {
          service_role: !!Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
          email: !!Deno.env.get('RESEND_API_KEY'),
          app_base_url: Deno.env.get('APP_BASE_URL') ?? null,
          cors_origins: allowedOrigins(),
        },
        time: new Date().toISOString(),
      },
      200,
    );
  } catch (err) {
    return handleError(err, req);
  }
});
