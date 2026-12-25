// ---------------------------------------------------------------------
// (2026-12-25) ALIFBO: lotincha yozuvni kirillga yoki yangi alifboga
// (O'RQ-1184: o'→ö, g'→ğ, sh→ş, ch→ç) o'giradi. Faqat harf almashadi, ma'no emas.
//
// DIQQAT: aynan nusxasi server/lib da ham bor — test/til.mjs tekshiradi.
// ---------------------------------------------------------------------
export const SCRIPTS = [
  { key: 'lotin', name: "O'zbekcha", hint: 'Lotin' },
  { key: 'kirill', name: 'Ўзбекча', hint: 'Кирилл' },
  { key: 'yangi', name: 'Özbekça', hint: 'Yangi alifbo' },
  { key: 'rus', name: 'Русский', hint: 'Rus tili' },
];
export const isScript = (k) => SCRIPTS.some((s) => s.key === k);

const AP = "['‘’ʻʼ`´]";
// Atoqli nomlar va xizmat so'zlari hech qachon o'girilmaydi. Qo'shimchasi o'giriladi: Posway'ga → Posway'га.
const KEEP = new Set(`posway telegram instagram claude chatgpt openai google chrome windows android iphone ipad mac linux edge safari firefox yandex opera excel word pdf xlsx csv qr sms pin id ip url api ai mcp usb wi-fi wifi bluetooth render github supabase bitwarden gmail bot_ zip png jpg jpeg webp html http https www com uz gm oem b/u add custom billing connection nexia neksiya matiz damas labo spark cobalt lacetti gentra tico malibu captiva tracker onix orlando epica uzum click payme uzcard humo visa mastercard rtx xp f1 f2 f3 f4 f5 f6 f7 f8 f9 f10 f11 f12 enter esc tab ctrl shift alt delete backspace login_ mb kb gb kg_ mm cm usd uzs start menyu_ env var app_url database_url jwt_secret vite_api_base token mini app ean code128 segoe ui true false null admin admin123 kassir1 frankfurt oregon private environment repository deploy`.split(/\s+/));
// Harfma-harf emas, o'z yozilishi bor so'zlar (boshi mos kelsa yetadi).
const SPECIAL = [['yanvar', 'январь'], ['fevral', 'февраль'], ['aprel', 'апрель'], ['iyun', 'июнь'], ['iyul', 'июль'], ['sentabr', 'сентябрь'], ['oktabr', 'октябрь'], ['noyabr', 'ноябрь'], ['dekabr', 'декабрь'], ['kompyuter', 'компьютер'], ['obyekt', 'объект'], ['filtr', 'фильтр'], ['akkumulyator', 'аккумулятор'], ['original', 'оригинал'], ['aksiya', 'акция'], ['konvert', 'конверт'], ['sirk', 'цирк'], ['protsent', 'процент']];
const TWO = { sh: 'ш', ch: 'ч', yo: 'ё', yu: 'ю', ya: 'я', ye: 'е' };
const ONE = { a: 'а', b: 'б', c: 'с', d: 'д', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х', y: 'й', z: 'з' };
const isAp = (ch) => !!ch && /['‘’ʻʼ`´]/.test(ch);
const up = (s, like, all) => (like === like.toLowerCase() ? s : all ? s.toUpperCase() : s[0].toUpperCase() + s.slice(1));

function cyrWord(w) {
  const low = w.toLowerCase();
  const all = w.length > 1 && w === w.toUpperCase();
  const sp = SPECIAL.find((x) => low.startsWith(x[0]));
  if (sp) {
    const rest = w.slice(sp[0].length);
    // «dekabrda» → «декабрда», yolg'iz o'zi «декабрь».
    const head = rest && !isAp(rest[0]) ? sp[1].replace(/ь$/, '') : sp[1];
    return up(head, w[0], all) + (rest ? cyrPart(rest, false, all) : '');
  }
  return cyrPart(w, true, all);
}
function cyrPart(w, start, all) {
  let out = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    const l = c.toLowerCase();
    const n = (w[i + 1] || '').toLowerCase();
    const prev = i ? w[i - 1].toLowerCase() : '';
    if ((l === 'o' || l === 'g') && isAp(n)) { out += up(l === 'o' ? 'ў' : 'ғ', c, all); i += 1; continue; }
    if (l === 's' && isAp(n) && (w[i + 2] || '').toLowerCase() === 'h') { out += up('с', c, all) + up('ҳ', w[i + 2], all); i += 2; continue; }
    // «yo'q» — y + o', «yo» emas.
    if (TWO[l + n] && !(l === 'y' && n === 'o' && isAp(w[i + 2]))) { out += up(TWO[l + n], c, all); i += 1; continue; }
    if (l === 't' && n === 's' && /[ie]/.test((w[i + 2] || '').toLowerCase()) && prev && !/^ts[ie]?z/.test(w.slice(i).toLowerCase())) { out += up('ц', c, all); i += 1; continue; }
    if (l === 'e') { out += up((start && i === 0) || /[aeiou]/.test(prev) || isAp(prev) ? 'э' : 'е', c, all); continue; }
    if (isAp(c)) { out += 'ъ'; continue; }
    out += ONE[l] ? up(ONE[l], c, all) : c;
  }
  return out;
}
const newWord = (w) => {
  const all = w.length > 2 && w === w.toUpperCase();
  return w.replace(new RegExp(`s${AP}h`, 'gi'), (m) => `${m[0]}\u0001${m[2]}`)
    .replace(new RegExp(`o${AP}`, 'g'), 'ö').replace(new RegExp(`O${AP}`, 'g'), 'Ö').replace(new RegExp(`g${AP}`, 'g'), 'ğ').replace(new RegExp(`G${AP}`, 'g'), 'Ğ')
    .replace(/sh/g, 'ş').replace(/S[hH]/g, 'Ş').replace(/ch/g, 'ç').replace(/C[hH]/g, 'Ç').replace(/\u0001/g, all ? '' : '');
};

const WORD = /[A-Za-z][A-Za-z'‘’ʻʼ`´]*/g;
// Havola, pochta, @nom, kod va o'zgaruvchi nomlari butunligicha qoladi.
const RAW = /Add custom MCP server|https?:\/\/\S+|\S+@\S+\.\S+|@\w+|\b[\w-]+\.(?:com|uz|me|ru|org|io|net|bat|zip|xlsx|pdf)\b\S*|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|(?<=^|[\s«(])\/[a-z][\w/-]*|\{[^{}]*\}|<[^<>]*>/g;
export function convert(text, script) {
  const s = String(text ?? '');
  if (script !== 'kirill' && script !== 'yangi') return s;
  const one = (part) => part.replace(WORD, (w0, at) => {
    // Oxiridagi qo'shtirnoq vazifasidagi belgi so'zga kirmaydi: 'so'z'.
    const tail = /[^A-Za-z]+$/.exec(w0)?.[0] || '';
    const letter = tail && /[ogOG]$/.test(w0.slice(0, -tail.length)) ? tail[0] : '';
    const w = tail ? w0.slice(0, -tail.length) + letter : w0;
    const end = tail.slice(letter.length);
    const cut = w.search(/['‘’ʻʼ`´]/);
    const stem = cut > 0 ? w.slice(0, cut) : w;
    const near = part[at - 1] || '';
    if (/\d/.test(near) && stem.length < 3 && !/^(ta|da|ga|dan|si)$/i.test(stem)) return w0;
    if (KEEP.has(stem.toLowerCase())) {
      if (cut < 0) return w0;
      const suffix = w.slice(cut + 1);
      return stem + w[cut] + (script === 'kirill' ? cyrPart(suffix, false, false) : newWord(suffix)) + end;
    }
    return (script === 'kirill' ? cyrWord(w) : newWord(w)) + end;
  });
  let out = '';
  let last = 0;
  for (const m of s.matchAll(RAW)) { out += one(s.slice(last, m.index)) + m[0]; last = m.index + m[0].length; }
  return out + one(s.slice(last));
}
