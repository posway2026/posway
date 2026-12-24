// Partiya tannarxi sinovi: javoblar qo'lda hisoblangan. Ishga tushirish: node test/partiya.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-partiya'),P=4334;fs.rmSync(DIR,{recursive:true,force:true});fs.mkdirSync(DIR,{recursive:true});
http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5994);
// Eski (partiyasiz) baza: 7 dona, 45 000 dan — yangilanganda «1-partiya» bo'lishi kerak.
fs.writeFileSync(DIR+'/shop-data.json',JSON.stringify({users:[],products:[{id:900,name:'Eski mol',part_type:'original',costPrice:45000,purchase_price:45000,sale_price:60000,quantity:7,unit:'dona'}],sales:[{id:50,total_amount:120000,subtotal_amount:120000,paid_amount:120000,paid_naqd:120000,paid_karta:0,debt_amount:0,debt_remaining:0,discount_amount:0,cost_amount:80000,margin:40000,payment_type:'naqd',created_at:'2026-12-01T05:00:00Z'}],sale_items:[{id:70,sale_id:50,product_id:900,product_name:'Eski mol',quantity:2,unit_price:60000,total_price:120000,unit_cost:40000,unit:'dona',display_quantity:2,display_unit:'dona',display_unit_price:60000}],meta:{salesMarginMigratedV1:true,paidSplitMigratedV1:true,wholeSomMigratedV1:true,shopInfoMigratedV1:true},seq:{products:900,sales:50,sale_items:70}}));
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_API_BASE:'http://127.0.0.1:5994'},stdio:['ignore','ignore','inherit','ipc']});
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
let tok,F=1;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json','x-filial':String(F),...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const ok=Math.abs(a-b)<0.02;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: kutilgan ${b}, chiqdi ${Math.round(a*100)/100}`)};
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const prod=async id=>(await api('GET','/products?includeDeleted=1')).find(p=>p.id===id);const val=async id=>{const p=await prod(id);return p.quantity>0?p.cost_avg*p.quantity:0};
const lay=async id=>(await prod(id)).cost_layers.map(l=>`${l.q}×${Math.round(l.c)}`).join(' ');
const mk=async(name,q,c,s=300000)=>(await api('POST','/products',{name,part_type:'original',costPrice:c,sale_price:s,quantity:q,payment_type:'boshlangich'})).id;
const kir=(id,q,c,x={})=>api('POST','/supplier-debts/Aziz/kirim',{items:[{product_id:id,quantity:q,unit_cost:c,...x}],payment:{naqd:0,karta:0,nasiya:x.total??q*c}});
const sell=(id,q,x={})=>api('POST','/sales',{items:[{product_id:id,product_name:'m',quantity:q,unit_price:300000}],paid_naqd:q*300000,paid_karta:0,...x});
const chek=async id=>(await api('GET','/sales/'+id));
const str=(t,a,b)=>{n++;const ok=a===b;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: kutilgan «${b}», chiqdi «${a}»`)};

console.log('\n— Labavoy: 10×200 000 + 15×180 000');
let a=await mk('Labavoy A',10,200000);await kir(a,15,180000);eq('ombor qiymati',await val(a),4700000);str('partiyalar',await lay(a),'10×200000 15×180000');
let s=await sell(a,10);eq('10 ta sotildi, tannarx',(await chek(s.id)).sale.cost_amount,2000000);eq('foyda',(await chek(s.id)).sale.margin,1000000);
s=await sell(a,15);eq('qolgan 15 tasi',(await chek(s.id)).sale.cost_amount,2700000);eq('qoldiq qiymati',await val(a),0);
let b=await mk('Labavoy B',10,200000);await kir(b,15,180000);s=await sell(b,12);eq('bir chekda 12 ta',(await chek(s.id)).sale.cost_amount,2360000);str('qoldi',await lay(b),'13×180000');
await api('DELETE','/sales/'+s.id,{refund:{naqd:3600000,karta:0}});str("to'liq qaytdi, o'z partiyasiga",await lay(b),'10×200000 15×180000');
s=await sell(b,12,{payment_pending:true,delivery:{address:'x'},paid_naqd:0});let g=await chek(s.id);await api('POST',`/sales/${s.id}/settle`,{paid_naqd:9*300000,adjust:{items:[{id:g.items[0].id,display_quantity:9,display_unit_price:300000}]}});
eq('12 tadan 3 tasi qaytdi, tannarx',(await chek(s.id)).sale.cost_amount,1800000);eq('omborda',(await prod(b)).quantity,16);str('partiyalar',await lay(b),'1×200000 15×180000');
await api('DELETE','/sales/'+s.id,{refund:{naqd:2700000,karta:0}});str('qolgani ham qaytdi',await lay(b),'10×200000 15×180000');
s=await sell(b,25);eq('hammasi (25) sotildi',(await chek(s.id)).sale.cost_amount,4700000);

console.log('\n— Kirimni bekor qilish va tahrirlash');
let c=await mk('Bekor',10,200000);await kir(c,15,180000);await sell(c,4);let e=(await api('GET','/supplier-debts/Aziz/entries'));const find=async(id)=>{const x=await api('GET','/supplier-debts/Aziz/entries');const l=(Array.isArray(x)?x:x.debts||x.entries||x.documents).flatMap(y=>y.items||[y]);return l.filter(y=>y.product_id===id).at(-1)};
let en=await find(c);await api('DELETE','/supplier-debts/debt/'+en.id);str('kirim bekor: faqat yangi partiya chiqdi',await lay(c),'6×200000');eq('oxirgi tannarx qaytdi',(await prod(c)).costPrice,200000);
let d=await mk('Tahrir',10,200000);await kir(d,15,180000);en=await find(d);await api('PUT','/supplier-debts/debt/'+en.id,{quantity:12,unit_cost:190000,payment_type:'nasiya'});str("tahrir: eskisi o'zgarmadi",await lay(d),'10×200000 12×190000');
const pd=await prod(d);await api('PUT','/products/'+d,{...pd,costPrice:195000,stock:undefined,quantity:undefined});str('oynada tannarx tuzatildi: oxirgi partiya',await lay(d),'10×200000 12×195000');

console.log("\n— Yo'qolgan, topilgan, ko'chirish, ta'minotchiga qaytarish");
let f=await mk('Yoqol',3,100000);await kir(f,5,80000);const L=(await api('GET','/locations')).locations;let r=await api('POST',`/products/${f}/adjust-stock`,{location_id:L[0].id,actual_qty:4,reason:'yoqolgan'});eq("4 ta yo'qoldi, qiymati",r.loss.total_cost,380000);eq('ombor qiymati',await val(f),320000);
await api('POST',`/products/losses/${r.loss.id}/found`,{});eq('topildi, ombor qiymati',await val(f),700000);
await api('POST','/locations/transfer',{from_location_id:L[0].id,to_location_id:L[1].id,items:[{product_id:f,quantity:5}]});eq("ko'chirish qiymatga tegmadi",await val(f),700000);
let h=await mk('Qaytar',4,100000);await kir(h,4,80000);let sr=await api('POST','/supplier-debts/Aziz/return',{items:[{product_id:h,source:'stock',quantity:2,unit_cost:80000}],refund:{keep:true}});str('80 000 lik partiyadan qaytdi',await lay(h),'4×100000 2×80000');await api('POST',`/supplier-debts/returns/${sr.id}/cancel`,{});str('bekor qilindi',await lay(h),'4×100000 4×80000');

console.log('\n— Kombo');
let k1=await mk('Moy',2,50000,80000);await kir(k1,5,60000);let k2=await mk('Filtr',9,10000,20000);const ko=await api('POST','/products/combo',{name:'Kombo',sale_price:90000,parts:[{product_id:k1,qty_per:1},{product_id:k2,qty_per:1}]});
s=await api('POST','/sales',{items:[{product_id:ko.id,product_name:'K',quantity:3,unit_price:90000}],paid_naqd:270000,paid_karta:0});eq('3 kombo: 2×50 + 1×60 + 3×10 ming',(await chek(s.id)).sale.cost_amount,190000);
await api('DELETE','/sales/'+s.id,{refund:{naqd:270000,karta:0}});str("kombo qaytdi: moy o'z partiyalariga",await lay(k1),'2×50000 5×60000');str('filtr',await lay(k2),'9×10000');

console.log("\n— O'ng/chap (komplekt)");
let q=await mk('Fara',1,100000);await kir(q,1,140000);const kt=await api('PUT',`/products/${q}/kit`,{parts:[{name:"O'ng",qty_per:1,sale_price:90000},{name:'Chap',qty_per:1,sale_price:90000}]});const [o,ch]=kt.parts.map(x=>x.product_id);
s=await api('POST','/sales',{items:[{product_id:o,product_name:'o',quantity:1,unit_price:90000}],paid_naqd:90000,paid_karta:0});eq("o'ng 1-komplektdan",(await chek(s.id)).sale.cost_amount,50000);
s=await api('POST','/sales',{items:[{product_id:o,product_name:'o',quantity:1,unit_price:90000}],paid_naqd:90000,paid_karta:0});eq("o'ng 2-komplektdan",(await chek(s.id)).sale.cost_amount,70000);eq('qolgan ikkita chap',await val(ch),120000);

console.log('\n— Dollar');
await api('PUT','/products/usd-rate',{rate:12000});let u=await mk('Dollar',5,100000);await kir(u,5,0,{cost_currency:'USD',cost_usd:10,total:600000});str('10$ × 12 000',await lay(u),'5×100000 5×120000');await api('PUT','/products/usd-rate',{rate:12500});str("kurs o'zgardi: faqat dollarlik partiya",await lay(u),'5×100000 5×125000');

console.log('\n— Filialga');
const br=(await api('POST','/branches',{name:'Buxoro'})).id;let t=await mk('Filialga mol',3,100000);await kir(t,5,80000);const T=await api('POST','/branches/transfers',{to_branch_id:br,items:[{product_id:t,quantity:5}]});str("jo'natganda qoldi",await lay(t),'3×80000');
F=br;await api('POST',`/branches/transfers/${T.id}/receive`,{lines:[{received:4}]});const np=(await api('GET','/products'))[0];eq('filialda qiymati',np.cost_avg*4,380000);F=1;await api('POST',`/branches/transfers/${T.id}/shortage`,{lines:[{index:0,found:1}]});eq('kam kelgani topildi',await val(t),320000);

console.log('\n— Eski mol (yangilanishdan oldingi)');
str('1-partiya',await lay(900),'7×45000');await api('DELETE','/sales/50',{refund:{naqd:120000,karta:0}});str("eski chek qaytdi (40 000 dan sotilgan)",await lay(900),'7×45000 2×40000');await kir(900,5,50000);s=await sell(900,8);eq('8 ta: 7×45 + 1×40 ming',(await chek(s.id)).sale.cost_amount,355000);

console.log("\n— Birlashtirish");
let m1=await mk('Mol 1',4,100000),m2=await mk('Mol 2',6,70000);await api('POST','/products/merge',{keep_id:m1,merge_id:m2});eq('qiymat saqlandi',await val(m1),820000);

{
console.log('\n— Eski partiya tugaganda narx eslatmasi');
const ended=async()=>(await api('GET','/products/batch-ended')).items.map(x=>`${x.name}:${x.old_cost}→${x.new_cost}`).join(',');
let z=await mk('Eslat',1,200000);await kir(z,4,220000);const old=(await api('GET','/products/batch-ended')).items.length;s=await sell(z,3);str('1 eski + 4 yangi, 3 tasi sotildi',(s.batches||[]).map(x=>x.name+x.new_cost).join(),'Eslat220000');eq('chek tannarxi 1 eski + 2 yangi',(await chek(s.id)).sale.cost_amount,640000);
eq('tepada turibdi',(await api('GET','/products/batch-ended')).items.length,old+1);await api('POST',`/products/${z}/batch-ended`,{});eq("«Yo'q»dan keyin yo'qoldi",(await api('GET','/products/batch-ended')).items.length,old);eq("narx o'zgarmadi",(await prod(z)).sale_price,300000);
s=await sell(z,1);str("yana sotildi, qayta so'ralmaydi",String(s.batches),'undefined');
let y=await mk('Eslat2',2,100000);await kir(y,3,120000);s=await sell(y,2);await api('DELETE','/sales/'+s.id,{refund:{naqd:600000,karta:0}});str("chek qaytdi: eslatma ham yo'q",String((await ended()).includes('Eslat2')),'false');
s=await sell(y,2);str("qayta tugadi: so'raydi",String(!!s.batches),'true');await api('POST',`/products/${y}/batch-ended`,{sale_price:350000});eq('yangi narx',(await prod(y)).sale_price,350000);eq("noto'g'ri narx",(await raw('POST',`/products/${y}/batch-ended`,{sale_price:0})).s,400);
let w=await mk('Bir xil',1,90000);await kir(w,2,90000);s=await sell(w,1);str("tannarx bir xil: so'ralmaydi",String(s.batches),'undefined');
await api('POST','/auth/users',{username:'kas',password:'Kassir123',full_name:'Kas',role:'kassir',permissions:['sotuv']});const adm=tok;
let u=await mk('Eslat3',1,50000);await kir(u,2,70000);tok=(await raw('POST','/auth/login',{username:'kas',password:'Kassir123'})).j.token;s=(await raw('POST','/sales',{items:[{product_id:u,product_name:'m',quantity:1,unit_price:300000}],paid_naqd:300000,paid_karta:0}));eq('ruxsatsiz kassir sotdi',s.s,200);str("undan so'ralmaydi",String(s.j.batches),'undefined');eq("ro'yxat ham yopiq",(await raw('GET','/products/batch-ended')).s,403);tok=adm;str('egasida chiqadi',String((await ended()).includes('Eslat3:50000→70000')),'true');
}
console.log(`\n${n-fail}/${n} to'g'ri`);srv.kill();process.exit(fail?1:0);
