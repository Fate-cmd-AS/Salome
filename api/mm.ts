// Adresse appelée par Wave, Jèko ou le téléphone qui reçoit les SMS : /api/mm?c=<code secret du compte>
// Aucune clé ici : la base vérifie le code, puis la signature de l'opérateur (supabase/fix-05-mobile-money.sql).
import { parseMm } from '../src/mm-parse.js';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const URL_ = env.VITE_SUPABASE_URL || 'https://zglrqjxaimkkuymwvjal.supabase.co';
const KEY = env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_XiS6Ywl9aejTMANv_8eKiQ_MXyYkHxq';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function rpc(fn: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  const { ok, why } = (await r.json()) as { ok: boolean; why?: string };
  return { ok, why }; // rien d'autre ne ressort : l'adresse ne permet pas de lire
}

/** Le texte du SMS, que le téléphone l'envoie tel quel, en JSON ou en formulaire. */
function smsText(raw: string, type: string): string {
  if (type.includes('form-urlencoded')) { const p = new URLSearchParams(raw); return p.get('text') ?? p.get('message') ?? ''; }
  try {
    const j = JSON.parse(raw) as Record<string, unknown> | string;
    if (typeof j === 'string') return j;
    const v = j.text ?? j.message ?? j.body;
    if (typeof v === 'string') return v;
  } catch { /* texte simple */ }
  return raw;
}

export function GET() { return reply({ ok: parseMm('Vous avez recu 1 000 FCFA').ok, service: 'mobile-money' }); }

export async function POST(req: Request) {
  const token = new URL(req.url, 'https://x').searchParams.get('c') ?? '';
  if (!/^[0-9a-f]{64}$/.test(token)) return reply({ ok: false, why: 'adresse' }, 404);
  const raw = await req.text();
  if (raw.length > 100_000) return reply({ ok: false, why: 'message' }, 413);
  try {
    const sig = req.headers.get('wave-signature') ?? req.headers.get('jeko-signature');
    if (sig) {
      const r = await rpc('mm_receive_webhook', { p_token: token, p_raw: raw, p_signature: sig });
      return reply(r, r.ok || r.why === 'deja' || r.why === 'montant' ? 200 : r.why === 'signature' ? 401 : 404);
    }
    const p = parseMm(smsText(raw, req.headers.get('content-type') ?? ''));
    // un message qui n'est pas un paiement reçu est ignoré, sans être gardé
    const r = await rpc('mm_receive_sms', { p_token: token, p: p.ok ? p.msg : {} });
    return reply(r, r.why === 'adresse' ? 404 : 200);
  } catch {
    return reply({ ok: false, why: 'serveur' }, 502); // l'opérateur réessaiera
  }
}
