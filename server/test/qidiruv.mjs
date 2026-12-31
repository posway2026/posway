// Qidiruv va «bitta oynadagi kirimlar bitta ro'yxat». Ishga tushirish: node test/qidiruv.mjs
import os from 'os';import path from 'path';import fs from 'fs';import http from 'http';import {fork} from 'child_process';import {fileURLToPath} from 'url';
import {searchList,lookalikes} from '../lib/searchText.js';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),DIR=path.join(os.tmpdir(),'posway-qidiruv'),P=4347;fs.rmSync(DIR,{recursive:true,force:true});
let fail=0,n=0;const ok=(t,c,x='')=>{n++;if(!c)fail++;console.log(`${c?'✓':'✗'} ${t}${c?'':' → '+JSON.stringify(x).slice(0,400)}`)};
const nusxa=S+'/../client/src/lib/searchText.js';if(fs.existsSync(nusxa))ok('searchText nusxalari bir xil',fs.readFileSync(nusxa,'utf8')===fs.readFileSync(S+'/lib/searchText.js','utf8'));
const N=['Nexia labovoy butilka','TEST Nexia fara','Damas labavoy','Korzinka sons kom','Balon Cobalt','Salon filtri','Kolodka oldi','Tormoz diski','Moy 10W40','Moy 5W40','Antifriz Felix 1 litr',"O'ng oyna",'Bakovoy oyna chap','ШУХРАТ КОБИЛОВ','Printx_Urgut'].map((name,i)=>({name,code:'20000000000'+(10+i)}));
const F=q=>searchList(N,q,x=>[x.name],x=>[x.code]).map(x=>x.name);
for(const [q,want] of [['nex btlka',['Nexia labovoy butilka']],['\t   Nexia labovoy butilka ',['Nexia labovoy butilka']],['butilka nexia',['Nexia labovoy butilka']],['лабовой',['Nexia labovoy butilka','Damas labavoy']],['lbvy',['Nexia labovoy butilka','Damas labavoy']],['dms',['Damas labavoy']],['balon',['Balon Cobalt']],['ballon kobalt',['Balon Cobalt']],['kldka',['Kolodka oldi']],['trmz dsk',['Tormoz diski']],['10w40',['Moy 10W40']],['moy 10w-40',['Moy 10W40']],["ong oyna",["O'ng oyna"]],['shuhrat',['ШУХРАТ КОБИЛОВ']],['prntx',['Printx_Urgut']],['2000000000012',['Damas labavoy']],['0012',['Damas labavoy']],['zzz',[]],['99999',[]],['nexai',['Nexia labovoy butilka','TEST Nexia fara']],['',N.map(x=>x.name)]]){const r=F(q);ok(`«${q.trim()}» → ${want.length} ta`,JSON.stringify(r)===JSON.stringify(want),r)}
{const L=['Nexia labovoy butilka','Nexia fara','Damas labavoy','Damas kapot','Moy 10W40','Moy 5W40'].map((name,id)=>({id,name}));const A=nm=>lookalikes(L,nm).map(p=>p.name);
for(const [q,w] of [['Nexia labavoy',['Nexia labovoy butilka']],['Nexia lobovay butulka premium',['Nexia labovoy butilka']],['Kapot',['Damas kapot']],['Nexia amortizator',[]],['Spark kapot',[]],['Moy 15W40',[]],['Labavoy',['Damas labavoy','Nexia labovoy butilka']]])ok(`o'xshashi: «${q}»`,JSON.stringify(A(q))===JSON.stringify(w),A(q))}
http.createServer((q,r)=>{q.resume();q.on('end',()=>{r.setHeader('content-type','application/json');r.end('{"ok":true,"result":{}}')})}).listen(5994);
const srv=fork('index.js',[],{cwd:S,env:{...process.env,LOGIN_KODSIZ:'1',PORT:P,DATA_DIR:DIR,DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'1:t',TELEGRAM_API_BASE:'http://127.0.0.1:5994'},stdio:['ignore','ignore','inherit','ipc']});process.on('exit',()=>srv.kill());
for(let i=0;i<60;i++){try{await fetch(`http://127.0.0.1:${P}/api/health`);break}catch{await new Promise(r=>setTimeout(r,150))}}
let tok;const api=async(m,p,b)=>{const r=await fetch(`http://127.0.0.1:${P}/api${p}`,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:b?JSON.stringify(b):undefined});return r.json().catch(()=>({}))};
tok=(await api('POST','/auth/login',{username:'admin',password:'admin123'})).token;
const mk=b=>api('POST','/products',{part_type:'original',costPrice:100000,sale_price:150000,quantity:10,payment_type:'boshlangich',...b});
const kir=(id,b)=>api('POST',`/products/${id}/kirim`,{quantity:5,unit_cost:120000,payment_type:'boshlangich',...b});
const sup=async nm=>api('GET',`/supplier-debts/${encodeURIComponent(nm)}/entries`);
console.log("\n— Oldindan bor: bitta ro'yxat");
const a=await mk({name:'Nexia labovoy butilka',supplier_name:'Aziz'});ok('opening_id qaytdi',a.opening_id>0&&!a.document_id,a);
const b=await mk({name:'Damas kapot',supplier_name:'Aziz',opening_id:a.opening_id});const c=await kir(a.id,{supplier_name:'Aziz',opening_id:a.opening_id});ok("uchalasi bitta ro'yxatda",b.opening_id===a.opening_id&&c.opening_id===a.opening_id,[b,c]);
let d=await api('GET',`/supplier-debts/openings/${a.opening_id}`);ok('batafsil: 3 qator, 2 600 000, joyi va kim kiritgani bor',d.items?.length===3&&d.total===2600000&&d.location_name&&d.by,d);
let s=await sup('Aziz');ok("ta'minotchida bitta ro'yxat, qarz yo'q",s.openings?.length===1&&s.documents?.length===0,s);
const o2=await mk({name:'Boshqa narsa',supplier_name:'Farhod',opening_id:a.opening_id});ok("boshqa ta'minotchi — alohida ro'yxat",o2.opening_id!==a.opening_id,o2);
ok("ta'minotchi ro'yxatda ko'rinadi",(await api('GET','/supplier-debts')).some(x=>x.supplier_name==='Farhod'));ok("kassaga tegmadi",(await api('GET','/cash-movements')).length===0);
console.log("\n— Pulli kirim: bitta ro'yxat");
const e=await mk({name:'Fara',supplier_name:'Aziz',payment_type:'naqd',quantity:2});ok('document_id qaytdi',e.document_id>0&&!e.opening_id,e);
const f=await kir(b.id,{supplier_name:'Aziz',payment_type:'nasiya',quantity:3,unit_cost:50000,document_id:e.document_id});ok('ikkinchisi shu hujjatda',f.document_id===e.document_id,f);
s=await sup('Aziz');const doc=s.documents?.[0];ok("ta'minotchida 1 hujjat, 2 qator, 350 000",s.documents?.length===1&&doc.items.length===2&&doc.total===350000&&!doc.is_legacy,s.documents);
d=await api('GET',`/supplier-debts/kirim-document/${e.document_id}`);ok("to'lovi: naqd 200 000 + nasiya 150 000",d.payment.naqd===200000&&d.payment.nasiya===150000&&d.location_name,d);
const list=(await api('GET','/supplier-debts')).find(x=>x.supplier_name==='Aziz');ok('qarz 150 000, jami 350 000',list.balance===150000&&list.total_purchased===350000,list);
ok('jami = darhol + qarz; qoldiq = qarz − to\'langan − qaytgan',list.total_purchased===list.total_cash+list.total_debt&&list.total_cash===200000&&list.balance===list.total_debt-list.total_paid-list.total_returned,list);const cash=await api('GET','/cash-movements');ok('kassadan faqat 200 000',cash.length===1&&cash[0].amount===200000,cash);
const del=await api('DELETE',`/supplier-debts/kirim-document/${e.document_id}`,{reason:'xato'});s=await sup('Aziz');ok("bekor qilinsa ikkalasi ham qaytadi",!del.error&&s.documents.length===0&&(await api('GET','/cash-movements')).length===0,del);
console.log('\n— Tarixda batafsil');
const mv=await api('GET','/stock-movements?q='+encodeURIComponent('  nex btlka'));ok('tarixda ham «nex btlka» topiladi, hammasida batafsil',mv.length===2&&mv.every(m=>m.doc?.kind==='opening'&&m.doc.exists),mv);
ok('mahsulotlarda topiladi',(await api('GET','/products?search='+encodeURIComponent('\tNexia labovoy butilka'))).length===1&&(await api('GET','/products?search=nex%20btlka')).length===1);
await mk({name:'Nexia labavoy',part_type:'oem'});const sim=await api('GET','/products/similar');ok("takrorlangani «O'xshash mahsulotlar»da chiqadi",JSON.stringify(sim).includes('Nexia labavoy'),sim);
console.log("\n— Kombo qoldig'i qidiruvda (bot va AI)");
{const{buildSearchText}=await import('../lib/productSearch.js');const D=(b)=>({locations:[{id:1,name:"Do'kon",type:'dokon',is_active:true}],products:[{id:1,name:'Bar onex',quantity:7,stock:{1:7},sale_price:180000,costPrice:150000},{id:2,name:'Sharavoy',quantity:b,stock:{1:b},sale_price:50000,costPrice:30000},{id:3,name:'Test kombo',is_combo:true,combo_parts:[{product_id:1,qty_per:1},{product_id:2,qty_per:2}],quantity:0,sale_price:210000,costPrice:210000}]});
const a=buildSearchText(D(17),'test kombo'),b=buildSearchText(D(1),'test kombo');
ok('7 ta sotsa bo\'ladi',/yana 7 ta sotsa bo'ladi/.test(a)&&!/Qolmagan/.test(a),a);ok('yetmasa aytadi',/yetmaydi/.test(b),b);ok("ichidagilari ko'rinadi",/Bar onex ×1, Sharavoy ×2/.test(a),a);}
console.log("\n— Kassadagi «Qaytarish»: hamma cheklar ichidan topish");
{const o=await mk({name:'Matiz oyna',brand:'Timsoll',sale_price:360000});const m=await mk({name:'Matiz moyi',sale_price:180000});const c=await api('POST','/customers',{full_name:'Aziz Karimov',phone:'+998901234567'});
const sale=(l,x)=>api('POST','/sales',{items:l.map(([p,q,nm,pr])=>({product_id:p.id,product_name:nm,quantity:q,unit_price:pr})),paid_naqd:0,paid_karta:0,...x});
const a=await sale([[o,1,'Matiz oyna',360000],[m,1,'Matiz moyi',180000]],{paid_naqd:540000}),b=await sale([[m,2,'Matiz moyi',180000]],{customer_id:c.id,paid_naqd:360000});const A=a.id||a.sale?.id,B=b.id||b.sale?.id;
const f=async(q,x='')=>(await api('GET','/sales/find?q='+encodeURIComponent(q)+x)).rows?.map(r=>r.id);const is=(t,g,w)=>ok(t,JSON.stringify(g)===JSON.stringify(w),g);
is('nomi bilan',await f('matiz oyna'),[A]);is('brendi bilan',await f('timsol'),[A]);is('mijozi bilan',await f('karimov'),[B]);is('telefon oxiri bilan',await f('4567'),[B]);is('summasi bilan',await f('540 000'),[A]);is('raqami bilan',await f('#'+A),[A]);is('boshqa kunda yo\'q',await f('','&from=2020-01-01&to=2020-01-02'),[]);
const adm=tok;const user=async(u,permissions)=>{tok=adm;await api('POST','/auth/users',{full_name:u,username:u,password:'zx81qw',role:'kassir',permissions});tok=(await api('POST','/auth/login',{username:u,password:'zx81qw'})).token};
await user('sotuvchi',['sotuv']);ok('ruxsatsiz xodimga ochilmaydi',!!(await api('GET','/sales/find')).error);
await user('qaytaruvchi',['sotuv','qaytarish']);const r=await api('GET','/sales/find');ok("qaytarish ruxsati bor xodimga: 31 kun, tan narxsiz",r.days===31&&r.count===2&&!/cost|margin|profit/i.test(JSON.stringify(r)),r);
tok=adm;const it=(await api('GET','/sales/'+A)).items.find(x=>x.product_id===o.id);const ret=await api('DELETE','/sales/'+A,{returnItemIds:[it.id],itemConditions:{[it.id]:'sellable'},refund:{naqd:360000,karta:0}});const row=(await api('GET','/sales/find?q=oyna')).rows?.[0];
ok("qisman qaytgan chek ham topiladi, qaytgani belgilangan",!ret.error&&row?.id===A&&row.returned===360000&&!row.fully_returned&&row.items.some(x=>x.returned&&/oyna/.test(x.name)),[ret,row]);}
console.log(`\n${n-fail}/${n} to'g'ri`);process.exit(fail?1:0);
