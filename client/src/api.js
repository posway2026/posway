import { deviceId } from './lib/device.js';
import { BASE, isOnline, markOnline, checkNow, markOffline } from './lib/net.js';
import { branchHeader, leaveBranch } from './lib/branch.js';
import { archiveHeader } from './lib/archiveMode.js';
import { cacheGet, cachePut } from './lib/offlineCache.js';
import { offlineProducts, offlineByBarcode } from './lib/offlineSales.js';

function getToken() {
  return localStorage.getItem('posway_token');
}

// (2026-10-01) Token yaroqsiz yoki muddati tugagan bo'lsa, server HAR DOIM
// 401 qaytaradi (server/middleware/auth.js). Ilgari hech bir joyda bu holat
// alohida ushlanmagan edi — natijada masalan Dashboard.jsx kabi sahifalar
// xatoni jimgina yutib yuborib, "Yuklanmoqda..." holatida ABADIY osilib
// qolardi, foydalanuvchi esa nima bo'lganini tushunmasdan qolardi. Endi bu
// yerda — BARCHA so'rovlar uchun bitta joyda — darhol ushlab, eski
// sessiyani tozalab, login sahifasiga qaytaramiz.
function handleUnauthorized(message) {
  localStorage.removeItem('posway_token');
  localStorage.removeItem('posway_user');
  // Sabab (masalan "Bu xodim bloklangan") login sahifasida ko'rsatiladi.
  sessionStorage.setItem('posway_session_expired', message || '1');
  if (!window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
  }
}

// (2026-12-15) Server umuman javob bermagan holat — `network: true` belgisi
// bilan: kassa shunda chekni qurilmaning o'zida saqlaydi.
function networkError() {
  const err = new Error("Internet yo'q — bu ish internet kelganda qilinadi");
  err.network = true;
  return err;
}

// (2027-01-02) Bir amal ikki marta yozilmasin: sekin internetda tugma ikki marta
// bosilsa, ikkinchisi birinchisining javobini oladi. Javob kelmay uzilgan bo'lsa,
// qayta bosilganda ham o'sha raqam ketadi — server uni takror yozmaydi.
const inFlight = new Map(); // amal → { id, at, wait }
const RETRY_MS = 10 * 60000;
// Bularda ketma-ket bir xil so'rov tabiiy: har biri alohida bajariladi.
const REPEATABLE = /^\/(print-jobs|stock-counts|auth)/;
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

async function request(path, options = {}) {
  if (!options.method || options.method === 'GET' || REPEATABLE.test(path)) return ask(path, options);
  const key = `${options.method} ${path} ${options.body || ''}`;
  const last = inFlight.get(key);
  if (last?.wait) return last.wait;
  const op = { id: last && Date.now() - last.at < RETRY_MS ? last.id : newId(), at: Date.now(), wait: null };
  op.wait = ask(path, { ...options, headers: { ...options.headers, 'X-Amal': op.id } });
  inFlight.set(key, op);
  try {
    const r = await op.wait;
    inFlight.delete(key);
    return r;
  } catch (err) {
    if (err.network) op.wait = null; // yetib borganmi, noma'lum: raqami saqlanadi
    else inFlight.delete(key);
    throw err;
  }
}

// Server «rostdanmi?» deb so'rasa (pul yetmaydi, kurs keskin) — so'raymiz va qayta yuboramiz.
async function ask(path, options) {
  const write = options.method && options.method !== 'GET';
  try {
    return await call(path, write ? { ...options, headers: { ...options.headers, 'X-Tasdiq': 'sora' } } : options);
  } catch (err) {
    if (err.status !== 409 || !err.data?.tasdiq) throw err;
    if (!window.confirm(err.data.tasdiq)) { const no = new Error('Yozilmadi'); no.cancelled = true; throw no; }
    return call(path, { ...options, headers: { ...options.headers, 'X-Tasdiq': 'ha' } });
  }
}

// timeoutMs — shu vaqtda javob kelmasa kutmaymiz. strict — javob yarmida
// uzilib qolsa ham "bo'ldi" deb hisoblanmaydi (sotuv uchun).
async function call(path, { timeoutMs = 0, strict = false, ...options } = {}) {
  const token = getToken();
  // Internet yo'qligi ma'lum bo'lsa, o'qish so'rovlari kutib o'tirmaydi.
  if (!isOnline() && (!options.method || options.method === 'GET')) throw networkError();
  const ctl = timeoutMs ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    return await send(path, token, strict, ctl ? { ...options, signal: ctl.signal } : options);
  } finally {
    clearTimeout(timer);
  }
}

