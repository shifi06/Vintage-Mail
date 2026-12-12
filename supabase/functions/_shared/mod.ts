// ============================================================
// Vintage Mail — Edge Function shared runtime
// Deno / Supabase Edge Functions
// ============================================================

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

// ------------------------------------------------------------------
// CORS
// ------------------------------------------------------------------
// Origin yang diizinkan, dari secret `APP_ORIGINS` (dipisah koma).
// Semua pola dicocokkan penuh; `*` = satu label host (tidak melewati titik).
// Kosong = TOLAK semua (tidak ada header ACAO) — konfigurasi wajib eksplisit.
// Contoh:
//   APP_ORIGINS=https://vintage-mail.vercel.app,http://localhost:5501
//   APP_ORIGINS=https://vintage-mail.vercel.app,https://vintage-mail-*-teamku.vercel.app,http://localhost:5501
// Jangan pakai wildcard umum seperti https://*.vercel.app.
import { parseOrigins, pickOrigin } from './origins.ts';

const ORIGIN_PATTERNS = parseOrigins(
  Deno.env.get('APP_ORIGINS') ?? Deno.env.get('APP_ORIGIN') ?? '',
);

export function allowedOrigins(): string[] {
  return [...ORIGIN_PATTERNS];
}

// Origin yang boleh dipantulkan pada respons ini (null = tanpa header CORS).
export function resolveOrigin(req?: Request): string | null {
  return pickOrigin(ORIGIN_PATTERNS, req?.headers.get('Origin'));
}

export function corsHeaders(req?: Request): Record<string, string> {
  const origin = resolveOrigin(req);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

export function json(
  body: unknown,
  status = 200,
  extra: Record<string, string> = {},
  req?: Request,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra,
    },
  });
}

export function preflight(req?: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function handleError(err: unknown, req?: Request): Response {
  if (err instanceof HttpError) return json({ error: err.message }, err.status, {}, req);
  console.error('[vm] unhandled', err);
  return json({ error: 'internal_error' }, 500, {}, req);
}

// ------------------------------------------------------------------
// Env
// ------------------------------------------------------------------
export function env(name: string, fallback?: string): string {
  const value = Deno.env.get(name);
  if (value === undefined || value === '') {
    if (fallback !== undefined) return fallback;
    throw new HttpError(500, 'server_misconfigured:' + name);
  }
  return value;
}

const SUPABASE_URL = env('SUPABASE_URL');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = env('SUPABASE_ANON_KEY');

// ------------------------------------------------------------------
// Clients
// ------------------------------------------------------------------
export function serviceClient(): SupabaseClient {
  if (!SERVICE_KEY) throw new HttpError(500, 'server_misconfigured:SUPABASE_SERVICE_ROLE_KEY');
  return createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function userClient(req: Request): SupabaseClient {
  const auth = req.headers.get('Authorization') ?? '';
  return createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface Authed {
  id: string;
  email: string | null;
  client: SupabaseClient;
  token: string;
}

export async function requireUser(req: Request): Promise<Authed> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'unauthorized');

  const admin = serviceClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'unauthorized');

  return {
    id: data.user.id,
    email: data.user.email ?? null,
    client: userClient(req),
    token,
  };
}

export async function requireAdmin(req: Request): Promise<Authed> {
  const auth = await requireUser(req);
  const { data, error } = await auth.client
    .from('profiles')
    .select('role, banned')
    .eq('id', auth.id)
    .maybeSingle();

  if (error) throw new HttpError(500, 'profile_lookup_failed');
  if (!data || data.role !== 'admin') throw new HttpError(403, 'forbidden');
  if (data.banned) throw new HttpError(403, 'banned');
  return auth;
}

// ------------------------------------------------------------------
// Validation
// ------------------------------------------------------------------
export function clean(value: unknown, max = 200): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

export function multiline(value: unknown, max = 2000): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r\n?/g, '\n').slice(0, max).trim();
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function safeHttpUrl(value: unknown): string | null {
  const v = clean(value, 2000);
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

export async function readJson(req: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (raw.length > maxBytes) throw new HttpError(413, 'payload_too_large');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'invalid_json');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'invalid_json');
  }
}

// ------------------------------------------------------------------
// Rate limiting (lewat RPC atomik di database)
// ------------------------------------------------------------------
export function clientIp(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  try {
    const admin = serviceClient();
    const { data, error } = await admin.rpc('consume_rate_limit', {
      p_key: key.slice(0, 200),
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) {
      console.error('[vm] rate limit rpc failed', error.message);
      return true; // fail-open: jangan sampai rate limiter mematikan layanan
    }
    return data !== false;
  } catch (err) {
    console.error('[vm] rate limit error', err);
    return true;
  }
}

// ------------------------------------------------------------------
// Email (Resend). Opsional: tanpa RESEND_API_KEY email dilewati.
// ------------------------------------------------------------------
export interface EmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendEmail(input: EmailInput): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('MAIL_FROM');
  if (!apiKey || !from || !isEmail(input.to)) return false;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject.slice(0, 180),
        text: input.text.slice(0, 20000),
        ...(input.html ? { html: input.html.slice(0, 60000) } : {}),
      }),
    });
    if (!res.ok) {
      console.error('[vm] email failed', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('[vm] email error', err);
    return false;
  }
}

// Link surat memakai fragment (#t=...), bukan query string:
// token tidak pernah dikirim ke server/CDN, tidak muncul di log akses,
// dan tidak bocor lewat header Referer.
export function letterUrl(token: string): string {
  let base = (Deno.env.get('APP_BASE_URL') ?? 'http://localhost:5501').trim();
  if (base && !/^https?:\/\//i.test(base)) base = 'https://' + base;
  base = base.replace(/\/+$/, '').replace(/\/read\.html$/i, '');
  return base + '/read.html#t=' + encodeURIComponent(token);
}
