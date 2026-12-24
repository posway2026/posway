// (2026-12-25) «Mahsulotlarim»: nimasi yetishmaydi, qaysi biri tayyor.
import { useEffect, useMemo, useState } from 'react';
import { call, photoUrl, som } from './shopApi.js';
import { Arrow } from './icons.jsx';
import { NO_PHOTO } from '../lib/brand.js';
import { searchList } from '../lib/searchText.js';

const STATES = [
  ['todo', "To'liq emas", (p) => p.missing.length > 0],
  ['nophoto', "Rasmi yo'q", (p) => p.missing.includes('rasm')],
  ['done', "To'liq", (p) => p.missing.length === 0],
  ['new', 'Tegilmagan', (p) => !p.edited],
  ['edited', 'Tahrirlangan', (p) => !!p.edited],
  ['all', 'Hammasi', () => true],
];
const PICKS = [['cat', 'Kategoriya', (p) => [p.cat]], ['type', 'Turi', (p) => [p.type]], ['brand', 'Brend', (p) => [p.brand]], ['car', 'Mashina', (p) => p.cars]];

export default function Manage({ go, back, home, tab }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [state, setState] = useState('todo');
  const [pick, setPick] = useState({});
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(40);
  const load = () => call('/edit/list').then((r) => setList(r.items)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const options = useMemo(() => PICKS.map(([k, t, of]) => {
    const m = new Map();
    for (const p of list || []) for (const x of of(p)) if (x) m.set(x, (m.get(x) || 0) + 1);
    return [k, t, [...m].sort((a, b) => b[1] - a[1])];
  }), [list]);
  const scope = useMemo(() => searchList((list || []).filter((p) => PICKS.every(([k, , of]) => !pick[k] || of(p).includes(pick[k]))), q, (p) => [p.name, p.brand, p.cars.join(' ')]), [list, pick, q]);
  const rows = scope.filter(STATES.find((s) => s[0] === state)[2]);
  const ready = scope.filter((p) => !p.missing.length).length;
  const todo = scope.filter((p) => p.missing.length).map((p) => p.id);
  const edit = (id, queue) => go({ name: 'edit', id, queue, onSaved: load });
  if (!home.me?.edit) return <main className="narrow"><p className="empty">Bu bo'lim faqat do'kon egasi uchun.</p></main>;
  return (
    <main className="narrow">
      <div className="bar"><button type="button" className="back" aria-label="Orqaga" onClick={() => (window.history.state?.n ? back() : tab('home'))}><Arrow /></button><h1>Mahsulotlarim</h1></div>
      {error && <p className="err">{error}</p>}
      {!list && !error && <p className="empty">Yuklanmoqda…</p>}
      {list && (
        <>
          <div className="ed-ready"><b>{ready}/{scope.length} tayyor</b><progress max={scope.length || 1} value={ready} /></div>
          {todo.length > 0 && <button type="button" className="b" onClick={() => edit(todo[0], todo)}>Ketma-ket to'ldirish ({todo.length} ta)</button>}
          <label className="lb"><input type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(40); }} placeholder="Mahsulot qidirish" aria-label="Mahsulot qidirish" /></label>
          <div className="ed-picks">{options.map(([k, t, xs]) => xs.length > 0 && <select key={k} aria-label={t} value={pick[k] || ''} className={pick[k] ? 'on' : ''} onChange={(e) => { setPick({ ...pick, [k]: e.target.value }); setLimit(40); }}><option value="">{t}</option>{xs.map(([x, n]) => <option key={x} value={x}>{x} ({n})</option>)}</select>)}</div>
          <div className="chips chips--wrap">{STATES.map(([k, t, ok]) => <button key={k} type="button" className={state === k ? 'on' : ''} onClick={() => { setState(k); setLimit(40); }}>{t} {scope.filter(ok).length}</button>)}</div>
          <div className="menu ed-list">
            {rows.length === 0 && <p>Bunday mahsulot yo'q.</p>}
            {rows.slice(0, limit).map((p) => (
              <button type="button" key={p.id} onClick={() => edit(p.id, null)}>
                <img src={p.photo ? photoUrl(p.photo, true) : NO_PHOTO} alt="" loading="lazy" />
                <span><b>{p.name}</b><small>{p.cat} · {som(p.price)}{p.price_shown ? '' : ' (yashirin)'}{p.visible ? '' : p.hidden ? ' · yashirilgan' : p.in_stock ? ' · narxi yo\'q' : ' · tugagan'}</small>{p.missing.length > 0 ? <small className="ed-miss">Yetishmaydi: {p.missing.join(', ')}</small> : <small className="have">To'liq</small>}</span>
                <Arrow />
              </button>
            ))}
          </div>
          {rows.length > limit && <button type="button" className="b b--plain more" onClick={() => setLimit(limit + 60)}>Yana ko'rsatish ({rows.length - limit})</button>}
        </>
      )}
    </main>
  );
}
