// ---------------------------------------------------------------------
// (2026-12-15) DO'KON NOMI, LOGOTIPI VA ALOQASI — bitta joydan.
// Nom va logotip meta.shop da; telefon, Telegram va kanal — bot xabarlari
// allaqachon foydalanadigan bot_settings da (ikki joyda ikki xil bo'lmasin).
// Nom yozilmagan bo'lsa Posway avvalgidek "Posway" deb ko'rinadi.
// ---------------------------------------------------------------------
import { getBotSettings, saveBotSettings } from './customerBot.js';

export function shopName(data) {
  return String(data?.meta?.shop?.name || '').trim();
}

// Kirish sahifasi ham ko'rsatadi — shuning uchun faqat nom va logotip.
export function publicShop(data) {
  return { name: shopName(data), logo: data?.meta?.shop?.logo || null };
}

export function fullShop(data) {
  const b = getBotSettings(data);
  const r = data?.meta?.print_design?.receipt || {};
  return {
    ...publicShop(data),
    suggested_name: b.shop_name_set ? b.shop_name : '',
    phone: b.contact_phone, telegram: b.contact_telegram, channel: b.channel_url,
    receipt: { name: r.shopName || '', has_logo: !!r.logo },
  };
}

// logo: undefined — o'zgarmaydi, null — olib tashlanadi, data:image — yangi.
export function saveShop(data, { name, logo, phone, telegram, channel, applyToReceipt }) {
  if (!data.meta) data.meta = {};
  const cur = data.meta.shop || {};
  data.meta.shop = { name, logo: logo === undefined ? cur.logo || null : logo };
  saveBotSettings(data, { shop_name: name, contact_phone: phone, contact_telegram: telegram, channel_url: channel });
  if (applyToReceipt) {
    const d = data.meta.print_design || {};
    const r = d.receipt || {};
    data.meta.print_design = {
      ...d,
      receipt: { ...r, shopName: name.slice(0, 60), logo: data.meta.shop.logo || r.logo || null, headerText: String(r.headerText || '').trim() ? r.headerText : String(phone || '') },
    };
  }
  return fullShop(data);
}