async function send(path, token, strict, options) {
  let res;
  try {
    res = await fetch(BASE + path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...branchHeader(),
        ...archiveHeader(),
        ...(options.headers || {}),
      },
    });
  } catch {
    // (2026-10-01) Internet uzilgan yoki server umuman javob bermagan
    // holatda fetch() o'zi "Failed to fetch" kabi tushunarsiz ingliz xato
    // beradi — buning o'rniga aniq, o'zbekcha xabar ko'rsatamiz.
    // (Vaqt tugagan bo'lsa — internet bormi-yo'qmi alohida tekshiriladi.)
    if (options.signal?.aborted) checkNow();
    else markOffline();
    throw networkError();
  }
  if (res.status >= 502 && res.status <= 504) {
    checkNow();
    const err = networkError();
    if (res.status === 503 && (await res.json().catch(() => null))?.updating) err.message = 'Posway yangilanyapti. Bir daqiqadan keyin qaytadan bosing.';
    throw err;
  }
  markOnline();
  const data = await res.json().catch(() => {
    if (strict && res.ok) throw networkError();
    return {};
  });
  if (res.status === 401) handleUnauthorized(data.error);
  // Bu filialga ruxsat olib qo'yilgan — ruxsati bor filialga o'tamiz.
  if (res.status === 403 && data.filial_denied && branchHeader()['X-Filial']) leaveBranch();
  if (!res.ok) {
    const err = new Error(data.error || "Xatolik yuz berdi");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Ro'yxatni serverdan oladi va qurilmaga nusxa qilib qo'yadi; internet
// bo'lmasa (yoki javob juda cho'zilsa) — oxirgi nusxani qaytaradi.
async function withCopy(key, path, save, fallback) {
  const at = Date.now();
  try {
    const value = await request(path, { timeoutMs: (await cacheGet(key)) ? 12000 : 0 });
    if (save) cachePut(key, value, at);
    return value;
  } catch (err) {
    if (!err.network) throw err;
    const copy = await fallback();
    if (copy == null) throw err;
    return copy;
  }
}
// PDF'ni yuklab oladi. Server boshqa domenda bo'lgani uchun fayl nomi shu yerda beriladi.
async function downloadPdf(path, fileName) {
  const token = getToken();
  let res;
  try {
    res = await fetch(BASE + path, { headers: { ...branchHeader(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  } catch {
    throw networkError();
  }
  if (res.status === 401) handleUnauthorized();
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Hisobotni yuklab bo'lmadi");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const copyOf = (key) => async () => (await cacheGet(key))?.value ?? null;

export const api = {
  // (2026-12-21) Parolni Telegram kodi bilan tiklash.
  forgotPassword: (username) => request('/auth/forgot', { method: 'POST', body: JSON.stringify({ username }) }),
  resetPassword: (body) => request('/auth/reset', { method: 'POST', body: JSON.stringify({ ...body, device: deviceId() }) }),
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password, device: deviceId() }) }),
  devices: () => request('/auth/devices'),
  closeDevice: (userId, id) => request(`/auth/devices/${userId}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  closeOtherDevices: () => request('/auth/devices/close-others', { method: 'POST', headers: { 'X-Qurilma': deviceId() } }),
  loginCode: (ticket, code) => request('/auth/login', { method: 'POST', body: JSON.stringify({ ticket, code, device: deviceId() }) }),
  me: () => request('/auth/me', { headers: { 'X-Qurilma': deviceId() } }),
  // (2026-12-16) Xodimlar: keldi, ketdi, nima qildi.
  staffPing: (out = false) => request('/staff/ping', { method: 'POST', body: JSON.stringify({ out }), keepalive: true, timeoutMs: 8000 }),
  staffReport: (from, to) => request(`/staff?from=${from}&to=${to}`),
  staffDay: (id, day) => request(`/staff/${id}/kun/${day}`),
  // (2026-12-16) Server to'lovi.
  serverPayment: () => request('/server-payment'),
  saveServerPayment: (payload) => request('/server-payment', { method: 'PUT', body: JSON.stringify(payload) }),
  serverPaid: (for_date) => request('/server-payment/paid', { method: 'POST', body: JSON.stringify({ for_date }) }),
  serverPaidUndo: () => request('/server-payment/undo', { method: 'POST' }),
  serverCardSeen: () => request('/server-payment/card-seen', { method: 'POST' }),
  createUser: (payload) => request('/auth/users', { method: 'POST', body: JSON.stringify(payload) }),
  listUsers: () => request('/auth/users'),
  updateUser: (id, payload) => request(`/auth/users/${id}`, { method: 'PUT', headers: { 'X-Qurilma': deviceId() }, body: JSON.stringify(payload) }),
  permissionsMeta: () => request('/auth/permissions'),
  getUserPassword: (id) => request(`/auth/users/${id}/password`),
  changeMyPassword: (old_password, new_password) =>
    request('/auth/me/password', { method: 'POST', body: JSON.stringify({ old_password, new_password, device: deviceId() }) }),

  listProducts: (search, includeDeleted) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (includeDeleted) params.set('includeDeleted', 'true');
    const qs = params.toString();
    return withCopy('products', `/products${qs ? `?${qs}` : ''}`, !qs, () => offlineProducts(search));
  },
  lowStock: () => request('/products/low-stock'),
  createProduct: (payload) => request('/products', { method: 'POST', body: JSON.stringify(payload) }),
  updateProduct: (id, payload) => request(`/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  productKirimSummary: (id) => request(`/products/${id}/kirim-summary`),
  deleteProduct: (id, action) => request(`/products/${id}`, { method: 'DELETE', body: JSON.stringify(action ? { action } : {}) }),
  restoreProduct: (id) => request(`/products/${id}/restore`, { method: 'POST' }),
  stockIn: (id, payload) => request(`/products/${id}/kirim`, { method: 'POST', body: JSON.stringify(payload) }),
  // Boshlang'ich qoldiq (oldindan bor edi, to'lovsiz) — bir nechta mahsulot.
  openingStock: (payload) => request('/products/opening-stock', { method: 'POST', body: JSON.stringify(payload) }),
  // Dollar kursi va kurs o'zgargandan keyin narxni ko'rib chiqish.
  getUsdRate: () => request('/products/usd-rate'),
  getCbuRate: () => request('/products/usd-rate/cbu'),
  skipCbuRate: (rate) => request('/products/usd-rate/skip', { method: 'POST', body: JSON.stringify({ rate }) }),
  // (2026-12-22) Inventarizatsiya.
  listStockCounts: () => request('/stock-counts'),
  startStockCount: (location_id) => request('/stock-counts', { method: 'POST', body: JSON.stringify({ location_id }) }),
  getStockCount: (id) => request(`/stock-counts/${id}`),
  setStockCountLine: (id, payload) => request(`/stock-counts/${id}/line`, { method: 'PUT', body: JSON.stringify(payload) }),
  finishStockCount: (id, reasons) => request(`/stock-counts/${id}/finish`, { method: 'POST', body: JSON.stringify({ reasons }) }),
  editStockCountItem: (id, payload) => request(`/stock-counts/${id}/item`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteStockCount: (id) => request(`/stock-counts/${id}`, { method: 'DELETE' }),
  cancelStockCount: (id) => request(`/stock-counts/${id}/cancel`, { method: 'POST' }),
  setUsdRate: (rate) => request('/products/usd-rate', { method: 'PUT', body: JSON.stringify({ rate }) }),
  korik: () => request('/korik'),
  markazLink: () => request('/korik/link'),
  markazConnect: (code, sales) => request('/korik/link', { method: 'POST', body: JSON.stringify({ code, sales, url: window.location.origin }) }),
  markazSales: (sales) => request('/korik/link', { method: 'PUT', body: JSON.stringify({ sales }) }),
  markazUnlink: () => request('/korik/link', { method: 'DELETE' }),
  markaz: () => request('/markaz'),
  markazAdd: (b) => request('/markaz/shops', { method: 'POST', body: JSON.stringify(b) }),
  markazEdit: (id, b) => request(`/markaz/shops/${id}`, { method: 'PUT', body: JSON.stringify(b) }),
  markazDelete: (id) => request(`/markaz/shops/${id}`, { method: 'DELETE' }),
  markazCode: (id) => request(`/markaz/shops/${id}/code`, { method: 'POST' }),
  markazPass: (id, b) => request(`/markaz/shops/${id}/pass`, { method: 'PUT', body: JSON.stringify(b) }),
  markazLawSend: (id) => request(`/markaz/shops/${id}/pass/law`, { method: 'POST' }),
  markazPassSend: (id) => request(`/markaz/shops/${id}/pass/send`, { method: 'POST' }),
  markazAdAdd: (b) => request('/markaz/ads', { method: 'POST', body: JSON.stringify(b) }),
  markazAdTest: (b) => request('/markaz/ads/test', { method: 'POST', body: JSON.stringify(b) }),
  markazAdStop: (id) => request(`/markaz/ads/${id}/stop`, { method: 'POST' }),
  markazAdDelete: (id) => request(`/markaz/ads/${id}`, { method: 'DELETE' }),
  markazPay: (id, b) => request(`/markaz/shops/${id}/payments`, { method: 'POST', body: JSON.stringify(b) }),
  markazPayDelete: (id, pid) => request(`/markaz/shops/${id}/payments/${pid}`, { method: 'DELETE' }),
  korikState: () => request('/korik/state'),
  korikOpen: (hours, mode) => request('/korik/open', { method: 'POST', body: JSON.stringify({ hours, mode }) }),
  korikClose: () => request('/korik/close', { method: 'POST' }),
  korikApprove: (num) => request('/korik/approve', { method: 'POST', body: JSON.stringify({ num }) }),
  korikAsk: () => request('/korik/ask', { method: 'POST' }),
  korikWait: (id, secret) => request('/korik/wait', { method: 'POST', body: JSON.stringify({ id, secret }) }),
  korikLeave: () => request('/korik/leave', { method: 'POST' }),
  korikCheck: () => request('/korik/check'),
  korikClearErrors: () => request('/korik/errors', { method: 'DELETE' }),
  sendError: (e) => request('/errors', { method: 'POST', body: JSON.stringify(e) }),
  batchEnded: () => request('/products/batch-ended'),
  getProduct: (id) => request(`/products/${id}`),
  answerBatch: (id, sale_price) => request(`/products/${id}/batch-ended`, { method: 'POST', body: JSON.stringify(sale_price === undefined ? {} : { sale_price }) }),
  markPriceReviewed: (id, payload) => request(`/products/${id}/price-reviewed`, { method: 'POST', body: JSON.stringify(payload || {}) }),
  productMovements: (id) => request(`/products/${id}/movements`),
  // (6) Shtrix-kod skaneri uchun aniq mos mahsulotni topish, va eski
  // (hali kodsiz) mahsulotga bittasini avtomatik yaratib berish.
  getProductByBarcode: (code) => withCopy('products', `/products/barcode/${encodeURIComponent(code)}`, false, () => offlineByBarcode(code)),
  generateProductBarcode: (id) => request(`/products/${id}/generate-barcode`, { method: 'POST' }),
  // (2026-12-10) Qoldiqni tuzatish: yaroqsiz / yo'qolgan / topildi.
  adjustProductStock: (id, payload) => request(`/products/${id}/adjust-stock`, { method: 'POST', body: JSON.stringify(payload) }),
  priceCheck: (items) => request('/products/price-check', { method: 'POST', body: JSON.stringify({ items }), timeoutMs: 6000 }),
  listStockLosses: () => request('/products/losses'),
  markStockLossFound: (lossId, payload) => request(`/products/losses/${lossId}/found`, { method: 'POST', body: JSON.stringify(payload || {}) }),
  // (2026-12-22) Kombo, mahsulot kodi, ta'minotchiga qaytarish.
  saveCombo: (id, payload) => request(`/products/combo${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload) }),
  getOem: () => request('/settings/oem'),
  saveOem: (payload) => request('/settings/oem', { method: 'PUT', body: JSON.stringify(payload) }),
  supplierReturnable: (name) => request(`/supplier-debts/${encodeURIComponent(name)}/returnable`),
  createSupplierReturn: (name, payload) => request(`/supplier-debts/${encodeURIComponent(name)}/return`, { method: 'POST', body: JSON.stringify(payload) }),
  cancelSupplierReturn: (id) => request(`/supplier-debts/returns/${id}/cancel`, { method: 'POST', body: '{}' }),
  // Razborka: komplekt qismlari va qo'lda qismlarga ajratish.
  saveProductKit: (id, parts) => request(`/products/${id}/kit`, { method: 'PUT', body: JSON.stringify({ parts }) }),
  disassembleProduct: (id, payload) => request(`/products/${id}/disassemble`, { method: 'POST', body: JSON.stringify(payload) }),
  // Sozlamalar: mahsulot turlari (GM / OEM XITOY / B/U ...).
  // (2026-12-08) Dastavkada karta to'lovi uchun QR kod (Sozlamalar).
  // (2026-12-08) O'xshash mahsulotlar va bittasiga qo'shish.
  similarProducts: () => request('/products/similar'),
  dismissSimilar: (a, b) => request('/products/similar/dismiss', { method: 'POST', body: JSON.stringify({ a, b }) }),
  mergePreview: (payload) => request('/products/merge/preview', { method: 'POST', body: JSON.stringify(payload) }),
  mergeProducts: (payload) => request('/products/merge', { method: 'POST', body: JSON.stringify(payload) }),
  getPaymentQr: () => request('/settings/payment-qr'),
  savePaymentQr: (payload) => request('/settings/payment-qr', { method: 'PUT', body: JSON.stringify(payload) }),
  deletePaymentQr: () => request('/settings/payment-qr', { method: 'DELETE' }),
  getPrintDesign: () => request('/settings/print-design'),
  savePrintDesign: (design) => request('/settings/print-design', { method: 'PUT', body: JSON.stringify(design) }),
  reportAdShown: (payload) => request('/settings/print-design/shown', { method: 'POST', body: JSON.stringify(payload) }),
  // (2026-12-12) Mijozlar foydasi (admin + PIN).
  vipPinStatus: () => request('/customer-profit/pin'),
  vipSetPin: (payload) => request('/customer-profit/pin', { method: 'POST', body: JSON.stringify(payload) }),
  vipUnlock: (pin) => request('/customer-profit/unlock', { method: 'POST', body: JSON.stringify({ pin }) }),
  vipProfitList: (year, token) => request(`/customer-profit${year ? `?year=${encodeURIComponent(year)}` : ''}`, { headers: { 'X-Vip-Token': token || '' } }),
  vipCustomerProfit: (id, year, token) => request(`/customer-profit/${encodeURIComponent(id)}${year ? `?year=${encodeURIComponent(year)}` : ''}`, { headers: { 'X-Vip-Token': token || '' } }),
  // (2026-12-12) Claude va ChatGPT ulanishi (MCP).
  mcpAdmin: () => request('/mcp-admin'),
  mcpRevoke: (id) => request(`/mcp-admin/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  // (2026-12-12) Reklama qulfi.
  getLicense: () => request('/settings/license'),
  startFromZero: (payload) => request('/backup/reset', { method: 'POST', body: JSON.stringify(payload) }),
  // (2026-12-15) Zaxira nusxa (faqat admin).
  photosSend: () => request('/backup/photos/send', { method: 'POST', body: '{}' }),
  photosFile: (n) => request(`/backup/photos/file/${n}`),
  photosRestore: (file) => request('/backup/photos/restore', { method: 'POST', body: JSON.stringify({ file }) }),
  backupList: () => request('/backup'),
  backupCreate: () => request('/backup', { method: 'POST', body: '{}' }),
  backupSend: () => request('/backup/send', { method: 'POST', body: '{}' }),
  backupFile: (password) => request('/backup/file', { method: 'POST', body: JSON.stringify({ password }) }),
  backupDelete: (id) => request(`/backup/${id}`, { method: 'DELETE' }),
  backupCheck: (source) => request('/backup/check', { method: 'POST', body: JSON.stringify(source) }),
  backupRestore: (source, password) => request('/backup/restore', { method: 'POST', body: JSON.stringify({ ...source, password }) }),
  unlockLicense: (code) => request('/settings/license/unlock', { method: 'POST', body: JSON.stringify({ code }) }),
  // (2026-12-15) Foyda foizi jadvali; do'kon nomi, logotipi, aloqasi.
  notices: () => request('/notices'),
  eslatmalar: () => request('/eslatmalar'),
  addEslatma: (b) => request('/eslatmalar', { method: 'POST', body: JSON.stringify(b) }),
  doneEslatma: (id) => request(`/eslatmalar/${id}/done`, { method: 'POST' }),
  staffLimits: () => request('/cash-movements/staff-limits'),
  saveStaffLimits: (limits) => request('/cash-movements/staff-limits', { method: 'PUT', body: JSON.stringify({ limits }) }),
  getWallets: () => request('/settings/wallets'),
  saveWallets: (wallets, looks) => request('/settings/wallets', { method: 'PUT', body: JSON.stringify({ wallets, looks }) }),
  getPayLooks: () => request('/settings/pay-looks'),
  walletBalances: () => request('/cash-movements/wallets'),
  walletTransfer: (key, payload) => request(`/cash-movements/wallets/${key}/transfer`, { method: 'POST', body: JSON.stringify(payload) }),
  getMarkup: () => request('/settings/markup'),
  saveMarkup: (cfg) => request('/settings/markup', { method: 'PUT', body: JSON.stringify(cfg) }),
  getShop: () => request('/settings/shop'),
  getShopFull: () => request('/settings/shop/full'),
  saveShop: (payload) => request('/settings/shop', { method: 'PUT', body: JSON.stringify(payload) }),
  getPartTypes: () => request('/settings/part-types'),
  savePartTypes: (types) => request('/settings/part-types', { method: 'PUT', body: JSON.stringify({ types }) }),

  listCustomers: () => withCopy('customers', '/customers', true, copyOf('customers')),
  getCustomer: (id, old) => request(`/customers/${id}`, old ? { headers: { 'X-Arxiv': '1' } } : {}),
  createCustomer: (payload) => request('/customers', { method: 'POST', body: JSON.stringify(payload) }),
  updateCustomer: (id, payload) => request(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  unlinkCustomerTelegram: (id) => request(`/customers/${id}/telegram-unlink`, { method: 'POST' }),
  // Telegram bot (mijozlar): sozlamalar va hamma ulangan mijozlarga xabar.
  getBotSettings: () => request('/telegram/settings'),
  saveBotSettings: (payload) => request('/telegram/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  botBroadcast: (text) => request('/telegram/broadcast', { method: 'POST', body: JSON.stringify({ text }) }),
  deleteCustomer: (id) => request(`/customers/${id}`, { method: 'DELETE' }),
  restoreCustomer: (id) => request(`/customers/${id}/restore`, { method: 'POST' }),
  payDebt: (id, payload) => request(`/customers/${id}/pay`, { method: 'POST', body: JSON.stringify(payload) }),
  addOldDebt: (id, payload) => request(`/customers/${id}/old-debt`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteOldDebt: (id, saleId) => request(`/customers/${id}/old-debt/${saleId}`, { method: 'DELETE' }),
  // (1) Qarz to'lov muddatini belgilash/o'zgartirish/tozalash (due_date: null tozalaydi).
  setSaleDueDate: (customerId, saleId, due_date) =>
    request(`/customers/${customerId}/sales/${saleId}/due-date`, { method: 'PUT', body: JSON.stringify({ due_date }) }),

  listSupplierDebts: () => request('/supplier-debts'),
  supplierDebtEntries: (name) => request(`/supplier-debts/${encodeURIComponent(name)}/entries`),
  setSupplierPhone: (name, phone) => request(`/supplier-debts/${encodeURIComponent(name)}/profile`, { method: 'PUT', body: JSON.stringify({ phone }) }),
  paySupplierDebt: (payload) => request('/supplier-debts/pay', { method: 'POST', body: JSON.stringify(payload) }),
  cancelSupplierDebtPayment: (id) => request(`/supplier-debts/payments/${id}/cancel`, { method: 'POST' }),
  addSupplierOldDebt: (payload) => request('/supplier-debts/debt', { method: 'POST', body: JSON.stringify(payload) }),
  addSupplierKirim: (supplierName, payload) => request(`/supplier-debts/${encodeURIComponent(supplierName)}/kirim`, { method: 'POST', body: JSON.stringify(payload) }),
  updateSupplierDebtEntry: (id, payload) => request(`/supplier-debts/debt/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteSupplierDebtEntry: (id, body) => request(`/supplier-debts/debt/${id}`, { method: 'DELETE', body: JSON.stringify(body || {}) }),
  getKirimDocument: (id) => request(`/supplier-debts/kirim-document/${id}`),
  deleteKirimDocument: (id, body) => request(`/supplier-debts/kirim-document/${id}`, { method: 'DELETE', body: JSON.stringify(body || {}) }),
  opening: (id) => request(`/supplier-debts/openings/${id}`),
  openings: () => request('/supplier-debts/openings'),
  exchanges: () => request('/supplier-debts/exchanges'),
  settleExchange: (id, how) => request(`/supplier-debts/returns/${id}/settle`, { method: 'POST', body: JSON.stringify({ how }) }),
  // (2026-12-10) Yangi ta'minotchi (ism + telefon) va kirim etiketkalari chiqarildi belgisi.
  // (2026-12-10) Telegram Mini App va umumiy printer navbati.
  telegramLogin: (initData) => request('/auth/telegram', { method: 'POST', body: JSON.stringify({ initData }) }),
  telegramLinkCode: () => request('/auth/me/telegram-code', { method: 'POST' }),
  telegramUnlink: () => request('/auth/me/telegram', { method: 'DELETE' }),
  createPrintJob: (payload) => request('/print-jobs', { method: 'POST', body: JSON.stringify(payload) }),
  getPrintJob: (id, html = false) => request(`/print-jobs/${id}${html ? '?html=1' : ''}`),
  listPrintJobs: () => request('/print-jobs'),
  printStation: () => request('/print-jobs/station'),
  claimPrintJobs: (station, kinds) => request('/print-jobs/claim', { method: 'POST', body: JSON.stringify({ station, kinds }) }),
  finishPrintJob: (id, ok, error) => request(`/print-jobs/${id}/done`, { method: 'POST', body: JSON.stringify({ ok, error }) }),
  releasePrintJobs: (ids) => request('/print-jobs/release', { method: 'POST', body: JSON.stringify({ ids }) }),
  dismissPrintJobs: (ids) => request('/print-jobs/dismiss', { method: 'POST', body: JSON.stringify({ ids }) }),
  createSupplier: (payload) => request('/supplier-debts/supplier', { method: 'POST', body: JSON.stringify(payload) }),
  markKirimLabelsPrinted: (id) => request(`/supplier-debts/kirim-document/${id}/labels-printed`, { method: 'POST' }),
  // old — yillik arxivdagilar bilan birga.
  findSales: (p, old) => request(`/sales/find?${new URLSearchParams(p)}`, old ? { headers: { 'X-Arxiv': '1' } } : {}),
  listSales: (from, to) => request(`/sales${from && to ? `?from=${from}&to=${to}` : ''}`),
  getSale: (id) => request(`/sales/${id}`),
  // (2026-12-15) 12 soniyada javob kelmasa — kassa chekni o'zida saqlaydi
  // (client_uid tufayli server uni ikki marta yozmaydi).
  createSale: (payload) => request('/sales', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 12000, strict: true }),
  findOfflineSale: (code) => request(`/sales/offline/${encodeURIComponent(code)}`),
  // (29/39) `payload` endi { itemConditions, returnItemIds, refund } ko'rinishida
  // bo'lishi mumkin — returnItemIds bilan chekdagi faqat ba'zi mahsulotlarni
  // tanlab qaytarish, refund bilan esa mijozga naqd/karta qanday qaytarib
  // berilganini ko'rsatish mumkin (agar kerak bo'lsa).
  deleteSale: (id, payload) => request(`/sales/${id}`, { method: 'DELETE', body: JSON.stringify(payload || {}) }),
  // (Dastavka) To'lovi kutilayotgan sotuvlar va to'lovni belgilash.
  listPendingSales: () => request('/sales?pending=1'),
  // (2026-12-13) Bot-magazin buyurtmalari.
  listBotOrders: () => request('/bot-orders'),
  botOrderAlerts: () => request('/bot-orders/alerts'),
  // (2026-12-14) Claude/ChatGPT'dan kelgan kutilayotgan kirimlar.
  listPendingKirims: () => request('/pending-kirims'),
  pendingKirimAlerts: () => request('/pending-kirims/alerts'),
  getPendingKirim: (id) => request(`/pending-kirims/${id}`),
  cancelPendingKirim: (id, reason) => request(`/pending-kirims/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
  // (2026-12-20) 📊 Excel'dan kirim — Posway ichida, AI'siz.
  // (2026-12-21) Mijozga bot orqali xabar
  dueAlerts: () => request('/customers/due-alerts'),
  setCustomerShop: (id, open) => request(`/customers/${id}/shop`, { method: 'PUT', body: JSON.stringify({ open }) }),
  customerBotTemplate: (id) => request(`/customers/${id}/telegram-message`),
  sendCustomerBotMessage: (id, payload) => request(`/customers/${id}/telegram-message`, { method: 'POST', body: JSON.stringify(payload) }),
  previewImportKirim: (payload) => request('/pending-kirims/preview', { method: 'POST', body: JSON.stringify(payload) }),
  importKirim: (payload) => request('/pending-kirims/import', { method: 'POST', body: JSON.stringify(payload) }),
  saveBotShopSettings: (payload) => request('/bot-orders/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  offerBotOrder: (id, finalTotal) => request(`/bot-orders/${id}/offer`, { method: 'POST', body: JSON.stringify({ final_total: finalTotal }) }),
  rejectBotOrder: (id) => request(`/bot-orders/${id}/reject`, { method: 'POST', body: '{}' }),
  cancelBotOrder: (id, reason) => request(`/bot-orders/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
  settleSale: (id, payload) => request(`/sales/${id}/settle`, { method: 'POST', body: JSON.stringify(payload) }),
  changeSalePayment: (id, body) => request(`/sales/${id}/payment`, { method: 'POST', body: JSON.stringify(body) }),
  moveSale: (id, customer_id) => request(`/sales/${id}/customer`, { method: 'POST', body: JSON.stringify({ customer_id }) }),
  closeSaleDebt: (id, payload) => request(`/sales/${id}/close-debt`, { method: 'POST', body: JSON.stringify(payload || {}) }),

  listCashMovements: () => request('/cash-movements'),
  cashPeople: () => request('/cash-movements/people'),
  createCashMovement: (payload) => request('/cash-movements', { method: 'POST', body: JSON.stringify(payload) }),
  updateCashMovement: (id, payload) => request(`/cash-movements/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCashMovement: (id) => request(`/cash-movements/${id}`, { method: 'DELETE' }),

  dashboard: () => request('/reports/dashboard'),
  dashboardDetail: (kind) => request(`/reports/dashboard-detail/${encodeURIComponent(kind)}`),
  dailyReport: () => request('/reports/daily'),
  // (2026-12-09) Foyda hisoboti sahifadagi Dan/Gacha sanalari bo'yicha.
  profitReport: (from, to, archive) => request(`/reports/profit?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${archive ? '&arxiv=1' : ''}`),
  workStart: () => request('/work-start'),
  workStartSet: (payload) => request('/work-start', { method: 'POST', body: JSON.stringify(payload) }),
  workStartCancel: (password) => request('/work-start/cancel', { method: 'POST', body: JSON.stringify({ password }) }),
  // Umumiy (to'liq) hisobot — server PDF tayyorlab beradi, biz uni faylga
  // saqlaymiz. JSON emas, fayl qaytgani uchun request() o'rniga alohida.
  yearArchive: () => request('/year-archive'),
  yearArchiveMake: (password) => request('/year-archive', { method: 'POST', body: JSON.stringify({ password }) }),
  yearArchiveUndo: (key, password) => request('/year-archive/undo', { method: 'POST', body: JSON.stringify({ key, password }) }),
  yearReport: (year) => downloadPdf(`/year-archive/pdf/${year}`, `Posway-yillik-hisobot-${year}.pdf`),
  downloadFullReport: () => {
    const d = new Date();
    const p2 = (x) => String(x).padStart(2, '0');
    return downloadPdf('/reports/full-pdf', `Posway-umumiy-hisobot-${p2(d.getDate())}-${p2(d.getMonth() + 1)}-${d.getFullYear()}-${p2(d.getHours())}-${p2(d.getMinutes())}.pdf`);
  },


  listStockMovements: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return request(`/stock-movements${qs ? `?${qs}` : ''}`);
  },

  // (2026-12-23) Yuk puli: safar va oldindan to'lovlar.
  goodsMoney: () => request('/goods-money'),
  goodsOpen: () => request('/goods-money/open'),
  goodsAct: (method, path, body) => request(`/goods-money${path}`, { method, body: JSON.stringify(body || {}) }),

  expectedCashClose: () => request('/cash-closes/expected'),
  listCashCloses: () => request('/cash-closes'),
  createCashClose: (payload) => request('/cash-closes', { method: 'POST', body: JSON.stringify(payload) }),
  updateCashClose: (id, payload) => request(`/cash-closes/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCashClose: (id) => request(`/cash-closes/${id}`, { method: 'DELETE' }),
  // Kassa tuzatish / boshlang'ich kassa.
  listCashAdjustments: () => request('/cash-closes/adjustments'),
  adjustCash: (payload) => request('/cash-closes/adjust', { method: 'POST', body: JSON.stringify(payload) }),

  // Joylar (do'kon / ombor) va ular orasida ko'chirish.
  listLocations: (includeArchived) => (includeArchived ? request('/locations?includeArchived=1') : withCopy('locations', '/locations', true, copyOf('locations'))),
  createLocation: (payload) => request('/locations', { method: 'POST', body: JSON.stringify(payload) }),
  updateLocation: (id, payload) => request(`/locations/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  transferStock: (payload) => request('/locations/transfer', { method: 'POST', body: JSON.stringify(payload) }),
  listTransfers: () => request('/locations/transfers'),

  // (2026-12-21) Filiallar va filiallararo mol jo'natish.
  listBranches: () => request('/branches'),
  branchesSummary: () => request('/branches/summary'),
  createBranch: (name) => request('/branches', { method: 'POST', body: JSON.stringify({ name }) }),
  updateBranch: (id, payload) => request(`/branches/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  branchTransfers: () => request('/branches/transfers'),
  branchTransfersWaiting: () => request('/branches/transfers/waiting'),
  sendBranchTransfer: (payload) => request('/branches/transfers', { method: 'POST', body: JSON.stringify(payload) }),
  receiveBranchTransfer: (id, payload) => request(`/branches/transfers/${id}/receive`, { method: 'POST', body: JSON.stringify(payload) }),
  closeBranchShortage: (id, lines) => request(`/branches/transfers/${id}/shortage`, { method: 'POST', body: JSON.stringify({ lines }) }),
  branchReceived: () => request('/branches/transfers/received'),
  // (2026-12-21) Shu filialning boti, egalari, zakas guruhi.
  botStatus: () => request('/settings/bot'),
  saveBotToken: (token, force = false) => request('/settings/bot', { method: 'POST', body: JSON.stringify({ token, force }) }),
  removeBot: () => request('/settings/bot', { method: 'DELETE' }),
  botCode: (kind) => request('/settings/bot/code', { method: 'POST', body: JSON.stringify({ kind }) }),
  removeBotOwner: (id) => request(`/settings/bot/owners/${id}`, { method: 'DELETE' }),
  unlinkBotGroup: () => request('/settings/bot/group', { method: 'DELETE' }),
  saveUi: (ui) => request('/auth/me/ui', { method: 'PUT', body: JSON.stringify(ui) }),
  // (2026-12-22) Onlayn magazin va mahsulot rasmlari.
  webShop: () => request('/web-shop'),
  saveWebShop: (patch) => request('/web-shop/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  weather: () => request('/settings/weather'),
  weatherCities: () => request('/settings/weather/cities'),
  saveWeatherCity: (city) => request('/settings/weather', { method: 'PUT', body: JSON.stringify({ city }) }),
  saveOnlinePrice: (id, price) => request(`/web-shop/products/${id}/price`, { method: 'PUT', body: JSON.stringify({ price }) }),
  webShopProducts: (payload) => request('/web-shop/products', { method: 'PUT', body: JSON.stringify(payload) }),
  addProductPhoto: (id, payload) => request(`/web-shop/products/${id}/photos`, { method: 'POST', body: JSON.stringify(payload) }),
  saveWebInfo: (id, payload) => request(`/web-shop/products/${id}/info`, { method: 'PUT', body: JSON.stringify(payload) }),
  webCategories: () => request('/web-shop/categories'),
  saveWebCategories: (categories) => request('/web-shop/categories', { method: 'PUT', body: JSON.stringify({ categories }) }),
  learnCategory: (word, category) => request('/web-shop/learn', { method: 'POST', body: JSON.stringify({ word, category }) }),
  saveProductSale: (id, payload) => request(`/web-shop/products/${id}/sale`, { method: 'PUT', body: JSON.stringify(payload) }),
  addBanner: (payload) => request('/web-shop/banners', { method: 'POST', body: JSON.stringify(payload) }),
  editBanner: (id, payload) => request(`/web-shop/banners/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  saveBanners: (banners) => request('/web-shop/banners', { method: 'PUT', body: JSON.stringify({ banners }) }),
  webShopCarts: () => request('/web-shop/carts'),
  remindCart: (chat) => request(`/web-shop/carts/${chat}/remind`, { method: 'POST' }),
  setProductPhotos: (id, photos) => request(`/web-shop/products/${id}/photos`, { method: 'PUT', body: JSON.stringify({ photos }) }),
  cancelBranchTransfer: (id) => request(`/branches/transfers/${id}/cancel`, { method: 'POST' }),
};

export { getToken };
