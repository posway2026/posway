// Chekni mijozga o'tkazish, onlayn narx, OEM va narx bo'yicha qidiruv, savat eslatmasi, ob-havo.
// Javoblar qo'lda hisoblangan. Ishga tushirish: node test/mijoz.mjs
import crypto from 'crypto';import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-mijoz'),P=4338;fs.rmSync(DIR,{recursive:true,force:true});
const bot=[];let wxHits=0;http.createServer((q,r)=>{wxHits++;r.setHeader('content-type','application/json');r.setHeader('last-modified','Wed, 23 Dec 2026 13:14:36 GMT');r.end(JSON.stringify({properties:{timeseries:[-5,0,1].map(h=>({time:new Date(Date.now()+h*36e5).toISOString(),data:{instant:{details:{air_temperature:h===0?-2.4:9,wind_speed:3}},next_1_hours:{summary:{symbol_code:h===0?'lightsnowshowers_day':'rain'}}}}))}}))}).listen(5995);
http.createServer((q,r)=>{let b='';q.on('data',x=>{b+=x});q.on('end',()=>{if(/sendMessage/.test(q.url)){const m=JSON.parse(b||'{}');bot.push({to:String(m.chat_id),t:m.text||''})};r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5996);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',WEATHER_URL:'http://127.0.0.1:5995/',TELEGRAM_API_BASE:'http://127.0.0.1:5996'},stdio:['ignore','ignore','inherit','ipc']});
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
const wait=(ms=250)=>new Promise(r=>setTimeout(r,ms));
const hook=crypto.createHash('sha256').update('posway-webhook:1:t').digest('hex').slice(0,48);let upd=1;
const tgIn=async(chat,phone,name)=>{await fetch(`http://127.0.0.1:${P}/api/telegram/webhook`,{method:'POST',headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':hook},body:JSON.stringify({update_id:upd++,message:{message_id:1,date:Math.floor(Date.now()/1000),chat:{id:chat,type:'private'},from:{id:chat,first_name:name},contact:{phone_number:phone,user_id:chat,first_name:name}}})});await wait(500)};
const cust=async(n,p)=>(await api('POST','/customers',{full_name:n,phone:p})).id;const ali=await cust('Ali','901112233'),vali=await cust('Vali','902223344'),sami=await cust('Sami','903334455');
await tgIn(5001,'+998901112233','Ali');await tgIn(5002,'+998902223344','Vali');eq('botga ulandi',(await api('GET','/customers')).filter(c=>c.telegram_linked).map(c=>c.full_name).sort(),['Ali','Vali']);
const A=await mk('Amortizator',20,100000,150000),B=await mk('Kolodka',50,20000,30000);
const sale=async(items,x)=>(await api('POST','/sales',{items:items.map(([id,q,p])=>({product_id:id,product_name:'x',quantity:q,unit_price:p})),paid_naqd:0,paid_karta:0,...x})).id;
const snap=async()=>{const day=new Date(Date.now()+5*36e5).toISOString().slice(0,10);const pr=await api('GET',`/reports/profit?from=${day}&to=${day}`);const cs=await api('GET','/customers');const ss=await api('GET',`/sales?from=${day}&to=${day}`);return JSON.stringify({cash:await cash(),q:[(await prod(A)).quantity,(await prod(B)).quantity],l:[await lay(A),await lay(B)],pr,debt:cs.map(c=>[c.id,c.current_debt]),s:ss.map(s=>[s.id,s.total_amount,s.cost_amount,s.margin,s.paid_naqd,s.paid_karta,s.debt_amount])})};
bot.length=0;

console.log('\n— Taksi misoli: mijozsiz chek keyin Aliga');
const s1=await sale([[A,2,150000],[B,3,30000]],{paid_naqd:200000,paid_karta:190000});let g=await api('GET','/sales/'+s1);eq("o'tkazsa bo'ladi",[g.sale.move_block,(await api('GET','/sales')).find(s=>s.id===s1).can_move],[null,true]);
let b0=await snap();await api('POST',`/sales/${s1}/customer`,{customer_id:ali});await wait();eq('kassa, qoldiq, partiya, foyda, qarz — bittasi ham o\'zgarmadi',(await snap())===b0,true);
g=await api('GET','/sales/'+s1);eq('chek endi Aliniki, tarixda bor',[g.sale.customer_name,g.sale.customer_moves[0].from_name,g.sale.customer_moves[0].to_name,g.sale.customer_moves[0].by.length>0],['Ali',null,'Ali',true]);
eq('Aliga xabar',bot.map(m=>[m.to,/Chek #/.test(m.t),/Amortizator|x/.test(m.t),/Jami: 390 000/.test(m.t),/naqd 200 000/.test(m.t),/karta 190 000/.test(m.t),/qo'shildi/.test(m.t)]),[['5001',true,true,true,true,true,true]]);console.log(bot[0]?.t);
const profitOf=async(id)=>{const r=await fetch(`http://127.0.0.1:${P}/api/customer-profit`,{headers:{authorization:'Bearer '+tok,'x-vip-token':vip}});const j=await r.json();return (j.customers||j.rows||[]).filter(c=>(c.id??c.customer_id)===id).map(c=>[c.sales??c.total??c.revenue,c.profit])[0]||null};const vip=(await api('POST','/customer-profit/pin',{new_pin:'1234'})).token;
eq('mijoz foydasida: savdo 390 000, foyda 130 000',await profitOf(ali),[390000,130000]);
const mv=(await api('GET','/stock-movements?limit=100'));eq('harakatlar jurnalida ham Ali',(mv.movements||mv.items||mv.rows||mv).filter(m=>m.source_type==='sale'&&m.source_id===s1).every(m=>m.customer_name==='Ali'),true);

console.log('\n— Adashib yozilgan: Alidan Valiga');
bot.length=0;b0=await snap();await api('POST',`/sales/${s1}/customer`,{customer_id:vali});await wait();eq("hisob o'zgarmadi",(await snap())===b0,true);
eq('Valiga chek, Aliga tuzatish',bot.map(m=>[m.to,/adashib/.test(m.t),/Vali/.test(m.t)]).sort(),[['5001',true,false],['5002',false,false]]);console.log(bot.find(m=>m.to==='5001')?.t);eq('foyda Alidan Valiga o\'tdi',[await profitOf(ali),await profitOf(vali)],[null,[390000,130000]]);
eq("o'ziga o'zi bo'lmaydi",(await raw('POST',`/sales/${s1}/customer`,{customer_id:vali})).s,400);eq("yo'q mijoz",(await raw('POST',`/sales/${s1}/customer`,{customer_id:999})).s,400);
bot.length=0;await api('POST',`/sales/${s1}/customer`,{customer_id:sami});await wait();eq('Sami botga ulanmagan: faqat Valiga tuzatish',bot.map(m=>m.to),['5002']);

console.log('\n— Qisman qaytgan chek, keyin yana qaytarish');
const s2=await sale([[A,4,150000]],{paid_naqd:600000});g=await api('GET','/sales/'+s2);await api('DELETE','/sales/'+s2,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:1},refund:{naqd:150000}});
bot.length=0;b0=await snap();await api('POST',`/sales/${s2}/customer`,{customer_id:ali});await wait();eq("hisob o'zgarmadi",(await snap())===b0,true);eq("xabarda qolgan summa: 450 000",[/Jami: 450 000/.test(bot[0].t),/naqd 450 000/.test(bot[0].t)],[true,true]);
bot.length=0;g=await api('GET','/sales/'+s2);let cc=await cash();await api('DELETE','/sales/'+s2,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:3},refund:{naqd:450000}});await wait();eq('qaytarish xabari Aliga, kassa −450 000',[bot.map(m=>m.to),(await cash())[0]-cc[0]],[['5001'],-450000]);
eq("to'liq qaytgan chek o'tmaydi",(await raw('POST',`/sales/${s2}/customer`,{customer_id:vali})).s,400);

console.log('\n— Nasiya va dastavka o\'tmaydi');
let r;const s3=await sale([[B,2,30000]],{customer_id:ali,paid_naqd:10000});r=await raw('POST',`/sales/${s3}/customer`,{customer_id:vali});eq('nasiya',[r.s,/vozvrat/.test(r.j.error)],[400,true]);
await api('POST',`/customers/${ali}/pay`,{amount:50000,payment_method:'naqd'});r=await raw('POST',`/sales/${s3}/customer`,{customer_id:vali});eq("nasiyasi to'langan bo'lsa ham",r.s,400);eq('Vali qarzdor bo\'lib qolmadi',(await api('GET','/sales/'+s3)).sale.customer_id,ali);
const s4=await sale([[B,2,30000]],{customer_id:ali});g=await api('GET','/sales/'+s4);await api('DELETE','/sales/'+s4,{returnItemIds:[g.items[0].id],returnQuantities:{[g.items[0].id]:1},refund:{}});eq('qarzi qaytarish bilan kamaygan',(await raw('POST',`/sales/${s4}/customer`,{customer_id:vali})).s,400);

console.log('\n— Onlayn narx');
const wp=async id=>(await api('GET','/web-shop')).products.find(p=>p.id===id);
await api('PUT','/web-shop/settings',{enabled:true});await api('PUT','/web-shop/products',{ids:[A,B],show_price:true});await api('PUT',`/customers/${ali}/shop`,{open:true});
Object.assign(process.env,{DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:'http://127.0.0.1:5996'});
const shopKey=id=>{const b=`${id}.${Math.floor(Date.now()/864e5)+180}`;return `${b}.${crypto.createHmac('sha256','posway-shop:1:t').update(b).digest('hex').slice(0,40)}`};const shop=async(p,b,who=77)=>{const r=await fetch(`http://127.0.0.1:${P}/api/shop${p}`,{method:b?'POST':'GET',headers:{'content-type':'application/json','x-shop-key':shopKey(who)},body:b?JSON.stringify(b):undefined});return r.json()};
const sp=async id=>(await shop('/list',{ids:[id]})).items[0];eq('onlayn narxsiz — avvalgidek',(await sp(A)).price,150000);
await api('PUT',`/web-shop/products/${A}/price`,{price:140000});eq('magazinda 140 000, kassada 150 000',[(await sp(A)).price,(await sp(A)).old_price,(await prod(A)).sale_price],[140000,null,150000]);
await api('PUT',`/web-shop/products/${B}/price`,{price:35000});eq("qimmatroq ham bo'ladi",[(await sp(B)).price,(await prod(B)).sale_price],[35000,30000]);
eq('aksiya onlayn narxdan past bo\'lishi kerak',(await raw('PUT',`/web-shop/products/${A}/sale`,{price:145000})).s,400);await api('PUT',`/web-shop/products/${A}/sale`,{price:126000});eq('aksiya: 140 000 → 126 000, −10%',[(await sp(A)).price,(await sp(A)).old_price,(await sp(A)).sale],[126000,140000,10]);await api('PUT',`/web-shop/products/${A}/sale`,{price:0});
let ch=await shop('/check',{items:[{id:A,qty:2},{id:B,qty:1}]});eq('savat jami',ch.total,315000);
await api('PUT','/web-shop/products',{ids:[A],show_price:false});eq('narx yashirin: chiqmaydi',(await sp(A)).price,null);await api('PUT','/web-shop/products',{ids:[A],show_price:true});
bot.length=0;const od=await shop('/orders',{items:[{id:A,qty:2},{id:B,qty:1}],total:315000,delivery:'dastavka',address:"Chilonzor 5, 12-uy",uid:'t1'},5001);await wait(400);console.log(JSON.stringify(od).slice(0,200));
if(od.ok){const o=(await api('GET','/bot-orders')).orders[0];eq('buyurtmada «onlayn narxda»',o.items.map(i=>[i.price_kind,i.unit_price,i.shop_price,i.current_price]),[['onlayn',140000,150000,140000],['onlayn',35000,30000,35000]]);eq('egaga aytildi',bot.some(m=>m.to==='77'&&/onlayn narxda/.test(m.t)),true);console.log(bot.find(m=>m.to==='77')?.t)}else eq('buyurtma',od,{ok:true});
await api('PUT',`/web-shop/products/${A}/price`,{price:0});await api('PUT',`/web-shop/products/${B}/price`,{price:0});eq("olib tashlansa — kassadagi",[(await sp(A)).price,(await sp(B)).price],[150000,30000]);

console.log('\n— OEM va qidiruv');
const full=async(n,oem,s,bc)=>(await api('POST','/products',{name:n,part_type:'original',costPrice:1000,sale_price:s,quantity:5,payment_type:'boshlangich',dup_ok:true,oem_codes:oem,...(bc?{barcode:bc}:{})})).id;
const c1=await full('Tirsak chap',['96535088'],200000),c2=await full('Fara oldi',['52054251','96-535-088'],210000),c3=await full('Balon',['11111111'],400000,'4780001112223'),c4=await full('Maxfiy narx',[],200500);await api('PUT','/web-shop/products',{ids:[c1,c2,c3],show_price:true});
const names=async q=>(await shop('/products?'+new URLSearchParams(q))).items.map(p=>p.name);
eq("kod bo'yicha: bir xil kod yonma-yon",(await shop('/products?oem=1')).items.map(p=>[p.name,p.group]),[['Balon','11111111'],['Fara oldi','96-535-088'],['Tirsak chap','96535088']]);eq('kod ichidan',await names({oem:1,q:'5205'}),['Fara oldi']);
eq('bosh sahifa',(await shop('/home')).oem,{label:'OEM kodi',n:3});eq('oddiy qidiruvda kod',(await names({q:'96535088'})).sort(),['Fara oldi','Tirsak chap']);eq('shtrix-kod',await names({q:'4780001112223'}),['Balon']);eq('nomi',await names({q:'balon'}),['Balon']);
for(const q of ['200000','200 000','200 ming',"200000 so'm"])eq(`narx «${q}» (yashirin narxli chiqmaydi)`,await names({q}),['Tirsak chap','Fara oldi']);eq("yo'q narx",await names({q:'9000000'}),[]);

console.log('\n— Ob-havo');
let w=await api('GET','/settings/weather');eq('hozirgi soat olinadi',[w.city,w.now.temp,w.now.kind,w.now.power,w.now.night],['toshkent',-2,'qor',1,false]);await api('GET','/settings/weather');eq("qayta so'ralmaydi",wxHits,1);w=await api('PUT','/settings/weather',{city:'andijon'});eq('shahar',[w.name,wxHits],['Andijon',2]);eq("noto'g'ri shahar",(await raw('PUT','/settings/weather',{city:'x'})).s,400);
const W=await import('../lib/weather.js');eq('kechasi',[W.isNight(W.CITIES[0],Date.parse('2026-12-24T12:30:00Z')),W.isNight(W.CITIES[0],Date.parse('2026-12-24T11:00:00Z')),W.isNight(W.CITIES[0],Date.parse('2026-06-24T14:30:00Z'))],[true,false,false]);

console.log('\n— Savat eslatmasi');
await shop('/state',{items:[{id:c1,qty:1},{id:c3,qty:2}],likes:[A]},5001);await wait(1500);srv.kill();await wait(500);
const store=await import('../db/store.js');const wc=await import('../lib/webCustomers.js');const D=store.readData();const wcu=D.web_customers.find(x=>String(x.chat_id)==='5001');eq('savat saqlangan',wcu?.items.length,2);
const day=k=>Date.parse(new Date(Date.now()+5*36e5).toISOString().slice(0,10)+'T00:00:00+05:00')+k*864e5;const go=async(d,h)=>{bot.length=0;await wc.runWebShopWatch(day(d)+h*36e5);return bot.filter(m=>m.to==='5001')};
eq('11:50 da bormaydi',(await go(3,11.8)).length,0);const m1=await go(3,12.1);eq('12:05 da boradi, matni',[m1.length,m1[0]?.t.split('\n')[0]],[1,'🛒 Savatingizda 2 ta mahsulot kutib turibdi. Buyurtma berasizmi?']);console.log(m1[0]?.t);eq('ikkinchi marta bormaydi',[(await go(3,15)).length,(await go(5,15)).length],[0,0]);
const today=new Date(day(6)+5*36e5+12*36e5).toISOString().slice(0,10);wcu.cart_reminded_at=null;wcu.sale_day=today;eq('shu kuni boshqa xabar borgan: ertaga',[(await go(6,13)).length,(await go(7,13)).length],[0,1]);
console.log(`\n${n-fail}/${n} to'g'ri`);process.exit(fail?1:0);
