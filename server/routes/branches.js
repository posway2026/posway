// (2026-12-21) Filiallar: ro'yxat, umumiy jami va filiallararo mol jo'natish.
import { Router } from 'express';
import { authRequired, roleRequired, permRequired } from '../middleware/auth.js';
import { hasPerm } from '../lib/permissions.js';
import { currentBranchId, isMultiBranch, activeBranches, sharedData, runInBranch } from '../db/store.js';
import { listBranches, openBranch, editBranch, branchesSummary } from '../lib/branches.js';
import { sendTransfer, findTransfer, receiveTransfer, cancelTransfer, closeShortage, receivedTransfers, viewTransfer } from '../lib/branchTransfers.js';
import { notifyLater, notifyOwners } from '../lib/customerBot.js';
import { botOf } from '../lib/telegram.js';
import { APP_URL } from '../lib/tgLink.js';

const openButton = { reply_markup: { inline_keyboard: [[{ text: "📱 Posway'da ochish", web_app: { url: `${APP_URL}/?tg=1&goto=${encodeURIComponent('/filialga-jonatish')}` } }]] } };
// Ikkala filial egasiga; boti bitta bo'lsa — bir marta (asosan `first` filialdan).
function tellBoth(first, second, text) {
  notifyLater(async () => {
    await runInBranch(first, () => notifyOwners(text, openButton));
    if (botOf(first) !== botOf(second)) await runInBranch(second, () => notifyOwners(text, openButton));
  });
}

const router = Router();
const admin = roleRequired('admin');
const showCost = (user) => hasPerm(user, 'hisobot') || hasPerm(user, 'kirim');

router.get('/', authRequired, admin, (req, res) => res.json(listBranches()));
router.get('/summary', authRequired, admin, (req, res) => res.json(branchesSummary()));

router.post('/', authRequired, admin, (req, res) => {
  const r = openBranch(req.body?.name, req.user.full_name);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json(r.branch);
});

router.put('/:id(\\d+)', authRequired, admin, (req, res) => {
  const r = editBranch(req.params.id, req.body || {});
  if (r.error) return res.status(400).json({ error: r.error });
  res.json(r.branch);
});

// ---------- Jo'natmalar (hozirgi filialniki) ----------
const mine = (t) => t.from_branch_id === currentBranchId() || t.to_branch_id === currentBranchId();
const canUse = permRequired('kochirish', 'kirim');

router.get('/transfers', authRequired, canUse, (req, res) => {
  const here = currentBranchId();
  const opt = { cost: showCost(req.user), match: true };
  const rows = sharedData().transfers.filter(mine).sort((a, b) => b.id - a.id);
  const isOpen = (t) => t.status === 'yolda' || t.shortage === 'ochiq';
  const open = rows.filter(isOpen);
  const done = rows.filter((t) => !isOpen(t)).slice(0, 200);
  res.json({
    here,
    targets: activeBranches().filter((b) => b.id !== here).map((b) => ({ id: b.id, name: b.name })),
    transfers: [...open, ...done].map((t) => viewTransfer(t, here, opt)),
  });
});

// Menyudagi qizil raqam: qabul qilinishi kutilayotganlar.
router.get('/transfers/waiting', authRequired, (req, res) => {
  const here = currentBranchId();
  const list = isMultiBranch() ? sharedData().transfers : [];
  const incoming = list.filter((t) => t.status === 'yolda' && t.to_branch_id === here).length;
  const shortage = list.filter((t) => t.shortage === 'ochiq' && t.from_branch_id === here).length;
  res.json({ count: incoming + shortage, incoming, shortage });
});

const itemsText = (t) => {
  const list = t.items.slice(0, 8).map((it) => `  • ${it.product_name}: ${it.received != null && it.received !== it.quantity ? `${it.received} / ` : ''}${it.quantity} ${it.unit}`);
  if (t.items.length > 8) list.push(`  va yana ${t.items.length - 8} xil`);
  return list.join('\n');
};

