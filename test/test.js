/* DersPlan testleri – çalıştırma: node test/test.js
 * Tarayıcı betiklerini (çözücü, model, içe aktarma, SheetJS) tek bir vm bağlamında yükler.
 * 1) Çözücü: örnek okul ve 30 şubelik okul; zorunlu kısıtlar bağımsız doğrulanır.
 * 2) İçe aktarma: çözülmüş programı Excel tablosu / öğretmen programı / çarşaf / liste biçimine çevirip
 *    geri okur ve atama + yerleşimlerin aynen geri geldiğini kontrol eder.
 */
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'www');
const ctx = vm.createContext({ console, performance, setTimeout, Uint8Array, Int32Array, Float64Array });
for (const f of ['lib/xlsx.full.min.js', 'js/solver.js', 'js/model.js', 'js/importer.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
const { Model, ImportCore, TimetableSolver, XLSX } = vm.runInContext('({ Model, ImportCore, TimetableSolver, XLSX })', ctx);
const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) fails++; };

function solveState(sec, seed) {
  const comp = Model.compile();
  const r = TimetableSolver().solve(comp.pb, { timeLimit: sec, seed });
  const X = TimetableSolver().createContext(comp.pb);
  return { comp, r, errs: X.validate(r.starts) };
}
function applyStarts(comp, starts) { comp.refs.forEach((ref, i) => Model.setPlacement(ref, starts[i], false)); }

/* ---------- 1. Çözücü ---------- */
console.log('Çözücü – örnek okul');
Model.demo();
let t = Date.now(), s1 = solveState(4, 1);
ok(s1.r.unplaced.length === 0, `tüm bloklar yerleşti (${s1.r.breakdown.placed}/${s1.r.breakdown.total}) ${((Date.now() - t) / 1000).toFixed(1)} sn, ceza ${Math.round(s1.r.cost)}`);
ok(s1.errs.length === 0, 'zorunlu kısıt ihlali yok');
ok(s1.r.invalid === 0, 'çözücü iç doğrulaması temiz');
// kilitli ders korunur
const L0 = Model.state.lessons[0];
applyStarts(s1.comp, s1.r.starts);
Model.placementItems(L0)[0].locked = true;
const lockedAt = { ...Model.placementItems(L0)[0] };
const s1b = solveState(2, 7);
const k0 = s1b.comp.refs.findIndex(r => r.lessonId === L0.id && r.k === 0);
ok(s1b.r.starts[k0] === lockedAt.d * Model.P + lockedAt.p, 'kilitli ders yerinde kaldı');

console.log('Çözücü – 30 şube, 66 öğretmen');
Model.state = Model.blank();
const subs = [['Türkçe', 5], ['Matematik', 6], ['Fen', 4], ['Sosyal', 3], ['İngilizce', 4], ['Din', 2], ['Beden', 2], ['Müzik', 1], ['Görsel', 1], ['Bilişim', 2], ['Rehberlik', 1], ['Seçmeli', 4]];
const per = { 'Türkçe': 8, 'Matematik': 9, 'Fen': 6, 'Sosyal': 5, 'İngilizce': 6, 'Din': 3, 'Beden': 3, 'Müzik': 2, 'Görsel': 2, 'Bilişim': 3, 'Rehberlik': 6, 'Seçmeli': 6 };
const tchs = {}; for (const [n, k] of Object.entries(per)) tchs[n] = Array.from({ length: k }, (_, i) => Model.newEntity('teachers', `${n} Öğretmeni ${i + 1}`));
let cnt = {};
for (let g = 5; g <= 9; g++) for (const L of 'ABCDEF') {
  const c = Model.newEntity('classes', `${g}-${L}`);
  for (const [n, h] of subs) {
    const s = Model.getOrCreate('subjects', n); cnt[n] = (cnt[n] || 0) + 1;
    Model.state.lessons.push({ id: Math.random().toString(36).slice(2), subjectId: s.id, classIds: [c.id], teacherIds: [tchs[n][(cnt[n] - 1) % tchs[n].length].id], hours: h, split: '', group: '', roomId: '', sameDay: false });
  }
}
t = Date.now(); const s2 = solveState(20, 3);
ok(s2.r.unplaced.length === 0, `tüm bloklar yerleşti (${s2.r.breakdown.placed}/${s2.r.breakdown.total}) ${((Date.now() - t) / 1000).toFixed(1)} sn, ceza ${Math.round(s2.r.cost)}, sınıf boş saati ${s2.r.breakdown.cGap}`);
ok(s2.errs.length === 0, 'zorunlu kısıt ihlali yok');

