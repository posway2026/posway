// (2026-12-07) Xodimlar uchun ruxsatlar (35-band).
//
// Har bir xodimda `permissions` ro'yxati bo'ladi — u qaysi amallarni
// bajara olishini belgilaydi. Admin (do'kon egasi) har doim HAMMA narsaga
// ruxsatli. Agar xodimda `permissions` hali yo'q bo'lsa (eski yozuvlar),
// uning roli bo'yicha tayyor to'plam ishlatiladi.
//
// Muhim: tekshiruv SERVERDA ham qilinadi — sahifada tugma yashirilgani
// yetarli emas, chunki so'rovni to'g'ridan-to'g'ri ham yuborish mumkin.

export const PERMISSION_GROUPS = [
  {
    title: 'Savdo',
    items: [
      { key: 'sotuv', label: 'Sotuv qilish (kassa), dastavka to\'lovini belgilash' },
      { key: 'chegirma', label: 'Chegirma berish, narxni pasaytirib sotish' },
      { key: 'nasiya', label: 'Qarzga (nasiya) sotish' },
      { key: 'qaytarish', label: 'Qaytarish (vozvrat) qilish' },
    ],
  },
  {
    title: 'Mijozlar va qarz',
    items: [
      { key: 'mijoz_tahrir', label: "Mijoz qo'shish, tahrirlash, qarz muddatini o'zgartirish" },
      { key: 'qarz_tolov', label: "Mijozdan qarz to'lovini qabul qilish" },
      { key: 'eski_qarz', label: 'Eski qarzni qo\'lda yozish' },
      { key: 'qarz_yopish', label: "Qarzni kechish / yopish, mijozni o'chirish" },
    ],
  },
  {
    title: 'Ombor',
    items: [
      { key: 'mahsulot_tahrir', label: "Mahsulot qo'shish, tahrirlash, narx o'zgartirish, etiketka" },
      { key: 'mahsulot_ochirish', label: "Mahsulotni o'chirish / tiklash" },
      { key: 'kirim', label: 'Yuk kirim qilish (ta\'minotchidan, boshlang\'ich qoldiq)' },
      { key: 'kirim_bekor', label: "Kirimni tahrirlash / o'chirish, ta'minotchi to'lovini bekor qilish" },
      { key: 'kochirish', label: "Ko'chirish (ombor ↔ do'kon) va boshqa filialga mahsulot jo'natish" },
      { key: 'qoldiq_tuzatish', label: "Qoldiqni tuzatish: yaroqsiz / yo'qolgan chiqarish, topildi" },
    ],
  },
  {
    title: 'Moliya',
    items: [
      { key: 'kassa_harakat', label: 'Kassa harakati (xarajat va boshqa pul) yozish' },
      { key: 'kassa_ochirish', label: "Kassa yozuvlarini tahrirlash / o'chirish" },
      { key: 'kassa_yopish', label: 'Kunlik kassani yopish' },
      { key: 'kassa_tuzatish', label: "Kassani tenglash (boshlang'ich kassa / tuzatish)" },
      { key: 'taminotchi_tolov', label: "Ta'minotchiga pul to'lash" },
      { key: 'hisobot', label: "Tan narx, foyda va hisobotlarni ko'rish" },
    ],
  },
  {
    title: 'Xavfsizlik',
    items: [
      { key: 'orqa_sana', label: "O'tgan (yoki boshqa) sana bilan yozish" },
    ],
  },
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));

export const ROLE_PRESETS = {
  kassir: ['sotuv', 'nasiya', 'qaytarish', 'mijoz_tahrir', 'qarz_tolov', 'kassa_harakat', 'kassa_yopish'],
  omborchi: ['mahsulot_tahrir', 'kirim', 'kochirish'],
  admin: [...ALL_PERMISSIONS],
};

export function cleanPermissions(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((k) => ALL_PERMISSIONS.includes(k)))];
}

export function userPermissions(user) {
  if (!user) return [];
  if (user.role === 'admin') return [...ALL_PERMISSIONS];
  if (Array.isArray(user.permissions)) return cleanPermissions(user.permissions);
  return [...(ROLE_PRESETS[user.role] || [])];
}

export function hasPerm(user, key) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Array.isArray(user.permissions) && user.permissions.includes(key);
}

// Sana bugungi (Toshkent vaqti bo'yicha) kundan boshqa kunmi?
// Bo'sh sana — "hozir" degani, demak orqa sana emas.
const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' });
// Faqat sana ("2026-12-07") bo'lsa — kun solishtiriladi. Sana+soat bo'lsa
// (kassa harakati) — vaqt mintaqasi farqi chalg'itmasligi uchun "hozirdan
// 12 soatdan ko'p farq qiladimi" deb tekshiriladi.
export function isOtherDay(value) {
  if (value === undefined || value === null || value === '') return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return DAY_FMT.format(d) !== DAY_FMT.format(new Date());
  }
  return Math.abs(d.getTime() - Date.now()) > 12 * 3600 * 1000;
}

export const NO_PERM_ERROR = 'Bu amal uchun sizda ruxsat yo\'q. Do\'kon egasidan so\'rang.';
