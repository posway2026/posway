// Qarz limiti, xodim oylik limiti, bildirishnomalar tarixi. Ishga tushirish: node test/limit.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-limit'),P=4342;fs.rmSync(DIR,{recursive:true,force:true});
const bot=[];http.createServer((q,r)=>{let b='';q.on('data',x=>{b+=x});q.on('end',()=>{if(/sendMessage/.test(q.url))bot.push(JSON.parse(b||'{}').text||'');r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{"message_id":1}}')})}).listen(5988);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:'http://127.0.0.1:5988'},stdio:['ignore','ignore','inherit','ipc']});
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
process.on('exit',()=>srv.kill());
let tok;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b);const ok=x===y;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: ${x}${ok?'':` — kutilgan ${y}`}`)};
const admin=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;tok=admin;
const lim=async()=>(await api('GET','/notices')).filter(x=>x.kind==='limit').map(x=>x.text);
const a=(await api('POST','/products',{name:'Bamper',part_type:'original',costPrice:60000,sale_price:100000,quantity:100,payment_type:'boshlangich'})).id;
const c=(await api('POST','/customers',{full_name:'Ali',phone:'+998901234567',debt_limit:'500000'})).id;const get=async()=>(await api('GET','/customers')).find(x=>x.id===c);
eq('limit yozildi',(await get()).debt_limit,500000);
const sale=(q,x={})=>api('POST','/sales',{items:[{product_id:a,product_name:'Bamper',quantity:q,unit_price:100000}],customer_id:c,paid_naqd:0,paid_karta:0,...x});
await sale(5);eq('aynan limitda: ogohlantirish yo\'q',await lim(),[]);
await sale(1,{paid_naqd:100000});eq("to'liq to'langan chek: yo'q",await lim(),[]);
const s=await sale(3,{paid_naqd:100000});let l=await lim();eq('oshdi: sotildi va tarixga tushdi',[(await get()).current_debt,l.length,/Qarzi: 700 000 so'm, limiti: 500 000 so'm/.test(l[0]),l[0].includes(`Chek #${s.id}, nasiya 200 000 so'm`)],[700000,1,true,true]);
eq("botga yuborilmadi",bot.some(t=>/limitidan/.test(t)),false);
const d=await sale(1,{payment_pending:true,delivery:{address:'x'}});eq("dastavka kutilmoqda: hali yo'q",(await lim()).length,1);await api('POST',`/sales/${d.id}/settle`,{paid_naqd:0,paid_karta:0});eq('dastavka nasiyaga: yozildi',(await lim()).length,2);
await api('POST',`/customers/${c}/old-debt`,{amount:10000});eq("eski qarz: yozildi",(await lim()).length,3);
await api('PUT','/customers/'+c,{full_name:'Ali',phone:'+998901234567',note:'x'});eq("limitsiz so'rov limitni o'chirmaydi",(await get()).debt_limit,500000);
await api('PUT','/customers/'+c,{full_name:'Ali',phone:'+998901234567',debt_limit:''});eq("bo'sh: limitsiz",(await get()).debt_limit,null);await sale(1);eq("limitsizda yozilmaydi",(await lim()).length,3);

console.log('\n— Xodim');
await api('PUT','/cash-movements/staff-limits',{limits:[{name:'Anvar',amount:'1000000'},{name:'Bek',amount:''},{name:' anvar ',amount:5}]});eq('saqlandi',await api('GET','/cash-movements/staff-limits'),[{name:'Anvar',amount:1000000}]);
const K='Xodim maoshi/pul olish',pul=(v,x={})=>api('POST','/cash-movements',{amount:v,category:K,employee:'Anvar',payment_method:'naqd',...x});
const old=new Date(Date.now()-40*864e5).toISOString();await pul(900000,{date_time:old});await pul(600000);await pul(400000);eq("o'tgan oy qo'shilmaydi, aynan limitda yo'q",(await lim()).length,3);
await pul(1000,{employee:'ANVAR'});l=await lim();eq('oshdi',[l.length,/oyida oldi: 1 001 000 so'm, limiti: 1 000 000 so'm/.test(l[0])],[4,true]);
eq('kassa hisobi avvalgidek',(await api('GET','/cash-closes/expected')).cashOnHand,200000-1901000);

console.log('\n— Tarix');
const k=await api('POST','/supplier-debts/Aziz/kirim',{items:[{product_id:a,quantity:1,unit_cost:60000}],payment:{naqd:0,karta:0,nasiya:60000}});await api('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'xato',note:'x'});await new Promise(r=>setTimeout(r,200));
let all=await api('GET','/notices');eq('botga borgan xabar tarixda',all.some(x=>/bekor qilindi/.test(x.text)),true);eq('eng yangisi tepada',all[0].id>all.at(-1).id,true);eq('tarixda kalit chiqmaydi',all.every(x=>!('key' in x)),true);
const y=new Date(Date.now()+5*36e5-864e5).toISOString().slice(0,10);await sale(1,{due_date:y});await api('GET','/customers/due-alerts');await api('GET','/customers/due-alerts');eq("muddati o'tgan qarz bir marta yoziladi",(await api('GET','/notices')).filter(x=>x.kind==='qarz').length,1);
const u=await raw('POST','/auth/users',{username:'sotuvchi',password:'Parol12345',full_name:'Sotuvchi',role:'kassir',permissions:['sotuv','kassa_harakat','mijoz_tahrir']});if(u.s===200){tok=(await api('POST','/auth/login',{username:'sotuvchi',password:'Parol12345'})).token;eq("xodim tarixni ko'rmaydi, limitni o'zgartirmaydi",[(await raw('GET','/notices')).s,(await raw('PUT','/cash-movements/staff-limits',{limits:[]})).s],[403,403])}else console.log('xodim yaratilmadi',u.s,u.j);
console.log(`\n${n-fail}/${n} ✓${fail?' — XATO BOR':''}`);process.exit(fail?1:0);
