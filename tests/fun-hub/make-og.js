// Renders web/brand/og-fun-hub.png: node tests/fun-hub/make-og.js <klimatikal dir> <out.html>, then screenshot with headless Chrome at 1200x630:
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --hide-scrollbars --window-size=1200,630 --screenshot=web/brand/og-fun-hub.png file://<out.html>
// Art comes from the two games themselves (air-mass scenes.js, rain-chain game.js).
const fs=require('fs'),vm=require('vm'),path=require('path');
const root=process.argv[2], out=process.argv[3];
const qc={window:{}};vm.createContext(qc);
vm.runInContext(fs.readFileSync(path.join(root,'web/fun/air-mass/scenes.js'),'utf8'),qc);
const src=fs.readFileSync(path.join(root,'web/fun/rain-chain/game.js'),'utf8');
const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
const rc={};vm.createContext(rc);
vm.runInContext(part('  function rng','  /* ---- Chapter screen'),rc);
vm.runInContext('var ICON='+part('const ICON = ','  /* ---- Story skeleton').replace('const ICON = ','').trim().replace(/;$/,''),rc);
const W=250,H=300;
const quiz=qc.window.QUIZ_SCENES.mT().replace('class="fz-flash"','class="fz-flash" style="opacity:.95"');
const rain=`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">${vm.runInContext(`drawScene(${W},${H},"storm")`,rc)}</svg>`;
const f=n=>'file://'+path.join(root,'web/fun/fonts',n);
fs.writeFileSync(out,`<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:SG;font-weight:700;src:url("${f('space-grotesk-latin-700.woff2')}")}
@font-face{font-family:SG;font-weight:500;src:url("${f('space-grotesk-latin-500.woff2')}")}
@font-face{font-family:DM;font-weight:400;src:url("${f('dm-sans-latin-400.woff2')}")}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#0D0630;color:#EAF2EE;font-family:DM,sans-serif;position:relative;overflow:hidden}
.l{position:absolute;left:64px;top:58px;width:500px;height:520px}
.k{font:500 20px SG;letter-spacing:.14em;text-transform:uppercase;color:#8BBEB2}
h1{font:700 104px/1 SG;margin-top:34px;letter-spacing:-.01em}
h1 em{font-style:normal;color:#E6F9AF}
.id{font:500 32px/1.25 SG;color:#8BBEB2;margin-top:26px}
.meta{font-size:22px;color:#9FB8B4;margin-top:22px;line-height:1.5}
.logo{position:absolute;left:0;bottom:0;height:44px}
.g{position:absolute;left:600px;top:56px;width:540px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.t{position:relative;height:518px;border-radius:16px;overflow:hidden;border:1px solid #384E77}
.t>svg{display:block;width:100%;height:100%}
.t .c{position:absolute;left:10px;right:10px;bottom:10px;background:rgba(13,6,48,.88);border-radius:12px;padding:10px 12px}
.c b{display:block;font:700 20px/1.15 SG;color:#E6F9AF}
.c i{display:block;font:400 15px/1.3 DM;font-style:normal;color:#9FB8B4;margin-top:3px}
</style><div class="l"><div class="k">Klimatikal</div><h1>Just for <em>fun</em></h1><div class="id">Cuaca dan iklim untuk dimainkan</div><div class="meta">A quiz and a story game<br>Kuis dan gim cerita</div><img class="logo" src="${'file://'+path.join(root,'web/brand/klimatikal-lockup-on-dark.svg')}" alt=""></div><div class="g"><div class="t">${quiz}<div class="c"><b>Which air mass are you?</b><i>Massa udara yang mana kamu?</i></div></div><div class="t">${rain}<div class="c"><b>Rain Chain</b><i>Rantai Hujan</i></div></div></div>`);
