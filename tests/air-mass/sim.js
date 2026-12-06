// Air mass quiz: scoring simulation and language parity check. Run from klimatikal/:  node tests/air-mass/sim.js
const path = require('path'), vm = require('vm'), fs = require('fs');
const dir = path.join(__dirname, '..', '..', 'web', 'fun', 'air-mass');
const { SCORES, PROTO, classify, score } = require(path.join(dir, 'quiz.js'));
let bad = 0; const fail = m => { console.log('FAIL', m); bad++; };

// Random answers
const cnt = {}, N = 200000;
for (let i = 0; i < N; i++) {
  const c = classify(score(SCORES.map(q => q[Math.floor(Math.random() * q.length)]))).code;
  cnt[c] = (cnt[c] || 0) + 1;
}
console.log('random', Object.fromEntries(Object.entries(cnt).map(([k, v]) => [k, (v / N * 100).toFixed(1) + '%'])));

// Answering as each type must land on that type
for (const [t, pr] of Object.entries(PROTO)) {
  const p = SCORES.map(q => q.reduce((b, o) => { const d = (o[0] - pr[0]) ** 2 + (o[1] - pr[1]) ** 2 + (o[2] - pr[2]) ** 2; return d < b[0] ? [d, o] : b; }, [1e9])[1]);
  const s = score(p), c = classify(s).code;
  console.log(t, '->', c, JSON.stringify(s));
  if (c !== t) fail(`archetype ${t} classifies as ${c}`);
}

// Both language files must have the same shape as SCORES, so a result cannot differ between /en/ and /id/
for (const lang of ['en', 'id']) {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, `data.${lang}.js`), 'utf8'), ctx);
  const L = ctx.window.QUIZ_TEXT[lang];
  if (L.questions.length !== SCORES.length) fail(`${lang}: ${L.questions.length} questions, SCORES has ${SCORES.length}`);
  L.questions.forEach((q, i) => { if (q.o.length !== SCORES[i].length) fail(`${lang} q${i + 1}: ${q.o.length} options, SCORES has ${SCORES[i].length}`); });
  for (const k of Object.keys(PROTO)) {
    const T = L.types[k];
    if (!T) { fail(`${lang}: missing type ${k}`); continue; }
    for (const f of ['code', 'name', 'title', 'sceneAlt', 'source', 'tag', 'desc', 'atmos', 'front']) if (!T[f]) fail(`${lang} ${k}: missing ${f}`);
    if (T.code !== k) fail(`${lang} ${k}: code is ${T.code}`);
    if (T.strengths.length !== 2 || T.watch.length !== 2) fail(`${lang} ${k}: strengths/watch must have 2 items`);
  }
}
// Every type has a scene, and none of them contains an unresolved value
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, 'scenes.js'), 'utf8'), ctx);
  for (const k of Object.keys(PROTO)) {
    const f = ctx.window.QUIZ_SCENES[k];
    if (!f) { fail(`no scene for ${k}`); continue; }
    const svg = f();
    if (/undefined|NaN/.test(svg)) fail(`scene ${k} has an undefined or NaN value`);
    if (/<script|\son[a-z]+=|style=/i.test(svg)) fail(`scene ${k} has inline script or style, which the CSP rules out`);
  }
}
// The world map data: every type has at least one source region, and the land is present
{
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, 'world.js'), 'utf8'), ctx);
  const Wd = ctx.window.QUIZ_WORLD;
  if (!Wd || !Wd.land || !Wd.outline) fail('world.js has no land or outline');
  else for (const k of Object.keys(PROTO)) if (!(Wd.regions[k] || []).length) fail(`world.js has no source region for ${k}`);
  for (const lang of ['en', 'id']) {
    const c2 = { window: {} }; vm.createContext(c2);
    vm.runInContext(fs.readFileSync(path.join(dir, `data.${lang}.js`), 'utf8'), c2);
    for (const f of ['mapTitle', 'mapHint', 'mapNote', 'mapMini', 'mapResult', 'indonesia', 'copy', 'save', 'share', 'shareText', 'copied', 'copiedText', 'saved', 'imgFooter', 'again', 'copyFailed', 'goTitle', 'goText', 'goCta', 'copyImg', 'copiedImg', 'copyImgFailed', 'shareVia', 'copyLink', 'linkCopied']) if (!c2.window.QUIZ_TEXT[lang].ui[f]) fail(`${lang}: missing ui.${f}`);
  }
}
console.log(bad ? `${bad} problem(s)` : 'ok: scoring and both languages agree');
process.exit(bad ? 1 : 0);
