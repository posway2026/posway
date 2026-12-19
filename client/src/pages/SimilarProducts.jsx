import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useXlHead } from '../lib/xlHead.js';

// ---------------------------------------------------------------------
// (2026-12-08) O'XSHASH MAHSULOTLAR
//
// Nomi bir-biriga o'xshash (so'zlar tartibi boshqa, bitta harf farqi,
// "h/x") yoki shtrix-kodi bir xil mahsulotlar juft-juft ko'rsatiladi.
// Har bir juftlik uchun:
//  - "Har xil mahsulot" — juftlik boshqa ko'rsatilmaydi;
//  - "Bittasiga qo'shish" — qaysi biri QOLISHINI tanlaysiz, oldin hisob
//    ko'rsatiladi (qoldiq joylar bo'yicha). Tannarx O'RTACHA OLINMAYDI:
//    bir xil bo'lsa o'zgarmaydi, har xil bo'lsa — qaysi tannarx qolishini
//    o'zingiz tanlaysiz (oldin/keyin kelgan yuk), ombor qiymati qanchaga
//    o'zgarishi ko'rsatiladi. Sotuv narxini ham o'zingiz tanlaysiz.
// ---------------------------------------------------------------------

function money(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ') + " so'm";
}

function qty(n) {
  return Math.round(Number(n || 0) * 1000) / 1000;
}

