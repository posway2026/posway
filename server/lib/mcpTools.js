// ---------------------------------------------------------------------
// (2026-12-12) CLAUDE / CHATGPT UCHUN BUYRUQLAR (MCP "tools").
//
// HAMMASI FAQAT O'QIYDI — hech narsani o'zgartirmaydi, o'chirmaydi,
// sotmaydi. (2026-12-30) «eslatma_yozish» va «eslatma_bajarildi» faqat eslatma
// ro'yxatiga yozadi. (2026-12-14) Yana bir istisno — «kirim_yuborish»: u ham
// kirim QILMAYDI, faqat «kutilayotgan kirim» qoldiradi; haqiqiy kirim
// Posway'da odam tekshirib «Saqlash» bosgandagina bo'ladi. Raqamlar ilovadagi bilan bir xil funksiyalardan olinadi
// (Bosh sahifa, Hisobotlar, Mijozlar foydasi, bot).
// ---------------------------------------------------------------------
import { cardParts, partText } from './wallets.js';
import { saleSplit } from './returns.js';
import { computeShopSnapshot, TASHKENT_OFFSET_MS } from './snapshot.js';
import { computeProfit } from './profit.js';
import { currentView, workStart } from './workStart.js';
import { movementText } from './cashbook.js';
import { debtorRows, buildDebtorDetail } from './ownerBot.js';
import { buildLowListText } from './lowStock.js';
import { searchList } from './searchText.js';
import { buildSearchText } from './productSearch.js';
import { money, fmtDateTime } from './customerBot.js';
import { customerProfitList } from '../routes/customerProfit.js';
import { summarize as summarizeSuppliers } from '../routes/supplierDebts.js';
import { buildKirimDraft, draftShortText, createPendingKirim, pendingList, money as kMoney, MAX_KIRIM_ITEMS } from './pendingKirim.js';
import { notifyNewPendingKirim } from './pendingKirimNotify.js';
import { addEslatma, dueText, finishEslatma, openEslatma, tellNew } from './eslatma.js';

