// Appli du propriétaire (à distance) : voir, vérifier, valider, agir.
import { useMemo, useState } from 'preact/hooks';
import { useStore, logout, expensesOf, revenue, okSales, salesOf, expectedCash, closeOf, avgRevenue, revenueUntilHour, decideExpense, checkSale, markSeen, person } from '../store';
import { mmStatus, MM_LABEL, operatorLinked, orphanPayments, paymentOf, accountsOf, type MmStatus } from '../mm';
import { PasteSms } from '../PasteSms';
import { AccountsPage } from './Accounts';
import { computeAlerts, trustScore } from '../alerts';
import { F, fmt, signedF, time, today, shiftDay, dayLabel, dateShort, METHODS, METHOD_KEYS, waLink, telLink, phonePretty, hourOf, ago, dayKey, itemLabel, lineTotal, isWeighed, fmtQty, placeOf } from '../format';
import type { Sale, Expense, Alert } from '../types';
import { Icon, Money, MethodBadge, Pill, Sheet, toast, NetChip, TopBar, BottomNav, Section, Empty, Bars, Split, Field, Tip, useHidden, mask, EyeButton } from '../ui';
import { ExportPanel } from '../ExportPanel';
import { Team, CashPage, StockPage, InvoicesPage, LogPage, SettingsPage } from './OwnerMore';

export type OTab = 'accueil' | 'ventes' | 'alertes' | 'equipe' | 'plus' | 'caisse' | 'stock' | 'factures' | 'journal' | 'reglages' | 'export' | 'comptes';
const PLUS: [OTab, string, string, string][] = [
  ['comptes', 'Mobile Money', 'wallet', 'Relier Wave, Orange, MTN et Moov'],
  ['caisse', 'Caisse et clôtures', 'lock', 'Comptages du soir et écarts'],
  ['stock', 'Stock et articles', 'box', 'Niveaux, inventaires, prix'],
  ['factures', 'Factures', 'doc', 'Clients et fournisseurs'],
  ['export', 'Export Excel', 'doc', 'Tous les mouvements, pour vos analyses'],
  ['journal', "Journal d'activité", 'list', 'Tout ce qui a été fait, par qui'],
  ['reglages', 'Réglages', 'gear', 'Commerce, seuils, équipe'],
];

export function OwnerApp() {
  const s = useStore();
  const [tab, setTab] = useState<OTab>('accueil');
  const [focus, setFocus] = useState<string | undefined>();
  const alerts = useMemo(() => computeAlerts(s), [s]);
  const unseen = alerts.filter(a => !s.seenAlerts.includes(a.id)).length + s.expenses.filter(e => e.status === 'pending').length;
  const go = (t: string, ref?: string) => { setTab(t as OTab); setFocus(ref); window.scrollTo(0, 0); };
  const plusPage = PLUS.find(p => p[0] === tab);
  const main: OTab = plusPage ? 'plus' : tab;
  const titles: Partial<Record<OTab, string>> = { accueil: s.business.name, ventes: 'Ventes', alertes: 'À traiter', equipe: 'Équipe', plus: 'Plus' };
  return (
    <div class="app">
      <TopBar title={plusPage ? plusPage[1] : titles[tab]!} sub={plusPage ? undefined : tab === 'accueil' ? [s.business.kind, placeOf(s.business)].filter(Boolean).join(' · ') : s.business.name}
        right={<>{plusPage && <button class="btn sm" onClick={() => go('plus')}><Icon n="left" size={14} /> Retour</button>}<NetChip /><button class="icon-btn" aria-label="Se déconnecter" onClick={logout}><Icon n="logout" /></button></>} />
      <main class="body">
        {tab === 'accueil' && <Home alerts={alerts} go={go} />}
        {tab === 'ventes' && <Sales focus={focus} />}
        {tab === 'alertes' && <Alerts alerts={alerts} go={go} />}
        {tab === 'equipe' && <Team />}
        {tab === 'plus' && (
          <div class="card list">
            {PLUS.map(([k, l, i, d]) => <button key={k} class="row btnrow" onClick={() => go(k)}><span class="mico soft"><Icon n={i} size={18} /></span><div class="main"><div class="ttl">{l}</div><div class="sub">{d}</div></div><Icon n="right" size={16} /></button>)}
          </div>
        )}
        {tab === 'comptes' && <AccountsPage />}
        {tab === 'caisse' && <CashPage focus={focus} />}
        {tab === 'stock' && <StockPage />}
        {tab === 'factures' && <InvoicesPage />}
        {tab === 'journal' && <LogPage />}
        {tab === 'reglages' && <SettingsPage />}
        {tab === 'export' && <ExportPanel />}
      </main>
      <BottomNav<OTab> cur={main} onTab={t => go(t)} tabs={[
        ['accueil', 'Accueil', 'home'],
        ['ventes', 'Ventes', 'trend'],
        ['alertes', 'À traiter', 'shield', unseen],
        ['equipe', 'Équipe', 'users'],
        ['plus', 'Plus', 'more'],
      ]} />
    </div>
  );
}

