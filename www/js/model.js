/* DersPlan – veri modeli
 * Durum (state) yapısı, tarayıcıya otomatik kayıt, ders → kart derlemesi (çözücü girdisi),
 * ön kontrol (çözmeden önce hataları bulma), Excel'den toplu içe aktarma ve örnek okul verisi.
 * Zaman dilimleri "gün-saat" ("0-3" = Pazartesi 4. saat) olarak saklanır; gün/saat sayısı değişse de bozulmaz.
 */
const DAY_NAMES = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
// Kısaltmalar (ilk üç harf Pazartesi/Pazar'ı ayırt etmez)
const DAY_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

const DEFAULT_WEIGHTS = { cGap: 60, cStart: 40, cBal: 8, tGap: 10, tMax: 80, free: 30, early: 5 };

const WEIGHT_INFO = [
  ['cGap', 'Sınıflarda boş saat olmasın', 'Sınıfın gün içinde iki dersi arasında boş saat kalmasın.'],
  ['cStart', 'Sınıflar ilk saatte başlasın', 'Sınıfın günlük programı ilk uygun ders saatinden başlasın.'],
  ['cBal', 'Sınıfın günlük yükü dengeli olsun', 'Haftalık ders saatleri günlere olabildiğince eşit dağılsın.'],
  ['tGap', 'Öğretmen boş saatini (pencere) azalt', 'Öğretmenin gün içinde dersleri arasında boş saati az olsun.'],
  ['tMax', 'Öğretmen günlük ders sınırı', 'Öğretmen kartındaki "günlük en fazla ders" değeri aşılmasın.'],
  ['free', 'Öğretmen boş günü', 'Öğretmen kartında istenen sayıda tam boş gün olsun.'],
  ['early', 'Sabah tercihli dersler', '"Sabah tercih" işaretli dersler günün ilk yarısına yerleşsin.'],
];

const BREAKDOWN_LABELS = {
  cGap: 'Sınıf boş saati', cStart: 'Geç başlayan sınıf saati', cBal: 'Sınıf günlük dengesizlik',
  tGap: 'Öğretmen boş saati (pencere)', tMax: 'Öğretmen günlük sınır aşımı', free: 'Karşılanmayan boş gün',
  early: 'Sabah tercihine uymayan saat',
};

const PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7',
  '#9c755f', '#1f77b4', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#17becf', '#bcbd22', '#7f7f7f'];

const KIND_LABEL = { subjects: 'ders', teachers: 'öğretmen', classes: 'sınıf', rooms: 'derslik' };

function uid() { return Math.random().toString(36).slice(2, 10); }
const trUpper = s => String(s).toLocaleUpperCase('tr');
const trLower = s => String(s).toLocaleLowerCase('tr');

function defaultTimes(P) {
  const out = []; let m = 8 * 60 + 30;
  const f = x => String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
  for (let i = 0; i < P; i++) { out.push(f(m) + '-' + f(m + 40)); m += 50; if (i === 4) m += 30; }
  return out;
}

function abbrevSubject(name) {
  const words = trUpper(name).replace(/[^A-ZÇĞİÖŞÜ0-9 .]/g, ' ').split(/[\s.]+/).filter(w => w && w !== 'VE');
  if (words.length >= 2) return words.slice(0, 4).map(w => w[0]).join('');
  return (words[0] || '?').slice(0, 3);
}
function abbrevTeacher(name) {
  const w = String(name).trim().split(/\s+/);
  if (w.length < 2) return w[0] || '?';
  return w[0][0] + '.' + w[w.length - 1];
}

