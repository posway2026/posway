// Alifbo: kirill va yangi. node test/til.mjs
import fs from 'fs';import path from 'path';import {fileURLToPath} from 'url';import {execFileSync} from 'child_process';import {convert} from '../lib/alifbo.js';import {makeTil} from '../lib/tilMatn.js';import {searchList,skeleton} from '../lib/searchText.js';import {findDup} from '../lib/dupMatch.js';
const R=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');let n=0,fail=0;const eq=(t,a,b)=>{n++;const ok=JSON.stringify(a)===JSON.stringify(b);if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}${ok?'':`: kutilgan ${JSON.stringify(b)}, chiqdi ${JSON.stringify(a)}`}`)};
for(const f of ['alifbo.js','tilMatn.js','tilRus.json','tilRoyxat.json','searchText.js','dupMatch.js'])eq(`${f}: ikki nusxa bir xil`,fs.readFileSync(`${R}/client/src/lib/${f}`,'utf8')===fs.readFileSync(`${R}/server/lib/${f}`,'utf8'),true);
let fresh='Yangi';try{fresh=execFileSync('node',[`${R}/client/scripts/til-royxat.mjs`,'--tekshir'],{encoding:'utf8'}).trim()}catch(e){fresh=e.stdout}eq("yozuvlar ro'yxati koddagi bilan bir xil",fresh,'Yangi');
for(const [a,k,y] of [["Do'kon egasi","Дўкон эгаси","Dökon egasi"],["Yo'q, shu tursin","Йўқ, шу турсин","Yöq, şu tursin"],["YO'Q","ЙЎҚ","YÖQ"],["Ta'minotchi g'ishti","Таъминотчи ғишти","Ta'minotçi ğişti"],["Is'hoq","Исҳоқ","Ishoq"],["25-dekabr","25-декабрь","25-dekabr"],["yetkazib, elektr","етказиб, электр","yetkazib, elektr"],["Posway'ga kirish","Posway'га кириш","Posway'ga kiriş"],["https://t.me/shop va /menyu","https://t.me/shop ва /menyu","https://t.me/shop va /menyu"]]){eq(a+' → kirill',convert(a,'kirill'),k);eq(a+' → yangi',convert(a,'yangi'),y)}
const d=JSON.parse(fs.readFileSync(`${R}/server/lib/tilRoyxat.json`,'utf8'));const k=makeTil(d,'kirill'),y=makeTil(d,'yangi');
for(const s of ['Damas bokovoy oyna','Nexia labovoy butilka chap','Aziz aka','Shuhrat Choriyev','Motor moyi 5w30','Fara 2 ta teshik',"Do'stlik ko'chasi 5-uy",'Yangi oyna']){eq(`nom o'zgarmaydi: ${s}`,[k(s),y(s)],[s,s])}
eq('raqam va birlik',[k("180 000 so'm"),k('5 dona'),y("180 000 so'm")],['180 000 сўм','5 дона','180 000 söm']);eq("bo'sh joylar saqlanadi",k("  so'm "),'  сўм ');eq('lotin tegilmaydi',makeTil(d,'lotin')("Do'kon"),"Do'kon");
const L=[{name:'Sharovoy Nexia'},{name:'Шаровой Matiz'},{name:'Şarovoy Damas'},{name:"G'ildirak"}];for(const q of ['sharovoy','шаровой','şarovoy','ŞAROVOY'])eq(`qidiruv: ${q}`,searchList(L,q,x=>[x.name]).length,3);eq("ğildirak ↔ g'ildirak",searchList(L,'ğildirak',x=>[x.name]).length,1);eq('çoy = choy',skeleton('çoy'),skeleton('choy'));
eq("Şarovoy va Sharovoy — bitta mahsulot",findDup([{id:1,name:'Sharovoy Nexia',part_type:'original'}],{name:'Şarovoy Nexia',part_type:'original'})?.kind,'same');

console.log('\n— Ruscha');
{const D=JSON.parse(fs.readFileSync(`${R}/server/lib/tilRus.json`,'utf8'));const r=makeTil(D,'rus');const H=x=>new Set(x.match(/\{\d+\}/g)||[]);
const bad=Object.entries(D).filter(([u,v])=>[...H(v)].some(h=>!H(u).has(h))||(!u.startsWith('Kafolat: {1} kun /')&&H(u).size!==H(v).size)).map(x=>x[0]);eq("hamma bo'sh joylar tarjimada ham bor",bad,[]);
const left=d.texts.filter(x=>/[a-z][og]'|ta'|ma'/i.test(x)&&!x.startsWith("so'm mln")&&!/^Vertex/.test(x)&&r(x)===x);eq("tarjimasiz qolgan o'zbekcha yozuv yo'q",left,[]);
const mix=d.texts.filter(x=>{const o=r(x);return o!==x&&/[oOgG]['‘’]/.test(o)&&/[а-я]/.test(o)});eq('aralash gap chiqmaydi',mix,[]);
for(const s of ['Damas bokovoy oyna','Nexia labovoy butilka chap','Aziz aka','Shuhrat Choriyev','Fara 2 ta teshik',"Do'stlik ko'chasi 5-uy",'Yangi oyna',"Moydan himoya qopqog'i"])eq(`nom o'zgarmaydi: ${s}`,r(s),s);
eq('raqamlar',[r("180 000 so'm"),r('1 ta chek'),r('3 ta chek'),r('12 ta mahsulot'),r('25 dekabr')],['180 000 сум','1 чек','3 чека','12 товаров','25 декабря']);
eq("ism o'z holida",r("Hurmatli Ali, sizning 100 000 so'm qarzingizni to'lash muddati ertaga (26.12.2026) tugaydi. Iltimos, o'z vaqtida to'lang."),'Уважаемый(ая) Ali, срок оплаты вашего долга 100 000 сум истекает завтра (26.12.2026). Пожалуйста, оплатите вовремя.');}
console.log('\n— Mijozlar boti');
{const {original,sayExtra,tilOf}=await import('../lib/botTil.js');const t=tilOf('kirill');for(const b of ['🧾 Qarzim','🛒 Xaridlarim','📞 Aloqa','🛍 Magazin']){for(const s of ['kirill','yangi','rus'])eq(`tugma qaytadi: ${tilOf(s)(b)}`,original(tilOf(s)(b)),b)}
eq("oddiy qidiruv so'ziga tegmaydi",original('ойна'),'ойна');const x=sayExtra(t,{reply_markup:{inline_keyboard:[[{text:"✅ Ha, bo'ladi",callback_data:'rk:1h'}]]}});eq("tugma matni o'giriladi, buyrug'i emas",[x.reply_markup.inline_keyboard[0][0].text,x.reply_markup.inline_keyboard[0][0].callback_data],['✅ Ҳа, бўлади','rk:1h']);
eq("nomlar xabar ichida ham o'z holida",/Damas bokovoy oyna/.test(t("🔹 Damas bokovoy oyna × 2 — 200 000 so'm")),true);}
console.log(`\n${n-fail}/${n} to'g'ri`);process.exit(fail?1:0);
