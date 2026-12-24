// Yuk puli: safar va oldindan to'lov. Javoblar qo'lda hisoblangan. Ishga tushirish: node test/yukpuli.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath,pathToFileURL} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-yukpuli'),P=4336;process.env.DATA_DIR=DIR+'-ota';fs.rmSync(DIR,{recursive:true,force:true});
http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5996);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_API_BASE:'http://127.0.0.1:5996'},stdio:['ignore','ignore','inherit','ipc']});
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
let tok;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const ok=JSON.stringify(a)===JSON.stringify(b);if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: ${JSON.stringify(a)}${ok?'':' KUTILGAN '+JSON.stringify(b)}`)};
const admin=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;tok=admin;
const kassa=async()=>{const e=await api('GET','/cash-closes/expected');return[e.cashOnHand,e.cardOnHand,e.drawer.naqd,e.drawer.karta]};
const foyda=async()=>{const r=await api('GET','/reports/profit?from=2020-01-01&to=2099-01-01');return r.totalExpenses};
const qarz=async nm=>Math.round((await api('GET','/supplier-debts')).find(x=>x.supplier_name===nm)?.balance||0);
let u=0;const kir=(sup,pay)=>{u++;const T=(pay.naqd||0)+(pay.karta||0)+(pay.nasiya||0);return api('POST',`/supplier-debts/${sup}/kirim`,{items:[{new_product_name:`${sup} ${['olma','nok','uzum','anor','shaftoli','behi','gilos','limon'][u-1]}`,new_product_part_type:'original',new_product_sale_price:T,quantity:1,unit_cost:T}],payment:{naqd:0,karta:0,nasiya:0,...pay}})};
await api('POST','/cash-closes/adjust',{method:'naqd',actual:12000000,kind:'boshlangich'});await api('POST','/cash-closes/adjust',{method:'karta',actual:3000000,kind:'boshlangich'});
await api('POST','/supplier-debts/debt',{supplier_name:'Farhod',amount:700000});

console.log('\n— Birinchi misol: 8 mln naqd + 2 mln karta, Aziz 5 mln, Farhod 3+2 mln');
let t=await api('POST','/goods-money/trips',{taken_by:'Sardor',naqd:8000000,karta:2000000,to:'Urikzor'});eq('Posway kassasi o\'zgarmadi, tortma kamaydi',await kassa(),[12000000,3000000,4000000,1000000]);
const a=await kir('Aziz',{naqd:5000000}),f=await kir('Farhod',{naqd:3000000,karta:2000000}),firma=await kir('Firma',{naqd:1000000});
t=await api('POST',`/goods-money/trips/${t.id}/kirim`,{doc:a.document_id});eq('Azizdan keyin farq',t.diff,{naqd:3000000,karta:2000000});let r=await raw('POST',`/goods-money/trips/${t.id}/close`);eq('farq bor, yopilmaydi',r.s,400);console.log('  ',r.j.error);
t=await api('POST',`/goods-money/trips/${t.id}/kirim`,{doc:f.document_id});eq('ikkalasidan keyin farq',t.diff,{naqd:0,karta:0});t=await api('POST',`/goods-money/trips/${t.id}/close`);eq('yopildi',t.status,'yopildi');eq('kassa: 12−5−3−1 (firma), 3−2',await kassa(),[3000000,1000000,3000000,1000000]);
eq('yopilganga yozib bo\'lmaydi',(await raw('POST',`/goods-money/trips/${t.id}/lines`,{kind:'qaytdi',amount:1})).s,400);

console.log("\n— Ikkinchi misol: 10 mln, yuk 9 mln, yo'l, tushlik, eski qarz, qaytdi");
await api('POST','/cash-closes/adjust',{method:'naqd',actual:12000000,kind:'tuzatish',note:'sinov'});eq('boshlanish',(await kassa())[0],12000000);
let t2=await api('POST','/goods-money/trips',{taken_by:'Sardor',naqd:10000000});eq('tortmada 2 mln',(await kassa())[2],2000000);
const c=await kir('Aziz',{naqd:9000000});await api('POST',`/goods-money/trips/${t2.id}/kirim`,{doc:c.document_id});
const L=(b)=>raw('POST',`/goods-money/trips/${t2.id}/lines`,b);
await L({kind:'xarajat',category:"Yo'l xarajati",amount:200000});await L({kind:'xarajat',category:'Tushlik',amount:100000});
r=await L({kind:'qarz',supplier_name:'Farhod',amount:900000});eq('qarzdan ko\'p yozilmaydi',r.s,400);console.log('  ',r.j.error);await L({kind:'qarz',supplier_name:'Farhod',amount:500000});r=await L({kind:'qaytdi',amount:200000});
eq('farq 0',r.j.diff,{naqd:0,karta:0});eq('kassa = tortma = 2 200 000',await kassa(),[2200000,1000000,2200000,1000000]);eq('xarajat faqat 300 000',await foyda(),300000);eq('Farhodga qarz 700 − 500 ming',await qarz('Farhod'),200000);
r=await L({kind:'xarajat',category:'Boshqa kunlik xarajat',amount:5});eq('«boshqa»ga sabab majburiy',r.s,400);
const cm=(await api('GET','/cash-movements')).find(m=>m.amount===200000);eq('safar xarajatini kassadan o\'chirib bo\'lmaydi',(await raw('DELETE','/cash-movements/'+cm.id)).s,400);
let v=(await api('GET','/goods-money')).trips.find(x=>x.id===t2.id);await api('DELETE',`/goods-money/trips/${t2.id}/lines/${v.lines[0].id}`);eq("yo'l o'chirildi: kassa va farq qaytdi",[(await kassa())[0],(await kassa())[2],await foyda()],[2400000,2200000,100000]);
await L({kind:'xarajat',category:"Yo'l xarajati",amount:200000});await api('POST',`/goods-money/trips/${t2.id}/close`);
await api('DELETE','/supplier-debts/kirim-document/'+c.document_id);v=(await api('GET','/goods-money')).trips.find(x=>x.id===t2.id);eq('yopilgandan keyin kirim o\'chirildi: farq qayta chiqdi',v.diff.naqd,9000000);
await api('POST',`/goods-money/trips/${t2.id}/reopen`);await kir('Aziz',{naqd:9000000}).then(x=>api('POST',`/goods-money/trips/${t2.id}/kirim`,{doc:x.document_id}));

console.log("\n— Topilmadi, xodim o'zidan qo'shdi");
await api('POST','/cash-closes/adjust',{method:'naqd',actual:5000000,kind:'tuzatish',note:'sinov'});
let t3=await api('POST','/goods-money/trips',{taken_by:'Sardor',naqd:1000000});const L3=b=>raw('POST',`/goods-money/trips/${t3.id}/lines`,b);await L3({kind:'topilmadi',amount:50000,note:'tushib qolgan'});await L3({kind:'qaytdi',amount:950000});eq('topilmadi: kassa 4 950 000, xarajatga tegmadi',[await kassa().then(k=>[k[0],k[2]]),await foyda()],[[4950000,4950000],300000]);await api('POST',`/goods-money/trips/${t3.id}/close`);
let t4=await api('POST','/goods-money/trips',{taken_by:'Sardor',naqd:1000000});const d=await kir('Sardorxon',{naqd:1050000});await api('POST',`/goods-money/trips/${t4.id}/kirim`,{doc:d.document_id});r=await raw('POST',`/goods-money/trips/${t4.id}/lines`,{kind:'ozidan',amount:50000});eq("o'zidan qo'shdi, farq 0",r.j.diff.naqd,0);eq('tortmada 3 950 000 (xodimga hali qaytarilmagan)',(await kassa()).slice(0,3),[3900000,1000000,3950000]);await api('POST',`/goods-money/trips/${t4.id}/close`);await api('POST',`/goods-money/trips/${t4.id}/lines/1/repaid`);eq('qaytarildi: tortma = kassa',(await kassa())[2],3900000);

console.log("\n— Oldindan to'lov");
let ad=await api('POST','/goods-money/advances',{supplier_name:'Aziz',naqd:3000000,goods:'20 ta balon',expect_date:'2026-01-01'});eq("kassa o'zgarmadi, tortma kamaydi",(await kassa()).filter((_,i)=>i%2===0),[3900000,900000]);eq('muddati o\'tgan',ad.late>0,true);
const k1=await kir('Aziz',{nasiya:500000});r=await raw('POST',`/goods-money/advances/${ad.id}/use`,{doc:k1.document_id});eq('nasiya kirim ulanmaydi',r.s,400);
const k2=await kir('Aziz',{naqd:2600000});ad=await api('POST',`/goods-money/advances/${ad.id}/use`,{doc:k2.document_id});eq('2 600 000 lik keldi, 400 000 qoldi',[ad.left_total,ad.status],[400000,'ochiq']);eq('kassa 1 300 000, tortma 900 000',(await kassa()).filter((_,i)=>i%2===0),[1300000,900000]);
r=await raw('POST',`/goods-money/advances/${ad.id}/refund`,{naqd:500000});eq("qolganidan ko'p qaytmaydi",r.s,400);ad=await api('POST',`/goods-money/advances/${ad.id}/refund`,{naqd:400000});eq('puli qaytdi, yopildi',[ad.left_total,ad.status,(await kassa())[2]],[0,'yopildi',1300000]);
await api('DELETE','/supplier-debts/kirim-document/'+k2.document_id);ad=(await api('GET','/goods-money')).advances[0];eq("kirim o'chirilsa to'lov qayta ochiladi",[ad.left_total,ad.status],[2600000,'ochiq']);

console.log("\n— Kassa yopish tortma bilan solishtiradi");
const k=await kassa();const cc=await api('POST','/cash-closes',{actual_naqd:k[2]});eq('soxta kamomad yo\'q',cc.difference,0);await api('POST','/cash-closes/adjust',{method:'naqd',actual:k[2]+100000,kind:'tuzatish',note:'ortiqcha'});eq('tenglash: Posway ham, tortma ham +100 000',await kassa().then(x=>[x[0]-k[0],x[2]-k[2]]),[100000,100000]);

console.log('\n— Xodim ruxsati');
await api('POST','/auth/users',{username:'kassir1',password:'kassir123',full_name:'Kassir',role:'kassir'}).catch(e=>console.log(e.message));tok=null;const l=await raw('POST','/auth/login',{username:'kassir1',password:'kassir123'});tok=l.j.token;
let t5=await api('POST','/goods-money/trips',{taken_by:'Kassir',naqd:100000});eq("xodim «topilmadi» yoza olmaydi",(await raw('POST',`/goods-money/trips/${t5.id}/lines`,{kind:'topilmadi',amount:100000,note:'x'})).s,400);eq("xodim yopilganini ocholmaydi",(await raw('POST',`/goods-money/trips/${t.id}/reopen`)).s,403);

console.log('\n— Eslatma');
const {goodsNotices}=await import(pathToFileURL(S+'/lib/goodsMoney.js').href).catch(()=>({}));
await new Promise(r=>setTimeout(r,300));const j=JSON.parse(fs.readFileSync(DIR+'/shop-data.json'));const N=goodsNotices(j,new Date(Date.now()+18e6).toISOString().slice(0,10));eq('kechikkan to\'lov eslatmasi',N.length>=1&&/Aziz/.test(N[0].text),true);console.log('  '+N.map(x=>x.text).join('\n').replace(/\n/g,'\n   '));
console.log(`\n${n-fail}/${n} to'g'ri`);srv.kill();process.exit(fail?1:0);
