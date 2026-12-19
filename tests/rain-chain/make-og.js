// Renders web/brand/og-fun-rain-chain.png: node tests/rain-chain/make-og.js <klimatikal dir> <out.html>, then screenshot the HTML with headless Chrome at 1200x630:
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --hide-scrollbars --window-size=1200,630 --screenshot=web/brand/og-fun-rain-chain.png file://<out.html>
// The scene art and icons are taken from web/fun/rain-chain/game.js itself, so the picture always matches the game.
const fs=require('fs'),vm=require('vm'),path=require('path');
const root=process.argv[2], out=process.argv[3];
const src=fs.readFileSync(path.join(root,'web/fun/rain-chain/game.js'),'utf8');
const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
const ctx={};vm.createContext(ctx);
vm.runInContext(part('  function rng','  /* ---- Chapter screen'),ctx);
vm.runInContext('var ICON='+part('const ICON = ','  /* ---- Story skeleton').replace('const ICON = ','').trim().replace(/;$/,''),ctx);
const W=262,H=150;
const tiles=[['dry','late','The rains start late','Hujan datang terlambat'],['storm','heavy','The heaviest rain gets heavier','Hujan terlebat makin lebat'],['tide','tide','Tidal flooding (rob)','Banjir rob'],['calm','mang','Restore the mangrove belt','Pulihkan sabuk mangrove']].map(([st,ic,en,id])=>{
  const svg=`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">${vm.runInContext(`drawScene(${W},${H},"${st}")`,ctx).replace(/rcsk/g,"rcsk"+st).replace(/rcse/g,"rcse"+st)}</svg>`;
  return `<div class="t">${svg}<div class="c"><svg viewBox="0 0 48 48">${ctx.ICON[ic]}</svg><b>${en}</b><i>${id}</i></div></div>`;}).join('');
const f=n=>'file://'+path.join(root,'web/fun/fonts',n);
fs.writeFileSync(out,`<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:SG;font-weight:700;src:url("${f('space-grotesk-latin-700.woff2')}")}
@font-face{font-family:SG;font-weight:500;src:url("${f('space-grotesk-latin-500.woff2')}")}
@font-face{font-family:DM;font-weight:400;src:url("${f('dm-sans-latin-400.woff2')}")}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#0D0630;color:#EAF2EE;font-family:DM,sans-serif;position:relative;overflow:hidden}
.l{position:absolute;left:64px;top:58px;width:470px;height:520px}
.k{font:500 20px SG;letter-spacing:.14em;text-transform:uppercase;color:#8BBEB2}
h1{font:700 88px/1 SG;margin-top:34px;letter-spacing:-.01em}
h1 em{font-style:normal;color:#E6F9AF}
.id{font:500 34px/1.2 SG;color:#8BBEB2;margin-top:22px}
.meta{font-size:22px;color:#9FB8B4;margin-top:22px;line-height:1.5}
.logo{position:absolute;left:0;bottom:0;height:44px}
.g{position:absolute;left:580px;top:56px;width:560px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
.t{position:relative;height:244px;border-radius:16px;overflow:hidden;border:1px solid #384E77}
.t>svg{display:block;width:100%;height:100%}
.c{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:150px;background:rgba(255,255,255,.96);color:#12303d;border-radius:12px;padding:7px 8px 9px;text-align:center;box-shadow:0 3px 10px rgba(13,6,48,.4)}
.c svg{width:46px;height:46px;display:block;margin:0 auto 3px}
.c b{display:block;font:700 15px/1.15 SG}
.c i{display:block;font:400 13px/1.2 DM;font-style:normal;color:#52707c;margin-top:3px}
</style><div class="l"><div class="k">Just for fun</div><h1>Rain <em>Chain</em></h1><div class="id">Rantai Hujan</div><div class="meta">A climate story game on the Demak coast<br>Gim cerita iklim di pesisir Demak</div><img class="logo" src="${'file://'+path.join(root,'web/brand/klimatikal-lockup-on-dark.svg')}" alt=""></div><div class="g">${tiles}</div>`);
