// Kirim tahriri, kombo qaytishi, ikki marta bosish, tasdiq so'rash, noto'g'ri raqamlar. Javoblar qo'lda hisoblangan. node test/himoya.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const SRV=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-himoya'),P=Number(process.env.T_PORT)||4367;fs.rmSync(DIR,{recursive:true,force:true});
http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{"message_id":1}}')})}).listen(P+1000);
const srv=fork('index.js',[],{cwd:SRV,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:`http://127.0.0.1:${P+1000}`},stdio:['ignore','ignore','inherit','ipc']});process.on('exit',()=>srv.kill());
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
let tok;const raw=async(m,p,b,h={},t=tok)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{}),...h},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b),ok=x===y;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: ${x}${ok?'':` — kutilgan ${y}`}`)};
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const S=async()=>{const w=(await api('GET','/work-start')).now,s=(await api('GET','/reports/profit?from=2020-01-01&to=2099-01-01')).sheet;return{naqd:w.cash[0].amount,mol:w.stock,qarz:w.supplier_debt,net:w.net,foyda:s.profit}};
const d=async f=>{const a=await S(),r=await f(),b=await S();return[r?.s??200,Object.fromEntries(Object.keys(a).map(k=>[k,Math.round(b[k]-a[k])]).filter(x=>x[1]))]};
const mk=(x)=>api('POST','/products',{part_type:'original',costPrice:60000,sale_price:100000,quantity:0,payment_type:'boshlangich',...x}).then(r=>r.id);
const sell=(id,q,x={},h)=>raw('POST','/sales',{items:[{product_id:id,product_name:'x',quantity:q,unit_price:100000}],paid_naqd:q*100000,paid_karta:0,...x},h);
const kir=(id,q,c,pay)=>api('POST','/supplier-debts/Aziz/kirim',{items:[{product_id:id,quantity:q,unit_cost:c}],payment:{naqd:0,karta:0,nasiya:0,...pay}});
const ed=(k,b,i=0)=>d(()=>raw('PUT','/supplier-debts/debt/'+k.ids[i],b));
await api('POST','/cash-closes/adjust',{method:'naqd',actual:1000000,kind:'boshlangich'});const ali=(await api('POST','/customers',{full_name:'Ali',phone:'+998901234567'})).id;
const A=await mk({name:'Alfa',quantity:10});let k=await kir(A,5,50000,{naqd:250000});await sell(A,12);
eq('kirim narxi 50→55: 2 tasi sotilgan, foyda ham 10 000 kamayadi',await ed(k,{unit_cost:55000}),[200,{naqd:-25000,mol:15000,net:-10000,foyda:-10000}]);
eq('soni 5→3',await ed(k,{quantity:3}),[200,{naqd:110000,mol:-110000}]);
eq("sotilganidan kam bo'lmaydi",await ed(k,{quantity:1}),[400,{}]);
for(const[t,b]of[['manfiy son',{quantity:-5}],['2.5 dona',{quantity:2.5}],['0 narx',{unit_cost:0}],["noma'lum to'lov",{payment_type:'abc'}]])eq(t+' rad etiladi',await ed(k,b),[400,{}]);
const B=await mk({name:'Beta'});k=await kir(B,5,70000,{naqd:100000,nasiya:250000});
eq("aralash kirim sonini o'zgartirib bo'lmaydi",await ed(k,{quantity:5}),[400,{}]);eq('izohi yoziladi',await ed(k,{quantity:1.428571,unit_cost:70000,payment_type:'naqd',note:'a'}),[200,{}]);
eq('aralash kirim yaroqsizga chiqadi',await d(()=>raw('DELETE','/supplier-debts/debt/'+k.ids[0],{reason:'yaroqsiz'})),[200,{mol:-350000,net:-350000}]);
const B2=await mk({name:'Beta ikki'});k=await kir(B2,5,70000,{naqd:100000,nasiya:250000});eq("bir bo'lagi bekor qilinsa, hammasi bekor bo'ladi",await d(()=>raw('DELETE','/supplier-debts/debt/'+k.ids[0],{reason:'xato'})),[200,{naqd:100000,mol:-350000,qarz:-250000}]);
// kirim bekor: sotilgani boshqa partiyadan hisoblanadi
const C=await mk({name:'Gamma',quantity:10});k=await kir(C,5,50000,{naqd:250000});await sell(C,11);await api('POST','/supplier-debts/Aziz/kirim',{items:[{product_id:C,quantity:5,unit_cost:80000}],payment:{naqd:0,karta:0,nasiya:400000}});
eq('qisman sotilgan kirim bekor: 1 tasi 80 000 danga o\'tadi',await d(()=>raw('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'xato'})),[200,{naqd:250000,mol:-280000,net:-30000,foyda:-30000}]);
// kombo: ikki xil partiyadan
const D=await mk({name:'Delta',quantity:1});await kir(D,1,90000,{naqd:90000});const K=(await api('POST','/products/combo',{name:'Kombo',sale_price:200000,parts:[{product_id:D,qty_per:1},{product_id:A,qty_per:1}]})).id;await kir(A,2,60000,{naqd:120000});
const s=(await raw('POST','/sales',{items:[{product_id:K,product_name:'K',quantity:2,unit_price:200000}],paid_naqd:400000,paid_karta:0})).j.id,it=(await api('GET','/sales/'+s)).items[0].id;
const r1=await d(()=>raw('DELETE','/sales/'+s,{returnItemIds:[it],returnQuantities:{[it]:1},itemConditions:{[it]:'sellable'},refund:{naqd:200000,karta:0}}));eq('kombodan bittasi qaytdi: boylik = foyda',[r1[0],r1[1].net===r1[1].foyda,r1[1].naqd],[200,true,-200000]);
// ikki marta bosish
await sell(A,1,{paid_naqd:0,customer_id:ali});await api('POST',`/customers/${ali}/old-debt`,{amount:500000});const pay=(id)=>raw('POST',`/customers/${ali}/pay`,{amount:50000,payment_method:'naqd'},{'x-amal':id});
const two=await d(async()=>{const r=await Promise.all([pay('a1'),pay('a1')]);r.push(await pay('a1'));return{s:r.map(x=>x.s).join()}});eq('bir amal uch marta kelsa, bir marta yoziladi',[two[0],two[1].naqd],['200,200,200',50000]);
eq('boshqa amal alohida yoziladi',(await d(()=>pay('a2')))[1].naqd,50000);
eq("xato javob eslab qolinmaydi",[(await raw('POST',`/customers/${ali}/pay`,{amount:-5},{'x-amal':'a3'})).s,(await pay('a3')).s],[400,200]);
// tasdiq
const ex=(amount,h)=>raw('POST','/cash-movements',{amount,category:'Boshqa',payment_method:'naqd'},h);
const q=await ex(99000000,{'x-tasdiq':'sora'});eq("kassadan ko'p xarajat: avval so'raydi",[q.s,/Baribir yozilsinmi/.test(q.j.tasdiq)],[409,true]);
eq("so'ralganda yozilmaydi",await d(()=>ex(99000000,{'x-tasdiq':'sora'})),[409,{}]);eq("«ha» deyilsa yoziladi",(await d(()=>ex(99000000,{'x-tasdiq':'ha'})))[1].naqd,-99000000);eq("yetsa so'ramaydi",(await raw('POST','/cash-movements',{amount:10,category:'Boshqa',payment_method:'karta'},{'x-tasdiq':'ha'})).s,200);
await raw('PUT','/products/usd-rate',{rate:12000});eq("kurs 10 barobar: so'raydi",[(await raw('PUT','/products/usd-rate',{rate:120000},{'x-tasdiq':'sora'})).s,(await raw('PUT','/products/usd-rate',{rate:12500},{'x-tasdiq':'sora'})).s],[409,200]);
eq("0 narx: so'raydi",(await sell(A,1,{items:[{product_id:A,product_name:'x',quantity:1,unit_price:0}],paid_naqd:0},{'x-tasdiq':'sora'})).s,409);
// noto'g'ri raqamlar
const E=await mk({name:'Eta',quantity:5});const z=(await api('POST','/customers',{full_name:'Zokir',phone:'+998901234599'})).id;await api('DELETE','/customers/'+z);
const bad=async(t,f)=>eq(t+" rad etiladi, hech narsa o'zgarmaydi",await d(f),[400,{}]);
await bad('1.5 dona sotuv',()=>sell(E,1.5));await bad('manfiy narx',()=>sell(E,1,{items:[{product_id:E,product_name:'x',quantity:1,unit_price:-5}]}));await bad("o'chirilgan mijozga qarz",()=>sell(E,1,{paid_naqd:0,customer_id:z}));
await bad('1.5 dona kirim',()=>raw('POST','/supplier-debts/Aziz/kirim',{items:[{product_id:E,quantity:1.5,unit_cost:10000}],payment:{naqd:15000,karta:0,nasiya:0}}));await bad("noto'g'ri sanali kirim",()=>raw('POST','/supplier-debts/Aziz/kirim',{date:'abc',items:[{product_id:E,quantity:1,unit_cost:1000}],payment:{naqd:1000,karta:0,nasiya:0}}));await bad('kelajak sanali xarajat',()=>raw('POST','/cash-movements',{amount:5,category:'x',payment_method:'naqd',date_time:'2099-01-01'}));
await bad("yarim dona ko'chirish",()=>raw('POST','/locations/transfer',{from_location_id:1,to_location_id:2,items:[{product_id:E,quantity:.5}]}));const p=(await api('GET','/products')).find(x=>x.id===E);await bad('manfiy tan narx',()=>raw('PUT','/products/'+E,{...p,costPrice:-5}));await bad('1.5 dona qoldiq',()=>raw('PUT','/products/'+E,{...p,stock:{1:1.5}}));
await api('POST','/auth/users',{username:'sotuvchi',password:'Parol12345',full_name:'S',role:'kassir',permissions:['sotuv']});const t2=(await raw('POST','/auth/login',{username:'sotuvchi',password:'Parol12345'},{},null)).j.token;eq('xodimga kirim summasi berilmaydi',(await raw('GET',`/products/${A}/kirim-summary`,null,{},t2)).j,{count:2});
console.log(`\n${n-fail}/${n} to'g'ri${fail?' — XATO BOR':''}`);process.exit(fail?1:0);
