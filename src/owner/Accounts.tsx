// Comptes Mobile Money : ajouter un compte (personnel ou marchand) et le relier à Salomé.
import { useEffect, useState } from 'preact/hooks';
import { useStore, updateBusiness } from '../store';
import { ago, METHODS, METHOD_KEYS, phonePretty, uid } from '../format';
import type { MmAccount, PayMethod } from '../types';
import { accountsOf, deleteLink, isDemo, linkUrl, LINK_ERR, listLinks, saveLink, type MmLink } from '../mm';
import { PasteSms } from '../PasteSms';
import { Icon, MethodBadge, Pill, Sheet, Section, Empty, Field, toast } from '../ui';

const why = (e: unknown) => LINK_ERR[(e as Error).message] ?? LINK_ERR.reseau;
const numberText = (a: MmAccount) => (/^[\d +]{8,}$/.test(a.number) ? phonePretty(a.number) : a.number);
/** La liaison qui sert à ce compte : par SMS (propre au compte), ou par Wave / Jèko (commune au commerce). */
const linkOf = (a: MmAccount, links: MmLink[]) => links.find(l => l.id === a.id) ?? (a.kind === 'marchand' ? links.find(l => l.provider === a.via) : undefined);

export function AccountsPage() {
  const s = useStore();
  const list = accountsOf(s);
  const [links, setLinks] = useState<MmLink[]>([]);
  const [err, setErr] = useState('');
  const [add, setAdd] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [paste, setPaste] = useState(false);
  const load = () => { if (!isDemo()) listLinks().then(l => { setLinks(l); setErr(''); }).catch(e => setErr(why(e))); };
  useEffect(load, []);
  const cur = list.find(a => a.id === open);
  return (
    <>
      <p class="muted">Ajoutez les comptes où vos clients paient. Salomé cherche ensuite chaque paiement et le compare aux ventes.</p>
      {err && <div class="banner warn">{err}</div>}
      <div class="card list">
        {list.length ? list.map(a => {
          const l = linkOf(a, links);
          return (
            <button class="row btnrow" key={a.id} onClick={() => setOpen(a.id)}>
              <MethodBadge m={a.method} />
              <div class="main"><div class="ttl">{METHODS[a.method].name} · <span class="num">{numberText(a)}</span></div>
                <div class="sub">{a.kind === 'perso' ? 'Personnel' : 'Marchand'} {l?.lastAt ? <Pill k="ok">Relié</Pill> : <Pill>Pas encore relié</Pill>}</div></div>
              <Icon n="right" size={16} />
            </button>
          );
        }) : <Empty>Aucun compte pour l'instant.</Empty>}
      </div>
      <button class="btn pri big" onClick={() => setAdd(true)}><Icon n="plus" size={18} /> Ajouter un compte</button>
      <button class="btn big" onClick={() => setPaste(true)}><Icon n="chat" size={18} /> Coller un SMS de paiement</button>
      <Section title="Ce que veulent dire les mentions">
        <div class="card list tight">
          <div class="kv"><Pill k="ok">Reçu</Pill><span>L'opérateur l'a confirmé à Salomé.</span></div>
          <div class="kv"><Pill>Vu par SMS</Pill><span>Un SMS du même montant existe. Bon signe, pas une preuve.</span></div>
          <div class="kv"><Pill k="warn">Non vérifié</Pill><span>Rien trouvé pour l'instant. Regardez sur le compte.</span></div>
        </div>
      </Section>
      {add && <AddAccount onClose={() => setAdd(false)} onDone={a => { updateBusiness({ mmList: [...list, a] }); setAdd(false); setOpen(a.id); }} />}
      {cur && <AccountSheet a={cur} links={links} setLinks={setLinks} onClose={() => { setOpen(null); load(); }}
        onChange={p => updateBusiness({ mmList: list.map(x => (x.id === cur.id ? { ...x, ...p } : x)) })}
        onRemove={() => { updateBusiness({ mmList: list.filter(x => x.id !== cur.id) }); setOpen(null); toast('Compte retiré'); }} />}
      {paste && <PasteSms onClose={() => setPaste(false)} />}
    </>
  );
}

function AddAccount({ onClose, onDone }: { onClose: () => void; onDone: (a: MmAccount) => void }) {
  const [m, setM] = useState<PayMethod | null>(null);
  const [num, setNum] = useState('');
  const [kind, setKind] = useState<MmAccount['kind'] | null>(null);
  const ready = m && kind && num.trim().length >= 3;
  return (
    <Sheet title="Ajouter un compte" onClose={onClose} foot={<button class="btn pri big" disabled={!ready} onClick={() => onDone({ id: uid(), method: m!, number: num.trim(), kind: kind!, via: kind === 'marchand' ? (m === 'wave' ? 'wave' : 'jeko') : undefined })}>Ajouter ce compte</button>}>
      <Field label="1. Quel opérateur ?">
        <div class="meths">{METHOD_KEYS.filter(k => METHODS[k].mm).map(k => <button key={k} aria-pressed={m === k} onClick={() => setM(k)}><MethodBadge m={k} />{METHODS[k].name.split(' ')[0]}</button>)}</div>
      </Field>
      <Field label="2. Le numéro du compte"><input class="inp num" type="tel" inputMode="tel" placeholder="07 07 12 34 56" value={num} onInput={e => setNum(e.currentTarget.value)} /></Field>
      <div class="field"><span class="lab">3. C'est un compte…</span>
        <div class="card list tight">
          {([['perso', 'Personnel', 'Mon numéro habituel, ou celui de la boutique.'], ['marchand', 'Marchand', 'Un compte professionnel ouvert chez l\'opérateur ou chez Jèko.']] as const).map(([k, t, d]) => (
            <button key={k} class="row btnrow choice" aria-pressed={kind === k} onClick={() => setKind(k)}><div class="main"><div class="ttl">{t}</div><div class="sub">{d}</div></div>{kind === k && <Icon n="check" size={20} />}</button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

function Copy({ text, label }: { text: string; label: string }) {
  return <button class="btn big" onClick={async () => { try { await navigator.clipboard.writeText(text); toast('Copié'); } catch { toast('Appuyez longtemps sur l\'adresse pour la copier'); } }}>{label}</button>;
}

function AccountSheet({ a, links, setLinks, onClose, onChange, onRemove }: {
  a: MmAccount; links: MmLink[]; setLinks: (l: MmLink[]) => void; onClose: () => void; onChange: (p: Partial<MmAccount>) => void; onRemove: () => void;
}) {
  const [paste, setPaste] = useState(false);
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState('');
  const l = linkOf(a, links);
  const sms = links.find(x => x.id === a.id);
  if (paste) return <PasteSms method={a.method} onClose={() => setPaste(false)} />;
  const remove = async () => {
    // Wave et Jèko servent à plusieurs comptes : seule la liaison SMS part avec le compte
    if (sms) { try { setLinks(await deleteLink(a.id)); } catch (e) { setErr(why(e)); return; } }
    onRemove();
  };
  return (
    <Sheet title={`${METHODS[a.method].name} · ${numberText(a)}`} onClose={onClose}>
      <div class="kv"><span>État</span>{l?.lastAt ? <Pill k="ok">Relié · dernier message {ago(l.lastAt)}</Pill> : <Pill>Pas encore relié</Pill>}</div>
      <div class="kv"><span>Type</span><span class="seg sm">{(['perso', 'marchand'] as const).map(k => <button key={k} aria-pressed={a.kind === k} onClick={() => onChange({ kind: k, via: k === 'marchand' ? (a.via ?? (a.method === 'wave' ? 'wave' : 'jeko')) : undefined })}>{k === 'perso' ? 'Personnel' : 'Marchand'}</button>)}</span></div>
      {isDemo() ? <div class="banner">La liaison se fait dans votre vrai commerce, pas dans la démo. Ici, vous pouvez essayer de coller un SMS.</div>
        : a.kind === 'marchand' ? <Merchant a={a} links={links} setLinks={setLinks} onChange={onChange} /> : null}
      <Section title={a.kind === 'marchand' ? 'En attendant' : 'Le plus simple'}>
        <p class="muted">Quand un paiement arrive, copiez le SMS et collez-le dans Salomé.</p>
        <button class="btn big" onClick={() => setPaste(true)}><Icon n="chat" size={18} /> Coller un SMS de paiement</button>
      </Section>
      {!isDemo() && a.kind === 'perso' && <Automatic a={a} link={sms} setLinks={setLinks} />}
      {a.kind === 'perso' && <p class="hint">Les opérateurs ne donnent pas accès aux comptes personnels. Salomé s'appuie donc sur les SMS : ils aident à vérifier, sans être une preuve.</p>}
      {err && <div class="banner bad">{err}</div>}
      {sure ? <button class="btn danger big" onClick={remove}>Oui, retirer ce compte</button> : <button class="link" onClick={() => setSure(true)}>Retirer ce compte</button>}
    </Sheet>
  );
}

/** Compte marchand : Wave ou Jèko préviennent Salomé à chaque paiement. */
function Merchant({ a, links, setLinks, onChange }: { a: MmAccount; links: MmLink[]; setLinks: (l: MmLink[]) => void; onChange: (p: Partial<MmAccount>) => void }) {
  const via = a.via ?? (a.method === 'wave' ? 'wave' : 'jeko');
  const l = links.find(x => x.provider === via);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (secret?: string) => {
    setBusy(true); setErr('');
    try { setLinks(await saveLink(via, via, a.method, secret)); if (secret) { setKey(''); toast('Clé enregistrée'); } } catch (e) { setErr(why(e)); }
    setBusy(false);
  };
  const site = via === 'wave' ? 'business.wave.com/dev-portal' : 'business.jeko.africa';
  return (
    <Section title="Liaison automatique">
      {a.method === 'wave' && <div class="seg">{(['wave', 'jeko'] as const).map(k => <button key={k} aria-pressed={via === k} onClick={() => onChange({ via: k })}>{k === 'wave' ? 'Wave Business' : 'Jèko'}</button>)}</div>}
      {via === 'jeko' && <p class="muted">Jèko réunit Wave, Orange, MTN et Moov dans un seul compte marchand. Une seule liaison suffit pour tous.</p>}
      {!l ? <button class="btn pri big" disabled={busy} onClick={() => save()}>{busy ? 'Un instant…' : 'Commencer la liaison'}</button> : (
        <ol class="todo">
          <li><b>Ouvrez votre espace {via === 'wave' ? 'Wave Business' : 'Jèko'}</b> sur <a class="link" href={'https://' + site} target="_blank" rel="noopener">{site}</a>, {via === 'wave' ? 'rubrique « Webhooks », puis « Add new webhook »' : 'puis Paramètres, « API & Webhooks »'}.</li>
          <li><b>Collez-y cette adresse.</b>{via === 'wave' && <> Choisissez « Signing secret » et l'événement « merchant.payment_received ».</>}<code class="addr">{linkUrl(l)}</code><Copy text={linkUrl(l)} label="Copier l'adresse" /></li>
          <li><b>Copiez la clé secrète</b> qui s'affiche une seule fois, et collez-la ici.
            <input class="inp" type="password" autocomplete="off" aria-label="Clé secrète" placeholder={l.hasSecret ? 'Clé déjà enregistrée' : 'Clé secrète'} value={key} onInput={e => setKey(e.currentTarget.value)} />
            <button class="btn pri big" disabled={busy || key.trim().length < 8} onClick={() => save(key.trim())}>{l.hasSecret ? 'Remplacer la clé' : 'Enregistrer la clé'}</button></li>
        </ol>
      )}
      {l?.hasSecret && !l.lastAt && <p class="hint">Tout est prêt. Le compte passera à « Relié » au premier paiement.</p>}
      {err && <div class="banner bad">{err}</div>}
    </Section>
  );
}

/** Compte personnel : le téléphone qui reçoit les SMS les transmet tout seul. */
function Automatic({ a, link, setLinks }: { a: MmAccount; link?: MmLink; setLinks: (l: MmLink[]) => void }) {
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const start = async () => {
    setErr('');
    try { if (!link) setLinks(await saveLink(a.id, 'sms', a.method)); setShow(true); } catch (e) { setErr(why(e)); }
  };
  return (
    <Section title="Automatique, sur iPhone">
      {!show ? <><p class="muted">L'iPhone qui reçoit les SMS peut les transmettre tout seul. À régler une seule fois, en 5 minutes.</p><button class="btn big" onClick={start}>Voir comment faire</button></> : link && (
        <ol class="todo">
          <li>Sur l'iPhone qui reçoit les SMS, <b>copiez cette adresse</b>. Gardez-la secrète.<code class="addr">{linkUrl(link)}</code><Copy text={linkUrl(link)} label="Copier l'adresse" /></li>
          <li>Ouvrez l'appli <b>Raccourcis</b>, onglet <b>Automatisation</b>, touchez <b>+</b>, puis <b>Message</b>.</li>
          <li>Dans « Le message contient », écrivez <b>reçu</b>. Choisissez <b>Exécuter immédiatement</b>, puis <b>Suivant</b>.</li>
          <li>Ajoutez l'action <b>Obtenir le contenu de l'URL</b> et collez l'adresse.</li>
          <li>Touchez la flèche : Méthode <b>POST</b>, Corps <b>JSON</b>. Ajoutez un champ Texte nommé <b>text</b>, avec pour valeur <b>Entrée du raccourci</b>.</li>
          <li>Touchez <b>OK</b>. Au prochain paiement, le compte passera à « Relié ».</li>
        </ol>
      )}
      {show && <p class="hint">Si vos SMS disent « recu » sans cédille, créez une deuxième automatisation avec ce mot.</p>}
      {err && <div class="banner bad">{err}</div>}
      <p class="hint">Sur Android : appuyez longtemps sur le SMS, puis « Partager » et « Salomé » (l'appli doit être installée sur l'écran d'accueil).</p>
    </Section>
  );
}
