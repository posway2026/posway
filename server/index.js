import noticeRoutes from './routes/notices.js';
import eslatmaRoutes from './routes/eslatma.js';
import { startEslatmaWatch } from './lib/eslatma.js';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import customerRoutes from './routes/customers.js';
import saleRoutes from './routes/sales.js';
import reportRoutes from './routes/reports.js';
import cashMovementRoutes from './routes/cashMovements.js';
import supplierDebtRoutes from './routes/supplierDebts.js';
import cashCloseRoutes from './routes/cashCloses.js';
import stockMovementRoutes from './routes/stockMovements.js';
import reminderRoutes from './routes/reminders.js';
import telegramRoutes from './routes/telegram.js';
import locationRoutes from './routes/locations.js';
import settingsRoutes from './routes/settings.js';
import printJobRoutes from './routes/printJobs.js';
import customerProfitRoutes from './routes/customerProfit.js';
import botOrderRoutes from './routes/botOrders.js';
import mcpRoutes from './routes/mcp.js';
import pendingKirimRoutes from './routes/pendingKirims.js';
import backupRoutes from './routes/backup.js';
import stockCountRoutes from './routes/stockCounts.js';
import staffRoutes from './routes/staff.js';
import yearArchiveRoutes from './routes/yearArchive.js';
import { archiveAccess } from './lib/yearArchive.js';
import workStartRoutes from './routes/workStart.js';
import serverPaymentRoutes from './routes/serverPayment.js';
import branchRoutes from './routes/branches.js';
import shopRoutes from './routes/shop.js';
import webShopRoutes from './routes/webShop.js';
import { branchContext, tokenUser } from './middleware/auth.js';
import { headers, flood, hideCost, onError } from './lib/safety.js';
import { askFirst, guard } from './lib/guard.js';
import { resealVaults } from './lib/passwords.js';
import { readData, writeData } from './db/store.js';
import { runInBranch, MAIN_BRANCH } from './db/store.js';
import { shopVisitor, editorOf } from './lib/shopEditor.js';
import korikRoutes, { errorsRouter } from './routes/korik.js';
import markazRoutes from './routes/markaz.js';
import { checkShops } from './lib/markaz.js';
import { startMarkazLink } from './lib/markazLink.js';
import { log as masterLog } from './lib/korik.js';
import { addError } from './lib/errorLog.js';
import { staffLogger } from './lib/staffLog.js';
import goodsMoneyRoutes from './routes/goodsMoney.js';
import { startGoodsMoneyWatch } from './lib/goodsMoneyWatch.js';
import { startServerPaymentWatch } from './lib/serverPayment.js';
import { startBackupWatch } from './lib/backup.js';
import { setupAllBots } from './lib/telegram.js';
import { startPaymentWatch } from './lib/deliveryBot.js';
import { startWebShopWatch } from './lib/webCustomers.js';
import { startPickupWatch } from './lib/shopBot.js';
import { startPendingKirimWatch } from './lib/pendingKirimNotify.js';

dotenv.config();

const app = express();
app.disable('x-powered-by');
app.use(headers);
app.use(cors());
app.use(flood);
// (2026-12-24) Katta so'rov (logotip, rasm, zaxira nusxa) faqat kirgan xodimdan qabul qilinadi.
const shopEditor = (req) => { try { return runInBranch(Number(req.query.filial) || MAIN_BRANCH, () => editorOf(shopVisitor(req))); } catch { return null; } };
const big = express.json({ limit: '20mb' });
const small = express.json({ limit: '300kb' });
app.use((req, res, next) => (Number(req.headers['content-length']) > 300 * 1024 && (tokenUser(req) || (req.path.startsWith('/api/shop/edit/') && shopEditor(req))) ? big : small)(req, res, next));

