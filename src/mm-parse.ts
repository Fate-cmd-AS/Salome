// Lecture d'un SMS de paiement Mobile Money. Partagé entre l'appli et le serveur (api/mm.ts).
// En cas de doute on refuse : mieux vaut « Non vérifié » qu'un faux paiement.
export interface MmMessage { amount: number; phone?: string; ref?: string; text: string }
export type MmParsed = { ok: true; msg: MmMessage } | { ok: false; why: 'sortant' | 'illisible' };

const IN = /\b(vous avez recu|avez recu|recu de|credite|depot de|vous a envoye|vous a paye|you have received)\b/;
const OUT = /\b(vous avez (envoye|transfere|paye|retire|achete)|retrait|debite|votre (transfert|paiement|achat)|transfert (effectue )?(vers|a|au)\b|echoue|annule|refuse)/;
const NUM = '(\\d{1,3}(?:[ .,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const CUR = '(?:f ?cfa|xof|cfa|francs?|f)';

export function parseMm(raw: string): MmParsed {
  const flat = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  const t = flat.toLowerCase();
  const start = t.search(IN);
  if (start < 0) return { ok: false, why: OUT.test(t) ? 'sortant' : 'illisible' };
  const out = t.search(OUT);
  if (out >= 0 && out < start) return { ok: false, why: 'sortant' };

  // premier montant qui n'est ni un solde ni des frais, d'abord après « vous avez reçu »
  const re = new RegExp(`(^|[^\\d.,])(?:${NUM} ?${CUR}\\b|${CUR} ?${NUM}(?!\\d))`, 'g');
  const found: { at: number; v: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (/(solde|frais|commission|bonus|balance)[^.;]{0,25}$/.test(t.slice(0, m.index + m[1].length))) continue;
    const v = Number((m[2] ?? m[3]).replace(/[.,]\d{1,2}$/, '').replace(/\D/g, ''));
    if (v > 0) found.push({ at: m.index, v });
  }
  const amount = (found.find(x => x.at >= start) ?? found[found.length - 1])?.v;
  if (!amount || amount > 10_000_000) return { ok: false, why: 'illisible' };

  const phone = /(?:^|\D)(?:\+?225|00225)? ?(0[157](?:[ .-]?\d{2}){4})(?!\d)/.exec(flat)?.[1].replace(/\D/g, '');
  const ref = /\b(?:ref(?:erence)?|(?:id|numero)(?: de)?(?: la)?(?: transaction)?|trans(?:action)?(?: id)?|txn(?: id)?)\b[ :.#°-]{1,4}([a-z0-9][a-z0-9.-]{5,39})/i.exec(flat)?.[1].replace(/[.-]+$/, '');
  return { ok: true, msg: { amount, phone, ref: ref && /\d/.test(ref) ? ref : undefined, text: raw.slice(0, 1000) } };
}
