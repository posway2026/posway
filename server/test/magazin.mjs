// Magazin sahifasi, kategoriya va botdagi tahrirlash. Ishga tushirish: node test/magazin.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import crypto from 'crypto';import {fork} from 'child_process';import {fileURLToPath} from 'url';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-magazin'),P=4341;fs.rmSync(DIR,{recursive:true,force:true});fs.mkdirSync(DIR,{recursive:true});
http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5981);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_OWNER_IDS:'77',TELEGRAM_API_BASE:'http://127.0.0.1:5981'},stdio:['ignore','ignore','inherit','ipc']});process.on('exit',()=>srv.kill());
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
let tok;const raw=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
const api=async(m,p,b)=>{const r=await raw(m,p,b);if(r.s!==200)throw new Error(m+p+r.s+JSON.stringify(r.j));return r.j};
let n=0,fail=0;const eq=(t,a,b)=>{n++;const ok=JSON.stringify(a)===JSON.stringify(b);if(!ok)fail++;console.log(`${ok?'✓':'✗'} ${t}${ok?'':`: kutilgan ${JSON.stringify(b)}, chiqdi ${JSON.stringify(a)}`}`)};
const key=(id,days=180,t='1:t')=>{const b=`${id}.${Math.floor(Date.now()/864e5)+days}`;return `${b}.${crypto.createHmac('sha256','posway-shop:'+t).update(b).digest('hex').slice(0,40)}`};
const shop=async(p,b,who=77,k)=>{const r=await fetch(`http://127.0.0.1:${P}/api/shop${p}`,{method:b?'POST':'GET',headers:{'content-type':'application/json','x-shop-key':k||key(who)},body:b?JSON.stringify(b):undefined});return{s:r.status,j:await r.json().catch(()=>({}))}};
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const mk=async(name,x={})=>(await api('POST','/products',{name,part_type:'original',costPrice:50000,sale_price:100000,quantity:10,payment_type:'boshlangich',dup_ok:true,...x})).id;
const prod=async id=>(await api('GET','/products')).find(p=>p.id===id);
const oy=await mk('Damas bokovoy oyna',{car_models:'Damas'}),oy2=await mk('Damas orqa oyna',{car_models:'Damas'}),oy3=await mk('Nexia labavoy',{car_models:'Nexia'}),moy=await mk('Motor moyi 5w30'),flt=await mk("Yog' filtri"),x1=await mk('Shaldiroq katta'),x2=await mk('Shaldiroq kichik'),kol=await mk('Tormoz kolodka',{car_models:'Damas'});

console.log('\n— Yopiq magazin');
eq('mijozga yopiq',(await shop('/home',null,5001)).s,404);let h=await shop('/home');eq('egasi yopiq holatda ham ochadi',[h.s,h.j.me.edit,h.j.me.shut],[200,true,true]);
await api('PUT','/web-shop/settings',{enabled:true,return_text:'3 kun ichida, qadog\'i buzilmagan holda'});await api('PUT','/web-shop/products',{ids:[oy,oy2,oy3,moy,flt,x1,x2,kol],show_price:true});
const ali=(await api('POST','/customers',{full_name:'Ali',phone:'901110001'})).id;
console.log('\n— Avtomatik kategoriya');
h=await shop('/home');eq("ro'yxat va soni",h.j.categories,[{name:'Oynalar',n:3},{name:'Tormoz',n:1},{name:'Filtr va moylar',n:2},{name:'Boshqa',n:2}]);
const names=async q=>(await shop('/products?'+new URLSearchParams(q))).j.items.map(p=>p.name).sort();eq('kategoriya ichi',await names({cat:'Oynalar'}),['Damas bokovoy oyna','Damas orqa oyna','Nexia labavoy']);

console.log('\n— Mahsulot sahifasi');
for(let i=0;i<2;i++)await api('POST','/sales',{items:[{product_id:moy,product_name:'m',quantity:1,unit_price:100000},{product_id:flt,product_name:'f',quantity:1,unit_price:100000}],paid_naqd:200000,paid_karta:0});
let pg=(await shop('/product/'+oy)).j;eq("o'xshashlari: avval shu mashinaniki",pg.similar.map(p=>p.id),[oy2,oy3]);eq('kafolat, qaytarish',[pg.warranty_days,pg.return_text],[1,"3 kun ichida, qadog'i buzilmagan holda"]);
eq('birga olishadi (2 chekda birga)',(await shop('/product/'+moy)).j.together.map(p=>p.id),[flt]);eq("tannarx, qoldiq soni, ta'minotchi chiqmaydi",/cost|quantity|supplier|50000|qty/i.test(JSON.stringify(pg)),false);
eq("yo'q mahsulot",(await shop('/product/9999')).s,404);