router.post('/transfers', authRequired, permRequired('kochirish'), (req, res) => {
  const b = req.body || {};
  const r = sendTransfer({ fromId: currentBranchId(), toId: b.to_branch_id, locationId: b.location_id, items: b.items, note: b.note, by: req.user.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  const t = r.transfer;
  const v = viewTransfer(t, currentBranchId());
  tellBoth(t.to_branch_id, t.from_branch_id, `🚚 Mahsulot jo'natildi (#${t.id}): ${v.from} → ${v.to}\n${itemsText(t)}\n\nJo'natdi: ${t.sent_by}\nMahsulot yetib kelgach, ${v.to} filialida «Qabul qildim» bosilsin.`);
  res.json({ id: t.id, status: t.status });
});

router.post('/transfers/:id(\\d+)/receive', authRequired, canUse, (req, res) => {
  const t = findTransfer(req.params.id);
  if (!t || t.to_branch_id !== currentBranchId()) return res.status(404).json({ error: "Jo'natma topilmadi" });
  const r = receiveTransfer(t, { locationId: req.body?.location_id, lines: req.body?.lines, by: req.user.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  const v = viewTransfer(t, currentBranchId());
  const short = t.items.filter((it) => it.short_open > 0);
  if (short.length === 0) {
    tellBoth(t.from_branch_id, t.to_branch_id, `✅ Mahsulot to'liq qabul qilindi (#${t.id}): ${v.from} → ${v.to}\n${itemsText(t)}\n\nQabul qildi: ${t.received_by}`);
  } else {
    const list = short.map((it) => `  • ${it.product_name}: jo'natilgan ${it.quantity}, kelgan ${it.received}, KAM ${it.short_open} ${it.unit}`).join('\n');
    tellBoth(t.from_branch_id, t.to_branch_id, `⚠️ Mahsulot KAM keldi (#${t.id}): ${v.from} → ${v.to}\n${list}\n\nQabul qildi: ${t.received_by}\n${v.from} filialida «Filialga jo'natish» bo'limiga kirib belgilang: topildi yoki yo'qolgan.`);
  }
  res.json({ id: t.id, status: t.status });
});

router.get('/transfers/received', authRequired, canUse, (req, res) => res.json(receivedTransfers(currentBranchId(), { cost: showCost(req.user) })));

// Kam kelgan mol: topildi / yo'qolgan — faqat jo'natgan filialda.
router.post('/transfers/:id(\\d+)/shortage', authRequired, permRequired('kochirish'), (req, res) => {
  const t = findTransfer(req.params.id);
  if (!t || t.from_branch_id !== currentBranchId()) return res.status(404).json({ error: "Jo'natma topilmadi" });
  if ((req.body?.lines || []).some((l) => Number(l?.lost) > 0) && !hasPerm(req.user, 'qoldiq_tuzatish')) {
    return res.status(403).json({ error: "Yo'qolgan deb yozishga ruxsatingiz yo'q («Qoldiqni tuzatish» ruxsati kerak)" });
  }
  const r = closeShortage(t, { lines: req.body?.lines, by: req.user.full_name });
  if (r.error) return res.status(400).json({ error: r.error });
  const list = r.changed.map(({ it, found, lost }) => `  • ${it.product_name}: ${[found > 0 && `topildi ${found}`, lost > 0 && `yo'qolgan ${lost}`].filter(Boolean).join(', ')} ${it.unit}`).join('\n');
  notifyLater(() => notifyOwners(`🔍 Kam kelgan mahsulot aniqlandi (jo'natma #${t.id})\n${list}\n\nYozdi: ${req.user.full_name}`));
  res.json({ id: t.id, shortage: t.shortage });
});

router.post('/transfers/:id(\\d+)/cancel', authRequired, permRequired('kochirish'), (req, res) => {
  const t = findTransfer(req.params.id);
  if (!t || t.from_branch_id !== currentBranchId()) return res.status(404).json({ error: "Jo'natma topilmadi" });
  const r = cancelTransfer(t, req.user.full_name);
  if (r.error) return res.status(400).json({ error: r.error });
  const v = viewTransfer(t, currentBranchId());
  tellBoth(t.from_branch_id, t.to_branch_id, `❌ Jo'natma bekor qilindi (#${t.id}): ${v.from} → ${v.to}. Mahsulot ${v.from} qoldig'iga qaytdi.\n\nBekor qildi: ${t.cancelled_by}`);
  res.json({ id: t.id, status: t.status });
});

export default router;
