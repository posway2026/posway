// ---------------------------------------------------------------------
// (2026-12-27) SERVER VA QONUN VARAG'I — do'kon pasportining bir bo'limi.
//
//  Mijozga ko'rsatiladigan varaq, shuning uchun faqat lex.uz'dagi rasmiy
//  matndan tekshirilgan gap yoziladi. «Frankfurt» degan so'z ham faqat
//  tasdiqlangandan keyin chiqadi: bazaning joyini do'konning o'zi aniqlaydi.
//  Qonun o'zgarsa: matn ham, LAW_CHECKED ham yangilanadi.
// ---------------------------------------------------------------------
export const LAW_CHECKED = '27.12.2026';
export const LAW = [
  ["⚖️ Nega qonunga to'g'ri keladi", [
    ["Faqat uch xil ma'lumot O'zbekistonda saqlanishi shart: biometrik, genetik va aloqa operatorlari abonentlariniki. Posway bularni yig'maydi.", "«Shaxsga doir ma'lumotlar to'g'risida»gi Qonun (O'RQ-547), 27¹-modda. Yangi tahriri 27.03.2026 dan kuchda (O'RQ-1125)", 'https://lex.uz/uz/docs/-8099215'],
    ["Qolgan ma'lumotni O'zbekiston «bir xil himoya qiladi» deb tan olgan davlatda saqlash mumkin.", "Shu Qonun, 27¹-modda", 'https://lex.uz/uz/docs/-8099215'],
    ["Germaniya shu davlatlar ro'yxatida: 49 tadan 10-o'rinda, cheklovsiz.", "Vazirlar Mahkamasining 29.07.2026 dagi 415-son qarori, 03.08.2026 dan kuchda", 'https://lex.uz/uz/docs/-8369688'],
    ["Davlat reyestriga O'zbekistonda saqlanishi shart bo'lgan bazalar yoziladi. Posway bazasi bu turga kirmaydi.", 'Shu Qonun, 20-modda', 'https://lex.uz/mact/-4396419'],
  ]],
  ['🔐 Posway qanday himoya qiladi', [
    ["Har do'konning bazasi alohida, boshqa do'kon uni ko'rmaydi."],
    ["Parollar bazada ochiq yozilmaydi. Egasi yangi qurilmadan kirsa, Telegram'ga kod keladi."],
    ["Har xodim faqat o'ziga ruxsat berilgan bo'limni ko'radi."],
    ["Har kecha zaxira nusxa olinadi. U egasining Telegram botiga ham boradi."],
    ["Botdagi xabarlar va botga borgan nusxa Telegram kompaniyasining serverida shifrlangan holda turadi. Telegram O'zbekiston uchun bu server qaysi davlatda ekanini e'lon qilmagan.", "Telegram maxfiylik siyosati, 4.1-band", 'https://telegram.org/privacy/eu'],
  ]],
  ["👤 Do'kon egasi nima qilishi kerak", [
    ["Mijozning faqat savdoga kerakli ma'lumotini yozadi: ismi, telefoni, xaridi.", 'Shu Qonun, 31-modda', 'https://lex.uz/mact/-4396419'],
    ["Mijoz so'rasa, u haqida nima yozilganini aytadi. Keraksiz bo'lganini o'chiradi.", 'Shu Qonun, 30 va 31-moddalar', 'https://lex.uz/mact/-4396419'],
    ["Ma'lumotga javobgar odamni tayinlaydi.", 'Shu Qonun, 31-modda', 'https://lex.uz/mact/-4396419'],
    ["Ma'lumot chetga sizib chiqsa, vakolatli davlat organiga 24 soatda xabar beradi, 72 soatda sababini yozadi.", '415-son qaror', 'https://lex.uz/uz/docs/-8369688'],
  ]],
];
export const LAW_NOTE = "Bu qonun matnidan qisqa ma'lumot, yuridik xulosa emas.";

// Baza qayerda: ulanish manzilidagi hudud nomi (parol emas). Topilmasa null.
export function dbRegion(url = process.env.DATABASE_URL) {
  let host = '';
  try { host = new URL(String(url || '')).hostname.toLowerCase(); } catch { return null; }
  return (/(?:^|[-.])([a-z]{2}-[a-z]+-\d)(?=\.)/.exec(host) || /(frankfurt|oregon|ohio|virginia|singapore)-postgres\./.exec(host))?.[1] || null;
}
const FRANKFURT = ['eu-central-1', 'frankfurt'];
export function placeOf(region, steps) {
  const db = region ? (FRANKFURT.includes(region) ? 'ok' : 'other') : steps.supabase ? 'ok' : 'wait';
  const server = steps.render ? 'ok' : 'wait';
  return { db, server, region: region || null, ok: db === 'ok' && server === 'ok' };
}
