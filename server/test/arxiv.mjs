// Yillik arxiv: hech narsa o'chmaydi, pul va qarz joyida, eski chek topiladi va qaytadi. node test/arxiv.mjs
// PG=postgres://... berilsa, bazada sinaladi.
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath,pathToFileURL} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),P=Number(process.env.T_PORT)||4371;
const sent=[];http.createServer((q,r)=>{const b=[];q.on('data',x=>b.push(x));q.on('end',()=>{const t=Buffer.concat(b).toString('latin1');sent.push([q.url.split('/').pop(),(/filename="([^"]+)"/.exec(t)||[])[1]||t.slice(0,80)]);r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{"message_id":1}}')})}).listen(P+1000);
let srv,DIR;const boot=async(name)=>{srv?.kill();await new Promise(r=>setTimeout(r,300));DIR=path.join(os.tmpdir(),'posway-'+name);fs.rmSync(DIR,{recursive:true,force:true});srv=fork('index.js',[],{cwd:S,execArgv:['--import',pathToFileURL(S+'/test/faketime.mjs').href],env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:name==='arxiv'?process.env.PG||'':'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:`http://127.0.0.1:${P+1000}`},stdio:['ignore','ignore','inherit','ipc']});
 for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}};
process.on('exit',()=>srv.kill());const time=iso=>new Promise(r=>{srv.once('message',r);srv.send({off:Date.parse(iso)-Date.now()})});
let tok;const raw=async(m,p,b,h={})=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{}),...h},body:b?JSON.stringify(b):undefined});const t=Buffer.from(await r.arrayBuffer());let j={};try{j=JSON.parse(t)}catch{j=t}return{s:r.status,j}};
const api=async(m,p,b,h)=>{const r=await raw(m,p,b,h);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let fail=0,n=0;const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b);const ok=x===y;if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}: ${x.slice(0,160)}${ok?'':` — kutilgan ${y.slice(0,300)}`}`)};
const login=async()=>{tok=null;tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token};
const PW={password:'admin123'};const ARX={'x-arxiv':'1'};
await boot('arxiv');await time('2026-11-05T10:00:00+05:00');await login();
await api('POST','/cash-closes/adjust',{method:'naqd',actual:1000000,kind:'boshlangich'});
const A=(await api('POST','/products',{name:'Bamper',part_type:'original',costPrice:60000,sale_price:100000,quantity:50,payment_type:'boshlangich'})).id;
const ali=(await api('POST','/customers',{full_name:'Ali',phone:'+998901234567'})).id,vali=(await api('POST','/customers',{full_name:'Vali',phone:'+998901234568'})).id;
const k=await api('POST','/supplier-debts/Farhod/kirim',{items:[{product_id:A,quantity:10,unit_cost:70000}],payment:{naqd:300000,karta:0,nasiya:400000}});
const sell=(q,x)=>api('POST','/sales',{items:[{product_id:A,product_name:'Bamper',quantity:q,unit_price:100000}],paid_naqd:0,paid_karta:0,...x});
const s1=(await sell(2,{paid_naqd:200000,customer_id:ali})).id;                 // to'langan
const s2=(await sell(3,{customer_id:ali})).id;                                   // qarz, to'lanmagan
const s3=(await sell(1,{customer_id:vali})).id;await api('POST',`/customers/${vali}/pay`,{amount:100000,payment_method:'karta'}); // qarz, to'langan
const s4=(await sell(1,{paid_karta:100000,paid_qr:{xolis:100000}})).id;
await api('POST','/cash-movements',{amount:50000,category:'Kommunal',payment_method:'naqd'});
await time('2027-01-02T10:00:00+05:00');await login();
const s5=(await sell(1,{paid_naqd:100000,customer_id:ali})).id;
const look=async(h)=>{const c=(await api('GET','/customers',null,h)).map(x=>[x.full_name,x.current_debt,x.total_purchases,x.purchase_count,x.last_purchase_at]);const d=await api('GET','/reports/dashboard',null,h);const sup=(await api('GET','/supplier-debts',null,h)).map(x=>[x.supplier_name,x.balance]);const net=(await api('GET','/work-start',null,h)).now.net;const y=(await api('GET','/reports/profit?from=2026-01-01&to=2026-12-31',null,h)).sheet;const z=(await api('GET','/reports/profit?from=2027-01-01&to=2027-01-31',null,h)).sheet;return{c,cash:d.cashOnHand,card:d.cardOnHand,w:d.wallets,sup,net,y,z}};
const before=await look();const all0=(await api('GET','/sales?from=2026-01-01&to=2027-12-31')).map(x=>x.id);const cm0=(await api('GET','/cash-movements')).length,sm0=(await api('GET','/stock-movements')).length;
eq("parolsiz bo'lmaydi",(await raw('POST','/year-archive',{password:'x'})).s,400);
const pre=(await api('GET','/year-archive')).ready;eq("o'tadigan: yil, chek, ochiq qolgani",[pre.year,pre.sales,pre.open],[2026,3,1]);
const doc0=process.env.PG?null:JSON.parse(fs.readFileSync(DIR+'/shop-data.json'));
const a=(await api('POST','/year-archive',PW)).archive;eq('arxivga 3 chek',a.sales,3);
eq("hamma son o'zgarmadi",await look(),before);eq("arxiv ochiq ko'rinishda ham",await look(ARX),before);
eq("joriy ro'yxat: qarzli va yangi chek",(await api('GET','/sales')).map(x=>x.id).sort(),[s2,s5].sort());
eq("eski sana so'ralsa hammasi",(await api('GET','/sales?from=2026-01-01&to=2027-12-31')).map(x=>x.id),all0);
eq('kassa harakatlari arxiv bilan',(await api('GET','/cash-movements',null,ARX)).length,cm0);eq('mahsulot tarixi arxiv bilan',(await api('GET','/stock-movements',null,ARX)).length,sm0);
eq('eski chek raqami bilan ochiladi',(await api('GET','/sales/'+s1)).items.length,1);eq("yo'q chek 404",(await raw('GET','/sales/999')).s,404);
eq('qidiruv: raqam arxivdan',(await api('GET','/sales/find?q='+s4)).rows.map(x=>x.id),[s4]);
eq('mijoz oynasida arxiv soni',[(await api('GET','/customers/'+vali)).archived,(await api('GET','/customers/'+vali)).sales.length,(await api('GET','/customers/'+vali,null,ARX)).sales.length],[1,0,1]);
const lk=await raw('DELETE','/supplier-debts/kirim-document/'+k.document_id,{reason:'xato'});eq('arxiv yili kirimi bekor qilinmaydi',[lk.s,/2026 yil arxiviga/.test(lk.j.error)],[400,true]);
eq("ta'minotchiga to'lov ishlaydi",(await raw('POST','/supplier-debts/pay',{supplier_name:'Farhod',amount:100000,payment_method:'naqd'})).s,200);
await api('POST',`/customers/${ali}/pay`,{amount:300000,payment_method:'naqd'});eq('eski qarz yopildi',(await api('GET','/customers/'+ali)).customer&&(await api('GET','/customers')).find(x=>x.id===ali).current_debt,0);
const c1=(await api('GET','/cash-closes/expected')).cashOnHand;const q1=(await api('GET','/products')).find(p=>p.id===A).quantity;const it=(await api('GET','/sales/'+s1)).items;
eq('arxivdagi chek qaytarildi',(await raw('DELETE','/sales/'+s1,{returnItemIds:it.map(x=>x.id),refund:{naqd:200000,karta:0}})).s,200);
eq('pul chiqdi, mahsulot qaytdi',[(await api('GET','/cash-closes/expected')).cashOnHand-c1,(await api('GET','/products')).find(p=>p.id===A).quantity-q1],[-200000,2]);
eq('Ali jami xaridi',(await api('GET','/customers')).find(x=>x.id===ali).total_purchases,400000);
const pdf=await raw('GET','/year-archive/pdf/2026');eq('yillik PDF',[pdf.s,Buffer.isBuffer(pdf.j)&&pdf.j.slice(0,5).toString()],[200,'%PDF-']);
await new Promise(r=>setTimeout(r,1500));eq('botga hisobot va nusxa bordi',[sent.some(x=>/yillik-hisobot-2026/.test(x[1])),sent.some(x=>/Posway-zaxira/.test(x[1]))],[true,true]);
// Nusxadan butunlay yangi serverga
const now=await look();const sales=(await api('GET','/sales?from=2026-01-01&to=2027-12-31')).length;const file=(await api('POST','/backup/file',PW)).file;
if(!process.env.PG){await boot('arxiv2');await time('2027-01-02T12:00:00+05:00');await login();eq('yangi serverga tiklandi',(await raw('POST','/backup/restore',{file,...PW})).s,200);await login();eq('yangi serverda hamma son shu',await look(),now);eq('arxiv ham keldi',(await api('GET','/sales?from=2026-01-01&to=2027-12-31')).length,sales)}
const u=await raw('POST','/year-archive/undo',{...PW,key:a.key});eq('arxiv qaytarildi',u.s,200);eq('yana hamma son shu',await look(),now);eq("arxiv ro'yxati bo'sh",(await api('GET','/year-archive')).list.length,0);
if(doc0){const d=JSON.parse(fs.readFileSync(DIR+'/shop-data.json'));const ids=(x,k)=>x[k].map(r=>r.id);const miss=['sales','sale_items','debt_payments','cash_movements','cash_adjustments','stock_movements'].filter(k=>ids(doc0,k).some(i=>!ids(d,k).includes(i)));eq("qaytgach yo'qolgan yozuv (faqat qaytarilgan chek qatori)",miss,['sale_items']);eq('arxiv qatori qolmadi',d.cash_adjustments.some(x=>x.kind==='arxiv'),false)}
await api('POST','/year-archive',PW);eq('ikkinchi marta',(await api('GET','/year-archive')).list.length,1);eq('sonlar shu',await look(),now);
eq("noldan boshlansa arxiv ham yo'q",[(await raw('POST','/backup/reset',{...PW,confirm:'NOLDAN'})).s,(await api('GET','/year-archive')).list.length,(await api('GET','/cash-closes/expected')).cashOnHand],[200,0,0]);
console.log(`\n${n-fail}/${n} to'g'ri`);process.exit(fail?1:0);
