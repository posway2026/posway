// ---------------------------------------------------------------------
// (2026-12-18) Mahsulotlar tarixidagi har bir qator QAYSI chek yoki kirim
// hujjatidan ekani — ekranda bosib ochish uchun.
//
//   doc: { kind: 'chek' | 'kirim', id, exists }
//
// Yozuvning o'zi o'zgarmaydi: bog'lanish har safar o'qilganda topiladi,
// shuning uchun eski yozuvlarda ham ishlaydi.
// ---------------------------------------------------------------------

export function attachMovementDocs(data, rows) {
  const sales = new Set((data.sales || []).map((s) => String(s.id)));
  const debts = new Map((data.supplier_debts || []).map((d) => [String(d.id), d]));
  const docs = new Set((data.kirim_documents || []).map((d) => String(d.id)));
  const writeoffs = new Map((data.stock_writeoffs || []).map((w) => [String(w.id), w]));

  const chek = (id) => (id == null ? null : { kind: 'chek', id, exists: sales.has(String(id)) });

  const opens = new Set((data.opening_docs || []).map((d) => String(d.id)));

  function docOf(m) {
    // Oldindan bor (to'lovsiz) kirim: o'z ro'yxati, eskilari — shu qatorning o'zidan.
    if (m.type === 'kirim' && m.payment_type === 'boshlangich') {
      const own = m.source_type === 'opening_stock' && m.source_id != null && opens.has(String(m.source_id));
      return { kind: 'opening', id: own ? m.source_id : `t${m.id}`, exists: true };
    }
    if (m.source_id == null) return null;
    const key = String(m.source_id);
    if (m.source_type === 'sale') return chek(m.source_id);
    if (m.source_type === 'stock_writeoff') return chek(writeoffs.get(key)?.sale_id);
    if (m.source_type === 'kirim_document') return { kind: 'kirim', id: m.source_id, exists: docs.has(key) };
    if (m.source_type === 'supplier_debt') {
      const d = debts.get(key);
      if (!d) return { kind: 'kirim', id: null, exists: false };
      if (!d.kirim_document_id) return { kind: 'kirim', id: `legacy-${d.id}`, exists: true };
      return { kind: 'kirim', id: d.kirim_document_id, exists: docs.has(String(d.kirim_document_id)) };
    }
    return null;
  }

  return rows.map((m) => {
    const doc = docOf(m);
    // "Kirim bekor qilindi" qatorining o'zi hujjat o'chirilganini aytib turibdi.
    return { ...m, doc: m.type === 'kirim_bekor' && doc && !doc.exists ? null : doc };
  });
}
