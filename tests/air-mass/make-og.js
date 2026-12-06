// Renders web/brand/og-fun-air-mass.png: node tests/air-mass/make-og.js <klimatikal dir> <out.html>, then screenshot the HTML with headless Chrome at 1200x630 (see HANDOFF.md).
const fs=require('fs'),vm=require('vm'),path=require('path');
const root=process.argv[2], out=process.argv[3];
const ctx={window:{}};vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root,'web/fun/air-mass/scenes.js'),'utf8'),ctx);
const f=n=>'file://'+path.join(root,'web/fun/fonts',n);
const order=['cA','cP','mP','cT','mT','mE'];
const tiles=order.map(c=>`<div class="t">${ctx.window.QUIZ_SCENES[c]().replace('class="fz-flash"','class="fz-flash" style="opacity:.95"')}<b>${c}</b></div>`).join('');
const html=`<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:SG;font-weight:700;src:url("${f('space-grotesk-latin-700.woff2')}")}
@font-face{font-family:SG;font-weight:500;src:url("${f('space-grotesk-latin-500.woff2')}")}
@font-face{font-family:DM;font-weight:400;src:url("${f('dm-sans-latin-400.woff2')}")}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#0D0630;color:#EAF2EE;font-family:DM,sans-serif;position:relative;overflow:hidden}
.l{position:absolute;left:64px;top:58px;width:500px;height:520px}
.k{font:500 20px SG;letter-spacing:.14em;text-transform:uppercase;color:#8BBEB2}
h1{font:700 74px/1.04 SG;margin-top:34px;letter-spacing:-.01em}
h1 em{font-style:normal;color:#E6F9AF}
.id{font:500 32px/1.2 SG;color:#8BBEB2;margin-top:26px}
.meta{font-size:22px;color:#9FB8B4;margin-top:22px;line-height:1.5}
.logo{position:absolute;left:0;bottom:0;height:44px}
.g{position:absolute;left:600px;top:96px;width:556px;display:grid;grid-template-columns:1fr 1fr;gap:14px}
.t{position:relative;height:136px;border-radius:16px;overflow:hidden;border:1px solid #384E77}
.t svg{display:block;width:100%;height:100%}
.t b{position:absolute;left:10px;top:10px;background:#0D0630;color:#E6F9AF;font:700 18px SG;border-radius:99px;padding:3px 12px}
</style><div class="l"><div class="k">Just for fun</div><h1>Which air mass <em>are you?</em></h1><div class="id">Massa udara yang mana kamu?</div><div class="meta">9 questions · 6 air masses<br>9 pertanyaan · 6 massa udara</div><img class="logo" src="file://${path.join(root,'web/brand/klimatikal-lockup-on-dark.svg')}"></div><div class="g">${tiles}</div>`;
fs.writeFileSync(out,html);