const num = (v) => Number(v || 0) || 0;
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function tashkentDay(iso) {
  const t = Date.parse(iso || 0);
  if (!Number.isFinite(t)) return '';
  return new Date(t + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}
function todayTashkent() {
  return new Date(Date.now() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}
function dayRange(from, to) {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return {
    a,
    b,
    start: new Date(new Date(`${a}T00:00:00.000Z`).getTime() - TASHKENT_OFFSET_MS),
    end: new Date(new Date(`${b}T23:59:59.999Z`).getTime() - TASHKENT_OFFSET_MS),
  };
}
function findCustomers(data, query) {
  if (!String(query || '').trim()) return [];
  const digits = /[a-zа-я]/i.test(query) ? '' : String(query).replace(/\D/g, '');
  if (digits.length >= 4) return (data.customers || []).filter((c) => String(c.phone || '').replace(/\D/g, '').includes(digits));
  return searchList(data.customers || [], query, (c) => [c.full_name]);
}

const DATE_PROPS = {
  from: { type: 'string', description: "Boshlanish kuni, YYYY-MM-DD (Toshkent vaqti). Berilmasa — bugun." },
  to: { type: 'string', description: "Tugash kuni, YYYY-MM-DD. Berilmasa — 'from' bilan bir xil." },
};

export const TOOLS = [
  {
    name: 'dokon_holati',
    title: "Do'konning hozirgi holati",
    description: "Bugungi va shu oydagi savdo, kassadagi naqd va karta pul, mijozlarning jami qarzi, ombordagi mahsulotlar soni, kam qolganlar soni. Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run(data) {
      const s = computeShopSnapshot(data);
      return [
        `Do'kon holati (${fmtDateTime(new Date().toISOString())}, Toshkent vaqti)`,
        `Bugun: ${s.todaySales.count} ta sotuv, jami ${money(s.todaySales.total)} (naqd ${money(s.todayBreakdown.naqd)}, karta ${money(s.todayBreakdown.karta)}${s.todayBreakdown.qr.filter((w) => w.amount).map((w) => `, ${w.name} ${money(w.amount)}`).join('')}, qarzga ${money(s.todayBreakdown.qarz)})`,
        `Shu oy: ${s.monthSales.count} ta sotuv, jami ${money(s.monthSales.total)}`,
        `Kassada hozir: naqd ${money(s.cashOnHand)}, karta ${money(s.cardOnHand)}${s.wallets.map((w) => `, ${w.name} ${money(w.amount)}`).join('')}`,
        `Mijozlarning jami qarzi: ${money(s.totalDebt)}`,
        `Ombor: ${s.productTypeCount} xil mahsulot, jami ${s.productUnitCount} birlik; qoldig'i kam: ${s.lowStockCount} ta`,
      ].join('\n');
    },
  },
  {
    name: 'savdo_va_foyda',
    title: 'Savdo va foyda (davr bo\'yicha)',
    description: "Tanlangan kunlar oralig'idagi savdo: cheklar soni, jami savdo, tannarx, cheklar foydasi (marja), shu davrda haqiqatda tushgan pulning foydasi (real foyda), xarajatlar, kassa foydasi va kutilayotgan (qarz/dastavkadagi) foyda. Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: DATE_PROPS, additionalProperties: false },
    run(data, args) {
      const from = isDay(args.from) ? args.from : todayTashkent();
      const to = isDay(args.to) ? args.to : from;
      const { a, b, start, end } = dayRange(from, to);
      const begun = workStart(data);
      data = currentView(data);
      const sales = (data.sales || []).filter((s) => {
        const d = new Date(s.created_at);
        return d >= start && d <= end && !s.is_manual_debt;
      });
      const live = sales.filter((s) => !s.fully_returned);
      const revenue = live.reduce((x, s) => x + num(s.total_amount), 0);
      const cost = live.reduce((x, s) => x + num(s.cost_amount), 0);
      const margin = live.reduce((x, s) => x + num(s.margin), 0);
      const naqd = live.reduce((x, s) => x + saleSplit(s).naqd, 0);
      const ways = {};
      for (const s of live) for (const p of cardParts(data, s, saleSplit(s).karta)) ways[partText(p)] = (ways[partText(p)] || 0) + p.amount;
      const waysText = Object.entries({ karta: 0, ...ways }).map(([k, v]) => `${k} ${money(v)}`).join(', ');
      const expenses = (data.cash_movements || []).filter((m) => {
        const d = new Date(m.date_time || m.created_at || 0);
        return d >= start && d <= end && !m.is_inventory;
      });
      const exp = expenses.reduce((x, m) => x + num(m.amount), 0);
      const p = computeProfit(data, start, end);
      const lines = [
        `Davr: ${a}${a !== b ? ` — ${b}` : ''}`,
        ...(begun ? [`Hisob ish boshlangan paytdan: ${fmtDateTime(begun.at)} (oldingisi arxivda)`] : []),
        `Cheklar: ${live.length} ta; jami savdo ${money(revenue)} (sotuv paytida naqd ${money(naqd)}, ${waysText})`,
        `Tannarx: ${money(cost)}; cheklar foydasi (marja): ${money(margin)}${revenue > 0 ? ` (${Math.round((margin / revenue) * 1000) / 10}%)` : ''}`,
        `Shu davrda tushgan pulning foydasi (real foyda): ${money(p.realizedMargin)}`,
        `Xarajatlar: ${money(exp)}${expenses.length ? ` (${expenses.length} ta yozuv)` : ''}; kassa foydasi (real foyda − xarajat): ${money(p.realizedMargin - exp)}`,
        `To'langan eski qarzlar (foydasiz): ${money(p.manualCollected)}`,
        `Hozirgi kutilayotgan foyda (qarz va dastavkada, davrga bog'liq emas): ${money(p.kutilayotganFoyda)}`,
      ];
      if (expenses.length) {
        lines.push('', 'Xarajatlar:');
        for (const m of expenses.slice(0, 30)) lines.push(`- ${fmtDateTime(m.date_time || m.created_at)}: ${m.category || ''} ${movementText(m) ? `(${movementText(m)})` : ''} — ${money(m.amount)}`);
      }
      return lines.join('\n');
    },
  },
  {
    name: 'cheklar_royxati',
    title: 'Cheklar ro\'yxati',
    description: "Tanlangan kunlardagi cheklar: vaqti, mijozi, sotuvchisi, mahsulotlari (soni, narxi), jami, to'lov turi va foydasi. Eng ko'pi 100 ta chek. Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: DATE_PROPS, additionalProperties: false },
    run(data, args) {
      const from = isDay(args.from) ? args.from : todayTashkent();
      const to = isDay(args.to) ? args.to : from;
      const { a, b, start, end } = dayRange(from, to);
      const sales = (data.sales || [])
        .filter((s) => { const d = new Date(s.created_at); return d >= start && d <= end && !s.is_manual_debt; })
        .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
      if (sales.length === 0) return `${a}${a !== b ? ` — ${b}` : ''}: chek yo'q.`;
      const items = new Map();
      for (const it of data.sale_items || []) {
        if (!items.has(String(it.sale_id))) items.set(String(it.sale_id), []);
        items.get(String(it.sale_id)).push(it);
      }
      const custName = (id) => (data.customers || []).find((c) => c.id == id)?.full_name || '';
      const userName = (id) => (data.users || []).find((u) => u.id == id)?.full_name || '';
      const lines = [`${a}${a !== b ? ` — ${b}` : ''}: ${sales.length} ta chek${sales.length > 100 ? ' (oxirgi 100 tasi)' : ''}`];
      for (const s of sales.slice(0, 100)) {
        const its = (items.get(String(s.id)) || []).map((i) => `${i.product_name} ×${i.display_quantity ?? i.quantity} ${i.display_unit || i.unit || 'dona'} = ${money(i.total_price)}`);
        const pay = [num(s.paid_naqd) ? `naqd ${money(s.paid_naqd)}` : '', ...cardParts(data, s).map((p) => `${partText(p)} ${money(p.amount)}`), num(s.debt_remaining ?? s.debt_amount) ? `qarz qoldig'i ${money(s.debt_remaining ?? s.debt_amount)}` : '', num(s.pending_amount) ? `dastavkada kutilmoqda ${money(s.pending_amount)}` : ''].filter(Boolean).join(', ');
        lines.push(`#${s.id} ${fmtDateTime(s.created_at)}${s.customer_id ? ` — ${custName(s.customer_id)}` : ''}${s.user_id ? ` (sotuvchi: ${userName(s.user_id)})` : ''}${s.fully_returned ? ' [TO\'LIQ QAYTARILGAN]' : ''}`);
        lines.push(`   ${its.join('; ') || '—'}`);
        lines.push(`   Jami ${money(s.total_amount)}${num(s.discount_amount) ? ` (chegirma ${money(s.discount_amount)})` : ''}; ${pay || "to'lov —"}; foyda ${money(s.margin)}`);
      }
      return lines.join('\n');
    },
  },
  {
    name: 'qarzdorlar',
    title: 'Qarzdorlar',
    description: "Qarzi bor mijozlar: kimda qancha qarz, muddati o'tgani, eng yaqin muddat. 'mijoz' berilsa — o'sha mijoz qarzining batafsili (har bir chek va to'lovlar). Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: { mijoz: { type: 'string', description: "Ixtiyoriy: mijoz ismi yoki telefon raqami (batafsil ko'rish uchun)" } }, additionalProperties: false },
    run(data, args) {
      if (args.mijoz) {
        const found = findCustomers(data, args.mijoz);
        if (found.length === 0) return `"${args.mijoz}" — mijoz topilmadi.`;
        if (found.length > 1) return `Bir nechta mijoz topildi, aniqroq yozing:\n${found.slice(0, 15).map((c) => `- ${c.full_name} ${c.phone || ''}`).join('\n')}`;
        return buildDebtorDetail(data, found[0].id);
      }
      const rows = debtorRows(data);
      if (rows.length === 0) return "Hozir qarzdor mijoz yo'q.";
      const total = rows.reduce((x, r) => x + r.total, 0);
      return [`Qarzdorlar: ${rows.length} ta, jami ${money(total)}`, ...rows.map((r, i) => `${i + 1}. ${r.customer.full_name}${r.customer.phone ? ` (${r.customer.phone})` : ''} — ${money(r.total)}, ${r.count} ta chek${r.overdue > 0 ? `; muddati o'tgan: ${money(r.overdue)}` : ''}${r.nearestDue ? `; eng yaqin muddat ${r.nearestDue}` : ''}`)].join('\n');
    },
  },
  {
    name: 'mahsulot_qidirish',
    title: 'Mahsulot qidirish',
    description: "Mahsulotni nomi bo'yicha qidiradi (xato yozilsa ham yaqinlarini topadi): qoldig'i (do'kon/ombor), sotish narxi, tannarxi, oxirgi kirimlari, shtrix-kodi. Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: { nomi: { type: 'string', description: 'Mahsulot nomi, masalan: balon, fara nexia' } }, required: ['nomi'], additionalProperties: false },
    run(data, args) {
      return buildSearchText(data, String(args.nomi || ''));
    },
  },
  {
    name: 'kam_qolganlar',
    title: 'Kam qolgan mahsulotlar',
    description: "Qoldig'i belgilangan chegaradan kam yoki tugagan mahsulotlar ro'yxati. Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run(data) {
      return buildLowListText(data);
    },
  },
  {
    name: 'mijozlar_foydasi',
    title: 'Mijozlar foydasi',
    description: "Har bir mijozdan qancha xarid va foyda bo'lgani (qaytarilganlar ayirilgan), butun davr yoki tanlangan yil. 'mijoz' berilsa — faqat o'sha mijoz. Eng ko'p foyda keltirganlar avval. Faqat o'qiydi.",
    inputSchema: {
      type: 'object',
      properties: {
        yil: { type: 'string', description: 'Ixtiyoriy: yil, masalan 2026. Berilmasa — butun davr.' },
        mijoz: { type: 'string', description: 'Ixtiyoriy: mijoz ismi yoki telefon raqami' },
      },
      additionalProperties: false,
    },
    run(data, args) {
      const r = customerProfitList(data, args.yil);
      let list = [...r.customers].sort((x, y) => y.profit - x.profit);
      if (args.mijoz) {
        const ids = new Set(findCustomers(data, args.mijoz).map((c) => String(c.id)));
        list = list.filter((c) => ids.has(String(c.id)));
        if (list.length === 0) return `"${args.mijoz}" bo'yicha xaridi bor mijoz topilmadi.`;
      }
      const head = `Mijozlar foydasi — ${r.year || 'butun davr'}: jami ${r.total.cheks} chek, xarid ${money(r.total.revenue)}, tannarx ${money(r.total.cost)}, foyda ${money(r.total.profit)} (${r.total.percent}%). Mijoz ko'rsatilmagan cheklar: ${r.no_customer.cheks} ta, foyda ${money(r.no_customer.profit)}.`;
      return [head, ...list.slice(0, 50).map((c, i) => `${i + 1}. ${c.name}${c.phone ? ` (${c.phone})` : ''}: ${c.cheks} chek, xarid ${money(c.revenue)}, foyda ${money(c.profit)} (${c.percent}%)${c.last_purchase ? `, oxirgi xarid ${tashkentDay(c.last_purchase)}` : ''}${c.old_debt_total ? `; eski qarz ${money(c.old_debt_total)} (foydasiz)` : ''}`)].join('\n');
    },
  },
  {
    name: 'mijoz_malumoti',
    title: "Mijoz ma'lumoti",
    description: "Bitta mijoz: telefoni, hozirgi qarzi, botga ulanganmi, oxirgi 20 ta xaridi (mahsulotlari bilan). Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: { mijoz: { type: 'string', description: 'Mijoz ismi yoki telefon raqami' } }, required: ['mijoz'], additionalProperties: false },
    run(data, args) {
      const found = findCustomers(data, args.mijoz);
      if (found.length === 0) return `"${args.mijoz}" — mijoz topilmadi.`;
      if (found.length > 1) return `Bir nechta mijoz topildi, aniqroq yozing:\n${found.slice(0, 15).map((c) => `- ${c.full_name} ${c.phone || ''}`).join('\n')}`;
      const c = found[0];
      const sales = (data.sales || []).filter((s) => String(s.customer_id) === String(c.id)).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
      const debt = sales.reduce((x, s) => x + Math.max(0, num(s.debt_remaining ?? s.debt_amount)), 0);
      const items = new Map();
      for (const it of data.sale_items || []) {
        if (!items.has(String(it.sale_id))) items.set(String(it.sale_id), []);
        items.get(String(it.sale_id)).push(it);
      }
      const lines = [
        `${c.full_name}${c.phone ? `, tel: ${c.phone}` : ''}${c.is_deleted ? " (o'chirilgan)" : ''}`,
        `Hozirgi qarzi: ${money(debt)}; Telegram botga ulangan: ${c.telegram_chat_id || c.telegram_id ? 'ha' : "yo'q"}`,
        `Jami cheklar: ${sales.length} ta`,
        '',
        'Oxirgi xaridlar:',
      ];
      for (const s of sales.slice(0, 20)) {
        const its = (items.get(String(s.id)) || []).map((i) => `${i.product_name} ×${i.display_quantity ?? i.quantity}`).join(', ');
        lines.push(`- #${s.id} ${fmtDateTime(s.created_at)}: ${s.is_manual_debt ? 'eski qarz' : its || '—'} — ${money(s.total_amount)}${num(s.debt_remaining ?? s.debt_amount) ? `, qarz qoldig'i ${money(s.debt_remaining ?? s.debt_amount)}` : ''}${s.fully_returned ? ' [qaytarilgan]' : ''}`);
      }
      return lines.join('\n');
    },
  },
  {
    name: 'taminotchilar',
    title: "Ta'minotchilar va kirimlar",
    description: "Ta'minotchilar: kimga qancha qarzimiz bor va tanlangan davrdagi kirimlar (qaysi ta'minotchidan, nima, nechta, necha puldan). Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: DATE_PROPS, additionalProperties: false },
    run(data, args) {
      const lines = [];
      const sup = summarizeSuppliers(data).filter((x) => Math.abs(x.balance) > 0.5).sort((x, y) => y.balance - x.balance);
      lines.push(sup.length ? "Ta'minotchilarga qarzimiz:" : "Ta'minotchilarga qarz yo'q.");
      for (const x of sup) lines.push(`- ${x.supplier_name}${x.phone ? ` (${x.phone})` : ''}: ${money(x.balance)} (jami olingan ${money(x.total_purchased)}, to'langan ${money(x.total_paid)})`);
      const from = isDay(args.from) ? args.from : todayTashkent();
      const to = isDay(args.to) ? args.to : from;
      const { a, b, start, end } = dayRange(from, to);
      const rows = (data.supplier_debts || []).filter((d) => { const t = new Date(d.created_at || 0); return t >= start && t <= end && !d.cancelled; });
      lines.push('', `Kirimlar (${a}${a !== b ? ` — ${b}` : ''}): ${rows.length} ta qator, jami ${money(rows.reduce((x, d) => x + num(d.amount), 0))}`);
      for (const d of rows.slice(0, 80)) {
        lines.push(`- ${fmtDateTime(d.created_at)} ${d.supplier_name || ''}: ${d.product_name || ''} ×${d.quantity} @ ${money(d.unit_cost)} = ${money(d.amount)} (${d.payment_type || ''})`);
      }
      return lines.join('\n');
    },
  },
  {
    name: 'kirim_tekshirish',
    title: "Ovozli yuk kirim — ro'yxatni tekshirish",
    readOnly: true,
    description: `OVOZLI YUK KIRIM — ixtiyoriy tekshiruv. Ro'yxatni Posway mahsulotlari bilan solishtiradi, HECH NARSA YOZMAYDI. Qisqa xulosa va faqat muammoli qatorlarni qaytaradi. Ko'pincha kerak emas: foydalanuvchi yukni aytib yuborishni so'rasa, to'g'ridan-to'g'ri kirim_yuborish ni chaqiring (u ham avval tekshiradi). Foydalanuvchi «avval ko'rsat / ro'yxat» desagina shuni chaqiring. Ta'minotchidan kelgan yuk: kimdan, to'lov (naqd/karta/nasiya/aralash). Do'konda oldindan bor yuk (qoldiqni kiritish): tolov 'boshlangich', ta'minotchi kerak emas. Bir chaqiruvda ko'pi bilan ${MAX_KIRIM_ITEMS} ta mahsulot. Narx, son yoki mahsulotni o'zingizdan to'qimang.`,
    inputSchema: null, // pastda KIRIM_SCHEMA
    run(data, args) {
      return draftShortText(buildKirimDraft(data, args));
    },
  },
  {
    name: 'kirim_yuborish',
    title: "Ovozli yuk kirim — Posway'ga yuborish",
    readOnly: false,
    description: `OVOZLI YUK KIRIM — Posway'ga yuborish. Foydalanuvchi yukni aytib «yubor» desa (yoki shunchaki kirim qilishni so'rasa) — kirim_tekshirish'siz TO'G'RIDAN-TO'G'RI shu buyruqni tasdiqlandi: true bilan chaqiring; jadvalni chatda yozib bermang. Ro'yxat Posway'ga «kutilayotgan kirim» bo'lib tushadi — bu hali kirim EMAS (qoldiq, kassa, qarz o'zgarmaydi): to'liq ro'yxatni do'kon egasi Posway'da tekshirib «Saqlash» bosadi. Aniqlash kerak joy bo'lsa (ta'minotchi, o'xshash mahsulot, son/narx yo'q) yuborilmaydi — faqat o'sha qatorlar qaytadi: ularni foydalanuvchidan qisqa so'rang va qayta chaqiring. Bir chaqiruvda ko'pi bilan ${MAX_KIRIM_ITEMS} ta mahsulot (ko'p bo'lsa bo'lib yuboring). Javobingiz qisqa bo'lsin: nechta, jami summa, raqami.`,
    inputSchema: null,
    run(data, args, ctx) {
      if (args.tasdiqlandi !== true) {
        return "❌ Yuborilmadi: foydalanuvchi yuborishni so'ragan bo'lsa tasdiqlandi: true bilan chaqiring.";
      }
      const draft = buildKirimDraft(data, args);
      if (!draft.ready) {
        return `❌ Yuborilmadi.\n${draftShortText(draft)}`;
      }
      // Bir xil ro'yxat ikki marta yuborilib qolmasin (5 daqiqa ichida).
      const sig = JSON.stringify([draft.supplier.name, draft.total, draft.items.map((it) => [it.product_id, it.said_name, it.quantity, it.unit_cost])]);
      const dup = pendingList(data).find((p) => p.status === 'pending' && p.signature === sig && Date.now() - Date.parse(p.created_at) < 5 * 60000);
      if (dup) return `ℹ️ Bu ro'yxat ${fmtDateTime(dup.created_at)} da allaqachon yuborilgan (kutilayotgan kirim #${dup.id}). Qayta yuborilmadi.`;
      const rec = createPendingKirim(data, draft, { source: ctx?.client || 'AI', by: ctx?.userName || '' });
      rec.signature = sig;
      ctx?.after?.push(() => notifyNewPendingKirim(rec));
      return draftShortText(draft, { sent: true, id: rec.id });
    },
  },
  {
    name: 'kutilayotgan_kirimlar',
    title: 'Kutilayotgan kirimlar holati',
    readOnly: true,
    description: "Claude/ChatGPT orqali yuborilgan kirimlar: qaysilari Posway'da hali tasdiqlanmagan, qaysilari kirim qilingan yoki bekor qilingan. Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run(data) {
      const list = pendingList(data);
      const open = list.filter((p) => p.status === 'pending');
      const lines = [open.length ? `Posway'da tasdiqlanishini kutayotganlar: ${open.length} ta` : "Tasdiqlanishini kutayotgan kirim yo'q."];
      for (const p of open) lines.push(`- #${p.id} ${fmtDateTime(p.created_at)} — ${p.supplier_name}: ${p.items.length} xil, ${kMoney(p.total)}`);
      const closed = list.filter((p) => p.status !== 'pending').slice(-10).reverse();
      if (closed.length) {
        lines.push('', 'Oxirgilari:');
        for (const p of closed) lines.push(`- #${p.id} ${p.supplier_name}, ${kMoney(p.total)} — ${p.status === 'done' ? `✅ kirim qilindi (${fmtDateTime(p.done_at)}${p.done_by ? `, ${p.done_by}` : ''})` : `❌ bekor qilindi${p.cancel_reason ? ` (${p.cancel_reason})` : ''}`}`);
      }
      return lines.join('\n');
    },
  },
  {
    name: 'eslatma_yozish',
    title: "Posway'ga eslatma qo'shish",
    readOnly: false,
    description: "Do'kon egasi «eslatib qo'y», «eslatma yoz», «narxini o'zgartirish kerak», «shuni qilish kerak» desa — Posway'ga eslatma yozadi. Eslatma Posway'dagi Bildirishnomalar bo'limida bajarilguncha turadi va egasining Telegram botiga boradi. Bu FAQAT ESLATMA: narx, qoldiq, kassa va boshqa hech narsa o'zgarmaydi, foydalanuvchiga o'zgardi demang. Foydalanuvchi aytgan bo'lsa darhol chaqiring, qayta so'ramang. Bir gapda bir nechta ish bo'lsa, har biriga alohida chaqiring.",
    inputSchema: { type: 'object', properties: {
      matn: { type: 'string', description: "Nima qilish kerakligi, foydalanuvchi aytganidek, qisqa va aniq: mahsulot nomi, eski va yangi narxi, kimning yuki. Aytilmagan raqamni qo'shmang." },
      vaqt: { type: 'string', description: "Qachon eslatish kerak, Toshkent vaqti: YYYY-MM-DD HH:MM yoki YYYY-MM-DD (09:00 da eslatadi). Foydalanuvchi vaqt aytmagan bo'lsa qo'ymang." },
    }, required: ['matn'], additionalProperties: false },
    run(data, args, ctx) {
      const r = addEslatma(data, { text: args.matn, due: args.vaqt, by: ctx?.userName || '', source: ctx?.client || 'AI' });
      if (r.error) return `❌ Yozilmadi: ${r.error}.`;
      if (r.dup) return `ℹ️ Bu eslatma allaqachon bor (#${r.row.id}). Qayta yozilmadi.`;
      ctx?.after?.push(() => tellNew(r.row));
      return `✅ Eslatma yozildi (#${r.row.id}): ${r.row.text}${r.row.due ? `\n⏰ ${dueText(r.row.due)} da eslatadi` : ''}\nPosway'da hech narsa o'zgarmadi, bu faqat eslatma.`;
    },
  },
  {
    name: 'eslatmalar',
    title: 'Bajarilmagan eslatmalar',
    readOnly: true,
    description: "Posway'dagi hali bajarilmagan eslatmalar ro'yxati (raqami, matni, vaqti). «Nima ishlarim bor?», «eslatmalarim» deganda. Faqat o'qiydi.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run(data) {
      const list = openEslatma(data);
      if (!list.length) return "Bajarilmagan eslatma yo'q.";
      return [`Bajarilmagan eslatmalar: ${list.length} ta`, ...list.map((x) => `#${x.id} ${x.text}${x.due ? ` — ⏰ ${dueText(x.due)}${x.late ? " (vaqti o'tdi)" : ''}` : ''}`)].join('\n');
    },
  },
  {
    name: 'eslatma_bajarildi',
    title: 'Eslatmani bajarildi deb belgilash',
    readOnly: false,
    description: "Foydalanuvchi biror eslatma bajarilganini aytsa — uni ro'yxatdan yopadi. Raqamini eslatmalar buyrug'idan oling; qaysi biri ekani aniq bo'lmasa, so'rang. Mahsulot, narx va kassaga tegmaydi.",
    inputSchema: { type: 'object', properties: { raqam: { type: 'integer', description: 'Eslatma raqami (#)' } }, required: ['raqam'], additionalProperties: false },
    run(data, args, ctx) {
      const r = finishEslatma(data, args.raqam, ctx?.userName || '');
      return r.error ? `❌ ${r.error}.` : `✅ Bajarildi: ${r.row.text}`;
    },
  },
];

const KIRIM_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    nomi: { type: 'string', description: "Mahsulot nomi, foydalanuvchi aytganidek (rangi, o'lchami, nechtalik bilan)" },
    mahsulot_id: { type: 'integer', description: "Posway'dagi mavjud mahsulot raqami — o'xshashlar ichidan foydalanuvchi tanlaganda" },
    holat: { type: 'string', enum: ['bor', 'yangi'], description: "'bor' — do'konda bor edi (mavjud mahsulotga qo'shiladi), 'yangi' — yangi mahsulot ochiladi. Aytilmasa qo'ymang." },
    soni: { type: 'number', description: 'Nechta keldi' },
    tan_narx: { type: 'number', description: "1 donasining tan (kelish) narxi, so'mda" },
    sotish_narxi: { type: 'number', description: "1 donasining sotish narxi, so'mda (yangi mahsulotda kerak — aytilmasa bo'sh qoldiring: do'konda foyda foizi jadvali yoqilgan bo'lsa Posway o'zi hisoblaydi, bo'lmasa so'raydi; mavjud mahsulotda aytilsa o'zgaradi)" },
    kafolat_kun: { type: 'integer', description: "Kafolat, kun (0 — kafolatsiz). Aytilmasa qo'ymang." },
    kam_qolganda: { type: 'number', description: "«N dona qolganda ogohlantir» — kam qolgan chegarasi. Aytilmasa qo'ymang." },
    brend: { type: 'string', description: "Brend, aytilsa (yangi brend ro'yxatga o'zi qo'shiladi)" },
    turi: { type: 'string', description: "GM / OEM XITOY / B/U yoki yangi tur — aytilsa (yangisi ro'yxatga o'zi qo'shiladi)" },
    oem_kodi: { type: 'string', description: 'Ehtiyot qism kodi (OEM), aytilsa. Bir nechta bo\'lsa vergul bilan' },
    alohida: { type: 'boolean', description: "Faqat foydalanuvchi bor/o'xshash mahsulotni ko'rib «baribir alohida ochilsin» desa — true" },
    mashina: { type: 'string', description: 'Mos mashinalar, masalan: Damas, Nexia' },
    birlik: { type: 'string', enum: ['dona', 'kg', 'gramm', 'metr', 'litr'] },
  },
  required: ['nomi', 'soni', 'tan_narx'],
  additionalProperties: false,
};

