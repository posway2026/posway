// Eslatmalar: Claude/ChatGPT va qo'lda yozish, vaqti kelganda xabar, boshqa hech narsaga tegmasligi; chekdagi brend.
// Ishga tushirish: node test/eslatma.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import crypto from 'crypto';
const DIR=path.join(os.tmpdir(),'posway-eslatma');fs.rmSync(DIR,{recursive:true,force:true});const P=4347;
const bot=[];http.createServer((q,r)=>{let b='';q.on('data',x=>{b+=x});q.on('end',()=>{if(/sendMessage/.test(q.url))bot.push(JSON.parse(b||'{}').text||'');r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5988);
Object.assign(process.env,{LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:'http://127.0.0.1:5988'});
await import('../index.js');const {readData,writeData}=await import('../db/store.js');const E=await import('../lib/eslatma.js');const {TOOLS}=await import('../lib/mcpTools.js');
let tok,n=0,fail=0;const raw=async(m,p,b,h)=>{const r=await fetch(`http://127.0.0.1:${P}${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{}),...h},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,'/api'+p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
const eq=(t,a,b)=>{n++;const x=JSON.stringify(a),y=JSON.stringify(b);if(x!==y)fail++;console.log(`${x===y?'✓':'✗'} ${t}${x===y?'':`: ${x} — kutilgan ${y}`}`)};const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await wait(150)}}
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const a=(await api('POST','/products',{name:'Damas old oyna',brand:'Premium Glass',part_type:'original',costPrice:280000,sale_price:360000,quantity:10,payment_type:'boshlangich'})).id;
// Claude ulanishi
const access='sinov-kalit';{const d=readData();const u=d.users.find(x=>x.username==='admin');d.meta.mcp_tokens=[{id:1,user_id:u.id,client_name:'Claude',access_hash:crypto.createHash('sha256').update(access).digest('hex'),access_exp:new Date(Date.now()+36e5).toISOString(),calls:0,revoked:false}];d.meta.mcp_log=d.meta.mcp_log||[];writeData(d)}
let rid=0;const mcp=async(method,params)=>(await raw('POST','/mcp',{jsonrpc:'2.0',id:++rid,method,params},{authorization:'Bearer '+access}));
const tool=async(name,args={})=>{const r=await mcp('tools/call',{name,arguments:args});return r.j.result?.content?.[0]?.text||JSON.stringify(r)};
const names=(await mcp('tools/list')).j.result.tools;eq('uchta yangi buyruq',names.filter(t=>/^eslatma/.test(t.name)).map(t=>[t.name,t.annotations.readOnlyHint]),[['eslatma_yozish',false],['eslatmalar',true],['eslatma_bajarildi',false]]);
const other=()=>{const d=readData();return JSON.stringify([d.products,d.sales,d.cash_movements,d.stock_movements,d.customers])};const before=other();
let t=await tool('eslatma_yozish',{matn:'Damas oyna narxini 380 000 qilish'});await wait(200);
eq('yozildi',/^✅ Eslatma yozildi \(#1\)/.test(t),true);eq('botga bitta xabar',bot,['📌 Yangi eslatma (Claude)\nDamas oyna narxini 380 000 qilish']);
eq("mahsulot, narx, kassa o'zgarmadi",other()===before,true);
eq('takrori yozilmaydi',/allaqachon bor/.test(await tool('eslatma_yozish',{matn:'Damas oyna  narxini 380 000 qilish'})),true);
let l=await api('GET','/eslatmalar');eq("ro'yxatda",l.map(x=>[x.text,x.due,x.source,x.late,'told' in x]),[['Damas oyna narxini 380 000 qilish',null,'Claude',false,false]]);
let h=await api('GET','/notices');eq('tarixda bir marta',h.map(x=>x.kind),['eslatma']);
const loc=(ms)=>new Date(Date.now()+ms+5*36e5).toISOString().slice(0,16);
t=await tool('eslatma_yozish',{matn:'Aziz akaga qo\'ng\'iroq',vaqt:loc(3600000)});await wait(200);eq('vaqtli',/⏰/.test(t),true);
eq("o'tgan vaqt",/o'tib ketgan/.test(await tool('eslatma_yozish',{matn:'eski ish',vaqt:'2020-01-01 10:00'})),true);eq("noto'g'ri sana",[/yo'q/.test(await tool('eslatma_yozish',{matn:'xato',vaqt:'2027-02-31'})),/ko'rinishida/.test(await tool('eslatma_yozish',{matn:'xato',vaqt:'ertaga'}))],[true,true]);
eq("bo'sh matn",/matnini yozing/.test(await tool('eslatma_yozish',{matn:' '})),true);
eq('Toshkent vaqti',E.parseDue('2031-05-06 15:30').due,'2031-05-06T10:30:00.000Z');eq('soatsiz 09:00',E.dueText(E.parseDue('2031-05-06').due),'06.05.2031 09:00');
bot.length=0;eq('hali vaqti emas',[await E.runEslatma(),bot.length],[0,0]);eq('vaqti keldi',[await E.runEslatma(Date.now()+3700000),bot.length,/^⏰ Eslatma vaqti keldi\nAziz akaga/.test(bot[0])],[1,1,true]);eq('ikki marta bormaydi',[await E.runEslatma(Date.now()+3700000),bot.length],[0,1]);
eq("ro'yxat buyrug'i",/2 ta/.test(await tool('eslatmalar')),true);
eq("yo'q raqam",/topilmadi/.test(await tool('eslatma_bajarildi',{raqam:99})),true);eq('bajarildi',/✅ Bajarildi: Damas/.test(await tool('eslatma_bajarildi',{raqam:1})),true);eq('bittasi qoldi',(await api('GET','/eslatmalar')).length,1);
eq("qo'lda",(await api('POST','/eslatmalar',{text:'Etiketka olish'})).length,2);eq("qo'lda xato",(await raw('POST','/api/eslatmalar',{text:''})).s,400);
await api('POST','/eslatmalar/2/done');await api('POST','/eslatmalar/3/done');eq('hammasi yopildi',await api('GET','/eslatmalar'),[]);
await api('POST','/staff',{full_name:'Sotuvchi',username:'sotuvchi',password:'sotuvchi1',role:'seller'}).catch(()=>{});const own=tok;const sl=await raw('POST','/api/auth/login',{username:'sotuvchi',password:'sotuvchi1'});if(sl.s===200){tok=sl.j.token;eq('xodim kira olmaydi',(await raw('GET','/api/eslatmalar')).s,403)}else{tok='yolgon';eq('kirmagan odam kira olmaydi',(await raw('GET','/api/eslatmalar')).s,401)}tok=own;
eq("hammasidan keyin ham boshqa narsa o'zgarmagan",other()===before,true);

console.log('\n— Chekdagi brend');
const s=(await api('POST','/sales',{items:[{product_id:a,product_name:'Damas old oyna',quantity:2,unit_price:360000}],paid_naqd:720000,paid_karta:0})).id;
let g=await api('GET','/sales/'+s);eq('brend chekda',[g.items[0].brand,g.sale.total_amount],['Premium Glass',720000]);
{const d=readData();delete d.sale_items.find(x=>x.sale_id===s).brand;writeData(d)}eq("eski chekda ham mahsulotdan",(await api('GET','/sales/'+s)).items[0].brand,'Premium Glass');eq("o'qish bazaga yozmaydi",'brand' in readData().sale_items.find(x=>x.sale_id===s),false);
console.log(`\n${n-fail}/${n} to'g'ri`);process.exit(fail?1:0);