/* ---------- 2. İçe aktarma ---------- */
Model.demo();
const sol = solveState(4, 11); applyStarts(sol.comp, sol.r.starts);
const src = JSON.parse(JSON.stringify(Model.state));
const D = src.school.days, P = src.school.periods;
const nm = (k, id) => src[k].find(e => e.id === id).name;
// kaynak programdan (sınıf, gün, saat) → hücre metinleri
const occ = [];
for (const L of src.lessons) {
  const pcs = Model.parseSplit(L.split, L.hours), items = src.placements[L.id].items;
  pcs.forEach((len, k) => { const it = items[k]; if (it) for (let j = 0; j < len; j++) occ.push({ L, d: it.d, p: it.p + j }); });
}
function expectedSignature(st) {
  return st.lessons.map(L => [L.classIds.map(id => st.classes.find(e => e.id === id).name).sort().join(','),
    st.subjects.find(e => e.id === L.subjectId).name, L.teacherIds.map(id => st.teachers.find(e => e.id === id).name).sort().join(','), L.hours].join('|')).sort();
}
function placementsOf(st) {
  const out = [];
  for (const L of st.lessons) {
    const pcs = Model.parseSplit(L.split, L.hours), items = (st.placements[L.id] || { items: [] }).items;
    const key = L.classIds.map(id => st.classes.find(e => e.id === id).name).sort().join(',') + '|' + st.subjects.find(e => e.id === L.subjectId).name;
    pcs.forEach((len, k) => { const it = items[k]; if (it) for (let j = 0; j < len; j++) out.push(`${key}|${it.d}-${it.p + j}`); });
  }
  return out.sort();
}
function importPages(pages) {
  Model.state = Model.blank();
  const res = ImportCore.build(pages, Model.state);
  const r = ImportCore.apply(res, { placements: true, adjustTime: true });
  return { res, r };
}
const sameArr = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const diffArr = (a, b) => { const B = new Set(b); return a.filter(x => !B.has(x)).slice(0, 5); };

console.log('İçe aktarma – sınıf programları (Excel, günler sütunda, "Ders↵Öğretmen")');
{
  const wb = XLSX.utils.book_new();
  for (const c of src.classes) {
    const aoa = [[`${c.name} SINIFI HAFTALIK DERS PROGRAMI`], [], ['DERS', 'SAAT', ...DAYS.slice(0, D).map(x => x.toLocaleUpperCase('tr'))]];
    for (let p = 0; p < P; p++) {
      const row = [`${p + 1}.`, src.school.times[p]];
      for (let d = 0; d < D; d++) {
        const os = occ.filter(o => o.d === d && o.p === p && o.L.classIds.includes(c.id));
        row.push(os.map(o => nm('subjects', o.L.subjectId) + '\n' + o.L.teacherIds.map(id => nm('teachers', id)).join(', ')).join('\n'));
      }
      aoa.push(row);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), c.name);
  }
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const wb2 = XLSX.read(buf, { type: 'array' });
  const pages = wb2.SheetNames.map(n => ({ rows: XLSX.utils.sheet_to_json(wb2.Sheets[n], { header: 1, raw: false, defval: '' }), meta: { sheet: n, label: n } }));
  const { res, r } = importPages(pages);
  const exp = expectedSignature(src).filter(x => !/Almanca|Fransızca/.test(x)), got = expectedSignature(Model.state).filter(x => !/Almanca|Fransızca/.test(x));
  ok(sameArr(exp, got), `atamalar birebir geri geldi (${r.added} atama, ${res.classes.length} sınıf, ${res.teachers.length} öğretmen)` + (sameArr(exp, got) ? '' : ' eksik: ' + diffArr(exp, got).join(' ; ')));
  const g = Model.state.lessons.filter(L => L.group).length;
  ok(g === 2, `9-A Almanca/Fransızca aynı saatte → 2 gruplu ders (${g})`);
  const pe = placementsOf(src), pg = placementsOf(Model.state);
  ok(sameArr(pe, pg), `yerleşimler birebir (${pg.length} ders saati)` + (sameArr(pe, pg) ? '' : ' fark: ' + diffArr(pe, pg).join(' ; ')));
  const comp = Model.compile(), X = TimetableSolver().createContext(comp.pb);
  const init = comp.pb.cards.map(c => c.init);
  ok(X.validate(init).length === 0, 'içe aktarılan program zorunlu kısıtları sağlıyor');
}

