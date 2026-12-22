// Sinov uchun soat: ota jarayon vaqtni oldinga suradi.
let off=0;const R=Date;class F extends R{constructor(...a){a.length?super(...a):super(R.now()+off)}static now(){return R.now()+off}}
globalThis.Date=F;process.on('message',m=>{if(m.off!=null){off=m.off;process.send({ok:1})}});
