import { useEffect, useState } from 'react';
import { api } from '../api.js';

// (2026-12-25) Onlayn magazin: mahsulot tavsifi va kategoriyasi.
export function WebInfo({ p, onClose, run }) {
  const [f, setF] = useState({ text: p.text, car_models: p.cars, category: p.category });
  const [cats, setCats] = useState([]);
  const [learn, setLearn] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.webCategories().then((r) => setCats(r.categories.map((c) => c.name))).catch(() => {}); }, []);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    let r = null;
    const ok = await run(api.saveWebInfo(p.id, f).then((x) => { r = x; return { products: x.products }; }));
    setBusy(false);
    if (ok) { if (r.learn?.length) setLearn(r.learn); else onClose(); }
  }
  if (learn) {
    return (
      <div className="modal-overlay">
        <div className="modal">
          <h3 style={{ marginTop: 0 }}>Boshqalari ham «{f.category}»ga o'tsinmi?</h3>
          <p>Nomida shu so'z bor mahsulotlar. Keyin keladigan yangilari ham o'zi shu yerga tushadi.</p>
          {learn.map((o) => <button key={o.word} type="button" className="btn secondary" style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 8 }} onClick={async () => { if (await run(api.learnCategory(o.word, f.category))) onClose(); }}><b>«{o.word}»: yana {o.n} ta</b><br />{o.names.join(', ')}</button>)}
          <button type="button" className="btn" style={{ width: '100%' }} onClick={onClose}>Yo'q, faqat shu mahsulot</button>
        </div>
      </div>
    );
  }
  return (
    <div className="modal-overlay">
      <form className="modal" onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>✏️ {p.name}</h3>
        <div className="form-row"><label>Mahsulot haqida</label><textarea rows={6} maxLength={2000} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="Holati, o'lchami, nima uchun kerakligi" /></div>
        <div className="form-row"><label>Qaysi mashinalarga mos (vergul bilan)</label><input value={f.car_models} onChange={(e) => setF({ ...f, car_models: e.target.value })} placeholder="Nexia, Matiz" /></div>
        <div className="form-row"><label>Kategoriya</label><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">O'zi aniqlasin{p.category ? '' : ` (${p.cat})`}</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
        <div className="modal-actions" style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={onClose}>Yopish</button>
          <button className="btn" style={{ flex: 1 }} disabled={busy}>Saqlash</button>
        </div>
      </form>
    </div>
  );
}

export function Categories({ products, run }) {
  const [list, setList] = useState(null);
  const [saved, setSaved] = useState(false);
  const load = (r) => setList(r.categories.map((c) => ({ old: c.name, name: c.name, words: c.words.join(', ') })));
  useEffect(() => { api.webCategories().then(load).catch(() => setList([])); }, []);
  if (!list) return <p>Yuklanmoqda...</p>;
  const set = (i, patch) => { setSaved(false); setList(list.map((x, n) => (n === i ? { ...x, ...patch } : x))); };
  async function save() {
    const ok = await run(api.saveWebCategories(list).then((r) => { load(r); return { products: r.products }; }));
    setSaved(ok);
  }
  return (
    <div className="card">
      <p style={{ marginTop: 0 }}>Kategoriya mahsulot nomidan o'zi aniqlanadi. Masalan nomida «oyna» bo'lsa, «Oynalar»ga tushadi. So'zlarni vergul bilan qo'shing.</p>
      {list.map((c, i) => (
        <div className="ws-cat" key={c.old || `yangi${i}`}>
          <input aria-label="Kategoriya nomi" value={c.name} readOnly={c.old === 'Boshqa'} onChange={(e) => set(i, { name: e.target.value })} placeholder="Nomi" />
          <span>{products.filter((p) => p.cat === c.old).length} ta</span>
          {c.old === 'Boshqa' ? <em>Topilmaganlari shu yerga tushadi</em> : <textarea rows={3} aria-label={`${c.name}: so'zlari`} value={c.words} onChange={(e) => set(i, { words: e.target.value })} placeholder="oyna, stekla" />}
          {c.old !== 'Boshqa' && <button type="button" className="btn danger" onClick={() => { if (!c.old || confirm(`«${c.name}» o'chirilsinmi? Mahsulotlari qoladi, faqat kategoriyasi o'zgaradi.`)) { setSaved(false); setList(list.filter((_, n) => n !== i)); } }}>O'chirish</button>}
        </div>
      ))}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn secondary" onClick={() => { setSaved(false); setList([...list, { old: '', name: '', words: '' }]); }}>+ Kategoriya</button>
        <button type="button" className="btn" onClick={save}>Saqlash</button>
        {saved && <b style={{ alignSelf: 'center' }}>✅ Saqlandi</b>}
      </div>
    </div>
  );
}
