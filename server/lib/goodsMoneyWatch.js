// (2026-12-23) Oldindan to'lov va yopilmagan safar eslatmasi — egasining botiga,
// kuniga bir marta 10:00 dan keyin, har filial uchun alohida.
import { activeBranches, runInBranch, readData, writeData } from '../db/store.js';
import { notifyOwners } from './customerBot.js';
import { isConfigured } from './telegram.js';
import { goodsNotices } from './goodsMoney.js';
import { waitingExchanges } from './supplierReturns.js';

export async function runGoodsNotices(ms = Date.now()) {
  const local = new Date(ms + 5 * 36e5);
  if (local.getUTCHours() < 10) return 0;
  const today = local.toISOString().slice(0, 10);
  let sent = 0;
  for (const b of activeBranches()) {
    await runInBranch(b.id, async () => {
      if (!isConfigured()) return;
      const list = goodsNotices(readData(), today);
      if (!list.length || !(await notifyOwners(list.slice(0, 10).map((x) => x.text).join('\n\n')) > 0)) return;
      for (const x of list.slice(0, 10)) x.rec.noticed = today;
      writeData(readData());
      sent += 1;
    });
  }
  return sent;
}

// (2026-12-24) Almashtirishga ketgan mahsulot kelguncha kuniga 4 marta: 10, 13, 16 va 19 da.
export async function runExchangeNotices(ms = Date.now()) {
  const local = new Date(ms + 5 * 36e5);
  const slot = [19, 16, 13, 10].find((h) => local.getUTCHours() >= h);
  if (!slot || local.getUTCHours() >= 21) return 0;
  const key = `${local.toISOString().slice(0, 10)}-${slot}`;
  let sent = 0;
  for (const b of activeBranches()) {
    await runInBranch(b.id, async () => {
      if (!isConfigured()) return;
      const data = readData();
      const list = waitingExchanges(data);
      if (!list.length || data.meta?.exchange_noticed === key) return;
      const text = ['🔄 Almashtirishga ketgan, hali kelmagan:', ...list.slice(0, 10).flatMap((x) => ['', `🏭 ${x.supplier_name}`, ...x.items.map((i) => `🔹 ${i.product_name} — ${i.quantity} ${i.unit}`)]), '', "Kelgan bo'lsa Posway'da kirim qiling."].join('\n');
      if (!(await notifyOwners(text) > 0)) return;
      data.meta = { ...(data.meta || {}), exchange_noticed: key };
      writeData(data);
      sent += 1;
    });
  }
  return sent;
}

let busy = false;
export function startGoodsMoneyWatch() {
  const tick = () => {
    if (busy) return;
    busy = true;
    runExchangeNotices().catch((e) => console.log(`⚠️ Almashtirish eslatmasi: ${e.message}`));
    runGoodsNotices().catch((e) => console.log(`⚠️ Mahsulot puli eslatmasi: ${e.message}`)).finally(() => { busy = false; });
  };
  setTimeout(tick, 120 * 1000).unref?.();
  setInterval(tick, 20 * 60 * 1000).unref?.();
}