const Model = {
  state: null,
  KEY: 'dersplan.v1',

  blank() {
    return {
      version: 1,
      school: { name: 'Okulum', year: '2026-2027', principal: '', days: 5, dayNames: DAY_NAMES.slice(), periods: 8, times: defaultTimes(8) },
      weights: { ...DEFAULT_WEIGHTS },
      subjects: [], teachers: [], classes: [], rooms: [], lessons: [], placements: {},
    };
  },
  ensure(st) {
    const b = this.blank();
    st.school = { ...b.school, ...(st.school || {}) };
    st.weights = { ...DEFAULT_WEIGHTS, ...(st.weights || {}) };
    for (const k of ['subjects', 'teachers', 'classes', 'rooms', 'lessons']) if (!Array.isArray(st[k])) st[k] = [];
    if (!st.placements) st.placements = {};
    for (const k of ['teachers', 'classes', 'rooms']) for (const e of st[k]) if (!e.unavail) e.unavail = [];
    for (const L of st.lessons) { L.classIds = L.classIds || []; L.teacherIds = L.teacherIds || []; }
    return st;
  },
  load() {
    try {
      const raw = localStorage.getItem(this.KEY);
      if (raw) { this.state = this.ensure(JSON.parse(raw)); return true; }
    } catch (e) { /* bozuk kayıt: boş başla */ }
    this.state = this.blank();
    return false;
  },
  save() {
    try { localStorage.setItem(this.KEY, JSON.stringify(this.state)); return true; } catch (e) { return false; }
  },
  get D() { return this.state.school.days; },
  get P() { return this.state.school.periods; },

  find(kind, id) { return this.state[kind].find(e => e.id === id); },
  name(kind, id) { const e = this.find(kind, id); return e ? e.name : '?'; },
  findByName(kind, name) {
    const n = trLower(name.trim());
    return this.state[kind].find(e => trLower(e.name) === n);
  },
  newEntity(kind, name) {
    const st = this.state, id = uid();
    let e;
    if (kind === 'subjects') e = { id, name, short: abbrevSubject(name), color: PALETTE[st.subjects.length % PALETTE.length], early: false };
    else if (kind === 'teachers') e = { id, name, short: abbrevTeacher(name), branch: '', maxDay: 0, freeDays: 0, unavail: [] };
    else if (kind === 'classes') e = { id, name, advisor: '', unavail: [] };
    else e = { id, name, unavail: [] };
    st[kind].push(e);
    return e;
  },
  getOrCreate(kind, name) { return this.findByName(kind, name) || this.newEntity(kind, name.trim()); },
  removeEntity(kind, id) {
    const st = this.state;
    st[kind] = st[kind].filter(e => e.id !== id);
    if (kind === 'subjects') st.lessons = st.lessons.filter(L => L.subjectId !== id);
    if (kind === 'teachers') st.lessons.forEach(L => { L.teacherIds = L.teacherIds.filter(x => x !== id); });
    if (kind === 'classes') {
      st.lessons.forEach(L => { L.classIds = L.classIds.filter(x => x !== id); });
      st.lessons = st.lessons.filter(L => L.classIds.length);
    }
    if (kind === 'rooms') st.lessons.forEach(L => { if (L.roomId === id) L.roomId = ''; });
    this.cleanPlacements();
  },
  cleanPlacements() {
    const ids = new Set(this.state.lessons.map(L => L.id));
    for (const k of Object.keys(this.state.placements)) if (!ids.has(k)) delete this.state.placements[k];
  },

  /* ---------- Ders dağılımı (blok yapısı) ---------- */
  autoSplit(h) {
    if (h <= 2) return [h];
    const a = []; let r = h;
    while (r >= 2) { a.push(2); r -= 2; }
    if (r) a.push(1);
    while (a.length > this.D) { const x = a.pop(); a[a.length - 1] += x; }
    return a;
  },
  parseSplit(str, hours) {
    if (!str || !String(str).trim()) return this.autoSplit(hours);
    const parts = String(str).split(/[+,\s]+/).filter(Boolean).map(Number);
    if (!parts.length || parts.some(x => !Number.isInteger(x) || x < 1)) return null;
    if (parts.reduce((a, b) => a + b, 0) !== +hours) return null;
    return parts;
  },
  pieces(L) { return this.parseSplit(L.split, L.hours); },
  placementItems(L) {
    const pcs = this.pieces(L) || [];
    const sig = pcs.join('+');
    let pl = this.state.placements[L.id];
    if (!pl || pl.sig !== sig) { pl = this.state.placements[L.id] = { sig, items: pcs.map(() => null) }; }
    return pl.items;
  },
  setPlacement(ref, s, locked) {
    const L = this.state.lessons.find(x => x.id === ref.lessonId); if (!L) return;
    const items = this.placementItems(L), P = this.P;
    items[ref.k] = s >= 0 ? { d: Math.floor(s / P), p: s % P, locked: !!locked } : null;
  },
  clearPlacements(keepLocked) {
    for (const L of this.state.lessons) {
      const items = this.placementItems(L);
      items.forEach((it, k) => { if (!(keepLocked && it && it.locked)) items[k] = null; });
    }
  },

  /* ---------- Yük hesapları ---------- */
  classLoad(classId) {
    let whole = 0; const g = {};
    for (const L of this.state.lessons) {
      if (!L.classIds.includes(classId)) continue;
      if (L.group) g[L.group] = (g[L.group] || 0) + (+L.hours || 0); else whole += +L.hours || 0;
    }
    return whole + Math.max(0, ...Object.values(g));
  },
  hoursOf(kind, id) {
    if (kind === 'classes') return this.classLoad(id);
    let h = 0;
    for (const L of this.state.lessons) {
      if ((kind === 'teachers' && L.teacherIds.includes(id)) || (kind === 'rooms' && L.roomId === id) ||
        (kind === 'subjects' && L.subjectId === id)) h += (+L.hours || 0) * (kind === 'subjects' ? L.classIds.length || 1 : 1);
    }
    return h;
  },
  availCount(e) {
    const D = this.D, P = this.P;
    const bad = (e.unavail || []).filter(k => { const [d, p] = k.split('-').map(Number); return d < D && p < P; }).length;
    return D * P - bad;
  },
  lessonLabel(L) {
    return L.classIds.map(id => this.name('classes', id)).join(', ') + ' · ' + this.name('subjects', L.subjectId) + (L.group ? ' (' + L.group + ')' : '');
  },

  /* ---------- Çözücü girdisine derleme ---------- */
  compile() {
    const st = this.state, D = st.school.days, P = st.school.periods, S = D * P;
    const T = st.teachers, C = st.classes, R = st.rooms;
    const tIdx = new Map(T.map((t, i) => [t.id, i]));
    const cIdx = new Map(C.map((c, i) => [c.id, i]));
    const rIdx = new Map(R.map((r, i) => [r.id, i]));
    const subj = new Map(st.subjects.map(s => [s.id, s]));
    let nRes = T.length;

    const groupsOf = C.map(() => new Set());
    for (const L of st.lessons) if (L.group && L.group.trim()) for (const id of L.classIds) {
      const ci = cIdx.get(id); if (ci != null) groupsOf[ci].add(L.group.trim());
    }
    const classRes = [], classGroupRes = [];
    C.forEach((c, ci) => {
      const m = new Map(), arr = [];
      if (!groupsOf[ci].size) arr.push(nRes++);
      else for (const g of groupsOf[ci]) { m.set(g, nRes); arr.push(nRes++); }
      classRes.push(arr); classGroupRes.push(m);
    });
    const roomBase = nRes; nRes += R.length;

    const mk = list => {
      if (!list || !list.length) return null;
      const u = new Uint8Array(S); let any = false;
      for (const k of list) { const [d, p] = k.split('-').map(Number); if (d < D && p < P) { u[d * P + p] = 1; any = true; } }
      return any ? u : null;
    };
    const unav = new Array(nRes).fill(null);
    T.forEach((t, i) => { unav[i] = mk(t.unavail); });
    C.forEach((c, ci) => { const u = mk(c.unavail); for (const r of classRes[ci]) unav[r] = u; });
    R.forEach((r, ri) => { unav[roomBase + ri] = mk(r.unavail); });

    const cards = [], refs = [], lessons = [];
    for (const L of st.lessons) {
      const s = subj.get(L.subjectId);
      const classes = L.classIds.map(id => cIdx.get(id)).filter(x => x != null);
      const pcs = this.pieces(L);
      if (!s || !classes.length || !pcs) continue;
      const teachers = L.teacherIds.map(id => tIdx.get(id)).filter(x => x != null);
      const res = [...teachers];
      const g = (L.group || '').trim();
      for (const ci of classes) {
        if (g && classGroupRes[ci].has(g)) res.push(classGroupRes[ci].get(g)); else res.push(...classRes[ci]);
      }
      if (L.roomId && rIdx.has(L.roomId)) res.push(roomBase + rIdx.get(L.roomId));
      const li = lessons.length, lc = { cards: [], sameDay: !!L.sameDay, early: !!s.early };
      const items = this.placementItems(L);
      pcs.forEach((len, k) => {
        const it = items[k];
        const st0 = it && it.d < D && it.p + len <= P ? it.d * P + it.p : -1;
        lc.cards.push(cards.length);
        cards.push({ lesson: li, len, res, teachers, classes, locked: it && it.locked && st0 >= 0 ? st0 : -1, init: st0 });
        refs.push({ lessonId: L.id, k, subjectId: L.subjectId });
      });
      lessons.push(lc);
    }

    const classFirst = C.map((c, ci) => {
      const u = unav[classRes[ci][0]], a = [];
      for (let d = 0; d < D; d++) { let f = -1; for (let p = 0; p < P; p++) if (!u || !u[d * P + p]) { f = p; break; } a.push(f); }
      return a;
    });
    const cLo = [], cHi = [];
    C.forEach((c, ci) => {
      const days = classFirst[ci].filter(f => f >= 0).length || 1, avg = this.classLoad(c.id) / days;
      cLo.push(Math.floor(avg)); cHi.push(Math.ceil(avg));
    });
    const pb = {
      D, P, nRes, nT: T.length, nC: C.length, cards, lessons, unav, classRes, classFirst, cLo, cHi,
      tMax: T.map(t => +t.maxDay || 0), tFree: T.map(t => Math.min(D - 1, +t.freeDays || 0)),
      weights: { ...DEFAULT_WEIGHTS, ...st.weights }, earlyLimit: Math.ceil(P / 2),
    };
    return { pb, refs, roomBase, tIdx, cIdx, rIdx, classRes };
  },

  /* ---------- Ön kontrol: çözmeden önce kesin hataları ve riskleri bul ---------- */
  precheck() {
    const st = this.state, D = this.D, P = this.P, out = [];
    const err = m => out.push({ lvl: 'err', m }), warn = m => out.push({ lvl: 'warn', m });
    if (!st.lessons.length) err('Henüz ders ataması yok. "Ders Atamaları" sekmesinden ekleyin.');
    for (const L of st.lessons) {
      const lab = this.lessonLabel(L);
      if (!this.find('subjects', L.subjectId)) err(lab + ': ders tanımı bulunamadı.');
      if (!(+L.hours > 0)) { err(lab + ': haftalık saat 0.'); continue; }
      const pcs = this.pieces(L);
      if (!pcs) { err(`${lab}: dağılım "${L.split}" hatalı (parçaların toplamı ${L.hours} olmalı, ör. 2+2+1).`); continue; }
      if (pcs.some(x => x > P)) err(`${lab}: ${Math.max(...pcs)} saatlik blok günlük ders sayısından (${P}) uzun.`);
      if (!L.sameDay && pcs.length > D) err(`${lab}: ${pcs.length} parça var ama ${D} gün var. Dağılımı değiştirin veya "aynı güne gelebilir" seçin.`);
      if (!L.teacherIds.length) warn(lab + ': öğretmen atanmamış.');
    }
    for (const t of st.teachers) {
      const h = this.hoursOf('teachers', t.id), av = this.availCount(t);
      if (h > av) err(`${t.name}: ${h} saat dersi var ama yalnızca ${av} saat uygun.`);
      if (+t.maxDay > 0 && +t.maxDay * D < h) warn(`${t.name}: günlük en fazla ${t.maxDay} ders × ${D} gün = ${t.maxDay * D} < ${h} saat.`);
      if (+t.freeDays > 0 && h > (D - t.freeDays) * P) warn(`${t.name}: ${t.freeDays} boş gün isteği ${h} saatlik yükle karşılanamaz.`);
    }
    for (const c of st.classes) {
      const h = this.classLoad(c.id), av = this.availCount(c);
      if (h > av) err(`${c.name}: ${h} saat dersi var ama yalnızca ${av} saat uygun.`);
      if (!h) warn(`${c.name}: hiç ders atanmamış.`);
    }
    for (const r of st.rooms) {
      const h = this.hoursOf('rooms', r.id), av = this.availCount(r);
      if (h > av) err(`${r.name}: ${h} saat kullanım var ama ${av} saat uygun.`);
    }
    if (typeof TimetableSolver === 'function') {
      const comp = this.compile(), X = TimetableSolver().createContext(comp.pb);
      const seen = new Set();
      X.domain.forEach((dom, i) => {
        const ref = comp.refs[i];
        if (!dom.length && !seen.has(ref.lessonId)) {
          seen.add(ref.lessonId);
          const L = st.lessons.find(x => x.id === ref.lessonId);
          err(`${this.lessonLabel(L)}: ${X.cards[i].len} saatlik blok için öğretmen/sınıf/derslik uygunluklarının kesiştiği hiçbir zaman yok.`);
        }
      });
    }
    return out;
  },

  /* ---------- Excel'den toplu ekleme ----------
     Sütunlar: Sınıf(lar) ; Ders ; Öğretmen(ler) ; Saat ; Dağılım ; Grup ; Derslik
     Birden fazla sınıf/öğretmen virgülle ayrılır. Sekme (Excel kopyala-yapıştır) veya ; ayırıcı. */
  bulkImport(text, separate) {
    const lines = String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let added = 0; const errors = [];
    lines.forEach((line, i) => {
      const cols = line.split(line.includes('\t') ? '\t' : ';').map(x => x.trim());
      if (i === 0 && /sınıf|sinif/i.test(cols[0]) && /ders/i.test(cols[1] || '')) return;
      const [cls, sub, tch, hrs, split = '', group = '', room = ''] = cols;
      const hours = parseInt(hrs, 10);
      if (!cls || !sub || !(hours > 0)) { errors.push(`Satır ${i + 1}: sınıf, ders ve saat zorunlu.`); return; }
      if (split && !this.parseSplit(split, hours)) { errors.push(`Satır ${i + 1}: dağılım "${split}" toplamı ${hours} değil.`); return; }
      const L = {
        id: uid(), subjectId: this.getOrCreate('subjects', sub).id,
        classIds: cls.split(',').map(x => x.trim()).filter(Boolean).map(n => this.getOrCreate('classes', n).id),
        teacherIds: (tch || '').split(',').map(x => x.trim()).filter(Boolean).map(n => this.getOrCreate('teachers', n).id),
        hours, split, group, roomId: room ? this.getOrCreate('rooms', room).id : '', sameDay: false,
      };
      if (separate && L.classIds.length > 1) {
        for (const cid of L.classIds) { this.state.lessons.push({ ...L, id: uid(), classIds: [cid], teacherIds: [...L.teacherIds] }); added++; }
      } else { this.state.lessons.push(L); added++; }
    });
    return { added, errors };
  },

  /* ---------- Hızlı giriş: çok satırlı listeden öğretmen / sınıf / ders / derslik ----------
     Öğretmen: "Ad Soyad ; Branş ; günlük en fazla"   Ders: "Ad ; Kısa ad"   Sınıf: "9-A" veya aralık "9-A..F", "10 A-D" */
  bulkAdd(kind, text) {
    let lines = String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length === 1 && !/[\t;]/.test(lines[0]) && lines[0].includes(',')) lines = lines[0].split(',').map(x => x.trim()).filter(Boolean);
    const LET = 'ABCDEFGHIJKLMNOPRSTUVYZ';
    let added = 0, skipped = 0;
    const one = (name, extra) => {
      name = name.replace(/\s+/g, ' ').trim(); if (!name) return;
      if (this.findByName(kind, name)) { skipped++; return; }
      const e = this.newEntity(kind, name); added++;
      if (kind === 'teachers') { if (extra[0]) e.branch = extra[0]; if (+extra[1] > 0) e.maxDay = +extra[1]; }
      if (kind === 'subjects' && extra[0]) e.short = extra[0].slice(0, 8);
    };
    for (const line of lines) {
      const [name, ...extra] = line.split(/\s*[\t;]\s*/);
      const m = kind === 'classes' && name.match(/^(\d{1,2})\s*[-/ ]?\s*([A-Za-z])\s*(?:\.\.|-|–|ile)\s*([A-Za-z])$/);
      if (m) {
        const a = LET.indexOf(m[2].toUpperCase()), b = LET.indexOf(m[3].toUpperCase());
        if (a >= 0 && b >= a) { for (let i = a; i <= b; i++) one(m[1] + '-' + LET[i], extra); continue; }
      }
      one(name, extra);
    }
    return { added, skipped };
  },
  /* Bir sınıfın tek-sınıflı atamalarını başka sınıflara kopyala (aynı ders/grup varsa atla) */
  copyClassLessons(srcId, targetIds, withTeachers) {
    const st = this.state, src = st.lessons.filter(L => L.classIds.length === 1 && L.classIds[0] === srcId);
    let n = 0;
    for (const tid of targetIds) for (const L of src) {
      if (st.lessons.some(x => x.classIds.includes(tid) && x.subjectId === L.subjectId && (x.group || '') === (L.group || ''))) continue;
      st.lessons.push({ ...L, id: uid(), classIds: [tid], teacherIds: withTeachers ? [...L.teacherIds] : [] }); n++;
    }
    return n;
  },

  /* ---------- Örnek okul (10 şube, 22 öğretmen, ~350 ders saati) ---------- */
  demo() {
    this.state = this.blank();
    const st = this.state;
    st.school.name = 'Örnek Anadolu Lisesi';
    st.school.principal = 'Kemal Aslan';
    const plan = {
      9: [['Türk Dili ve Edebiyatı', 5], ['Matematik', 6], ['Fizik', 2], ['Kimya', 2], ['Biyoloji', 2], ['Tarih', 2], ['Coğrafya', 2],
        ['Din Kültürü ve Ahlak Bilgisi', 2], ['İngilizce', 4], ['Almanca', 2], ['Beden Eğitimi', 2], ['Görsel Sanatlar', 2], ['Rehberlik', 1]],
      10: [['Türk Dili ve Edebiyatı', 5], ['Matematik', 6], ['Fizik', 2], ['Kimya', 2], ['Biyoloji', 2], ['Tarih', 2], ['Coğrafya', 2],
        ['Din Kültürü ve Ahlak Bilgisi', 2], ['İngilizce', 4], ['Almanca', 2], ['Beden Eğitimi', 2], ['Müzik', 2], ['Felsefe', 2], ['Rehberlik', 1]],
      11: [['Türk Dili ve Edebiyatı', 5], ['Matematik', 6], ['Fizik', 4], ['Kimya', 4], ['Biyoloji', 4], ['Tarih', 2],
        ['Din Kültürü ve Ahlak Bilgisi', 2], ['İngilizce', 4], ['Felsefe', 2], ['Beden Eğitimi', 2], ['Rehberlik', 1]],
      12: [['Türk Dili ve Edebiyatı', 5], ['Matematik', 6], ['Fizik', 4], ['Kimya', 4], ['Biyoloji', 4], ['T.C. İnkılap Tarihi', 2],
        ['Din Kültürü ve Ahlak Bilgisi', 2], ['İngilizce', 4], ['Beden Eğitimi', 2], ['Rehberlik', 1]],
    };
    const classNames = ['9-A', '9-B', '9-C', '10-A', '10-B', '10-C', '11-A', '11-B', '12-A', '12-B'];
    const staff = {
      'Türk Dili ve Edebiyatı': ['Ayşe Demir', 'Mehmet Kaya'], 'Matematik': ['Ali Yıldız', 'Zeynep Arslan', 'Hasan Çelik'],
      'Fizik': ['Elif Şahin', 'Murat Öztürk'], 'Kimya': ['Fatma Aydın', 'Can Koç'], 'Biyoloji': ['Selin Kurt'],
      'Tarih': ['Emre Polat'], 'T.C. İnkılap Tarihi': ['Emre Polat'], 'Coğrafya': ['Derya Aksoy'],
      'Din Kültürü ve Ahlak Bilgisi': ['Yusuf Erdem'], 'İngilizce': ['Burak Yılmaz', 'Gizem Doğan'], 'Almanca': ['Serkan Tekin'],
      'Beden Eğitimi': ['Oğuz Kara'], 'Görsel Sanatlar': ['Nazlı Er'], 'Müzik': ['Cem Uçar'], 'Felsefe': ['Hülya Güneş'],
      'Rehberlik': ['Pınar Ateş'],
    };
    const branch = { 'T.C. İnkılap Tarihi': 'Tarih', 'Din Kültürü ve Ahlak Bilgisi': 'Din Kültürü' };
    for (const [sub, names] of Object.entries(staff)) for (const n of names) {
      const t = this.getOrCreate('teachers', n); if (!t.branch) t.branch = branch[sub] || sub;
    }
    const fr = this.newEntity('teachers', 'Leyla Bulut'); fr.branch = 'Fransızca';
    const gym = this.newEntity('rooms', 'Spor Salonu');
    const lab = this.newEntity('rooms', 'Kimya Laboratuvarı');
    const counter = {};
    for (const cn of classNames) {
      const c = this.newEntity('classes', cn);
      const grade = +cn.split('-')[0];
      for (const [sub, hours] of plan[grade]) {
        const s = this.getOrCreate('subjects', sub);
        if (sub === 'Matematik' || sub === 'Fizik') s.early = true;
        const list = staff[sub]; counter[sub] = (counter[sub] || 0) + 1;
        const t = this.findByName('teachers', list[(counter[sub] - 1) % list.length]);
        if (cn === '9-A' && sub === 'Almanca') {   // grup örneği: sınıf ikiye bölünür, iki dil aynı anda
          st.lessons.push({ id: uid(), subjectId: s.id, classIds: [c.id], teacherIds: [t.id], hours, split: '', group: 'Almanca', roomId: '', sameDay: false });
          const f = this.getOrCreate('subjects', 'Fransızca');
          st.lessons.push({ id: uid(), subjectId: f.id, classIds: [c.id], teacherIds: [fr.id], hours, split: '', group: 'Fransızca', roomId: '', sameDay: false });
          continue;
        }
        const roomId = sub === 'Beden Eğitimi' ? gym.id : (sub === 'Kimya' && grade >= 11 ? lab.id : '');
        st.lessons.push({ id: uid(), subjectId: s.id, classIds: [c.id], teacherIds: [t.id], hours, split: '', group: '', roomId, sameDay: false });
      }
    }
    const T = n => this.findByName('teachers', n);
    T('Ayşe Demir').freeDays = 1;
    T('Hasan Çelik').freeDays = 1;
    T('Oğuz Kara').maxDay = 6;
    T('Ali Yıldız').unavail = ['0-0', '0-1'];
    T('Emre Polat').unavail = ['4-5', '4-6', '4-7'];
    T('Selin Kurt').maxDay = 7;
    st.classes.forEach((c, i) => { c.advisor = st.teachers[i % st.teachers.length].name; });
    return st;
  },
};

if (typeof module !== 'undefined' && module.exports) module.exports = { Model, DEFAULT_WEIGHTS, BREAKDOWN_LABELS };
