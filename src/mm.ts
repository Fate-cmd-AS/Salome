// Rapprochement des ventes Mobile Money avec les paiements vus par Salomé.
// Règle : seule une notification signée de l'opérateur permet d'écrire « Reçu ».
import type { MmAccount, MmPayment, PayMethod, Sale, State } from './types';
import { dayKey, METHOD_KEYS, METHODS } from './format';
import { get, getMode, applyLocalPayment } from './store';
import { sb, receive } from './sync';
import { parseMm } from './mm-parse';

export type MmStatus = 'recu' | 'sms' | 'sms_gerante' | 'absent' | 'inconnu';
const MIN = 60e3;

let cacheFor: State | null = null;
let cache = { bySale: new Map<string, MmPayment>(), orphans: [] as MmPayment[], since: {} as Partial<Record<PayMethod, number>> };

/** Associe chaque paiement à une seule vente (même opérateur, même montant, heure la plus proche). */
function matches(s: State) {
  if (cacheFor === s) return cache;
  const bySale = new Map<string, MmPayment>(), orphans: MmPayment[] = [], since: Partial<Record<PayMethod, number>> = {};
  const all = s.mmPayments ?? [];
  const force = (p: MmPayment) => (p.source === 'operator' ? 0 : p.source === 'sms_manager' ? 2 : 1);
  const fits = (p: MmPayment, x: Sale) => x.status === 'ok' && x.method === p.method && x.total === p.amount;
  for (const p of all) if (p.source === 'operator') since[p.method] = Math.min(since[p.method] ?? Infinity, p.at);
  for (const p of all.slice().sort((a, b) => force(a) - force(b) || a.at - b.at)) {
    // un message collé arrive parfois longtemps après la vente : on accepte alors toute la journée
    const pasted = p.source === 'sms_owner' || p.source === 'sms_manager';
    // le même paiement déjà annoncé par l'opérateur : le SMS n'apporte rien de plus
    if (!p.saleId && p.source !== 'operator' && all.some(o => o.source === 'operator' && o.method === p.method && o.amount === p.amount
      && Math.abs(o.at - p.at) <= 60 * MIN && (!o.phone || !p.phone || o.phone.slice(-8) === p.phone.slice(-8)))) continue;
    let best: Sale | undefined, gap = Infinity;
    for (const x of s.sales) {
      if (p.saleId ? x.id !== p.saleId : bySale.has(x.id)) continue;
      if (!fits(p, x)) continue;
      const g = Math.abs(x.at - p.at);
      if (!p.saleId && !(pasted ? dayKey(x.at) === dayKey(p.at) : g <= 60 * MIN)) continue;
      const same = p.phone && x.customerPhone && x.customerPhone.slice(-8) === p.phone.slice(-8) ? 0 : 1e9;
      if (g + same < gap) { best = x; gap = g + same; }
    }
    if (best) { const old = bySale.get(best.id); if (!old || force(p) < force(old)) bySale.set(best.id, p); } else orphans.push(p);
  }
  cacheFor = s;
  return (cache = { bySale, orphans: orphans.sort((a, b) => b.at - a.at), since });
}

export const isDemo = () => getMode() !== 'cloud';
export const paymentOf = (x: Sale, s = get()) => matches(s).bySale.get(x.id);
/** Paiements arrivés sur le compte sans vente enregistrée. */
export const orphanPayments = (s = get()) => matches(s).orphans;
/** L'opérateur prévient-il Salomé pour ce moyen de paiement ? (vrai dès le premier paiement signé reçu) */
export const operatorLinked = (m: PayMethod, s = get()) => isDemo() || matches(s).since[m] !== undefined;

