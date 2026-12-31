// Kassa cheki: kun boshida + kirdi − chiqdi = bo'lishi kerak; bugungi "kun boshi" kechagi qoldiqqa teng.
// Ishga tushirish: node test/kassacheki.mjs
import os from 'os';import path from 'path';import fs from 'fs';
const DIR=path.join(os.tmpdir(),'posway-kassacheki');fs.rmSync(DIR,{recursive:true,force:true});const P=4348;
Object.assign(process.env,{LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:''});
await import('../index.js');const {readData,writeData}=await import('../db/store.js');
let tok,n=0,fail=0;const api=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});const j=await r.json().catch(()=>({}));if(r.status!==200&&r.status!==201)throw new Error(m+p+r.status+JSON.stringify(j));return j};
const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b);if(x!==y)fail++;console.log(`${x===y?'✓':'✗'} ${t}${x===y?'':`: ${x} — kutilgan ${y}`}`)};
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const a=(await api('POST','/products',{name:'Bamper',part_type:'original',costPrice:60000,sale_price:100000,quantity:100,payment_type:'boshlangich'})).id;const c=(await api('POST','/customers',{full_name:'Ali',phone:'+998901234567'})).id;
const sale=(q,x)=>api('POST','/sales',{items:[{product_id:a,product_name:'Bamper',quantity:q,unit_price:100000}],paid_naqd:0,paid_karta:0,...x});
const close=async(d=0)=>{const e=await api('GET','/cash-closes/expected');const r=await api('POST','/cash-closes',{actual_naqd:e.drawer.naqd+d});const y=r.day.cash;eq('  tenglama yopiladi',[y.start+y.rows.reduce((s,x)=>s+x.amount,0),y.end-y.away],[y.end,r.expected_naqd]);const h=await api('GET','/reports/dashboard');eq('  savdo Bosh sahifadagi bilan bir xil',[r.day.sales.total,r.day.sales.count],[h.todaySales.total,h.todaySales.count]);const s=r.day.sales;eq("  to'lov turlari jamiga teng",s.naqd+s.karta+s.qarz+s.old+s.qr.reduce((z,w)=>z+w.amount,0),s.total);return r};
const R=(r)=>Object.fromEntries(r.day.cash.rows.map(x=>[x.label,x.amount]));
console.log('— 1-kun');
await api('POST','/cash-closes/adjust',{method:'naqd',actual:500000,kind:'boshlangich'});
const s1=(await sale(3,{paid_naqd:300000})).id;const s2=(await sale(2,{paid_naqd:200000})).id;const s3=(await sale(4,{customer_id:c,paid_naqd:100000})).id;await sale(1,{payment_type:'karta',paid_karta:100000});await sale(1,{payment_type:'karta',paid_karta:100000,paid_qr:{uzum:100000}});
await api('POST','/cash-movements',{amount:50000,category:'Tushlik',payment_method:'naqd'});
let r=await close();eq('kun boshi 0, qatorlar',[r.day.cash.start,R(r)],[0,{'Savdodan':600000,'Xarajatlar':-50000,'Kassa tuzatish':500000}]);eq('savdo qatorlari',r.day.sales,{count:5,total:1100000,naqd:600000,karta:100000,qr:[{name:'Uzum Bank',amount:100000}],qarz:300000,old:0});
const items=async(id)=>(await api('GET','/sales/'+id)).items;
const s4=(await sale(2,{paid_naqd:200000})).id;await api('DELETE','/sales/'+s4,{returnItemIds:[(await items(s4))[0].id],returnQuantities:{[(await items(s4))[0].id]:1},refund:{naqd:100000,karta:0}});
r=await close(-10000);eq("bugungi chekning qaytgani ikki marta ayrilmaydi",[R(r)['Savdodan'],R(r)['Mijozga qaytarildi']||0,r.difference],[700000,0,-10000]);
const endDay=r.day.cash.end;
// Hamma sanani bir kun orqaga suramiz
{const d=readData();const back=(o)=>{for(const k of Object.keys(o)){const v=o[k];if(typeof v==='string'&&/^\d{4}-\d\d-\d\dT/.test(v))o[k]=new Date(Date.parse(v)-864e5).toISOString();else if(v&&typeof v==='object')back(v)}};for(const k of ['sales','cash_movements','debt_payments','supplier_debt_payments','cash_adjustments','cash_closes'])back(d[k]||[]);writeData(d)}
console.log('— 2-kun');r=await close();eq("hech narsa bo'lmagan kun",[r.day.cash.start,r.day.cash.rows,r.day.sales.count],[endDay,[],0]);
await sale(1,{paid_naqd:100000});await api('POST',`/customers/${c}/pay`,{amount:120000,payment_method:'naqd'});
r=await close();eq("savdo va qarz to'lovi",[r.day.cash.start,R(r)],[endDay,{'Savdodan':100000,"Qarz to'lovlari":120000}]);
await api('DELETE','/sales/'+s1,{returnItemIds:[(await items(s1))[0].id],returnQuantities:{[(await items(s1))[0].id]:1},refund:{naqd:100000,karta:0}});
r=await close();eq('eski chek qaytsa kun boshi siljimaydi',[r.day.cash.start,R(r)['Mijozga qaytarildi']],[endDay,-100000]);
await api('POST',`/sales/${s2}/payment`,{paid_naqd:0,paid_karta:200000,confirm:true});
r=await close();eq("eski chekning to'lovi kartaga o'zgarsa",[r.day.cash.start,R(r)["Eski chek to'lovi o'zgardi"]],[endDay,-200000]);
await api('POST','/cash-movements',{amount:30000,category:'Svet',payment_method:'naqd'});await api('POST','/cash-movements',{amount:30000,category:'Svet',payment_method:'karta'});await api('POST','/cash-closes/adjust',{method:'naqd',actual:r.expected_naqd-40000,kind:'tuzatish',note:'sinov'});
r=await close(5000);eq('xarajat va tuzatish',[r.day.cash.start,R(r)['Xarajatlar'],R(r)['Kassa tuzatish'],r.difference],[endDay,-30000,-10000,5000]);
eq("eski yozuv o'zgarmaydi",(await api('GET','/cash-closes')).some(x=>x.day.cash.end===endDay&&x.difference===-10000),true);
console.log(`\n${n-fail}/${n} to'g'ri`);process.exit(fail?1:0);