console.log('\n— Kim tahrirlay oladi');
const bad=async(who,k)=>[(await shop('/edit/list',null,who,k)).s,(await shop('/edit/'+oy,{price:1000},who,k)).s,(await shop(`/edit/${oy}/photos`,{photos:[]},who,k)).s,(await shop('/edit/learn',{word:'aaaa',category:'Motor'},who,k)).s];
eq('begona',await bad(9999),[401,401,401,401].map(()=>403));eq('soxta kalit',await bad(77,key(77,180,'2:x')),[401,401,401,401]);eq("muddati o'tgan kalit",await bad(77,key(77,-1)),[401,401,401,401]);
// mijozni va xodimni Telegram'ga bog'lash
const wh=async(from,text,x={})=>{const s=JSON.parse(fs.readFileSync(DIR+'/shop-data.json')).meta?.telegram_webhook_secret;return fetch(`http://127.0.0.1:${P}/api/telegram/webhook`,{method:'POST',headers:{'content-type':'application/json',...(s?{'x-telegram-bot-api-secret-token':s}:{})},body:JSON.stringify({update_id:Date.now(),message:{message_id:1,date:Math.floor(Date.now()/1000),from:{id:from,first_name:'T'},chat:{id:from,type:'private'},text,...x}})})};

console.log('\n— ✏️ Egasi tahrirlaydi');
let e=(await shop('/edit/list')).j.items;eq("nima yetishmaydi",e.find(x=>x.id===x1).missing,['rasm','tavsif','mashina','kategoriya']);eq('hali tegilmagan',e.every(x=>!x.edited),true);
let r=await shop('/edit/'+oy,{text:'  Asl oyna\n\n\n\nGM  ',car_models:'Damas,  Labo',price:80000,label:'Aksiya'});eq('saqlandi',[r.s,r.j.text,r.j.car_models,!!r.j.edited,r.j.missing],[200,'Asl oyna\n\nGM','Damas, Labo',true,['rasm']]);
pg=(await shop('/product/'+oy)).j;eq('arzonlashdi: eskisi chizilgan, yozuv bor',[pg.item.price,pg.item.old_price,pg.item.sale,pg.item.sale_label,pg.text],[80000,100000,20,'Aksiya','Asl oyna\n\nGM']);
eq("kassadagi narx, qoldiq, tannarx o'zgarmadi",(p=>[p.sale_price,p.quantity,p.costPrice])(await prod(oy)),[100000,10,50000]);
await shop('/edit/'+oy,{price:80000,label:''});eq('yozuvni olib tashlasa',(await shop('/product/'+oy)).j.item.sale_label??null,null);
await shop('/edit/'+oy,{price:130000});eq("qimmatlashdi: eskisi ko'rinmaydi",(i=>[i.price,i.old_price,i.sale])((await shop('/product/'+oy)).j.item),[130000,null,0]);
await shop('/edit/'+oy,{price:90000,keep_old:false});eq("arzon, lekin «eskisi ko'rinmasin»",(i=>[i.price,i.old_price])((await shop('/product/'+oy)).j.item),[90000,null]);
await shop('/edit/'+oy,{price:100000});eq("do'kon narxiga qaytdi",[(await prod(oy)).web_own_price??null,(await prod(oy)).web_sale??null],[null,null]);
r=await shop('/edit/'+oy,{price:40000,text:'yangi'});eq("tannarxdan past: avval so'raydi, hech narsa yozilmaydi",[r.s,r.j.ask,(await prod(oy)).web_text],[409,true,'Asl oyna\n\nGM']);eq('rozi bo\'lsa saqlanadi',(await shop('/edit/'+oy,{price:40000,sure:true})).j.price,40000);await shop('/edit/'+oy,{price:100000});
eq('0 narx',(await shop('/edit/'+oy,{price:0})).s,400);eq("noma'lum kategoriya",(await shop('/edit/'+oy,{category:'Yoq',text:'z'})).s,400);eq('tugagan sana',(await shop('/edit/'+oy,{price:90000,until:'2020-01-01'})).s,400);
const J='data:image/jpeg;base64,'+Buffer.concat([Buffer.from([0xff,0xd8]),crypto.randomBytes(320*1024)]).toString('base64'),T='data:image/jpeg;base64,'+Buffer.concat([Buffer.from([0xff,0xd8]),crypto.randomBytes(9000)]).toString('base64');
const ph=[];for(let i=0;i<5;i++)ph.push((await shop(`/edit/${oy}/photo`,{image:J,thumb:T})).j.photos.at(-1));eq('5 ta katta rasm yuklandi',new Set(ph).size,5);eq('6-chisi yo\'q',(await shop(`/edit/${oy}/photo`,{image:J,thumb:T})).s,400);
eq('tartib',(await shop(`/edit/${oy}/photos`,{photos:[ph[4],ph[0]]})).j.photos,[ph[4],ph[0]]);eq("o'chirilgani yo'q",(await fetch(`http://127.0.0.1:${P}/api/shop/photo/${ph[1]}`)).status,404);eq('begonaga katta so\'rov yopiq',[413,403].includes((await shop(`/edit/${oy}/photo`,{image:J,thumb:T},9999)).s),true);
eq("to'liq bo'ldi",(await shop('/edit/'+oy)).j.missing,[]);