// (2026-12-12) Claude/ChatGPT ulanishi (MCP + OAuth): /mcp, /oauth/..., /.well-known/...
app.use(mcpRoutes);
// (2026-12-16) Kim nima qilgani (Xodimlar → Ish vaqti) — hamma yo'llardan oldin.
app.use('/api', branchContext); // (2026-12-21) filiallar
app.use('/api', guard); // ikki marta yozilmasin, yangilanishda yo'qolmasin
app.use('/api', askFirst);
app.use('/api', archiveAccess); // yillik arxivdagi eski yozuvlar
app.use('/api', hideCost); // tannarx va foyda faqat ruxsati borga
app.use('/api', staffLogger);
// (2026-12-25) Ustaning har bir o'zgarishi yoziladi (staffLogger nomini bilmagani ham).
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET') {
    const path = req.path;
    res.on('finish', () => { if (req.user?.master && !req.masterDone && res.statusCode < 400 && !/^\/(korik|errors|staff)/.test(path)) masterLog(`${req.method === 'DELETE' ? "O'chirdi" : req.method === 'PUT' ? "O'zgartirdi" : 'Bajardi'}: ${path}`); });
  }
  next();
});
app.use('/api/korik', korikRoutes);
app.use('/api/errors', errorsRouter);
app.use('/api/markaz', markazRoutes);
app.use('/api/branches', branchRoutes);
// (2026-12-22) Onlayn magazin: /shop — mijozlarga ochiq, /web-shop — boshqaruv.
app.use('/api/shop', shopRoutes);
app.use('/api/web-shop', webShopRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/notices', noticeRoutes);
app.use('/api/eslatmalar', eslatmaRoutes);
app.use('/api/sales', saleRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/cash-movements', cashMovementRoutes);
app.use('/api/supplier-debts', supplierDebtRoutes);
app.use('/api/cash-closes', cashCloseRoutes);
app.use('/api/goods-money', goodsMoneyRoutes);
app.use('/api/stock-movements', stockMovementRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/telegram', telegramRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/print-jobs', printJobRoutes);
// (2026-12-12) Mijozlar foydasi — admin + alohida PIN.
app.use('/api/customer-profit', customerProfitRoutes);
app.use('/api/bot-orders', botOrderRoutes);
// (2026-12-14) Claude/ChatGPT'dan kelgan kutilayotgan kirimlar.
app.use('/api/pending-kirims', pendingKirimRoutes);
// (2026-12-15) Zaxira nusxa va tiklash — faqat admin.
app.use('/api/backup', backupRoutes);
app.use('/api/work-start', workStartRoutes);
app.use('/api/year-archive', yearArchiveRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/stock-counts', stockCountRoutes);
// Server hamma filialga bitta — to'lovi ham bitta joyda.
app.use('/api/server-payment', (req, res, next) => runInBranch(MAIN_BRANCH, () => next()), serverPaymentRoutes);

// `offline: 1` — server internetsiz cheklarni bir martadan yozishni biladi.
// Kassa shuni ko'rmaguncha saqlangan cheklarni yubormaydi (yangilanish paytida
// yangi sahifa eski serverga duch kelib qolishi mumkin).
app.get('/api/health', (req, res) => res.json({ status: 'ok', offline: 1 }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));
app.use(onError);
// Bitta xato so'rov butun serverni o'chirib qo'ymasin.
process.on('unhandledRejection', (err) => { console.error('❌ Ushlanmagan xato:', err); addError({ kind: 'server', text: err?.message || String(err), where: 'orqa fon', stack: err?.stack }); });

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`✅ Posway server ${PORT}-portda ishga tushdi`);
  if (resealVaults(readData().users)) writeData(readData());
  // Telegram bot (TELEGRAM_BOT_TOKEN berilgan bo'lsagina) — webhook'ni
  // o'zi ro'yxatdan o'tkazadi. Xato bo'lsa ham server ishlashda davom etadi.
  setupAllBots().catch((err) => console.log(`❌ Telegram bot: ${err.message}`));
  // (2026-12-08) Dastavka to'lovi: tanlovdan 1 soat o'tsa — eslatma.
  startPaymentWatch();
  // (2026-12-13) Bot buyurtmasi: olib ketishga kelmagan mijoz nazorati.
  startPickupWatch();
  startWebShopWatch();
  startGoodsMoneyWatch();
  startEslatmaWatch();
  // (2026-12-14) Kutilayotgan kirim 1 kun tasdiqlanmasa — egasining botiga eslatma.
  startPendingKirimWatch();
  // (2026-12-15) Har kecha to'liq zaxira nusxa: bazaga va egasining botiga.
  startBackupWatch();
  // (2026-12-16) Server to'lovi va karta muddati — egasining botiga eslatma.
  startServerPaymentWatch();
  // (2026-12-25) Boshqaruv markazi: do'kon holatini yuboradi, markaz esa jim qolganini kuzatadi.
  startMarkazLink();
  setInterval(checkShops, 10 * 60000);
});