// ---------------- Accueil ----------------
// Au premier coup d'œil : l'argent du jour (où il se trouve), ce qui demande une action, les derniers mouvements.
// Le reste (graphique, caisse d'hier, équipe) vient en dessous.
type Mvt = { at: number; sale?: Sale; exp?: Expense };

function Home({ alerts, go }: { alerts: Alert[]; go: (t: string, ref?: string) => void }) {
  const s = useStore();
  const t = today();
  const rev = revenue(t);
  const sales = okSales(t);
  const last = sales[sales.length - 1];
  const h = hourOf(Date.now());
  let ref = 0, n = 0;
  for (let i = 1; i <= 4; i++) { const v = revenueUntilHour(shiftDay(t, -7 * i), h); if (v) { ref += v; n++; } }
  const avgSoFar = n ? ref / n : 0;
  const delta = avgSoFar ? (rev - avgSoFar) / avgSoFar : 0;
  // sans opérateur relié, on montre ce que la gérante a déclaré, sans dire « reçu »
  const mmSales = sales.filter(x => x.method !== 'cash');
  const linked = METHOD_KEYS.some(k => METHODS[k].mm && operatorLinked(k, s));
  const mmDirect = mmSales.filter(x => !linked || mmStatus(x, s) === 'recu').reduce((a, x) => a + x.total, 0);
  const mmTitle = linked ? 'Mobile Money reçu' : mmSales.some(x => mmStatus(x, s) !== 'inconnu') ? 'Mobile Money déclaré' : 'Mobile Money non vérifié';
  const cash = expectedCash(t);
  const score = trustScore(alerts);
  const pendingExp = s.expenses.filter(e => e.status === 'pending');
  const unseen = alerts.filter(a => !s.seenAlerts.includes(a.id));
  const high = unseen.filter(a => a.level === 'high');
  const todo = unseen.length + pendingExp.length;
  const first = high[0] ?? unseen[0];
  const mvts: Mvt[] = [
    ...s.sales.map(x => ({ at: x.at, sale: x })),
    ...s.expenses.map(e => ({ at: e.at, exp: e })),
  ].sort((a, b) => b.at - a.at).slice(0, 5);
  const days = Array.from({ length: 14 }, (_, i) => shiftDay(t, i - 13));
  const yClose = closeOf(shiftDay(t, -1));
  const team = s.people.filter(p => p.active && p.role !== 'owner');
  const present = s.attendance.filter(a => a.day === t).length;
  const avgDay = avgRevenue(t);
  const pct = Math.abs(Math.round(delta * 100));
  const [hide, toggleHide] = useHidden();
  const [detail, setDetail] = useState<'mm' | 'cash' | null>(null);
  const M = (v: string) => mask(hide, v);
  return (
    <>
      <div class="hero">
        <div class="hero-top"><span class="live">En direct</span><EyeButton hide={hide} onToggle={toggleHide} /></div>
        <div>
          <div class="lab">Recette d'aujourd'hui</div>
          <div class={'big num' + (hide ? '' : ' pos')}>{M(fmt(rev))} <small>F CFA</small></div>
        </div>
        <div class="hero-line">
          <span>{sales.length ? `${sales.length} vente${sales.length > 1 ? 's' : ''} · dernière ${ago(last.at)}` : 'Pas encore de vente'}</span>
          {avgSoFar > 0 && pct > 0 && <span class={'delta ' + (delta < -0.15 ? 'down' : 'up')}>{delta >= 0 ? '▲' : '▼'} {pct} % {delta >= 0 ? 'de plus' : 'de moins'} que d'habitude à {h} h</span>}
        </div>
        <div class="hero-kpis">
          <button class="kpi-b" onClick={() => setDetail('mm')}><span class="lab">{mmTitle}</span><b class={'num' + (linked && !hide && mmDirect > 0 ? ' pos' : '')}>{M(F(mmDirect))}</b><span class="kpi-more">Par compte <Icon n="right" size={12} /></span></button>
          <button class="kpi-b" onClick={() => setDetail('cash')}><span class="lab">Espèces en caisse</span><b class={'num' + (hide ? '' : cash < 0 ? ' neg' : cash > 0 ? ' pos' : '')}>{M(F(cash))}</b><span class="kpi-more">Le calcul <Icon n="right" size={12} /></span></button>
        </div>
      </div>

      <button class={'card check btnrow ' + (todo === 0 ? 'ok' : high.length ? 'bad' : 'warn')} onClick={() => go('alertes')}>
        <span class="check-n num" aria-hidden="true">{todo === 0 ? <Icon n="check" size={20} /> : todo}</span>
        <div class="main">
          <div class="ttl">{todo === 0 ? 'Tout va bien' : `${todo} point${todo > 1 ? 's' : ''} à vérifier`}</div>
          <div class="sub">{todo === 0 ? 'Aucune alerte, aucune dépense à valider.' : [first?.title, pendingExp.length ? `${pendingExp.length} dépense${pendingExp.length > 1 ? 's' : ''} à valider` : ''].filter(Boolean).join(' · ')}</div>
        </div>
        <span class="trust"><span>Confiance</span><b class="num">{score}<small>/100</small></b></span>
      </button>

      <Tip id="accueil-proprio" title="Touchez une ligne pour voir le détail" />

      <Section title="Derniers mouvements" aside={<button class="link" onClick={() => go('ventes')}>Toutes les ventes</button>}>
        <div class="card list">
          {mvts.length ? mvts.map(m => m.sale
            ? <SaleRow key={m.sale.id} x={m.sale} withDay hide={hide} onClick={() => go('ventes', m.sale!.id)} />
            : <ExpenseRow key={m.exp!.id} e={m.exp!} hide={hide} onClick={() => go(m.exp!.status === 'pending' ? 'alertes' : 'caisse')} />)
            : <Empty>Les ventes et les dépenses apparaîtront ici dès que l'équipe les enregistre.</Empty>}
        </div>
      </Section>

      <div class="grid2">
        <button class="card mini btnrow" onClick={() => go('caisse')}>
          <span class="lab">Caisse d'hier</span>
          {yClose ? <><b class={'num ' + (hide ? '' : yClose.gap < 0 ? 'neg' : yClose.gap > 0 ? 'pos' : '')}>{yClose.gap === 0 ? 'Juste' : M(signedF(yClose.gap))}</b><span class="sub">{M(F(yClose.counted))} comptés</span></> : <><b>Non clôturée</b><span class="sub">à demander</span></>}
        </button>
        <button class="card mini btnrow" onClick={() => go('equipe')}>
          <span class="lab">Équipe présente</span><b class="num">{present} / {team.length}</b><span class="sub">pointage avec photo</span>
        </button>
      </div>

      <Section title="14 derniers jours" aside={avgDay && !hide ? `moyenne du même jour : ${F(avgDay)}` : undefined}>
        <div class="card"><Bars highlight={13} data={days.map(d => ({ label: dayLabel(d), v: revenue(d), sub: d.slice(8) }))} /></div>
      </Section>
      {detail === 'mm' && <MobileMoneySheet hide={hide} onClose={() => setDetail(null)} go={go} />}
      {detail === 'cash' && <CashSheet hide={hide} onClose={() => setDetail(null)} go={go} />}
    </>
  );
}

/** Détail Mobile Money du jour : par opérateur, ce qui est déclaré et ce qui a été retrouvé. */
function MobileMoneySheet({ hide, onClose, go }: { hide: boolean; onClose: () => void; go: (t: string, ref?: string) => void }) {
  const s = useStore();
  const t = today();
  const M = (v: string) => mask(hide, v);
  const sales = okSales(t).filter(x => x.method !== 'cash');
  const accts = accountsOf(s);
  const words: Record<MmStatus, [string, string]> = { recu: ['reçu', 'reçus'], sms: ['vu par SMS', 'vus par SMS'], sms_gerante: ['SMS de la gérante', 'SMS de la gérante'], absent: ['non reçu', 'non reçus'], inconnu: ['non vérifié', 'non vérifiés'] };
  const sum = (l: Sale[]) => l.reduce((a, x) => a + x.total, 0);
  const got = sum(sales.filter(x => mmStatus(x, s) === 'recu'));
  const missing = sum(sales.filter(x => mmStatus(x, s) === 'absent'));
  const orphans = orphanPayments(s).filter(p => dayKey(p.at) === t);
  return (
    <Sheet title="Mobile Money aujourd'hui" onClose={onClose} foot={<button class="btn big" onClick={() => { onClose(); go('comptes'); }}><Icon n="wallet" size={18} /> {accts.length ? 'Gérer mes comptes' : 'Relier un compte'}</button>}>
      <div class="card list tight">
        {METHOD_KEYS.filter(k => METHODS[k].mm).map(k => {
          const list = sales.filter(x => x.method === k);
          const parts = (Object.keys(words) as MmStatus[]).map(st => { const n = list.filter(x => mmStatus(x, s) === st).length; return n ? `${n} ${words[st][n > 1 ? 1 : 0]}` : ''; }).filter(Boolean);
          return (
            <div class="row" key={k}>
              <MethodBadge m={k} />
              <div class="main"><div class="ttl">{METHODS[k].name}</div><div class="sub">{parts.join(' · ') || 'Aucun paiement'}</div></div>
              <span class="amt num">{M(F(sum(list)))}</span>
            </div>
          );
        })}
        <div class="kv tot"><span>Déclaré par la gérante</span><b class="num">{M(F(sum(sales)))}</b></div>
        <div class="kv"><span>Confirmé par l'opérateur</span><b class={'num' + (!hide && got > 0 ? ' pos' : '')}>{M(F(got))}</b></div>
      </div>
      {missing > 0 && <div class="banner bad">{M(F(missing))} déclarés payés n'ont pas été annoncés par l'opérateur. Regardez sur le compte concerné.</div>}
      {orphans.length > 0 && (
        <Section title="Argent arrivé sans vente enregistrée">
          <div class="card list tight">{orphans.map(p => <div class="row" key={p.id}><MethodBadge m={p.method} /><div class="main"><div class="ttl">{p.phone ? phonePretty(p.phone) : 'Numéro inconnu'}</div><div class="sub">{time(p.at)} · {p.source === 'operator' ? 'confirmé' : 'vu par SMS'}</div></div><span class="amt num">{M(F(p.amount))}</span></div>)}</div>
        </Section>
      )}
    </Sheet>
  );
}

/** Détail « Espèces en caisse » : d'où vient le montant attendu. */
function CashSheet({ hide, onClose, go }: { hide: boolean; onClose: () => void; go: (t: string, ref?: string) => void }) {
  const s = useStore();
  const t = today();
  const M = (v: string) => mask(hide, v);
  const cashIn = okSales(t).filter(x => x.method === 'cash').reduce((a, x) => a + x.total, 0);
  const out = expensesOf(t).reduce((a, x) => a + x.amount, 0);
  const total = expectedCash(t);
  return (
    <Sheet title="Espèces attendues en caisse" onClose={onClose} foot={<button class="btn big" onClick={() => { onClose(); go('caisse'); }}><Icon n="lock" size={18} /> Voir les clôtures de caisse</button>}>
      <div class="card list tight">
        <div class="kv"><span>Fond de caisse du matin</span><b class="num">{M(F(s.business.openingFloat))}</b></div>
        <div class="kv"><span>+ Ventes payées en espèces</span><b class="num">{M(F(cashIn))}</b></div>
        <div class="kv"><span>− Dépenses payées avec la caisse</span><b class="num">{M(F(out))}</b></div>
        <div class="kv tot"><span>Doit être dans le tiroir</span><b class={'num' + (hide ? '' : total < 0 ? ' neg' : total > 0 ? ' pos' : '')}>{M(F(total))}</b></div>
      </div>
      <p class="hint">Le soir, la gérante compte le tiroir sans voir ce montant. L'appli compare et vous prévient en cas d'écart.</p>
    </Sheet>
  );
}

function ExpenseRow({ e, onClick, hide }: { e: Expense; onClick?: () => void; hide?: boolean }) {
  const d = dayKey(e.at);
  return (
    <button class="row btnrow" onClick={onClick} disabled={!onClick}>
      <span class="mico out" aria-hidden="true"><Icon n="receipt" size={16} /></span>
      <div class="main"><div class="ttl">{e.label}</div>
        <div class="sub">Dépense · {d === today() ? '' : `${dayLabel(d)} `}{time(e.at)} · {person(e.byId)?.name} {e.status === 'pending' ? <Pill k="warn">À valider</Pill> : e.status === 'rejected' ? <Pill k="bad">Refusée</Pill> : null}</div></div>
      <span class="amt num out-amt">{hide ? '••••' : <>−{fmt(e.amount)}&nbsp;F</>}</span>
    </button>
  );
}

function SaleRow({ x, onClick, withDay, hide }: { x: Sale; onClick?: () => void; withDay?: boolean; hide?: boolean }) {
  const d = dayKey(x.at);
  const tags = [];
  if (x.status === 'cancelled') tags.push(<Pill k="bad">Annulée</Pill>);
  else if (x.method !== 'cash' && mmStatus(x) !== 'recu') { const l = MM_LABEL[mmStatus(x)]; tags.push(<Pill k={l.k}>{l.t}</Pill>); }
  if (x.check) tags.push(<Pill k={x.check.result === 'confirmed' ? 'ok' : 'bad'}>{x.check.result === 'confirmed' ? 'Vérifiée' : 'Contestée'}</Pill>);
  return (
    <button class="row btnrow" onClick={onClick} disabled={!onClick}>
      <MethodBadge m={x.method} />
      <div class="main"><div class="ttl">{x.items.map(itemLabel).join(', ')}</div>
        <div class="sub">{withDay && d !== today() ? `${dayLabel(d)} ` : ''}{time(x.at)} · {person(x.byId)?.name}{x.customerPhone ? ` · client ${phonePretty(x.customerPhone)}` : ''} {tags}</div></div>
      <span class="amt">{hide ? <span class="num">••••</span> : x.status === 'cancelled' ? <s><Money v={x.total} /></s> : <Money v={x.total} />}</span>
    </button>
  );
}

// ---------------- Ventes ----------------
function Sales({ focus }: { focus?: string }) {
  const s = useStore();
  const focused = focus ? s.sales.find(x => x.id === focus) : undefined;
  const [day, setDay] = useState(focused ? dayKey(focused.at) : today());
  const [f, setF] = useState<'all' | 'phone' | 'flag'>('all');
  const [sel, setSel] = useState<Sale | null>(focused ?? null);
  const all = salesOf(day);
  const ok = all.filter(x => x.status === 'ok');
  const total = ok.reduce((a, x) => a + x.total, 0);
  const list = all.filter(x => f === 'all' || (f === 'phone' ? !!x.customerPhone : x.status === 'cancelled' || (x.method !== 'cash' && mmStatus(x) === 'absent') || x.check?.result === 'disputed')).slice().reverse();
  const toCheck = ok.filter(x => x.customerPhone && !x.check);
  return (
    <>
      <div class="daynav">
        <button class="icon-btn" onClick={() => setDay(shiftDay(day, -1))} aria-label="Jour précédent"><Icon n="left" /></button>
        <b>{dayLabel(day)}</b>
        <button class="icon-btn" onClick={() => setDay(shiftDay(day, 1))} disabled={day >= today()} aria-label="Jour suivant"><Icon n="right" /></button>
      </div>
      <div class="kpis">
        <div><span>Recette</span><b class="num">{fmt(total)}</b></div>
        <div><span>Ventes</span><b class="num">{ok.length}</b></div>
        <div><span>Panier moyen</span><b class="num">{ok.length ? fmt(total / ok.length) : '—'}</b></div>
      </div>
      {total > 0 && (() => {
        const byM = METHOD_KEYS.map(k => ({ k, v: ok.filter(x => x.method === k).reduce((a, x) => a + x.total, 0) }));
        return <div class="card"><Split parts={byM.map(x => ({ v: x.v, color: METHODS[x.k].color }))} /><div class="legend dark">{byM.filter(x => x.v).map(x => <span key={x.k}><i style={{ background: METHODS[x.k].color }} />{METHODS[x.k].name} <b class="num">{fmt(x.v)}</b></span>)}</div></div>;
      })()}
      {toCheck.length > 0 && (
        <div class="banner">
          <b>Vérifiez au hasard.</b> {toCheck.length} client{toCheck.length > 1 ? 's ont' : ' a'} laissé un numéro. Appeler 2 ou 3 clients par semaine suffit à dissuader les fausses déclarations.
          <button class="btn sm" onClick={() => setSel(toCheck[Math.floor(Math.random() * toCheck.length)])}>Choisir un client au hasard</button>
        </div>
      )}
      <div class="chips">
        {([['all', 'Toutes'], ['phone', 'Avec numéro client'], ['flag', 'À surveiller']] as const).map(([k, l]) => <button key={k} class="chip" aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}
      </div>
      <div class="card list">{list.length ? list.map(x => <SaleRow key={x.id} x={x} onClick={() => setSel(x)} />) : <Empty>Aucune vente.</Empty>}</div>
      {sel && <SaleSheet x={s.sales.find(v => v.id === sel.id) ?? sel} onClose={() => setSel(null)} />}
    </>
  );
}

function SaleSheet({ x, onClose }: { x: Sale; onClose: () => void }) {
  const s = useStore();
  const [note, setNote] = useState('');
  const [paste, setPaste] = useState(false);
  const st = mmStatus(x, s);
  const ref = paymentOf(x, s)?.ref ?? (st === 'recu' ? x.mmRef : undefined);
  if (paste) return <PasteSms sale={x} onClose={() => setPaste(false)} />;
  const msg = `Bonjour, c'est ${person(s.session!.personId)?.name}, propriétaire de ${s.business.name}. Merci pour votre passage le ${dateShort(x.at)} à ${time(x.at)}. Pouvez-vous me confirmer le montant payé ? Nous avons enregistré ${F(x.total)}. Merci !`;
  return (
    <Sheet title={`Vente de ${F(x.total)}`} onClose={onClose}>
      <div class="card list tight">
        {x.items.map((i, k) => <div class="kv" key={k}><span>{isWeighed(i.unit) ? `${fmtQty(i.qty)} ${i.unit} × ${fmt(i.price)} F` : `${i.qty} ×`} {i.name}</span><Money v={lineTotal(i)} /></div>)}
        <div class="kv tot"><span>Total</span><Money v={x.total} /></div>
      </div>
      <div class="kv"><span>Heure</span><b>{dateShort(x.at)} à {time(x.at)}</b></div>
      <div class="kv"><span>Enregistrée par</span><b>{person(x.byId)?.name}</b></div>
      <div class="kv"><span>Paiement</span><b>{METHODS[x.method].name}</b></div>
      {x.method !== 'cash' && <div class="kv"><span>Vérification</span><Pill k={MM_LABEL[st].k}>{MM_LABEL[st].t}{ref ? ` · réf. ${ref}` : ''}</Pill></div>}
      {x.method !== 'cash' && x.status === 'ok' && st !== 'recu' && <p class="hint">{st === 'sms' ? 'Un SMS du même montant a été retrouvé. C\'est bon signe, mais ce n\'est pas une preuve de l\'opérateur.'
        : st === 'sms_gerante' ? 'La gérante a collé ce SMS. Un texte peut être modifié : regardez sur votre compte en cas de doute.'
        : `Pour être sûr, cherchez ce paiement de ${F(x.total)} vers ${time(x.at)} sur votre compte ${METHODS[x.method].name}.`}</p>}
      {x.method !== 'cash' && x.status === 'ok' && (st === 'inconnu' || st === 'absent') && <button class="btn big" onClick={() => setPaste(true)}><Icon n="chat" size={18} /> Coller le SMS du paiement</button>}
      {x.status === 'cancelled' && <div class="banner bad">Annulée {x.cancelledAt ? `à ${time(x.cancelledAt)}` : ''} · motif : « {x.cancelReason} »</div>}
      {x.customerPhone ? (
        <Section title="Vérifier auprès du client">
          <p class="muted">Client : <b class="num">{phonePretty(x.customerPhone)}</b></p>
          <div class="grid2">
            <a class="btn" href={telLink(x.customerPhone)}><Icon n="phone" size={16} /> Appeler</a>
            <a class="btn" href={waLink(x.customerPhone, msg)} target="_blank" rel="noopener"><Icon n="chat" size={16} /> WhatsApp</a>
          </div>
          {x.check ? <div class={'banner ' + (x.check.result === 'confirmed' ? 'ok' : 'bad')}>{x.check.result === 'confirmed' ? 'Le client a confirmé le montant.' : `Le client conteste : ${x.check.note ?? ''}`}</div> : (
            <>
              <Field label="Ce que dit le client (facultatif)"><input class="inp" value={note} onInput={e => setNote(e.currentTarget.value)} placeholder="ex. Il dit avoir payé 8 000 F" /></Field>
              <div class="grid2">
                <button class="btn pri" onClick={() => { checkSale(x.id, 'confirmed', note); toast('Vente vérifiée'); }}>Le client confirme</button>
                <button class="btn danger" onClick={() => { checkSale(x.id, 'disputed', note || 'Montant contesté'); toast('Contestation enregistrée'); }}>Le client conteste</button>
              </div>
            </>
          )}
        </Section>
      ) : <p class="muted">Pas de numéro client pour cette vente.</p>}
    </Sheet>
  );
}

// ---------------- À traiter ----------------
function Alerts({ alerts, go }: { alerts: Alert[]; go: (t: string, ref?: string) => void }) {
  const s = useStore();
  const pend = s.expenses.filter(e => e.status === 'pending').sort((a, b) => b.at - a.at);
  const [sel, setSel] = useState<Expense | null>(null);
  const unseen = alerts.filter(a => !s.seenAlerts.includes(a.id));
  const seen = alerts.filter(a => s.seenAlerts.includes(a.id));
  const lvl = { high: 'bad', med: '', low: 'ok' } as const;
  const A = (a: Alert, dim = false) => (
    <div key={a.id} class={`alert ${lvl[a.level]}${dim ? ' dim' : ''}`}>
      <div><b>{a.title}</b><span>{a.detail}</span>
        <div class="acts">
          {a.go && a.go.tab !== 'alertes' && <button class="btn sm" onClick={() => go(a.go!.tab, a.go!.ref)}>Voir</button>}
          {!dim && <button class="btn sm ghost" onClick={() => markSeen([a.id])}>Vu</button>}
        </div></div>
    </div>
  );
  return (
    <>
      <Section title="Dépenses à valider" aside={pend.length ? `${pend.length}` : undefined}>
        {pend.length ? <div class="card list">{pend.map(e => (
          <button class="row btnrow" key={e.id} onClick={() => setSel(e)}>
            {e.photo ? <img class="thumb" src={e.photo} alt="" /> : <span class="thumb none"><Icon n="receipt" size={16} /></span>}
            <div class="main"><div class="ttl">{e.label}</div><div class="sub">{dayLabel(dayKey(e.at))} à {time(e.at)} · {person(e.byId)?.name}{!e.photo ? ' · sans reçu' : ''}</div></div>
            <span class="amt"><Money v={e.amount} plain /></span>
          </button>))}</div> : <Empty>Aucune dépense en attente.</Empty>}
      </Section>
      <Section title="Alertes" aside={unseen.length ? <button class="link" onClick={() => markSeen(unseen.map(a => a.id))}>Tout marquer vu</button> : undefined}>
        {unseen.length ? <div class="stack">{unseen.map(a => A(a))}</div> : <Empty>Aucune nouvelle alerte. Tout va bien.</Empty>}
      </Section>
      {seen.length > 0 && <Section title="Déjà vues"><div class="stack">{seen.slice(0, 15).map(a => A(a, true))}</div></Section>}
      {sel && <ExpenseSheet e={sel} onClose={() => setSel(null)} />}
    </>
  );
}

function ExpenseSheet({ e, onClose }: { e: Expense; onClose: () => void }) {
  const [note, setNote] = useState('');
  return (
    <Sheet title={`Dépense de ${F(e.amount)}`} onClose={onClose} foot={
      <div class="grid2">
        <button class="btn danger big" onClick={() => { decideExpense(e.id, false, note || 'Refusée'); toast('Dépense refusée. La gérante est prévenue.'); onClose(); }}>Refuser</button>
        <button class="btn pri big" onClick={() => { decideExpense(e.id, true, note); toast('Dépense validée'); onClose(); }}>Valider</button>
      </div>}>
      {e.photo ? <img class="receipt-img" src={e.photo} alt="Photo du reçu" /> : <div class="banner warn">Aucune photo de reçu. Demandez-la avant de valider.</div>}
      <div class="kv"><span>Objet</span><b>{e.label}</b></div>
      <div class="kv"><span>Catégorie</span><b>{e.category}</b></div>
      <div class="kv"><span>Saisie</span><b>{dateShort(e.at)} à {time(e.at)} par {person(e.byId)?.name}</b></div>
      <div class="kv"><span>Position</span><b>{e.geo ? `au commerce (± ${e.geo.acc} m)` : 'inconnue'}</b></div>
      <Field label="Message pour la gérante (facultatif)"><input class="inp" value={note} onInput={ev => setNote(ev.currentTarget.value)} placeholder="ex. Envoie-moi le reçu du réparateur" /></Field>
    </Sheet>
  );
}