console.log('\n— Kategoriyani o\'rgatish');
r=await shop('/edit/'+x1,{category:'Salon'});eq("taklif: «Shaldiroq» yana 1 tasida bor",r.j.learn.map(x=>[x.word,x.n]),[['Shaldiroq',1]]);await shop('/edit/learn',{word:'Shaldiroq',category:'Salon'});eq("boshqasi ham o'tdi",await names({cat:'Salon'}),['Shaldiroq katta','Shaldiroq kichik']);
await mk('Yangi shaldiroq');eq("yangi kelgani o'zi o'sha yerga",(await shop('/edit/list')).j.items.find(p=>p.name==='Yangi shaldiroq').cat,'Salon');
await shop('/edit/'+kol,{category:'Motor'});eq("qo'lda tanlangani turadi",(await shop('/edit/list')).j.items.find(p=>p.id===kol).cat,'Motor');await shop('/edit/'+kol,{category:''});eq('avtomatikka qaytdi',(await shop('/edit/'+kol)).j.cat,'Tormoz');
await shop('/edit/'+kol,{category:'Motor'});let c=(await api('GET','/web-shop/categories')).categories;await api('PUT','/web-shop/categories',{categories:c.map(x=>({...x,old:x.name,name:x.name==='Motor'?'Dvigatel':x.name}))});eq('nomi o\'zgardi, mahsulot ham',(await shop('/edit/'+kol)).j.cat,'Dvigatel');eq("o'rgatilgani saqlandi",await names({cat:'Salon'}).then(x=>x.length),3);
eq('ikki xil bir nom',(await raw('PUT','/web-shop/categories',{categories:[{name:'A'},{name:'a'}]})).s,400);await api('PUT','/web-shop/categories',{categories:[{name:'Oynalar',words:'oyna'}]});eq("o'chirilsa — Boshqa",(await shop('/edit/'+kol)).j.cat,'Boshqa');
console.log('\n— Posway\'dagi boshqaruv');
r=await api('PUT',`/web-shop/products/${moy}/info`,{text:'Yaxshi moy',category:'Oynalar'});eq('tavsif',r.products.find(p=>p.id===moy).text,'Yaxshi moy');await api('PUT',`/web-shop/products/${moy}/sale`,{price:90000,label:'Yil oxiri'});eq('yozuvli aksiya',(await shop('/product/'+moy)).j.item.sale_label,'Yil oxiri');
// ruxsatsiz xodim
await api('POST','/auth/users',{full_name:'Kas',username:'kas',password:'Kassir123',role:'kassir',permissions:['sotuv']});tok=(await raw('POST','/auth/login',{username:'kas',password:'Kassir123'})).j.token;eq('ruxsatsiz xodim',[(await raw('PUT',`/web-shop/products/${moy}/info`,{text:'x'})).s,(await raw('GET','/web-shop/categories')).s,(await raw('POST','/web-shop/learn',{word:'moyi',category:'Oynalar'})).s],[403,403,403]);
console.log(`\n${n-fail}/${n} to'g'ri`);process.exit(fail?1:0);
