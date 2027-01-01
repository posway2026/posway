import { useEffect, useState } from 'react';
import { som } from '../lib/som.js';

// (2026-12-31) Foyda ustuni: har qatorni qo'lda qo'shib-ayirsa ham oxirgi son chiqadi
// (server/lib/profitSheet.js). O'ngda shu savdo qanday to'langani, jami bir xil.
const TOP = 5;

function Row({ label, sign = '', value, kind = '', hint, onClick }) {
  const body = <><span>{label}{hint && <small>{hint}</small>}</span><b>{sign && value !== 0 ? `${sign} ` : ''}{som(value)}</b></>;
  return onClick
    ? <button type="button" className={`ps-row ${kind}`} onClick={onClick}>{body}</button>
    : <div className={`ps-row ${kind}`}>{body}</div>;
}

export default function ProfitSheet({ data, pays, expenseCount, onExpenses }) {
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [data]);
  const tone = (v) => (v < 0 ? ' is-minus' : ' is-plus');
  const list = all ? data.products : data.products.slice(0, TOP);
  const sum = (k) => data.products.reduce((s, p) => s + p[k], 0);
  const rest = data.revenue - pays.reduce((s, p) => s + p.amount, 0);
  return (
    <>
      <div className="ps-cols">
        <section>
          <h3>Foyda</h3>
          <Row label="Savdo" value={data.revenue} />
          <Row label="Tan narx" sign="−" value={data.cost} />
          <Row label="Xarajat" sign="−" value={data.expenses} hint={expenseCount ? `${expenseCount} ta, ko'rish` : ''} onClick={expenseCount ? onExpenses : undefined} />
          <Row label="Foyda" value={data.profit} kind={`ps-sum${tone(data.profit)}`} />
          {data.waiting !== 0 && <Row label="Hali olinmagan foyda" hint="qarzda va yo'lda" sign="−" value={data.waiting} />}
          {data.earlier !== 0 && <Row label="Oldingi qarzlardan tushgan foyda" sign="+" value={data.earlier} />}
          <Row label="Qo'lga tekkan foyda" value={data.real} kind={`ps-real${tone(data.real)}`} />
          {data.loss?.rows.length > 0 && (
            <div className="ps-loss">
              <h3>Zarar</h3>
              <Row label="Foyda" value={data.profit} />
              {data.loss.rows.map((r) => <Row key={r.key} label={r.name} sign={r.amount > 0 ? '−' : '+'} value={Math.abs(r.amount)} />)}
              <Row label="Zarardan keyin qolgani" value={data.loss.left} kind={`ps-sum${tone(data.loss.left)}`} />
              <p>Faqat ma'lumot: zarar yuqoridagi foydadan ayrilmagan.</p>
            </div>
          )}
        </section>
        <section>
          <h3>Savdo qanday to'landi</h3>
          {pays.filter((p) => p.amount || p.always).map((p) => <Row key={p.name} label={p.name} value={p.amount} />)}
          {rest !== 0 && <Row label="To'lov kutilmoqda" value={rest} />}
          <Row label="Jami savdo" value={data.revenue} kind="ps-sum" />
        </section>
      </div>
      {data.products.length > 0 && (
        <>
          <h3>Qaysi mahsulot qancha foyda berdi</h3>
          <table className="xl-table xl-flat ps-prod">
            <thead><tr><th className="xl-grow">Mahsulot</th><th>Brend</th><th className="xl-r">Soni</th><th className="xl-r">Savdo</th><th className="xl-r">Tan narx</th><th className="xl-r">Foyda</th></tr></thead>
            <tbody>
              {list.map((p, i) => (
                <tr key={i}>
                  <td>{p.name}</td><td>{p.brand || '-'}</td><td className="xl-r">{p.qty ? `${p.qty} ${p.unit}` : '-'}</td><td className="xl-r">{som(p.revenue)}</td><td className="xl-r">{som(p.cost)}</td>
                  <td className="xl-r" style={{ fontWeight: 800, color: p.profit < 0 ? 'var(--red)' : 'var(--green)' }}>{som(p.profit)}</td>
                </tr>
              ))}
              {(all || data.products.length <= TOP) && (
                <tr className="ps-total"><td>Jami, xarajatsiz</td><td /><td /><td className="xl-r">{som(sum('revenue'))}</td><td className="xl-r">{som(sum('cost'))}</td><td className="xl-r">{som(sum('profit'))}</td></tr>
              )}
            </tbody>
          </table>
          {data.products.length > TOP && <button type="button" className="btn secondary" style={{ marginTop: 10 }} onClick={() => setAll(!all)}>{all ? "Kamroq ko'rsatish" : `Hammasini ko'rsatish (${data.products.length} ta)`}</button>}
        </>
      )}
    </>
  );
}
