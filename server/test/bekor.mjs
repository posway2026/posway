// Kirimni sabab bilan bekor qilish, oldindan bor mahsulot, almashtirish, qisman qaytarish, o'ng/chap tannarxi.
// Javoblar qo'lda hisoblangan. Ishga tushirish: node test/bekor.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-bekor'),P=4337;fs.rmSync(DIR,{recursive:true,force:true});
const bot=[];http.createServer((q,r)=>{let b='';q.on('data',x=>{b+=x});q.on('end',()=>{if(/sendMessage/.test(q.url))bot.push(JSON.parse(b||'{}').text||'');r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5997);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:'http://127.0.0.1:5997'},stdio:['ignore','ignore','inherit','ipc']});
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
process.on('exit',()=>srv.kill());
let tok;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b);const ok=typeof b==='number'?Math.abs(a-b)<0.02:x===y;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: ${x}${ok?'':` — kutilgan ${y}`}`)};
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const prod=async id=>(await api('GET','/products?includeDeleted=1')).find(p=>p.id===id);const lay=async id=>(await prod(id)).cost_layers.map(l=>`${l.q}×${Math.round(l.c)}`).join(' ');
const cash=async()=>{const x=await api('GET','/cash-closes/expected');return [x.cashOnHand,x.cardOnHand]};const sup=async n=>(await api('GET','/supplier-debts')).find(x=>x.supplier_name===n);
const mk=async(name,q,c,s=300000)=>(await api('POST','/products',{name,part_type:'original',costPrice:c,sale_price:s,quantity:q,payment_type:'boshlangich'})).id;
const kir=(who,id,q,c,pay,x={})=>api('POST',`/supplier-debts/${who}/kirim`,{items:[{product_id:id,quantity:q,unit_cost:c}],payment:{naqd:0,karta:0,nasiya:0,...pay},...x});
await api('POST','/cash-closes/adjust',{method:'naqd',actual:10000000,kind:'boshlangich'});

console.log('\n— Aziz misoli: 10 × 200 000, oldindan bor, lekin naqd yozilgan');
const a=await mk('damas labovoy',8,200000);eq("bosh harf",(await prod(a)).name,'Damas labovoy');
let r=await raw('POST','/supplier-debts/Aziz/kirim',{items:[{product_id:a,quantity:10,unit_cost:200000}],payment:{naqd:2000000},note:"do'konda bor yuk"});eq("izohda «bor» desa to'xtaydi",[r.s,!!r.j.opening_conflict],[400,true]);
let k=await kir('Aziz',a,10,200000,{naqd:2000000},{note:"do'konda bor yuk",paid_ok:true});eq('kassadan ayrilgan',await cash(),[8000000,0]);
await api('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'bor_edi'});eq('pul kassaga qaytdi',await cash(),[10000000,0]);eq('mahsulot joyida',(await prod(a)).quantity,18);
let e=await api('GET','/supplier-debts/Aziz/entries');eq("ta'minotchida: kirim yo'q, bekor 1, oldindan bor 1",[e.documents.length,e.cancelled.length,e.openings.length],[0,1,1]);eq('jami olingan 0',(await sup('Aziz')).total_net,0);
await new Promise(r=>setTimeout(r,200));eq('botga xabar',bot.some(t=>/bekor qilindi/.test(t)&&/2 000 000/.test(t)&&/oldindan bor edi/.test(t)),true);

console.log('\n— Xato kiritilgan');
k=await kir('Aziz',a,5,180000,{karta:400000,nasiya:500000});eq('karta va qarz',[(await cash())[1],(await sup('Aziz')).balance],[-400000,500000]);
await api('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'xato',note:'ikki marta'});eq('hammasi joyiga',[(await cash())[1],(await sup('Aziz')).balance,(await prod(a)).quantity],[0,0,18]);eq('partiyalar',await lay(a),'8×200000 10×200000');
const b=await mk('Bolt',0,1000);k=await kir('Aziz',b,10,1000,{naqd:10000});await api('POST','/sales',{items:[{product_id:b,product_name:'b',quantity:4,unit_price:2000}],paid_naqd:8000,paid_karta:0});
r=await raw('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'xato'});eq('sotilgani bor: ogohlantiradi',[r.s,r.j.short?.[0]?.have],[400,6]);
r=await raw('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'zzz'});eq('sababsiz bo\'lmaydi',r.s,400);
let c0=await cash();r=await api('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'yaroqsiz'});eq('yaroqsiz: 6 tasi chiqdi, pul qaytmadi',[r.written_off[0].quantity,(await prod(b)).quantity,...await cash()],[6,0,...c0]);

console.log("\n— Oldindan bor, ta'minotchisi yozilgan");
c0=await cash();await api('POST','/products/opening-stock',{supplier_name:'farhod',items:[{new_product_name:'fara',new_product_part_type:'original',new_product_sale_price:90000,quantity:3,unit_cost:50000}]});
e=await api('GET','/supplier-debts/Farhod/entries');eq("ro'yxatda bor, qarz yo'q",[e.openings[0]?.total,e.openings[0]?.items[0].product_name,(await sup('Farhod'))?.balance??0],[150000,'Fara',0]);eq('kassa tegmadi',await cash(),c0);eq("umumiy ro'yxat",(await api('GET','/supplier-debts/openings')).length>=3,true);

console.log('\n— Almashtirish');
const d=await mk('Generator',0,100000);await kir('Sardor',d,10,100000,{nasiya:1000000});let x=await api('POST','/supplier-debts/Sardor/return',{items:[{product_id:d,source:'stock',quantity:3,unit_cost:100000}],exchange:true});
eq('ketdi: qoldiq 7, qarz 700 000, jami olingan 700 000',[(await prod(d)).quantity,(await sup('Sardor')).balance,(await sup('Sardor')).total_net],[7,700000,700000]);eq('kutilmoqda',(await api('GET','/supplier-debts/exchanges')).length,1);
k=await kir('Sardor',d,3,100000,{nasiya:300000},{exchange_return_id:x.id});eq('keldi: hammasi joyida',[(await prod(d)).quantity,(await sup('Sardor')).balance,(await sup('Sardor')).total_net,(await api('GET','/supplier-debts/exchanges')).length],[10,1000000,1000000,0]);
r=await raw('POST',`/supplier-debts/returns/${x.id}/cancel`,{});eq('kelgandan keyin qaytarish bekor bo\'lmaydi',r.s,400);
await api('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'xato'});eq('kirim bekor: yana kutiladi',(await api('GET','/supplier-debts/exchanges')).length,1);
c0=await cash();await api('POST',`/supplier-debts/returns/${x.id}/settle`,{how:'naqd'});eq('almashtirmadi, puli naqd qaytdi',[(await cash())[0]-c0[0],(await sup('Sardor')).balance],[300000,1000000]);
await api('POST',`/supplier-debts/returns/${x.id}/cancel`,{});eq('bekor: kassa va qoldiq avvalgidek',[(await cash())[0]-c0[0],(await prod(d)).quantity,(await sup('Sardor')).balance],[0,10,1000000]);

console.log('\n— Chekdan qisman qaytarish: 12 tadan 3 tasi, 10% chegirma');
const f=await mk('Filtr',10,20000);await kir('Aziz',f,10,30000,{naqd:300000});c0=await cash();
let s=await api('POST','/sales',{items:[{product_id:f,product_name:'Filtr',quantity:12,unit_price:50000}],discount_type:'percent',discount_value:10,paid_naqd:540000,paid_karta:0});let g=await api('GET','/sales/'+s.id);eq('tannarx 10×20 000 + 2×30 000',g.sale.cost_amount,260000);
r=await raw('DELETE','/sales/'+s.id,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:13},refund:{naqd:585000}});eq("ko'p bo'lsa xato",r.s,400);
await api('DELETE','/sales/'+s.id,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:3},refund:{naqd:135000}});g=await api('GET','/sales/'+s.id);
eq('9 ta qoldi: summa, tannarx, foyda',[g.items[0].quantity,g.sale.total_amount,g.sale.cost_amount,g.sale.margin],[9,405000,180000,225000]);eq('kassa',(await cash())[0]-c0[0],405000);eq('chekda qaytgan soni va summasi',[g.sale.return_history[0].items[0].display_quantity,g.sale.return_history[0].items[0].line_total],[3,150000]);eq('ombor',await lay(f),'1×20000 10×30000');
await api('DELETE','/sales/'+s.id,{refund:{naqd:405000}});eq("qolgani ham qaytdi: hammasi noldan",[(await cash())[0]-c0[0],await lay(f)],[0,'10×20000 10×30000']);
const kg=await mk('Moy kg',10,7000);await api('PUT','/products/'+kg,{...(await prod(kg)),unit:'kg'});s=await api('POST','/sales',{items:[{product_id:kg,product_name:'Moy',quantity:2.335,unit_price:9999}],paid_naqd:Math.round(2.335*9999),paid_karta:0});g=await api('GET','/sales/'+s.id);
const p1=Math.round(2.335*9999)-Math.round((2.335-0.777)*9999);await api('DELETE','/sales/'+s.id,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:0.777},refund:{naqd:p1}});g=await api('GET','/sales/'+s.id);eq('kasr son: summa qatorga teng',g.sale.total_amount,Math.round(1.558*9999));
await api('DELETE','/sales/'+s.id,{refund:{naqd:g.sale.total_amount}});eq('0 gacha',[(await api('GET','/sales/'+s.id)).sale.total_amount,(await prod(kg)).quantity],[0,10]);

console.log("\n— O'ng/chap: komplekt 200 000, o'ng 140 000, chap 200 000");
const z=await mk('Bakavoy',3,200000,250000);let kt=await api('PUT',`/products/${z}/kit`,{parts:[{name:"Bakavoy o'ng",qty_per:1,sale_price:140000},{name:'Bakavoy chap',qty_per:1,sale_price:200000}]});eq('tavsiya: narx ulushida',kt.allocation.map(q=>q.unit_cost),[82352.94,117647.06]);
kt=await api('PUT',`/products/${z}/kit`,{parts:kt.parts.map((q,i)=>({product_id:q.product_id,name:["Bakavoy o'ng",'Bakavoy chap'][i],qty_per:1,sale_price:[140000,200000][i],cost_share:100000}))});eq('teng bo\'lindi',kt.allocation.map(q=>q.unit_cost),[100000,100000]);
eq('ekranda chap birinchi, o\'ng ikkinchi',(await api('GET','/products')).find(p=>p.id===z).kit_parts_info.map(k=>k.name),['Bakavoy chap',"Bakavoy o'ng"]);
const [ong,chap]=kt.parts.map(q=>q.product_id);const sellp=async(id,q,p)=>(await api('GET','/sales/'+(await api('POST','/sales',{items:[{product_id:id,product_name:'x',quantity:q,unit_price:p}],paid_naqd:q*p,paid_karta:0})).id)).sale.margin;
await kir('Aziz',chap,2,130000,{naqd:260000});eq('alohida kelgan chap birinchi, 130 000 dan',await sellp(chap,1,200000),70000);eq('ikkinchisi ham',await sellp(chap,1,200000),70000);eq('tugadi: komplektdan, 100 000 dan',await sellp(chap,1,200000),100000);
eq("qoldiq: komplekt 2, o'ng 1, chap 0",[(await prod(z)).quantity,(await prod(ong)).quantity,(await prod(chap)).quantity],[2,1,0]);eq("o'ng 140 000",await sellp(ong,1,140000),40000);eq('komplekt 250 000',await sellp(z,1,250000),50000);
await kir('Aziz',chap,1,125000,{naqd:125000});eq('yana alohida chap keldi',await sellp(chap,1,200000),75000);
console.log('\n— Almashtirish eslatmasi: kuniga 4 marta');
await api('POST','/supplier-debts/Sardor/return',{items:[{product_id:d,source:'stock',quantity:1,unit_cost:100000}],exchange:true});await new Promise(r=>setTimeout(r,1200));srv.kill();await new Promise(r=>setTimeout(r,400));
Object.assign(process.env,{DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:'http://127.0.0.1:5997'});
const w=await import('../lib/goodsMoneyWatch.js');const at=h=>Date.parse('2027-01-05T00:00:00+05:00')+h*36e5;let sent=[];for(const h of [8,9.9,10.1,10.5,12.9,13.2,16,18,19.5,20.9,21.5])if(await w.runExchangeNotices(at(h)))sent.push(h);
eq('yuborilgan soatlar',sent,[10.1,13.2,16,19.5]);eq('matni',/Generator — 1 dona/.test(bot.at(-1)),true);
console.log(`\n${n-fail}/${n} to'g'ri`);srv.kill();process.exit(fail?1:0);
