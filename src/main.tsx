import { render } from 'preact';
import { useState } from 'preact/hooks';
// Polices libres (licence OFL / Apache) utilisées quand Arial, Corbel, Tokyo Matcha ou Anallop ne sont pas installées sur l'appareil
import '@fontsource/arimo/latin-400.css';
import '@fontsource/arimo/latin-700.css';
import '@fontsource/source-sans-3/latin-400.css';
import '@fontsource/source-sans-3/latin-700.css';
import '@fontsource/luckiest-guy/latin-400.css';
import '@fontsource/fredoka/latin-500.css';
import './styles.css';
import { init, useStore, login, getMode, leaveMode } from './store';
import { Welcome } from './Welcome';
import { startSync, signOutAll } from './sync';
import { OwnerApp } from './owner/OwnerApp';
import { ManagerApp } from './manager/ManagerApp';
import { Toaster, Icon, Deco } from './ui';
import { placeOf } from './format';
import type { Person } from './types';
import { PasteSms } from './PasteSms';

// SMS partagé depuis les messages du téléphone (Android, voir share_target dans le manifeste)
const shared = new URLSearchParams(location.search).get('sms') ?? '';
if (shared) history.replaceState(null, '', location.pathname);

function Login() {
  const s = useStore();
  const [who, setWho] = useState<Person | null>(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(false);
  const cloud = getMode() === 'cloud';
  const users = s.people.filter(p => (p.role === 'owner' || p.role === 'manager') && (!cloud || p.id === s.cloud?.userId));
  const press = (d: string) => {
    if (!who) return;
    const next = (pin + d).slice(0, 4);
    setPin(next); setErr(false);
    if (next.length === 4) {
      if (next === who.pin) login(who.id, who.role as 'owner' | 'manager');
      else { setErr(true); setTimeout(() => setPin(''), 400); }
    }
  };
  return (
    <div class="login">
      <Deco sm={!!who} />
      <div class="brand">Salomé</div>
      {!who && <h1>Qui utilise ce téléphone ?</h1>}
      <p class="lead">{[s.business.name, placeOf(s.business)].filter(Boolean).join(' · ')}</p>
      {!who ? (
        <div class="who">
          {users.map(u => (
            <button key={u.id} class="who-b" onClick={() => { if (u.role === 'owner' && cloud) login(u.id, 'owner'); else { setWho(u); setPin(''); } }}>
              <span class="av">{u.name[0]}</span>
              <span><b>{u.name}</b><small>{u.role === 'owner' ? 'Propriétaire · tableau de bord' : 'Gérant(e) sur place · caisse'}</small></span>
              <Icon n="right" />
            </button>
          ))}
          {!cloud && <p class="hint center">Démo : code propriétaire <b>1111</b>, code gérante <b>2222</b>.</p>}
          {cloud && !users.length && <p class="hint center">Chargement du commerce…</p>}
          <button class="link" onClick={async () => { if (cloud) await signOutAll(); leaveMode(); }}>{cloud ? 'Se déconnecter de ce téléphone' : 'Quitter la démo'}</button>
        </div>
      ) : (
        <div class="pinbox">
          <button class="link" onClick={() => setWho(null)}><Icon n="left" size={16} /> Changer de personne</button>
          <p>Bonjour <b>{who.name}</b>, entrez votre code.</p>
          <div class={'dots' + (err ? ' err' : '')} aria-live="polite">{[0, 1, 2, 3].map(i => <i key={i} class={pin.length > i ? 'on' : ''} />)}</div>
          {err && <p class="err-t">Code incorrect</p>}
          <div class="pinpad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(k => k === '' ? <span key="e" /> :
              <button key={k} onClick={() => k === '⌫' ? setPin(pin.slice(0, -1)) : press(k)} aria-label={k === '⌫' ? 'Effacer' : k}>{k}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}

function App() {
  const s = useStore();
  const [sms, setSms] = useState(shared);
  return (
    <>
      {!getMode() ? <Welcome /> : !s.session ? <Login /> : s.session.role === 'owner' ? <OwnerApp /> : <ManagerApp />}
      {sms && getMode() && s.session && <PasteSms text={sms} onClose={() => setSms('')} />}
      <Toaster />
    </>
  );
}

/** Retire l'écran de chargement. Au tout premier lancement, il reste au moins 1,8 s pour être lu. */
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  const first = document.documentElement.hasAttribute('data-first');
  try { localStorage.setItem('salome-premier-lancement', '1'); } catch { /* navigation privée */ }
  const wait = first ? Math.max(0, 1800 - performance.now()) : 0;
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, wait);
}

setTimeout(hideSplash, 8000); // filet de sécurité si le démarrage échoue
init().then(() => { render(<App />, document.getElementById('app')!); hideSplash(); if (getMode() === 'cloud') void startSync(); });

if (!__SINGLE__ && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').catch(() => { /* le site marche aussi sans */ });
}