console.log('İçe aktarma – öğretmen programları (günler satırda, hücrede "Sınıf↵Ders")');
{
  const pages = src.teachers.map(tc => {
    const rows = [[`${tc.name.toLocaleUpperCase('tr')} – Öğretmen Haftalık Ders Programı`], ['', ...Array.from({ length: P }, (_, p) => String(p + 1))]];
    for (let d = 0; d < D; d++) rows.push([DAYS[d], ...Array.from({ length: P }, (_, p) => {
      const os = occ.filter(o => o.d === d && o.p === p && o.L.teacherIds.includes(tc.id));
      return os.length ? os[0].L.classIds.map(id => nm('classes', id)).join(', ') + '\n' + nm('subjects', os[0].L.subjectId) : '';
    })]);
    return { rows, meta: { label: tc.name } };
  });
  const { res } = importPages(pages);
  const exp = expectedSignature(src).map(x => x.split('|').slice(0, 2).concat(x.split('|')[3]).join('|')).sort();
  const got = expectedSignature(Model.state).map(x => x.split('|').slice(0, 2).concat(x.split('|')[3]).join('|')).sort();
  ok(sameArr(exp, got), `sınıf/ders/saat birebir (${res.lessons.length} atama)` + (sameArr(exp, got) ? '' : ' fark: ' + diffArr(exp, got).join(' ; ')));
  ok(res.teachers.some(t => t.name === 'Ali Yıldız'), 'büyük harfli başlıktan öğretmen adı: "Ali Yıldız"');
}

console.log('İçe aktarma – çarşaf liste (sınıflar)');
{
  const rows = [['Sınıf', ...Array.from({ length: D * P }, (_, s) => s % P === 0 ? DAYS[s / P | 0] : '')], ['', ...Array.from({ length: D * P }, (_, s) => String(s % P + 1))]];
  for (const c of src.classes) rows.push([c.name, ...Array.from({ length: D * P }, (_, s) => {
    const os = occ.filter(o => o.d === (s / P | 0) && o.p === s % P && o.L.classIds.includes(c.id));
    return os.map(o => nm('subjects', o.L.subjectId) + '\n' + o.L.teacherIds.map(id => nm('teachers', id)).join(',')).join('\n');
  })]);
  const { res } = importPages([{ rows, meta: { label: 'çarşaf' } }]);
  const pe = placementsOf(src), pg = placementsOf(Model.state);
  ok(sameArr(pe, pg), `çarşaftan yerleşimler birebir (${pg.length}, ${res.classes.length} sınıf)` + (sameArr(pe, pg) ? '' : ' fark: ' + diffArr(pe, pg).join(' ; ')));
}

console.log('İçe aktarma – liste (Sınıf | Ders | Öğretmen | Saat)');
{
  const rows = [['Sınıf', 'Ders', 'Öğretmen', 'Saat', 'Dağılım'], ['9-A, 9-B', 'Matematik', 'Ali Yıldız', '6', '2+2+2'], ['9-A', 'Fizik', 'Elif Şahin', '2', ''], ['10-A', 'Seçmeli Müzik', 'Cem Uçar; Nazlı Er', '2', '']];
  const { res, r } = importPages([{ rows, meta: { label: 'liste' } }]);
  const m = Model.state.lessons.find(L => Model.name('subjects', L.subjectId) === 'Matematik');
  ok(r.added === 3 && m.classIds.length === 2 && m.split === '2+2+2', 'liste satırları eklendi (birleştirilmiş sınıf, dağılım korunur)');
  ok(Model.state.lessons.some(L => L.teacherIds.length === 2), 'iki öğretmenli ders');
}

console.log('Tanıma yardımcıları');
ok(ImportCore.dayIndex('PAZARTESİ') === 0 && ImportCore.dayIndex('Çrş') === 2 && ImportCore.dayIndex('Persembe') === 3 && ImportCore.dayIndex('Pazartes1', true) === 0, 'gün adları (kısaltma, OCR hatası)');
ok(ImportCore.periodNum('3.') === 2 && ImportCore.periodNum('3. Ders') === 2 && ImportCore.periodNum('08:30') === -1 && ImportCore.periodNum('Günlük ders') === -1, 'ders saati etiketleri');
ok(ImportCore.classesIn('9/A, 10-B ve 11 C').join() === '9-A,10-B,11-C' && ImportCore.classesIn('5. Sınıf · A Şubesi').join() === '5-A', 'sınıf adları');
ok(ImportCore.classKey('5A') === ImportCore.classKey('5-A') && ImportCore.classKey('5/A') === '5-A', 'sınıf adı eşleştirme (5A = 5-A = 5/A)');
// mevcut kayıtla eşleştirme: "5A" adlı sınıf varken "5-A" programı yeni sınıf açmaz
Model.state = Model.blank(); Model.newEntity('classes', '5A');
const res5 = ImportCore.build([{ rows: [['5-A Sınıfı'], ['', 'Pazartesi', 'Salı'], ['1', 'Matematik\nAli', 'Türkçe\nAyşe']], meta: { label: 'x' } }], Model.state);
ImportCore.apply(res5, { placements: true });
ok(Model.state.classes.length === 1 && Model.state.lessons.length === 2, 'mevcut "5A" sınıfına eklendi');

console.log(fails ? `\n${fails} test BAŞARISIZ` : '\nTüm testler geçti');
process.exit(fails ? 1 : 0);