export default function SimilarProducts() {
  const xlHeadRef = useXlHead(); // (2026-12-18) Excel ko'rinishi: qotib turadigan tepa qism
  const { can } = useAuth();
  const canMerge = can('mahsulot_tahrir') && can('mahsulot_ochirish');
  const [pairs, setPairs] = useState(null);
  const [error, setError] = useState('');
  const [merge, setMerge] = useState(null); // { pair, keepId, salePriceFrom, costFrom, plan, busy }
  const [message, setMessage] = useState('');
  const showCost = can('hisobot');

  function load() {
    api.similarProducts().then(setPairs).catch((e) => setError(e.message));
  }
  useEffect(load, []);

  async function dismiss(pair) {
    if (!confirm("Bu ikkisi HAR XIL mahsulotmi? Bu juftlik boshqa ko'rsatilmaydi.")) return;
    try {
      await api.dismissSimilar(pair.products[0].id, pair.products[1].id);
      load();
    } catch (e) {
      alert(e.message);
    }
  }

  async function preview(pair, keepId, salePriceFrom, costFrom = null) {
    const other = pair.products.find((p) => p.id !== keepId);
    setMerge({ pair, keepId, salePriceFrom, costFrom, plan: null, busy: true });
    try {
      const plan = await api.mergePreview({ keep_id: keepId, merge_id: other.id, sale_price_from: salePriceFrom, cost_from: costFrom || undefined });
      setMerge({ pair, keepId, salePriceFrom, costFrom, plan, busy: false });
    } catch (e) {
      setMerge(null);
      alert(e.message);
    }
  }

  async function doMerge() {
    const other = merge.pair.products.find((p) => p.id !== merge.keepId);
    setMerge({ ...merge, busy: true });
    try {
      await api.mergeProducts({ keep_id: merge.keepId, merge_id: other.id, sale_price_from: merge.salePriceFrom, cost_from: merge.costFrom || undefined });
      setMessage(`✅ «${other.name}» → «${merge.plan.keep.name}» ga qo'shildi`);
      setMerge(null);
      load();
    } catch (e) {
      alert(e.message);
      setMerge({ ...merge, busy: false });
    }
  }

  return (
    <div className="xl-page">
      <div className="topbar xl-head" ref={xlHeadRef}>
        <h2 style={{ margin: 0 }}>🔍 O'xshash mahsulotlar</h2>
      </div>
      <div className="card" style={{ marginBottom: 16, fontSize: 16 }}>
        Bu yerda nomi bir-biriga o'xshash (masalan <b>"Damas korzinka"</b> va <b>"Korzinka damas"</b>) yoki shtrix-kodi bir xil mahsulotlar chiqadi.
        Adashib bitta tovar ikki marta kiritilgan bo'lsa — <b>"Bittasiga qo'shish"</b>: qoldiq, sotuv soni va eski shtrix-kod bittasiga o'tadi,
        pul hisobi (kassa, qarzlar, sotuvlar) o'zgarmaydi. Har xil tovar bo'lsa — <b>"Har xil mahsulot"</b>, boshqa ko'rsatilmaydi.
      </div>
      {message && <div className="card" style={{ marginBottom: 12, borderColor: 'var(--green)', fontWeight: 800 }}>{message}</div>}
      {error && <div className="card" style={{ color: 'var(--red)' }}>{error}</div>}
      {!pairs && !error && <div className="card">Yuklanmoqda...</div>}
      {pairs && pairs.length === 0 && <div className="card" style={{ fontSize: 18, fontWeight: 800, color: 'var(--green)' }}>✅ O'xshash mahsulot topilmadi</div>}

      {pairs && pairs.map((pair) => (
        <div key={pair.key} className="card similar-pair">
          <div className="similar-flags">
            {pair.same_cost && pair.same_price && <span className="badge red">Tannarxi va narxi bir xil — ehtimol bitta tovar</span>}
            {pair.same_cost && !pair.same_price && <span className="badge orange">Tannarxi bir xil</span>}
            {!pair.same_cost && pair.same_price && <span className="badge orange">Sotuv narxi bir xil</span>}
            {pair.same_brand && <span className="badge blue">Brendi bir xil</span>}
          </div>
          <div className="similar-grid">
            {pair.products.map((p) => (
              <div key={p.id} className="similar-item">
                <div className="similar-name">{p.name}</div>
                <div>Brend: <b>{p.brand || '—'}</b></div>
                <div>Qoldiq: <b>{qty(p.quantity)} {p.unit}</b> <span className="similar-dim">({p.stock.map((s) => `${s.name}: ${qty(s.qty)}`).join(', ')})</span></div>
                {showCost && <div>Tannarx: <b>{money(p.cost)}</b></div>}
                <div>Sotuv narxi: <b>{money(p.sale_price)}</b></div>
                <div>Sotilgan: <b>{qty(p.sold_count)}</b></div>
                <div className="similar-dim">Shtrix-kod: {p.barcode || '—'}</div>
                {canMerge && !pair.blocker && (
                  <button type="button" className="btn" style={{ marginTop: 10, width: '100%' }} onClick={() => preview(pair, p.id, 'keep')}>
                    🔗 Shu QOLSIN — ikkinchisini bunga qo'shish
                  </button>
                )}
              </div>
            ))}
          </div>
          {pair.blocker && <div style={{ color: '#b45309', fontWeight: 800, marginTop: 8 }}>⚠️ {pair.blocker}</div>}
          {canMerge && (
            <button type="button" className="btn secondary" style={{ marginTop: 10 }} onClick={() => dismiss(pair)}>
              Har xil mahsulot — boshqa ko'rsatma
            </button>
          )}
        </div>
      ))}

      {merge && (
        <div className="modal-overlay">
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>🔗 Bittasiga qo'shish</h3>
            {!merge.plan ? <div>Hisoblanmoqda...</div> : (
              <>
                <div style={{ marginBottom: 10 }}>
                  <b>«{merge.plan.other.name}»</b> → <b>«{merge.plan.keep.name}»</b> ga qo'shiladi. «{merge.plan.other.name}» o'chiriladi (tarixi saqlanadi).
                </div>
                <table className="xl-table xl-flat">
                  <thead><tr><th>Joy</th><th>Qolganida</th><th>Qo'shiladigani</th><th>Bo'ladi</th></tr></thead>
                  <tbody>
                    {merge.plan.by_location.map((l) => (
                      <tr key={l.id}><td>{l.name}</td><td>{qty(l.keep)}</td><td>+{qty(l.other)}</td><td><b>{qty(l.total)}</b></td></tr>
                    ))}
                    <tr><td><b>Jami</b></td><td>{qty(merge.plan.keep.quantity)}</td><td>+{qty(merge.plan.other.quantity)}</td><td><b>{qty(merge.plan.total_quantity)}</b></td></tr>
                  </tbody>
                </table>
                {merge.plan.same_cost ? (
                  showCost && <div style={{ margin: '10px 0', fontWeight: 800, color: 'var(--green)' }}>✅ Tannarxi bir xil ({money(merge.plan.keep.cost)}) — o'zgarmaydi, ombor qiymati ham o'zgarmaydi.</div>
                ) : (
                  <div className="form-row" style={{ marginTop: 10 }}>
                    <label>⚠️ Tannarxlar HAR XIL — qaysi biri qolsin? (o'rtacha olinmaydi)</label>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {[['keep', merge.plan.keep, merge.plan.keep_last_kirim_at], ['other', merge.plan.other, merge.plan.other_last_kirim_at]].map(([k, prod, at]) => {
                        const otherAt = k === 'keep' ? merge.plan.other_last_kirim_at : merge.plan.keep_last_kirim_at;
                        const when = at && otherAt ? (at > otherAt ? 'keyin kelgan yuk' : 'oldin kelgan yuk') : '';
                        return (
                          <button key={k} type="button" className={`btn ${merge.costFrom === k ? '' : 'secondary'}`} onClick={() => preview(merge.pair, merge.keepId, merge.salePriceFrom, k)}>
                            {showCost ? money(prod.cost) : '•••'} — «{prod.name}»{when ? ` (${when}${at ? `, ${new Date(at).toLocaleDateString('uz-UZ')}` : ''})` : ''}
                          </button>
                        );
                      })}
                    </div>
                    {merge.plan.stock_value_after != null && showCost && (
                      <div style={{ marginTop: 8, fontWeight: 800, color: merge.plan.stock_value_after === merge.plan.stock_value_before ? 'var(--green)' : '#b45309' }}>
                        Ombor qiymati (tannarxda): {money(merge.plan.stock_value_before)} → {money(merge.plan.stock_value_after)}
                        {merge.plan.stock_value_after !== merge.plan.stock_value_before && ` (${merge.plan.stock_value_after > merge.plan.stock_value_before ? '+' : ''}${money(merge.plan.stock_value_after - merge.plan.stock_value_before)})`}
                      </div>
                    )}
                    {!merge.costFrom && <div style={{ color: 'var(--red)', fontWeight: 800, marginTop: 6 }}>Tannarxni tanlang — tanlanmaguncha qo'shib bo'lmaydi.</div>}
                  </div>
                )}
                <div className="form-row" style={{ marginTop: 10 }}>
                  <label>Sotuv narxi qaysi bo'lsin?</label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className={`btn ${merge.salePriceFrom !== 'other' ? '' : 'secondary'}`} onClick={() => preview(merge.pair, merge.keepId, 'keep', merge.costFrom)}>
                      {money(merge.plan.keep.sale_price)} («{merge.plan.keep.name}»)
                    </button>
                    <button type="button" className={`btn ${merge.salePriceFrom === 'other' ? '' : 'secondary'}`} onClick={() => preview(merge.pair, merge.keepId, 'other', merge.costFrom)}>
                      {money(merge.plan.other.sale_price)} («{merge.plan.other.name}»)
                    </button>
                  </div>
                </div>
                <div style={{ fontSize: 15, color: 'var(--text-dim)', marginBottom: 12 }}>
                  Kassa, qarzlar, ta'minotchi hisobi va eski cheklar o'zgarmaydi. Eski chek qaytarilsa yoki eski kirim bekor qilinsa — qolgan mahsulot qoldig'iga ta'sir qiladi.
                  Eski etiketkadagi shtrix-kod skanerlansa ham «{merge.plan.keep.name}» topiladi.
                </div>
              </>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} disabled={merge.busy} onClick={() => setMerge(null)}>Bekor qilish</button>
              <button type="button" className="btn" style={{ flex: 2 }} disabled={merge.busy || !merge.plan || merge.plan.need_cost_choice} onClick={doMerge}>{merge.busy ? 'Bajarilmoqda...' : "Ha, bittasiga qo'shish"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