export function mmStatus(x: Sale, s = get(), now = Date.now()): MmStatus {
  const p = paymentOf(x, s);
  if (p?.source === 'operator') return 'recu';
  if (isDemo() && x.mmConfirmed) return 'recu';
  if (p) return p.source === 'sms_manager' ? 'sms_gerante' : 'sms';
  if (isDemo()) return 'absent';
  // l'opérateur est relié : au bout de 10 minutes, ne rien avoir reçu veut dire quelque chose,
  // sauf si les clients peuvent aussi payer sur un compte personnel du même opérateur
  const since = matches(s).since[x.method];
  const perso = accountsOf(s).some(a => a.method === x.method && a.kind === 'perso');
  return since !== undefined && x.at > since && !perso && now - x.at > 10 * MIN ? 'absent' : 'inconnu';
}
export const MM_LABEL: Record<MmStatus, { k: 'ok' | 'warn' | 'bad' | 'mute'; t: string }> = {
  recu: { k: 'ok', t: 'Reçu' },
  sms: { k: 'mute', t: 'Vu par SMS' },
  sms_gerante: { k: 'warn', t: 'SMS de la gérante' },
  absent: { k: 'bad', t: 'Non reçu' },
  inconnu: { k: 'warn', t: 'Non vérifié' },
};

// ---------- comptes ----------
export function accountsOf(s = get()): MmAccount[] {
  if (s.business.mmList) return s.business.mmList;
  // anciens réglages : un simple numéro par opérateur
  return METHOD_KEYS.filter(k => METHODS[k].mm && s.business.mmAccounts?.[k]).map(k => ({ id: 'mm-' + k, method: k, number: s.business.mmAccounts![k]!, kind: 'perso' as const }));
}

export interface MmLink { id: string; provider: 'sms' | 'wave' | 'jeko'; method: PayMethod; token: string; hasSecret: boolean; lastAt: number | null }
async function links(fn: string, args: object): Promise<MmLink[]> {
  const { data, error } = await sb.rpc(fn, { b: get().business.id, ...args });
  if (error) throw new Error(/Could not find|does not exist|schema cache/i.test(error.message) ? 'base' : 'reseau');
  return data as MmLink[];
}
export const listLinks = () => links('mm_links_list', {});
export const saveLink = (id: string, provider: MmLink['provider'], method: PayMethod, secret?: string) =>
  links('mm_link_save', { p_id: id, p_provider: provider, p_method: method, p_secret: secret ?? null });
export const deleteLink = (id: string) => links('mm_link_delete', { p_id: id });
export const linkUrl = (l: MmLink) => `${location.origin}/api/mm?c=${l.token}`;
export const LINK_ERR: Record<string, string> = {
  base: "La base de données n'est pas encore à jour : lancez d'abord le fichier fix-05-mobile-money.sql dans Supabase.",
  reseau: 'Pas de connexion. Réessayez quand le réseau revient.',
};

// ---------- SMS collé ----------
export const PASTE_ERR: Record<string, string> = {
  sortant: "Ce message parle d'argent envoyé, pas d'argent reçu.",
  illisible: "Je ne trouve pas de montant reçu dans ce message. Copiez le SMS en entier.",
  montant: 'Le montant du message ne correspond pas à la vente.',
  deja: 'Ce message a déjà servi pour une autre vente.',
  vente: "Cette vente n'est pas encore envoyée. Réessayez dans un instant.",
  ...LINK_ERR,
};
export async function pasteSms(text: string, method: PayMethod, saleId?: string): Promise<{ ok: true } | { ok: false; why: string }> {
  const r = parseMm(text);
  if (!r.ok) return r;
  if (isDemo()) return applyLocalPayment(r.msg, method, saleId);
  const { data, error } = await sb.rpc('mm_paste', { b: get().business.id, p_method: method, p_sale: saleId ?? null, p: r.msg });
  if (error) return { ok: false, why: /Could not find|does not exist|schema cache/i.test(error.message) ? 'base' : 'reseau' };
  if (!data.ok) return { ok: false, why: PASTE_ERR[data.why] ? data.why : 'illisible' };
  receive('mmPayments', data.payment.id, data.payment);
  return { ok: true };
}
