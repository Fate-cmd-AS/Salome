// « Coller le SMS » : retrouver un paiement Mobile Money à partir du message de l'opérateur.
import { useState } from 'preact/hooks';
import { useStore } from './store';
import { F, METHODS, METHOD_KEYS, phonePretty } from './format';
import type { PayMethod, Sale } from './types';
import { parseMm } from './mm-parse';
import { pasteSms, PASTE_ERR } from './mm';
import { Icon, MethodBadge, Sheet, Field, toast } from './ui';

export function PasteSms({ sale, method, text = '', onClose }: { sale?: Sale; method?: PayMethod; text?: string; onClose: () => void }) {
  const s = useStore();
  const [t, setT] = useState(text);
  const [m, setM] = useState<PayMethod | undefined>(sale?.method ?? method);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const r = t.trim() ? parseMm(t) : null;
  const wrong = r?.ok && sale && r.msg.amount !== sale.total ? `Le message dit ${F(r.msg.amount)}, mais la vente est de ${F(sale.total)}.` : '';
  const problem = err || wrong || (r && !r.ok ? PASTE_ERR[r.why] : '');
  const paste = async () => {
    setErr('');
    try { const c = await navigator.clipboard.readText(); if (c) { setT(c); return; } } catch { /* refusé par le téléphone */ }
    setErr('Appuyez longtemps dans la case, puis choisissez « Coller ».');
  };
  const save = async () => {
    if (!m) return;
    setBusy(true); setErr('');
    const x = await pasteSms(t, m, sale?.id).catch(() => ({ ok: false as const, why: 'reseau' }));
    setBusy(false);
    if (!x.ok) { setErr(PASTE_ERR[x.why] ?? PASTE_ERR.reseau); return; }
    toast('Message enregistré'); onClose();
  };
  return (
    <Sheet title="Coller le SMS du paiement" onClose={onClose} foot={<button class="btn pri big" disabled={busy || !r?.ok || !!wrong || !m} onClick={save}>{busy ? 'Un instant…' : 'Enregistrer ce paiement'}</button>}>
      <p class="muted">Dans vos messages, ouvrez le SMS « Vous avez reçu… », copiez-le, puis collez-le ici.</p>
      <button class="btn big" onClick={paste}>Coller</button>
      <Field label="Le message"><textarea class="inp" rows={4} value={t} placeholder="Vous avez reçu 5 000 FCFA de…" onInput={e => { setT(e.currentTarget.value); setErr(''); }} /></Field>
      {!sale && !method && (
        <Field label="Reçu sur quel compte ?">
          <div class="meths">{METHOD_KEYS.filter(k => METHODS[k].mm).map(k => <button key={k} aria-pressed={m === k} onClick={() => setM(k)}><MethodBadge m={k} />{METHODS[k].name.split(' ')[0]}</button>)}</div>
        </Field>
      )}
      {problem ? <div class="banner bad">{problem}</div> : r?.ok && <div class="banner ok"><span><b class="num">{F(r.msg.amount)}</b> reçus{r.msg.phone ? ` du ${phonePretty(r.msg.phone)}` : ''}{r.msg.ref ? ` · réf. ${r.msg.ref}` : ''}</span></div>}
      <p class="hint"><Icon n="lock" size={14} /> {s.session?.role === 'manager' ? 'Le propriétaire verra que ce SMS vient de vous.' : 'Un SMS aide à vérifier, mais seul un compte marchand relié prouve que l\'argent est arrivé.'}</p>
    </Sheet>
  );
}
