// Bitta mol ikkita bo'lib ketmasligi: hamma kirim yo'li bilan. Ishga tushirish: node test/takror.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
import {findDup} from '../lib/dupMatch.js';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-takror'),P=4335;fs.rmSync(DIR,{recursive:true,force:true});
let fail=0,n=0;const ok=(t,c,x='')=>{n++;if(!c)fail++;console.log(`${c?'✓':'✗'} ${t}${c?'':' → '+JSON.stringify(x).slice(0,400)}`)};
const nusxa=S+'/../client/src/lib/dupMatch.js';if(fs.existsSync(nusxa))ok('dupMatch nusxalari bir xil',fs.readFileSync(nusxa,'utf8')===fs.readFileSync(S+'/lib/dupMatch.js','utf8'));
console.log('\n— Nom solishtirish');
const L=[{id:1,name:'Balon Cobalt',part_type:'original',brand:''},{id:2,name:'Kolodka oldi',part_type:'original',brand:'Bosch',oem_codes:['52054251']},{id:3,name:'Moy 10W40',part_type:'original'},{id:4,name:'Fara Nexia 2',part_type:'original'},{id:5,name:"O'ng oyna",part_type:'original'}];
for(const [nm,x,k,id] of [['Ballon Cobalt',{},'same',1],['балон кобальт',{},'same',1],['Balon Kobalt',{},'same',1],['BALON  COBALT',{},'same',1],['Cobalt balon',{},'similar',1],['Balon Coblt',{},'similar',1],['Balon Cobalt',{part_type:'oem'},'similar',1],['Kolodka oldi',{brand:'Febi'},'similar',2],['Kolodka oldi',{brand:'BOSCH'},'same',2],['Tormoz nakladka',{oem:'52054251-TIM'},null],['Tormoz nakladka',{oem:'52054251'},'similar',2],['Moy 10W-40',{},'same',3],['Moy 5W40',{},null],['Fara Nexia 3',{},null],['Kolodka orqa',{},null],["Chap oyna",{},null],['Balon Nexia',{},null]]){const d=findDup(L,{name:nm,...x});ok(`${nm} ${JSON.stringify(x)} → ${k||"yo'q"}`,(d?.kind||null)===k&&(!id||(d.product||d.candidates[0]).id===id),d)}
http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5995);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_API_BASE:'http://127.0.0.1:5995'},stdio:['ignore','ignore','inherit','ipc']});
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
let tok;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
tok=(await raw('POST','/auth/login',{username:'admin',password:'admin123'})).j.token;const P0=async()=>(await raw('GET','/products')).j;const by=async nm=>(await P0()).filter(p=>p.name===nm);
const mk=(b)=>raw('POST','/products',{part_type:'original',costPrice:45000,sale_price:60000,quantity:7,payment_type:'boshlangich',...b});
{const N=[{id:1,name:'Sinov partiy',part_type:'original'},{id:2,name:'Moy filtri Nexia',part_type:'original'},{id:3,name:'Kolodka oldi',part_type:'original'},{id:4,name:'Salon',part_type:'original'}];
for(const [nm,id] of [['Sinov patriya',1],['Moy fitlri Nexia',2],['Koldoka oldi',3],['Sinov kombo',null],['Moy filtri Cobalt',null],['Kolodka orqa',null],['Losan',null]]){const d=findDup(N,{name:nm,part_type:'original'});ok(`harf almashgan: ${nm}`,(d?.kind==='similar'?d.candidates[0].id:d?.product?.id??null)===id,d)}}
console.log('\n— Yangi mahsulot oynasi');
const k=(await mk({name:'Kolodka',oem_codes:'52054251',car_models:'Cobalt',brand:'Bosch'})).j.id;
let r=await mk({name:'Kollodka'});ok("«Kollodka» rad etildi",r.s===400&&r.j.duplicates?.[0].candidates[0].id===k,r);
r=await mk({name:'Kolodka · OEM XITOY',part_type:'oem',dup_ok:true});ok('Xitoyi alohida ochildi',r.s===200,r);const x=r.j.id;
r=await mk({name:'Kolodka',dup_ok:true});ok("aynan o'zi «alohida» desa ham ochilmaydi",r.s===400,r);
console.log('\n— Ta\'minotchi kirimi');
const kir=(items,pay)=>raw('POST','/supplier-debts/Aziz/kirim',{items,payment:{naqd:0,karta:0,nasiya:pay}});
r=await kir([{new_product_name:'kolodka',new_product_part_type:'original',new_product_sale_price:60000,quantity:10,unit_cost:48000}],480000);ok('yangi deb yozilgan bor mol saqlanmadi',r.s===400&&r.j.duplicates,r);ok("qoldiq o'zgarmadi",(await by('Kolodka'))[0].quantity===7);
r=await kir([{product_id:k,quantity:10,unit_cost:48000,add_oem:'96879797',add_car_models:'kobalt, Nexia'}],480000);let p=(await by('Kolodka'))[0];ok('boriga: 7 + 10 = 17',p.quantity===17,p);ok('yangi kod va model qo\'shildi',p.oem_codes.join()==='52054251,96879797'&&p.car_models==='Cobalt, Nexia',[p.oem_codes,p.car_models]);
let e=(await raw('GET','/supplier-debts/Aziz/entries')).j.debts[0];ok('hujjatda «7 + 10»',e.stock_before===7&&e.quantity===10,e);
r=await kir([{new_product_name:'Yangi filtr',new_product_part_type:'new:Turkiya',new_product_brand:'bosch',new_product_car_models:'KOBALT, Malibu',new_product_sale_price:60000,quantity:2,unit_cost:10000},{new_product_name:'yangi filtr',new_product_part_type:'new:Turkiya',new_product_sale_price:60000,quantity:3,unit_cost:12000}],56000);
p=(await P0()).filter(q=>/yangi filtr/i.test(q.name));ok('ikki qatordagi bitta yangi mol — bitta mahsulot, 5 dona',r.s===200&&p.length===1&&p[0].quantity===5,[r,p]);
const T=(await raw('GET','/settings/part-types')).j;ok("yangi tur ro'yxatga qo'shildi",T.some(t=>t.label==='Turkiya'&&t.key===p[0].part_type),T);ok('brend va model Posway yozuvida',p[0].brand==='Bosch'&&p[0].car_models==='Cobalt, Malibu',[p[0].brand,p[0].car_models]);
console.log("\n— Do'konda bor yuk");
r=await raw('POST','/products/opening-stock',{items:[{new_product_name:'Kolodka',new_product_part_type:'original',quantity:1,unit_cost:1000}]});ok('takror rad etildi',r.s===400,r);
r=await raw('POST','/products/opening-stock',{items:[{product_id:x,quantity:4,unit_cost:20000}]});ok("boriga qo'shildi",r.s===200&&(await P0()).find(q=>q.id===x).quantity===11,r);
console.log('\n— Claude va Excel (oldindan tekshirish)');
const pv=async(m,o={})=>(await raw('POST','/pending-kirims/preview',{tolov:'nasiya',taminotchi:'Aziz',mahsulotlar:[{soni:3,tan_narx:20000,sotish_narxi:30000,...m}],...o})).j.items[0];
let i=await pv({nomi:'Kolodka',turi:'GM'});ok('GM → boriga, 17 ta bor',i.status==='bor'&&i.stock_now===17,i);
i=await pv({nomi:'Kolodka',turi:'B/U'});ok("turi boshqa → so'raydi (qo'shib yubormaydi)",i.status==='aniqlash',i);
i=await pv({nomi:'Kolodka',turi:'B/U',alohida:true});ok('«alohida» → nomi bilan ajraladi',i.status==='yangi'&&i.said_name==='Kolodka · B/U',i);
i=await pv({nomi:'Kollodka',holat:'yangi'});ok("«yangi» deyilsa ham so'raydi",i.status==='aniqlash',i);
i=await pv({nomi:'Tormoz nakladka',holat:'yangi',oem_kodi:'52054251'});ok('OEM kodi bir xil → so\'raydi',i.status==='aniqlash',i);
i=await pv({nomi:'Generator',turi:'Koreya'});ok('butunlay yangi mol, yangi tur',i.status==='yangi'&&i.part_type==='new:Koreya',i);
r=await raw('POST','/pending-kirims/import',{tolov:'nasiya',taminotchi:'Aziz',mahsulotlar:[{nomi:'Kolodka',turi:'GM',soni:3,tan_narx:20000}]});const o=(await raw('GET','/pending-kirims')).j.open[0];ok('kutilayotgan kirimda hozirgi qoldiq',o.items[0].stock_now===17,o.items);
console.log(`\n${n-fail}/${n} to'g'ri`);srv.kill();process.exit(fail?1:0);