const KIRIM_SCHEMA = {
  type: 'object',
  properties: {
    taminotchi: { type: 'string', description: "Kimdan keldi (ta'minotchi ismi), masalan: Aziz aka. tolov 'boshlangich' bo'lsa — kerak emas." },
    taminotchi_telefon: { type: 'string', description: "Ta'minotchi telefoni — yangi ta'minotchi bo'lsa va aytilsa" },
    yangi_taminotchi: { type: 'boolean', description: "Foydalanuvchi bu yangi ta'minotchi ekanini tasdiqlasa — true" },
    sana: { type: 'string', description: 'Yetkazib berilgan kun, YYYY-MM-DD. Aytilmasa qo\'ymang (bugun).' },
    izoh: { type: 'string' },
    tolov: { type: 'string', enum: ['naqd', 'karta', 'nasiya', 'aralash', 'boshlangich'], description: "naqd/karta — kassadan ayriladi; nasiya — ta'minotchiga qarz bo'lib yoziladi; aralash — summalar bilan; boshlangich — do'konda OLDINDAN BOR yuk (qoldiqni kiritish, sanab chiqish): ta'minotchisiz, to'lovsiz, kassa va qarzga tegmaydi. Yuk hozir sotib olinganmi yoki oldindan bor edimi — noaniq bo'lsa foydalanuvchidan so'rang." },
    naqd_summa: { type: 'number', description: 'Faqat aralash to\'lovda' },
    karta_summa: { type: 'number', description: 'Faqat aralash to\'lovda' },
    nasiya_summa: { type: 'number', description: 'Faqat aralash to\'lovda' },
    mahsulotlar: { type: 'array', items: KIRIM_ITEM_SCHEMA, minItems: 1 },
  },
  required: ['tolov', 'mahsulotlar'],
  additionalProperties: false,
};

for (const t of TOOLS) {
  if (t.name === 'kirim_tekshirish') t.inputSchema = KIRIM_SCHEMA;
  if (t.name === 'kirim_yuborish') {
    t.inputSchema = {
      ...KIRIM_SCHEMA,
      properties: { ...KIRIM_SCHEMA.properties, tasdiqlandi: { type: 'boolean', description: "Foydalanuvchi yuborishni so'radi — true" } },
      required: [...KIRIM_SCHEMA.required, 'tasdiqlandi'],
    };
  }
}

export function runTool(name, data, args, ctx) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) throw new Error(`Bunday buyruq yo'q: ${name}`);
  return t.run(data, args && typeof args === 'object' ? args : {}, ctx);
}
