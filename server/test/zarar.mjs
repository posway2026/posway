// Zarar qatori: «Foyda» o'zgarmaydi, zarar tagida alohida. Javoblar qo'lda hisoblangan. node test/zarar.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-zarar'),P=Number(process.env.T_PORT)||4363;fs.rmSync(DIR,{recursive:true,force:true});
http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{"message_id":1}}')})}).listen(P+1000);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:`http://127.0.0.1:${P+1000}`},stdio:['ignore','ignore','inherit','ipc']});
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
process.on('exit',()=>srv.kill());
let tok;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b);const ok=x===y;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: ${x}${ok?'':` — kutilgan ${y}`}`)};
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const day=new Date(Date.now()+5*36e5).toISOString().slice(0,10);
const Z=async(x='')=>{const s=(await api('GET',`/reports/profit?from=${day}&to=${day}${x}`)).sheet;return[s.profit,Object.fromEntries(s.loss.rows.map(r=>[r.key,r.amount])),s.loss.total,s.loss.left]};
const net=async()=>(await api('GET','/work-start')).now.net;
const sell=(q,x)=>api('POST','/sales',{items:[{product_id:A,product_name:'Bamper',quantity:q,unit_price:100000}],payment_type:x.customer_id?'qarz':'naqd',paid_naqd:0,paid_karta:0,...x});
const qty=async()=>(await api('GET','/products')).find(p=>p.id===A).stock[1];
const out=async reason=>api('POST',`/products/${A}/adjust-stock`,{location_id:1,actual_qty:await qty()-1,reason});
const back=async(id,cond,refund)=>{const i=(await api('GET','/sales/'+id)).items;return api('DELETE','/sales/'+id,{returnItemIds:i.map(x=>x.id),itemConditions:Object.fromEntries(i.map(x=>[x.id,cond])),refund})};
await api('POST','/cash-closes/adjust',{method:'naqd',actual:1000000,kind:'boshlangich'});
const A=(await api('POST','/products',{name:'Bamper',part_type:'original',costPrice:60000,sale_price:100000,quantity:20,payment_type:'boshlangich'})).id;
const ali=(await api('POST','/customers',{full_name:'Ali',phone:'+998901234567'})).id;
await api('POST',`/customers/${ali}/old-debt`,{amount:200000});const n0=await net();
eq("zarar yo'q: qator chiqmaydi",await Z(),[0,{},0,0]);
await sell(9,{paid_naqd:900000});const l=await out('yoqolgan');
eq("9 sotildi, 1 yo'qoldi: foyda 360 000 turadi",await Z(),[360000,{yoqolgan:60000},60000,300000]);
await out('yaroqsiz');eq('yana 1 yaroqsiz',await Z(),[360000,{yaroqsiz:60000,yoqolgan:60000},120000,240000]);
const s1=(await sell(1,{paid_naqd:100000})).id;await back(s1,'defective',{naqd:100000,karta:0});
eq("sotilgani yaroqsiz qaytdi: foyda 0 ga, zarar 60 000",await Z(),[360000,{yaroqsiz:60000,qaytgan:60000,yoqolgan:60000},180000,180000]);
const s2=(await sell(1,{paid_naqd:100000})).id;await back(s2,'sellable',{naqd:100000,karta:0});eq("butun qaytsa zarar yo'q",(await Z())[2],180000);
await api('POST',`/products/losses/${l.loss.id}/found`,{quantity:1});
eq("yo'qolgani topildi",await Z(),[360000,{yaroqsiz:60000,qaytgan:60000,yoqolgan:60000,topildi:-60000},120000,240000]);
const c=(await api('GET','/cash-closes/expected')).cashOnHand;
await api('POST','/cash-closes/adjust',{method:'naqd',actual:c-10000,kind:'tuzatish',note:'kam chiqdi'});eq('kassada 10 000 kam',(await Z())[1].kassa,10000);
await api('POST','/cash-closes/adjust',{method:'naqd',actual:c-7000,kind:'tuzatish',note:'3000 topildi'});eq('3 000 topildi: 7 000 qoladi',(await Z())[1].kassa,7000);
await api('POST',`/customers/${ali}/pay`,{amount:50000,payment_method:'naqd'});
const os1=JSON.parse(fs.readFileSync(fs.readdirSync(DIR).filter(f=>f.endsWith('.json')).map(f=>path.join(DIR,f)).find(f=>/"sales"/.test(fs.readFileSync(f,'utf8'))),'utf8')).sales.find(s=>s.is_manual_debt);
await api('POST',`/sales/${os1.id}/close-debt`,{});eq("eski qarzning to'lanmagan 150 000 si kechildi",(await Z())[1].kechilgan,150000);
const z=await Z();eq('hammasi',[z[0],z[2],z[3]],[360000,277000,83000]);
eq("boylik o'zgarishi = zarardan keyin qolgani",await net()-n0,z[3]);
// yaroqsizni ta'minotchi qaytarib oldi
await api('POST','/supplier-debts/debt',{supplier_name:'Aziz',amount:600000});const n1=await net();
const mk=await raw('POST','/supplier-debts/Aziz/return',{items:[{product_id:A,source:'loss',source_id:2,quantity:1,unit_cost:60000}],refund:{naqd:0,karta:0}});
eq("ta'minotchi qabul qildi",[mk.s,(await Z())[1].taminotchi,await net()-n1],[200,-60000,60000]);
// ish boshlash kuni
const seen=await api('GET','/work-start');await api('POST','/work-start',{password:'admin123',actual:Object.fromEntries(seen.now.cash.map(x=>[x.key,x.drawer-(x.key==='naqd'?5000:0)])),seen:seen.seen});
eq("ish boshlangach 0 dan, pul farqi ham arxivda",await Z(),[0,{},0,0]);const ar=await Z('&arxiv=1');eq('arxivda hammasi turadi',[ar[0],ar[2]],[360000,277000-60000+5000]);
await out('yaroqsiz');eq('yangi zarar yangi hisobda',await Z(),[0,{yaroqsiz:60000},60000,-60000]);
// mijozsiz qarz
const q0=await qty();const r=await raw('POST','/sales',{items:[{product_id:A,product_name:'B',quantity:1,unit_price:100000}],payment_type:'qarz',paid_naqd:0,paid_karta:0});
eq("mijozsiz qarzga sotilmaydi, qoldiq joyida",[r.s,r.j.error,await qty()],[400,'Qarzga sotish uchun mijozni tanlang',q0]);
eq('mijoz bilan sotiladi',(await raw('POST','/sales',{items:[{product_id:A,product_name:'B',quantity:1,unit_price:100000}],customer_id:ali,payment_type:'qarz',paid_naqd:0,paid_karta:0})).s,200);
console.log(`\n${n-fail}/${n} to'g'ri${fail?' — XATO BOR':''}`);process.exit(fail?1:0);
