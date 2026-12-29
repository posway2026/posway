// Paynet Xolis va Uzum Bank: soliq, kartaga o'tkazma, qarz, aralash, dastavka, qaytarish, hisobot.
// Javoblar qo'lda hisoblangan. Ishga tushirish: node test/hisoblar.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-hisoblar'),P=4341;fs.rmSync(DIR,{recursive:true,force:true});
const bot=[];http.createServer((q,r)=>{let b='';q.on('data',x=>{b+=x});q.on('end',()=>{if(/sendMessage/.test(q.url))bot.push(JSON.parse(b||'{}').text||'');r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5989);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:'http://127.0.0.1:5989'},stdio:['ignore','ignore','inherit','ipc']});
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
process.on('exit',()=>srv.kill());
let tok;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b);const ok=x===y;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: ${x}${ok?'':` — kutilgan ${y}`}`)};
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
// naqd, karta, xolis, uzum — uch joydan olinadi va bir xil bo'lishi kerak.
const bal=async()=>{const e=await api('GET','/cash-closes/expected'),d=await api('GET','/reports/dashboard');const f=(x)=>[x.cashOnHand,x.cardOnHand,...x.wallets.map(w=>w.amount)];
 for(const k of ['naqd','karta','hisob-xolis','hisob-uzum']){const x=await api('GET','/reports/dashboard-detail/'+k);if(!x.matches){fail++;console.log('✗ ichki sahifa mos emas',k,x.total,x.expected)}}
 if(JSON.stringify(f(e))!==JSON.stringify(f(d))){fail++;console.log('✗ Bosh sahifa va kassa yopish har xil',f(e),f(d))}return f(e)};
const prof=async()=>{const d=new Date(Date.now()+5*36e5).toISOString().slice(0,10);const r=await api('GET',`/reports/profit?from=${d}&to=${d}`);return r};
const a=(await api('POST','/products',{name:'Bamper',part_type:'original',costPrice:60000,sale_price:100000,quantity:100,payment_type:'boshlangich'})).id;
const cust=(await api('POST','/customers',{full_name:'Ali',phone:'+998901234567'})).id;
const sale=(q,x)=>api('POST','/sales',{items:[{product_id:a,product_name:'Bamper',quantity:q,unit_price:100000}],paid_naqd:0,paid_karta:0,...x});
eq('boshida nol',await bal(),[0,0,0,0]);

console.log('\n— 100 000 → 99 000 → 98 000');
let s=await sale(1,{payment_type:'karta',paid_karta:100000,paid_qr:{xolis:100000}});
eq('Xolisda 99 000',await bal(),[0,0,99000,0]);
let mv=await api('GET','/cash-movements');eq('soliq xarajatda',[mv.length,mv[0].amount,mv[0].category,mv[0].wallet_name],[1,1000,"Soliq (QR to'lov)",'Paynet Xolis']);
let g=(await api('GET','/sales/'+s.id)).sale;eq('chek 100 000, turi',[g.total_amount,g.paid_karta,g.margin,g.card_parts],[100000,100000,40000,[{key:'xolis',name:'Paynet Xolis',amount:100000}]]);
eq("soliqni o'chirib bo'lmaydi",(await raw('DELETE','/cash-movements/'+mv[0].id)).s,400);eq("soliqni o'zgartirib bo'lmaydi",(await raw('PUT','/cash-movements/'+mv[0].id,{amount:5,category:'Tushlik'})).s,400);
eq("Xolisdan xarajat yozilmaydi",(await raw('POST','/cash-movements',{amount:5000,category:'Tushlik',payment_method:'xolis'})).s,400);
eq("ko'p o'tkazib bo'lmaydi",(await raw('POST','/cash-movements/wallets/xolis/transfer',{gross:99001})).s,400);
let t=await api('POST','/cash-movements/wallets/xolis/transfer',{});eq("o'tkazma",[t.gross,t.net,t.fee],[99000,98000,1000]);
eq('Xolis 0, karta 98 000',await bal(),[0,98000,0,0]);eq("bo'sh hisobdan o'tmaydi",(await raw('POST','/cash-movements/wallets/xolis/transfer',{})).s,400);
let dash=await api('GET','/reports/dashboard');eq('bugungi savdo 100 000',[dash.todaySales.total,dash.todayBreakdown.karta,dash.todayBreakdown.qr[0].amount],[100000,0,100000]);
eq("o'tkazma tahrirlanmaydi",(await raw('PUT','/cash-movements/'+t.id,{amount:5,category:'Tushlik'})).s,400);
await api('DELETE','/cash-movements/'+t.id);eq("o'chirilsa joyiga qaytadi",await bal(),[0,0,99000,0]);
t=await api('POST','/cash-movements/wallets/xolis/transfer',{gross:99000,net:97900});eq("qo'lda yozilgan summa",[t.fee,await bal()],[1100,[0,97900,0,0]]);

console.log('\n— Uzum Bank');
await sale(3,{payment_type:'karta',paid_karta:300000,paid_qr:{uzum:300000}});eq("to'liq tushadi",await bal(),[0,97900,0,300000]);
await api('POST','/cash-movements',{amount:120000,category:'Pensiya fondi',payment_method:'uzum'});eq('pensiya bankdan yechildi',await bal(),[0,97900,0,180000]);
eq("boridan ko'p yozilmaydi",(await raw('POST','/cash-movements',{amount:180001,category:'Pensiya fondi',payment_method:'uzum'})).s,400);
const pm=(await api('GET','/cash-movements')).find(m=>m.category==='Pensiya fondi');await api('PUT','/cash-movements/'+pm.id,{amount:100000,category:'Pensiya fondi',payment_method:'uzum'});eq('tahrir',await bal(),[0,97900,0,200000]);
await api('PUT','/cash-movements/'+pm.id,{amount:100000,category:'Pensiya fondi',payment_method:'naqd'});eq("naqdga o'zgardi",await bal(),[-100000,97900,0,300000]);await api('PUT','/cash-movements/'+pm.id,{amount:100000,category:'Pensiya fondi',payment_method:'uzum'});
t=await api('POST','/cash-movements/wallets/uzum/transfer',{gross:50000});eq("Uzumdan kartaga foizsiz",[t.fee,await bal()],[0,[0,147900,0,150000]]);

console.log('\n— Aralash, ortiqcha, qarz, dastavka');
s=await sale(4,{payment_type:'aralash',paid_naqd:100000,paid_karta:300000,paid_qr:{xolis:150000,uzum:50000}});eq('naqd 100, karta 100, Xolis 150, Uzum 50',await bal(),[100000,247900,148500,200000]);
g=(await api('GET','/sales/'+s.id)).sale;eq('chekda alohida',g.card_parts.map(p=>[p.name,p.amount]),[['Karta',100000],['Paynet Xolis',150000],['Uzum Bank',50000]]);
s=await sale(1,{payment_type:'karta',paid_karta:130000,paid_qr:{xolis:130000}});eq("ortiqcha yozilsa chek summasi olinadi",(await bal())[2],148500+99000);
eq("noma'lum tur",(await raw('POST','/sales',{items:[{product_id:a,product_name:'b',quantity:1,unit_price:100000}],paid_naqd:0,paid_karta:100000,paid_qr:{payme:100000}})).s,400);
s=await sale(5,{customer_id:cust,payment_type:'qarz',paid_naqd:0,paid_karta:100000,paid_qr:{xolis:100000}});let b0=await bal();eq('qarzga 400 000, oldin Xolis 100 000',[(await api('GET','/sales/'+s.id)).sale.debt_remaining,b0[2]],[400000,346500]);
await api('POST',`/customers/${cust}/pay`,{amount:250000,payment_method:'xolis'});eq("qarzni Xolis bilan to'ladi: +247 500",await bal(),[b0[0],b0[1],b0[2]+247500,b0[3]]);
await api('POST',`/customers/${cust}/pay`,{amount:50000,payment_method:'uzum'});await api('POST',`/customers/${cust}/pay`,{amount:50000,payment_method:'karta'});eq('Uzum va karta bilan',await bal(),[b0[0],b0[1]+50000,b0[2]+247500,b0[3]+50000]);
eq('qarz 50 000 qoldi',(await api('GET','/sales/'+s.id)).sale.debt_remaining,50000);eq("noma'lum tur bilan qarz",(await raw('POST',`/customers/${cust}/pay`,{amount:1000,payment_method:'payme'})).s,400);
b0=await bal();s=await sale(2,{payment_pending:true,delivery:{address:'x'}});await api('POST',`/sales/${s.id}/settle`,{paid_naqd:50000,paid_karta:150000,paid_qr:{xolis:150000}});eq("dastavka to'lovi",await bal(),[b0[0]+50000,b0[1],b0[2]+148500,b0[3]]);

console.log("\n— Qaytarish: pul Xolisdan emas, naqd yoki kartadan");
b0=await bal();s=await sale(2,{payment_type:'karta',paid_karta:200000,paid_qr:{xolis:200000}});await api('DELETE','/sales/'+s.id,{refund:{karta:200000}});eq("kartadan qaytdi, soliq qaytmaydi",await bal(),[b0[0],b0[1]-200000,b0[2]+198000,b0[3]]);
b0=await bal();s=await sale(2,{payment_type:'karta',paid_karta:200000,paid_qr:{xolis:200000}});g=await api('GET','/sales/'+s.id);await api('DELETE','/sales/'+s.id,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:1},refund:{naqd:100000}});eq("qisman naqd qaytdi",await bal(),[b0[0]-100000,b0[1],b0[2]+198000,b0[3]]);

console.log('\n— Internetsiz chek');b0=await bal();const ox={client_uid:'u-xolis-sinov-1234',payment_type:'karta',paid_karta:100000,paid_qr:{xolis:100000},offline:{at:new Date(Date.now()-6e5).toISOString(),sent_at:new Date().toISOString(),ref:'OFF-1',code:'1234567890'}};
await sale(1,ox);await sale(1,ox);eq('ikki marta yuborilsa ham bitta: +99 000',await bal(),[b0[0],b0[1],b0[2]+99000,b0[3]]);
console.log('\n— Kassa tuzatish, sozlama, yopish');
b0=await bal();await api('POST','/cash-closes/adjust',{method:'xolis',actual:b0[2]+500,note:'sinov'});eq('Xolis tuzatildi, karta tegmadi',await bal(),[b0[0],b0[1],b0[2]+500,b0[3]]);
const c=await api('POST','/cash-closes',{actual_naqd:b0[0]});eq('yopishda alohida',[c.expected_karta,c.expected_wallets.map(w=>w.amount)],[b0[1],[b0[2]+500,b0[3]]]);
let w=await api('GET','/settings/wallets');eq('puli bor tur o\'chmaydi',(await raw('PUT','/settings/wallets',{wallets:[w[0]]})).s,400);
w=await api('PUT','/settings/wallets',{wallets:[{...w[0],name:'Xolis',tax:2},w[1],{name:'Click',tax:'0,5',fee:0}]});eq("yangi tur qo'shildi",w.map(x=>[x.key,x.name,x.tax]),[['xolis','Xolis',2],['uzum','Uzum Bank',0],['qr1','Click',0.5]]);
eq('«Karta» nomi band',(await raw('PUT','/settings/wallets',{wallets:[...w,{name:'Karta'}]})).s,400);
await sale(1,{payment_type:'karta',paid_karta:100000,paid_qr:{qr1:100000}});eq('Click: 0,5%',(await api('GET','/cash-closes/expected')).wallets.map(x=>x.amount)[2],99500);
await api('PUT','/settings/wallets',{wallets:w.slice(0,2)}).then(()=>eq('savdosi bor Click o\'chdi',1,0)).catch(()=>eq("savdosi bor Click o'chmaydi",1,1));

{const pic='data:image/webp;base64,'+'A'.repeat(400);let q=await api('GET','/settings/wallets');q=await api('PUT','/settings/wallets',{wallets:q.map((x,i)=>i?x:{...x,image:pic,color:'yashil'})});eq('rasm va rang saqlandi',[q[0].image===pic,q[0].color],[true,'yashil']);
q=await api('PUT','/settings/wallets',{wallets:q.map(({image,...x})=>x)});eq("rasmsiz so'rov rasmni o'chirmaydi",q[0].image===pic,true);eq("bosh sahifaga rasm yuborilmaydi",JSON.stringify([await api('GET','/reports/dashboard'),await api('GET','/reports/dashboard-detail/hisob-xolis')]).includes(pic),false);
eq('begona narsa rasm deb olinmaydi',[(await raw('PUT','/settings/wallets',{wallets:q.map(x=>({...x,image:'https://x.uz/a.png'}))})).s,(await raw('PUT','/settings/wallets',{wallets:q.map(x=>({...x,image:'data:image/svg+xml;base64,PHN2Zz4='}))})).s],[400,400]);
q=await api('PUT','/settings/wallets',{wallets:q.map(x=>({...x,image:''}))});eq('olib tashlandi','image' in q[0],false);
await api('PUT','/settings/wallets',{wallets:q,looks:{naqd:{image:pic,color:'yashil'}}});await api('PUT','/settings/wallets',{wallets:q});let l=await api('GET','/settings/pay-looks');eq('naqdga rasm, eski ekran o\'chirmaydi',[l.naqd.image===pic,l.naqd.color,l.karta],[true,'yashil',{}]);
eq('begona rasm naqdga ham olinmaydi',(await raw('PUT','/settings/wallets',{wallets:q,looks:{karta:{image:'https://x.uz/a.png'}}})).s,400);
await api('PUT','/settings/wallets',{wallets:q,looks:{naqd:{image:''}}});l=await api('GET','/settings/pay-looks');eq('naqd rasmi olindi',l.naqd,{color:'yashil'})}
console.log("\n— To'lov turini o'zgartirish");{
const pay=(id,b)=>api('POST',`/sales/${id}/payment`,b),payr=(id,b)=>raw('POST',`/sales/${id}/payment`,b);const c2=(await api('POST','/customers',{full_name:'Vali',phone:'+998907654321'})).id;const debtOf=async()=>(await api('GET','/customers')).find(c=>c.id===c2).current_debt;
await api('PUT','/settings/wallets',{wallets:(await api('GET','/settings/wallets')).map(w=>w.key==='xolis'?{...w,tax:1}:w)});
let z=await bal(),p0=await prof();s=await sale(2,{paid_naqd:200000});let p1=await prof();
bot.length=0;await pay(s.id,{paid_naqd:0,paid_karta:200000});eq('naqd → karta',await bal(),[z[0],z[1]+200000,z[2],z[3]].concat((await bal()).slice(4)));
await new Promise(r=>setTimeout(r,300));eq('egasiga xabar',/Chek to'lovi o'zgartirildi[\s\S]*Edi: naqd 200 000 so'm\nBo'ldi: karta 200 000 so'm/.test(bot.join('|')),true);
await pay(s.id,{paid_naqd:0,paid_karta:200000,paid_qr:{xolis:200000}});eq('karta → Xolis: 1% soliq',(await bal()).slice(0,3),[z[0],z[1],z[2]+198000]);
await pay(s.id,{paid_naqd:0,paid_karta:200000,paid_qr:{uzum:200000}});eq("Xolis → Uzum: soliq ham qaytdi",(await bal()).slice(0,4),[z[0],z[1],z[2],z[3]+200000]);
eq('qarzga: mijoz kerak',(await payr(s.id,{paid_naqd:0,paid_karta:0})).s,400);
await pay(s.id,{paid_naqd:0,paid_karta:0,customer_id:c2,due_date:'2027-01-15'});eq('Uzum → qarz',[(await bal()).slice(0,4),await debtOf()],[z.slice(0,4),200000]);let p2=await prof();eq("foyda kutilayotganga o'tdi",[Math.round(p2.realizedMargin-p0.realizedMargin),Math.round(p2.kutilayotganFoyda-p0.kutilayotganFoyda),p2.check.ok],[0,Math.round(p1.realizedMargin-p0.realizedMargin),true]);
let g2=(await api('GET','/sales/'+s.id)).sale;eq('chekda qarz va muddat',[g2.payment_type,g2.debt_remaining,g2.due_date,g2.customer_id,g2.payment_changes.length],['qarz',200000,'2027-01-15',c2,4]);
await pay(s.id,{paid_naqd:50000,paid_karta:100000,paid_qr:{xolis:40000}});eq('qarz → 50 naqd, 60 karta, 40 Xolis, 50 qarz',[(await bal()).slice(0,3),await debtOf()],[[z[0]+50000,z[1]+60000,z[2]+39600],50000]);
eq('oshib ketsa rad',(await payr(s.id,{paid_naqd:200001})).s,400);eq("o'zgarmasa rad",(await payr(s.id,{paid_naqd:50000,paid_karta:100000,paid_qr:{xolis:40000}})).s,400);eq("noma'lum tur rad",(await payr(s.id,{paid_naqd:0,paid_karta:200000,paid_qr:{payme:9}})).s,400);
await api('POST',`/customers/${c2}/pay`,{amount:10000,payment_method:'naqd'});eq("qarzidan to'langan chek o'zgarmaydi",(await payr(s.id,{paid_naqd:200000})).s,400);
s=await sale(1,{paid_naqd:100000});await api('POST','/cash-closes',{actual_naqd:(await bal())[0]});z=await bal();let r9=await payr(s.id,{paid_naqd:0,paid_karta:100000});eq("kassa yopilgan: so'raydi, o'zgarmaydi",[r9.s,r9.j.need_confirm,await bal()],[409,true,z]);await pay(s.id,{paid_naqd:0,paid_karta:100000,confirm:true});eq('tasdiqlansa',(await bal()).slice(0,2),[z[0]-100000,z[1]+100000]);
s=await sale(1,{paid_karta:100000,paid_qr:{xolis:100000}});await api('POST','/cash-movements/wallets/xolis/transfer',{});r9=await payr(s.id,{paid_naqd:100000,confirm:true});eq("Xolis puli kartaga o'tgan bo'lsa rad",[r9.s,/kartaga o'tkazilgan/.test(r9.j.error)],[400,true]);
s=await sale(2,{payment_pending:true,delivery:{address:'x'}});eq('kutilayotgan dastavka rad',(await payr(s.id,{paid_naqd:200000})).s,400);await api('POST',`/sales/${s.id}/settle`,{paid_naqd:200000});z=await bal();await pay(s.id,{paid_naqd:0,paid_karta:200000});eq("to'langan dastavka",(await bal()).slice(0,2),[z[0]-200000,z[1]+200000]);
s=await sale(2,{paid_naqd:200000});g=await api('GET','/sales/'+s.id);await api('DELETE','/sales/'+s.id,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:1},refund:{naqd:100000}});eq('qaytarilgan chek rad',(await payr(s.id,{paid_naqd:0,paid_karta:100000})).s,400);
s=await sale(2,{paid_naqd:200000});await pay(s.id,{paid_naqd:0,paid_karta:200000});z=await bal();await api('DELETE','/sales/'+s.id,{refund:{karta:200000}});eq("o'zgargan chekni qaytarish",(await bal()).slice(0,2),[z[0],z[1]-200000]);
}
console.log('\n— Hamma tekshiruv');
process.env.DATA_DIR=DIR;await new Promise(r=>setTimeout(r,700));
const data=JSON.parse(fs.readFileSync(path.join(DIR,'shop-data.json'),'utf8'));
const {buildFullReport}=await import('../lib/fullReport.js');const rep=buildFullReport(data);eq("umumiy hisobotda xato yo'q",rep.checks.filter(x=>!x.ok).map(x=>[x.title,x.expected,x.actual]),[]);
const {TOOLS}=await import('../lib/mcpTools.js');const txt=TOOLS.find(x=>x.name==='dokon_holati').run(data);console.log(txt);eq('holatda nomlari bor',/Xolis [\d\s ]+/.test(txt)&&/Uzum Bank/.test(txt),true);
const pdf=await fetch(`http://127.0.0.1:${P}/api/reports/full-pdf`,{headers:{authorization:'Bearer '+tok}});eq('PDF chiqadi',pdf.status,200);
console.log(`\n${n-fail}/${n} ✓${fail?' — XATO BOR':''}`);process.exit(fail?1:0);
