/* DersPlan – arayüz
 * Sekmeler: Okul & kısıtlar, Dersler, Öğretmenler, Sınıflar, Derslikler, Ders atamaları,
 * Programı oluştur (Web Worker'da çözücü), Program (sürükle-bırak düzenleme, çarşaf), Çıktı.
 * Yazdırma / Excel çıktısı output.js'te.
 */
'use strict';

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}
const TS = TimetableSolver();

const TABS = [
  ['okul', 'Okul & Kısıtlar'], ['import', 'Dosyadan Aktar'], ['subjects', 'Dersler'], ['teachers', 'Öğretmenler'], ['classes', 'Sınıflar'],
  ['rooms', 'Derslikler'], ['lessons', 'Ders Atamaları'], ['olustur', 'Programı Oluştur'], ['program', 'Program'], ['cikti', 'Yazdır / Aktar'],
];

const ENT = {
  teachers: { title: 'Öğretmenler', one: 'Öğretmen', fields: [['name', 'Ad Soyad'], ['short', 'Kısa ad'], ['branch', 'Branş'],
    ['maxDay', 'Günlük en fazla ders (0 = sınırsız)', 'number'], ['freeDays', 'İstenen boş gün sayısı', 'number']] },
  classes: { title: 'Sınıflar', one: 'Sınıf', fields: [['name', 'Sınıf / şube adı'], ['advisor', 'Sınıf rehber öğretmeni']] },
  rooms: { title: 'Derslikler', one: 'Derslik', fields: [['name', 'Derslik adı']] },
};

const App = {
  tab: 'okul',
  sel: { teachers: null, classes: null, rooms: null },
  search: { teachers: '', classes: '', rooms: '' },
  filter: { cls: '', tch: '' },
  view: { type: 'class', id: null },
  selCard: -1,
  ctx: null,
  run: null,
  genOpts: { time: 30, mode: 'fresh' },

  init() {
    const had = Model.load();
    document.getElementById('btnNew').onclick = () => {
      if (!confirm('Tüm veriler silinip boş bir okul oluşturulacak. Önce yedek aldığınızdan emin olun. Devam edilsin mi?')) return;
      Model.state = Model.blank(); this.touch(); this.go('okul');
    };
    document.getElementById('btnDemo').onclick = () => {
      if (Model.state.lessons.length && !confirm('Mevcut verilerin yerine örnek okul yüklenecek. Devam edilsin mi?')) return;
      Model.demo(); this.touch(); this.go('olustur');
    };
    document.getElementById('btnSave').onclick = () => Output.downloadJSON();
    document.getElementById('fileOpen').onchange = e => this.openFile(e.target.files[0], e.target);
    const nav = document.getElementById('nav');
    TABS.forEach(([k, label], i) => nav.append(h('button', { 'data-tab': k, onclick: () => this.go(k) }, h('span', { class: 'num' }, i + 1), label)));
    this.go(had ? 'program' : 'okul');
    if (!had) this.welcome();
  },
  welcome() {
    this.modal('Ders Planlayıcım\'a hoş geldiniz', h('div', null,
      h('p', null, 'Ücretsiz, kurulum gerektirmeyen, her işletim sisteminde tarayıcıda çalışan ders dağıtım programı. Verileriniz yalnızca bu bilgisayarda saklanır.'),
      h('ol', null, h('li', null, 'Okul bilgileri, gün ve ders saati sayısı'), h('li', null, 'Dersler, öğretmenler, sınıflar, derslikler'),
        h('li', null, 'Ders atamaları (Excel\'den yapıştırarak toplu eklenebilir)'), h('li', null, 'Elinizde eski bir program varsa (PDF, Excel, fotoğraf) "Dosyadan Aktar" ile öğretmen, ders ve atamaları tek seferde alın'), h('li', null, 'Programı oluştur → sürükle-bırak ile düzelt → yazdır'))),
    [['Örnek okulla dene', () => { Model.demo(); this.touch(); this.go('olustur'); }, 'primary'], ['Boş başla', () => {}]]);
  },
  openFile(file, input) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const st = JSON.parse(rd.result);
        if (!st || !st.school) throw new Error('format');
        Model.state = Model.ensure(st); this.touch(); this.go('program'); this.toast('Dosya açıldı: ' + file.name);
      } catch (e) { alert('Dosya okunamadı. Ders Planlayıcım yedek dosyası (.json) seçin.'); }
      input.value = '';
    };
    rd.readAsText(file);
  },

  touch() {
    Model.save();
    this.ctx = null;
    const st = Model.state;
    document.getElementById('status').textContent =
      `${st.school.name} · ${st.classes.length} sınıf · ${st.teachers.length} öğretmen · ${st.lessons.length} ders ataması · kaydedildi ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
  },
  go(tab) {
    this.tab = tab;
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    this.render();
  },
  render() {
    const main = document.getElementById('main');
    const sy = main.scrollTop;
    const t = this.tab;
    const el = t === 'okul' ? this.rOkul() : t === 'subjects' ? this.rSubjects() : ENT[t] ? this.rEntity(t) :
      t === 'lessons' ? this.rLessons() : t === 'import' ? this.rImport() : t === 'olustur' ? this.rGenerate() : t === 'program' ? this.rProgram() : this.rOutput();
    main.replaceChildren(el);
    main.scrollTop = sy;
    if (!document.getElementById('status').textContent) this.touch();
  },
  toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 3500);
  },
  modal(title, body, buttons) {
    const close = () => bg.remove();
    const bg = h('div', { class: 'modal-bg', onmousedown: e => { if (e.target === bg) close(); } },
      h('div', { class: 'modal' }, h('h2', null, title), body,
        h('div', { class: 'modal-actions' }, (buttons || [['Kapat', () => {}]]).map(([label, fn, cls]) =>
          h('button', { class: cls || '', onclick: () => { if (fn() !== false) close(); } }, label)))));
    document.body.append(bg);
    const f = bg.querySelector('input,select'); if (f) f.focus();
    return close;
  },
  section(title, ...kids) { return h('section', { class: 'card' }, title && h('h3', null, title), ...kids); },
  page(title, desc, ...kids) { return h('div', { class: 'page' }, h('h1', null, title), desc && h('p', { class: 'lead' }, desc), ...kids); },
  num(v, on, min, max) { return h('input', { type: 'number', min, max, value: v, class: 'num-in', onchange: e => on(+e.target.value) }); },

  /* ======================= Okul & kısıtlar ======================= */
  rOkul() {
    const sc = Model.state.school, W = Model.state.weights;
    const field = (label, inp) => h('label', { class: 'field' }, h('span', null, label), inp);
    const txt = (k) => h('input', { value: sc[k] || '', onchange: e => { sc[k] = e.target.value; this.touch(); } });
    const times = h('div', { class: 'times' }, Array.from({ length: sc.periods }, (_, p) =>
      h('label', null, h('span', null, (p + 1) + '. ders'), h('input', { value: sc.times[p] || '', placeholder: '08:30-09:10',
        onchange: e => { sc.times[p] = e.target.value; this.touch(); } }))));
    return this.page('Okul ve Kısıtlar', 'Okulun haftalık zaman yapısı ve programın hangi tercihlere ne kadar önem vereceği.',
      this.section('Okul bilgileri', h('div', { class: 'grid2' },
        field('Okul adı', txt('name')), field('Öğretim yılı', txt('year')), field('Okul müdürü (çıktılarda imza için)', txt('principal')))),
      this.section('Haftalık zaman yapısı', h('div', { class: 'grid2' },
        field('Haftada kaç gün ders var?', h('select', { onchange: e => { sc.days = +e.target.value; this.touch(); this.render(); } },
          [5, 6, 7].map(n => h('option', { value: n, selected: sc.days === n }, n + ' gün (' + DAY_NAMES.slice(0, n).map(d => d.slice(0, 3)).join(', ') + ')')))),
        field('Günde en fazla kaç ders saati?', this.num(sc.periods, v => {
          v = Math.max(1, Math.min(16, v | 0)); const old = sc.periods; sc.periods = v;
          if (v > old) { const def = defaultTimes(v); for (let i = old; i < v; i++) sc.times[i] = sc.times[i] || def[i]; }
          this.touch(); this.render();
        }, 1, 16))),
        h('p', { class: 'hint' }, 'Bazı günler daha kısa ise (ör. Cuma 6 saat) sınıfların uygunluk tablosunda son saatleri kapatın. İkili öğretimde öğleden sonra sınıflarının sabah saatlerini kapatın.'),
        times),
      this.section('Zorunlu kısıtlar (her zaman sağlanır)', h('ul', { class: 'checks' },
        ['Bir öğretmen, sınıf (veya grup) ve derslik aynı saatte iki derste olamaz.', 'Öğretmen, sınıf ve dersliklerin kapalı saatlerine ders konmaz.',
          'Blok dersler (ör. 2 saatlik) aynı gün art arda yerleşir.', 'Bir dersin blokları farklı günlere dağılır ("aynı güne gelebilir" seçilmedikçe).',
          'Kilitlenen dersler yerinden oynatılmaz.'].map(t => h('li', null, t)))),
      this.section('Tercihler ve önem dereceleri', h('p', { class: 'hint' }, '0 = önemsiz, 100 = çok önemli. Çözücü önce zorunlu kısıtları sağlar, sonra bu tercihlere göre programı iyileştirir.'),
        h('div', { class: 'weights' }, WEIGHT_INFO.map(([k, label, desc]) => {
          const out = h('b', null, W[k]);
          return h('div', { class: 'weight' }, h('div', null, h('strong', null, label), h('small', null, desc)),
            h('input', { type: 'range', min: 0, max: 100, value: W[k], oninput: e => { out.textContent = e.target.value; }, onchange: e => { W[k] = +e.target.value; this.touch(); } }), out);
        }),
        h('button', { class: 'link', onclick: () => { Model.state.weights = { ...DEFAULT_WEIGHTS }; this.touch(); this.render(); } }, 'Varsayılanlara dön'))));
  },

  /* ======================= Dersler ======================= */
  rSubjects() {
    const st = Model.state;
    const rows = st.subjects.map(s => h('tr', null,
      h('td', null, h('input', { value: s.name, onchange: e => { s.name = e.target.value; this.touch(); } })),
      h('td', null, h('input', { value: s.short, class: 'short', maxlength: 8, onchange: e => { s.short = e.target.value; this.touch(); } })),
      h('td', null, h('input', { type: 'color', value: s.color, onchange: e => { s.color = e.target.value; this.touch(); } })),
      h('td', { class: 'c' }, h('input', { type: 'checkbox', checked: s.early, onchange: e => { s.early = e.target.checked; this.touch(); } })),
      h('td', { class: 'c' }, Model.hoursOf('subjects', s.id)),
      h('td', null, h('button', { class: 'icon danger', title: 'Sil', onclick: () => {
        const n = st.lessons.filter(L => L.subjectId === s.id).length;
        if (confirm(`"${s.name}" silinsin mi?` + (n ? ` Bu derse ait ${n} ders ataması da silinecek.` : ''))) { Model.removeEntity('subjects', s.id); this.touch(); this.render(); }
      } }, '✕'))));
    let newName;
    return this.page('Dersler', 'Okuttuğunuz derslerin listesi. Kısa ad program tablolarında görünür.',
      this.section(null, h('form', { class: 'row', onsubmit: e => {
        e.preventDefault(); const n = newName.value.trim(); if (!n) return;
        if (Model.findByName('subjects', n)) return alert('Bu ders zaten var.');
        Model.newEntity('subjects', n); this.touch(); this.render();
      } }, newName = h('input', { placeholder: 'Yeni ders adı (ör. Matematik)' }), h('button', { class: 'primary' }, 'Ekle'),
        h('button', { type: 'button', onclick: () => this.bulkEntities('subjects') }, 'Toplu ekle')),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ders adı', 'Kısa ad', 'Renk', 'Sabah tercih', 'Toplam saat', ''].map(x => h('th', null, x)))),
        h('tbody', null, rows.length ? rows : h('tr', null, h('td', { colspan: 6, class: 'empty' }, 'Henüz ders yok.'))))));
  },

  /* ======================= Öğretmen / Sınıf / Derslik ======================= */
  rEntity(kind) {
    const cfg = ENT[kind], st = Model.state, list = st[kind];
    if (!list.find(e => e.id === this.sel[kind])) this.sel[kind] = list[0] ? list[0].id : null;
    const q = trLower(this.search[kind]);
    const S = Model.D * Model.P;
    const items = list.filter(e => !q || trLower(e.name).includes(q)).map(e => {
      const hrs = Model.hoursOf(kind, e.id), av = Model.availCount(e);
      return h('button', { class: 'li' + (e.id === this.sel[kind] ? ' active' : ''), onclick: () => { this.sel[kind] = e.id; this.render(); } },
        h('span', null, e.name), h('span', { class: 'badge' + (hrs > av ? ' bad' : '') }, hrs + '/' + av));
    });
    const left = h('div', { class: 'side-list' },
      h('div', { class: 'row' }, h('input', { placeholder: 'Ara…', value: this.search[kind], oninput: e => {
        this.search[kind] = e.target.value; const pos = e.target.selectionStart; this.render();
        const inp = document.querySelector('.side-list input'); inp.focus(); inp.setSelectionRange(pos, pos);
      } }),
      h('button', { class: 'primary', onclick: () => {
        const n = prompt(`Yeni ${cfg.one.toLocaleLowerCase('tr')} adı:`); if (!n || !n.trim()) return;
        if (Model.findByName(kind, n)) return alert('Bu ad zaten var.');
        this.sel[kind] = Model.newEntity(kind, n.trim()).id; this.touch(); this.render();
      } }, '+ Ekle'), h('button', { title: 'Birden çok kaydı tek seferde ekle', onclick: () => this.bulkEntities(kind) }, 'Toplu ekle')),
      h('div', { class: 'list' }, items.length ? items : h('p', { class: 'empty' }, 'Kayıt yok.')),
      h('p', { class: 'hint' }, 'Rozet: atanmış saat / uygun saat (' + S + ' dilimden)'));
    const e = list.find(x => x.id === this.sel[kind]);
    let right = h('div', { class: 'empty big' }, 'Soldan seçin veya yeni ekleyin.');
    if (e) {
      const lessons = st.lessons.filter(L => kind === 'teachers' ? L.teacherIds.includes(e.id) : kind === 'classes' ? L.classIds.includes(e.id) : L.roomId === e.id);
      right = h('div', null,
        this.section(cfg.one + ' bilgileri', h('div', { class: 'grid2' }, cfg.fields.map(([k, label, type]) => h('label', { class: 'field' }, h('span', null, label),
          h('input', { type: type || 'text', min: 0, value: e[k] ?? '', onchange: ev => {
            e[k] = type === 'number' ? Math.max(0, +ev.target.value || 0) : ev.target.value;
            if (k === 'name' && kind === 'teachers' && !e.shortEdited) e.short = abbrevTeacher(e.name);
            if (k === 'short') e.shortEdited = true;
            this.touch(); if (k === 'name') this.render();
          } }))))),
        this.section('Uygunluk', h('p', { class: 'hint' }, 'Kapalı (çizgili) saatlere ders konmaz. Hücreye tıklayın veya sürükleyerek boyayın; gün/saat başlığına tıklayınca tüm satır/sütun değişir.'),
          this.availGrid(e, () => this.touch())),
        this.section(`Ders atamaları (${lessons.reduce((a, L) => a + (+L.hours || 0), 0)} saat)`,
          lessons.length ? h('ul', { class: 'plain' }, lessons.map(L => h('li', null, Model.lessonLabel(L), ' — ', L.hours, ' saat',
            L.teacherIds.length && kind !== 'teachers' ? ' — ' + L.teacherIds.map(id => Model.name('teachers', id)).join(', ') : ''))) : h('p', { class: 'empty' }, 'Atama yok.'),
          h('div', { class: 'row' }, h('button', { onclick: () => {
            this.filter = { cls: kind === 'classes' ? e.id : '', tch: kind === 'teachers' ? e.id : '' }; this.go('lessons');
          } }, 'Atamaları düzenle →'),
          kind !== 'rooms' && h('button', { onclick: () => { this.view = { type: kind === 'classes' ? 'class' : 'teacher', id: e.id }; this.go('program'); } }, 'Programını göster →'),
          kind === 'classes' && lessons.length > 0 && h('button', { onclick: () => this.copyLessonsDialog(e) }, 'Atamaları başka sınıflara kopyala…'),
          h('span', { class: 'spacer' }),
          h('button', { class: 'danger', onclick: () => {
            if (confirm(`"${e.name}" silinsin mi?`)) { Model.removeEntity(kind, e.id); this.touch(); this.render(); }
          } }, 'Sil'))));
    }
    return this.page(cfg.title, null, h('div', { class: 'split' }, left, h('div', { class: 'detail' }, right)));
  },

  availGrid(e, onChange) {
    const D = Model.D, P = Model.P, set = new Set(e.unavail);
    const commit = () => { e.unavail = [...set]; onChange(); };
    let painting = null;
    const cellEl = (d, p) => {
      const k = d + '-' + p;
      const td = h('td', { class: set.has(k) ? 'na' : 'av' });
      const apply = () => { if (painting === 'close') set.add(k); else set.delete(k); td.className = set.has(k) ? 'na' : 'av'; };
      td.onmousedown = ev => { ev.preventDefault(); painting = set.has(k) ? 'open' : 'close'; apply(); };
      td.onmouseenter = () => { if (painting) apply(); };
      return td;
    };
    const toggleMany = keys => { const allClosed = keys.every(k => set.has(k)); keys.forEach(k => allClosed ? set.delete(k) : set.add(k)); commit(); this.render(); };
    const tbl = h('table', { class: 'avail' },
      h('thead', null, h('tr', null, h('th', null), Array.from({ length: P }, (_, p) =>
        h('th', { class: 'clk', title: 'Tüm sütunu aç/kapat', onclick: () => toggleMany(Array.from({ length: D }, (_, d) => d + '-' + p)) }, p + 1)))),
      h('tbody', null, Array.from({ length: D }, (_, d) => h('tr', null,
        h('th', { class: 'clk', title: 'Tüm günü aç/kapat', onclick: () => toggleMany(Array.from({ length: P }, (_, p) => d + '-' + p)) }, DAY_NAMES[d]),
        Array.from({ length: P }, (_, p) => cellEl(d, p))))));
    const up = () => { if (painting) { painting = null; commit(); } };
    tbl.addEventListener('mouseup', up); tbl.addEventListener('mouseleave', up);
    return tbl;
  },

  /* ======================= Ders atamaları ======================= */
  rLessons() {
    const st = Model.state, f = this.filter;
    const list = st.lessons.filter(L => (!f.cls || L.classIds.includes(f.cls)) && (!f.tch || L.teacherIds.includes(f.tch)));
    const sel = (key, kind, all) => h('select', { onchange: e => { f[key] = e.target.value; this.render(); } },
      h('option', { value: '' }, all), st[kind].map(x => h('option', { value: x.id, selected: f[key] === x.id }, x.name)));
    const total = list.reduce((a, L) => a + (+L.hours || 0), 0);
    const rows = list.map(L => {
      const sub = Model.find('subjects', L.subjectId), pcs = Model.pieces(L);
      return h('tr', { class: pcs ? '' : 'bad-row' },
        h('td', null, L.classIds.map(id => Model.name('classes', id)).join(', ')),
        h('td', null, sub && h('span', { class: 'dot', style: { background: sub.color } }), sub ? sub.name : '?', L.group && h('span', { class: 'tag' }, L.group)),
        h('td', null, L.teacherIds.map(id => Model.name('teachers', id)).join(', ') || h('i', { class: 'muted' }, 'yok')),
        h('td', { class: 'c' }, L.hours),
        h('td', { class: 'c' }, pcs ? pcs.join('+') : h('b', { class: 'err' }, 'hatalı'), !L.split && pcs ? h('small', { class: 'muted' }, ' oto') : ''),
        h('td', null, L.roomId ? Model.name('rooms', L.roomId) : ''),
        h('td', { class: 'nowrap' }, h('button', { class: 'icon', title: 'Düzenle', onclick: () => this.editLesson(L) }, '✎'),
          h('button', { class: 'icon', title: 'Kopyala', onclick: () => { st.lessons.push({ ...L, id: uid(), classIds: [...L.classIds], teacherIds: [...L.teacherIds] }); this.touch(); this.render(); } }, '⧉'),
          h('button', { class: 'icon danger', title: 'Sil', onclick: () => { st.lessons = st.lessons.filter(x => x !== L); Model.cleanPlacements(); this.touch(); this.render(); } }, '✕')));
    });
    return this.page('Ders Atamaları', 'Hangi sınıfa hangi dersi hangi öğretmenin kaç saat okutacağı. Dağılım boş bırakılırsa otomatik (ör. 5 saat → 2+2+1) yapılır.',
      this.section(null, h('div', { class: 'row' }, sel('cls', 'classes', 'Tüm sınıflar'), sel('tch', 'teachers', 'Tüm öğretmenler'),
        h('span', { class: 'muted' }, `${list.length} atama, ${total} saat`), h('span', { class: 'spacer' }),
        h('button', { onclick: () => this.bulkDialog() }, 'Excel\'den yapıştır…'),
        h('button', { class: 'primary', onclick: () => this.editLesson(null) }, '+ Yeni atama')),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Sınıf', 'Ders', 'Öğretmen', 'Saat', 'Dağılım', 'Derslik', ''].map(x => h('th', null, x)))),
        h('tbody', null, rows.length ? rows : h('tr', null, h('td', { colspan: 7, class: 'empty' }, 'Atama yok. "+ Yeni atama" veya "Excel\'den yapıştır" ile ekleyin.'))))));
  },

  editLesson(L) {
    const st = Model.state, isNew = !L;
    const d = L ? { ...L, classIds: [...L.classIds], teacherIds: [...L.teacherIds] } :
      { id: uid(), subjectId: '', classIds: this.filter.cls ? [this.filter.cls] : [], teacherIds: this.filter.tch ? [this.filter.tch] : [], hours: 2, split: '', group: '', roomId: '', sameDay: false };
    if (!st.subjects.length || !st.classes.length) { alert('Önce en az bir ders ve bir sınıf tanımlayın.'); return; }
    const checks = (kind, arr, onChange) => {
      let box;
      const filt = h('input', { placeholder: kind === 'classes' ? 'Süz… (ör. 9- yazın)' : 'Süz…', oninput: e => { const q = trLower(e.target.value); box.querySelectorAll('label').forEach(l => { l.style.display = trLower(l.textContent).includes(q) ? '' : 'none'; }); } });
      box = h('div', { class: 'checkbox-list' }, st[kind].map(x => h('label', null, h('input', { type: 'checkbox', checked: arr.includes(x.id), onchange: e => {
        const i = arr.indexOf(x.id); if (e.target.checked && i < 0) arr.push(x.id); if (!e.target.checked && i >= 0) arr.splice(i, 1);
        if (onChange) onChange();
      } }), x.name, kind === 'teachers' && x.branch ? h('small', { class: 'muted' }, ' ' + x.branch) : '')));
      const toggleVisible = () => {
        const cbs = [...box.querySelectorAll('label')].filter(l => l.style.display !== 'none').map(l => l.querySelector('input'));
        const allOn = cbs.every(cb => cb.checked);
        cbs.forEach(cb => { if (cb.checked === allOn) { cb.checked = !allOn; cb.dispatchEvent(new Event('change')); } });
      };
      return h('div', null, h('div', { class: 'row tight' }, filt, h('button', { type: 'button', class: 'link', onclick: toggleVisible }, 'Görünenleri seç / kaldır')), box);
    };
    // Çok sınıf seçilince: her sınıfa ayrı atama mı, birleştirilmiş tek ders mi?
    let mode = 'separate';
    const modeInfo = h('small', { class: 'muted' });
    const modeBox = h('div', { class: 'mode-box' },
      h('b', null, 'Birden çok sınıf seçtiniz. Nasıl eklensin?'),
      h('label', null, h('input', { type: 'radio', name: 'lmode', checked: true, onchange: () => { mode = 'separate'; upMode(); } }),
        ' Her sınıfa ayrı ders — her sınıf kendi saatinde (ör. 6 sınıfa 5\'er saat matematik)'),
      h('label', null, h('input', { type: 'radio', name: 'lmode', onchange: () => { mode = 'combined'; upMode(); } }),
        ' Birleştirilmiş ders — seçilen sınıflar aynı saatte birlikte (ör. ortak seçmeli ders)'),
      modeInfo);
    const upMode = () => {
      const n = d.classIds.length;
      modeBox.style.display = isNew && n > 1 ? '' : 'none';
      modeInfo.textContent = mode === 'separate'
        ? `${n} ayrı atama eklenecek; öğretmen(ler)e toplam ${n * (d.hours || 0)} saat yazılır.`
        : `Tek atama eklenecek; ${n} sınıf ${d.hours || 0} saat boyunca aynı anda derste olur.`;
    };
    const hint = h('small', { class: 'muted' });
    const upHint = () => { const p = Model.parseSplit(d.split, d.hours); hint.textContent = p ? 'Bloklar: ' + p.join(' + ') : 'Hatalı: toplam ' + d.hours + ' olmalı'; hint.className = p ? 'muted' : 'err'; upMode(); };
    upHint();
    const fld = (label, el) => h('label', { class: 'field' }, h('span', null, label), el);
    const fldDiv = (label, el) => h('div', { class: 'field' }, h('span', null, label), el);
    const body = h('div', { class: 'lesson-form' },
      h('div', { class: 'grid2' },
        fld('Ders', h('select', { onchange: e => { d.subjectId = e.target.value; } }, h('option', { value: '' }, '— seçin —'),
          st.subjects.map(s => h('option', { value: s.id, selected: s.id === d.subjectId }, s.name)))),
        fld('Haftalık saat', h('input', { type: 'number', min: 1, max: 40, value: d.hours, oninput: e => { d.hours = +e.target.value; upHint(); } })),
        fld('Dağılım (ör. 2+2+1, boş = otomatik)', h('div', null, h('input', { value: d.split, placeholder: 'otomatik', oninput: e => { d.split = e.target.value.trim(); upHint(); } }), hint)),
        fld('Derslik (isteğe bağlı)', h('select', { onchange: e => { d.roomId = e.target.value; } }, h('option', { value: '' }, '— farketmez —'),
          st.rooms.map(r => h('option', { value: r.id, selected: r.id === d.roomId }, r.name)))),
        fld('Grup (sınıf bölünüyorsa, ör. Almanca / Fransızca)', h('input', { value: d.group, placeholder: 'tüm sınıf', oninput: e => { d.group = e.target.value.trim(); } })),
        h('label', { class: 'field inline' }, h('input', { type: 'checkbox', checked: d.sameDay, onchange: e => { d.sameDay = e.target.checked; } }), 'Bloklar aynı güne gelebilir')),
      h('div', { class: 'grid2' }, fldDiv(isNew ? 'Sınıf(lar)' : (d.classIds.length > 1 ? 'Sınıflar (birleştirilmiş ders)' : 'Sınıf'), checks('classes', d.classIds, upMode)),
        fldDiv('Öğretmen(ler)', checks('teachers', d.teacherIds))),
      modeBox,
      h('p', { class: 'hint' }, 'Grup: aynı sınıfın farklı gruplara ait dersleri (ör. 9-A Almanca grubu ve Fransızca grubu) aynı saate yerleşebilir. Grupsuz dersler tüm sınıfı kapsar.'));
    this.modal(isNew ? 'Yeni ders ataması' : 'Ders atamasını düzenle', body, [
      ['Kaydet', () => {
        if (!d.subjectId) { alert('Ders seçin.'); return false; }
        if (!d.classIds.length) { alert('En az bir sınıf seçin.'); return false; }
        if (!(d.hours > 0)) { alert('Haftalık saat 1 veya daha fazla olmalı.'); return false; }
        if (!Model.parseSplit(d.split, d.hours)) { alert('Dağılım hatalı.'); return false; }
        if (isNew && d.classIds.length > 1 && mode === 'separate') {
          for (const cid of d.classIds) st.lessons.push({ ...d, id: uid(), classIds: [cid], teacherIds: [...d.teacherIds] });
          this.toast(`${d.classIds.length} sınıfa ayrı ayrı ${d.hours} saat eklendi.`);
        } else if (isNew) st.lessons.push(d); else Object.assign(L, d);
        this.touch(); this.render();
      }, 'primary'], ['Vazgeç', () => {}]]);
  },

  bulkDialog() {
    const ta = h('textarea', { rows: 12, placeholder: '9-A\tMatematik\tAli Yıldız\t6\t2+2+2\n9-A;Fizik;Elif Şahin;2\n9-A,9-B,9-C;Matematik;Zeynep Arslan;5' });
    const sep = h('input', { type: 'checkbox', checked: true });
    this.modal('Excel\'den toplu ders ataması', h('div', null,
      h('p', null, 'Excel\'de şu sütunları seçip kopyalayın ve aşağıya yapıştırın (veya ";" ile ayırarak yazın):'),
      h('p', null, h('code', null, 'Sınıf | Ders | Öğretmen | Saat | Dağılım | Grup | Derslik')),
      h('p', { class: 'hint' }, 'Son üç sütun isteğe bağlıdır. Birden çok sınıf/öğretmen virgülle yazılır. Olmayan ders, sınıf, öğretmen ve derslikler otomatik oluşturulur.'), ta,
      h('label', { class: 'field inline' }, sep, 'Virgülle yazılan sınıfları her sınıfa ayrı ders olarak ekle (işareti kaldırırsanız birleştirilmiş ders olur: sınıflar aynı saatte birlikte)')),
    [['İçe aktar', () => {
      const r = Model.bulkImport(ta.value, sep.checked);
      this.touch(); this.render();
      if (r.errors.length) alert(`${r.added} atama eklendi.\n\nAtlanan satırlar:\n` + r.errors.join('\n'));
      else this.toast(r.added + ' ders ataması eklendi.');
    }, 'primary'], ['Vazgeç', () => {}]]);
  },

  /* ======================= Toplu giriş ======================= */
  bulkEntities(kind) {
    const one = { subjects: 'ders', teachers: 'öğretmen', classes: 'sınıf', rooms: 'derslik' }[kind];
    const ex = { teachers: 'Ali Yıldız ; Matematik\nAyşe Demir ; Türkçe ; 6\nMehmet Kaya', classes: '9-A..F\n10 A-D\n11-A\nAnasınıfı', subjects: 'Matematik\nTürk Dili ve Edebiyatı ; TDE\nBeden Eğitimi ve Spor', rooms: 'Fizik Laboratuvarı\nSpor Salonu' }[kind];
    const help = { teachers: 'Her satıra bir öğretmen. İsteğe bağlı: ";" veya sekme ile branş ve günlük en fazla ders.', classes: 'Her satıra bir sınıf. Aralık yazabilirsiniz: "9-A..F" → 9-A, 9-B … 9-F.', subjects: 'Her satıra bir ders. İsteğe bağlı: ";" ile kısa ad.', rooms: 'Her satıra bir derslik.' }[kind];
    const ta = h('textarea', { rows: 10, placeholder: ex });
    this.modal(`Toplu ${one} ekle`, h('div', null, h('p', { class: 'hint' }, help + ' Excel\'den sütun kopyalayıp yapıştırabilirsiniz. Var olan adlar atlanır.'), ta),
      [['Ekle', () => {
        const r = Model.bulkAdd(kind, ta.value);
        this.touch(); this.render();
        this.toast(`${r.added} ${one} eklendi` + (r.skipped ? `, ${r.skipped} zaten vardı` : '') + '.');
      }, 'primary'], ['Vazgeç', () => {}]]);
  },
  copyLessonsDialog(src) {
    const st = Model.state, sel = new Set();
    const src0 = st.lessons.filter(L => L.classIds.length === 1 && L.classIds[0] === src.id);
    const grade = (src.name.match(/^\d+/) || [''])[0];
    const withT = h('input', { type: 'checkbox', checked: true });
    const box = h('div', { class: 'checkbox-list' }, st.classes.filter(c => c.id !== src.id).map(c => {
      const same = grade && c.name.startsWith(grade) && !/\d/.test(c.name[grade.length] || '');
      if (same) sel.add(c.id);
      return h('label', null, h('input', { type: 'checkbox', checked: same, onchange: e => { if (e.target.checked) sel.add(c.id); else sel.delete(c.id); } }), c.name, h('small', { class: 'muted' }, ' ' + Model.classLoad(c.id) + ' saat'));
    }));
    this.modal(`${src.name} atamalarını kopyala`, h('div', null,
      h('p', null, `${src.name} sınıfının ${src0.length} ders ataması (${src0.reduce((a, L) => a + (+L.hours || 0), 0)} saat) seçilen sınıflara eklenir. Sınıfta aynı ders zaten varsa o ders atlanır.`),
      box, h('label', { class: 'field inline' }, withT, 'Öğretmenleri de kopyala (kaldırırsanız öğretmensiz eklenir, sonra atarsınız)')),
    [['Kopyala', () => {
      if (!sel.size) { alert('En az bir sınıf seçin.'); return false; }
      const n = Model.copyClassLessons(src.id, [...sel], withT.checked);
      this.touch(); this.render(); this.toast(`${n} ders ataması kopyalandı.`);
    }, 'primary'], ['Vazgeç', () => {}]]);
  },

  /* ======================= Dosyadan içe aktarma ======================= */
  imp: null,
  rImport() {
    const im = this.imp || (this.imp = { busy: false, status: '', res: null, files: [], opt: { mode: 'add', placements: true, lock: false, adjustTime: true } });
    const pick = h('input', { type: 'file', multiple: true, hidden: true, accept: '.pdf,.xlsx,.xls,.xlsm,.ods,.csv,.txt,.jpg,.jpeg,.png,.webp,.bmp,image/*,application/pdf',
      onchange: e => { const f = [...e.target.files]; e.target.value = ''; this.importFiles(f); } });
    const drop = h('label', { class: 'dropzone' + (im.busy ? ' busy' : ''),
      ondragover: e => { e.preventDefault(); e.currentTarget.classList.add('over'); }, ondragleave: e => e.currentTarget.classList.remove('over'),
      ondrop: e => { e.preventDefault(); e.currentTarget.classList.remove('over'); this.importFiles([...e.dataTransfer.files]); } },
    pick, h('div', { class: 'dz-icon' }, im.busy ? '⏳' : '⇪'),
    h('b', null, im.busy ? 'Dosyalar okunuyor…' : 'Dosyaları buraya sürükleyin veya tıklayıp seçin'),
    h('span', null, 'PDF · Excel (.xlsx .xls .ods .csv) · Fotoğraf / tarama (.jpg .png) — birden çok dosya seçebilirsiniz'),
    h('small', { id: 'impStatus', class: /^Hata/.test(im.status) ? 'err' : '' }, im.status));
    const page = this.page('Dosyadan Aktar', 'Elinizdeki ders programını (sınıf ya da öğretmen programları, çarşaf liste) veya ders dağılım listesini okutun; öğretmenler, dersler, sınıflar ve atamalar otomatik çıkarılır, mevcut yerleşim de programa alınabilir.',
      this.section(null, drop, h('details', { class: 'hint' }, h('summary', null, 'Hangi düzenler tanınır?'), h('ul', null,
        h('li', null, 'Sınıf programı: günler üstte veya solda, hücrede "Ders" + alt satırda "Öğretmen" (ör. e-Okul, aSc, okulun kendi Excel şablonu). Alttaki "Ders – Saat – Öğretmen" dağılım tablosu da okunur.'),
        h('li', null, 'Öğretmen programı: hücrede sınıf adı (9-A, 9/A, 9A) ve ders. Sınıf ve öğretmen programları birlikte verilirse kısa adlar tam adlarla eşleştirilir.'),
        h('li', null, 'Çarşaf liste: satırlarda sınıflar veya öğretmenler, sütunlarda gün × saat.'),
        h('li', null, 'Liste: "Sınıf | Ders | Öğretmen | Saat" sütunlu her tablo.'),
        h('li', null, 'Fotoğraf ve taranmış PDF\'ler metin tanıma (OCR) ile okunur; düz, iyi ışıkta, tablo çizgileri görünen çekim en iyi sonucu verir. Sonuçları mutlaka kontrol edin.')))));
    if (im.res) page.append(this.importReview(im));
    return page;
  },
  async importFiles(files) {
    const im = this.imp;
    if (!files.length || im.busy) return;
    im.busy = true; im.res = null; im.files = files.map(f => f.name); im.status = 'Başlıyor…'; this.render();
    const status = msg => { im.status = msg; const el = document.getElementById('impStatus'); if (el) el.textContent = msg; };
    try {
      const pages = await Importer.readFiles(files, status);
      const res = ImportCore.build(pages, Model.state);
      if (!res.lessons.length) status('Dosyada tanınan bir ders programı veya ders listesi bulunamadı. ' + (res.log.join(' · ') || ''));
      else { im.res = res; status(''); }
    } catch (e) { console.error(e); status('Hata: ' + (e && e.message || e)); }
    im.busy = false; this.render();
  },
  importReview(im) {
    const res = im.res, st = Model.state, o = im.opt, N = ImportCore.norm;
    const exists = {
      classes: x => st.classes.some(e => ImportCore.classKey(e.name) === ImportCore.classKey(x.name)),
      teachers: x => st.teachers.some(e => N(e.name) === N(x.name) || (e.short && N(e.short) === N(x.name))),
      subjects: x => st.subjects.some(e => N(e.name) === N(x.name) || (e.short && N(e.short) === N(x.name))),
    };
    const tag = (kind, x) => exists[kind](x) ? h('span', { class: 'tag ok' }, 'mevcut') : h('span', { class: 'tag' }, 'yeni');
    const lessons = res.lessons.filter(L => L.include);
    const placedH = lessons.reduce((a, L) => a + L.slots.length, 0), totalH = lessons.reduce((a, L) => a + L.hours, 0);
    // Benzer ad önerisi: "Ayşe" ↔ "Ayşe Yılmaz", "TSin" ↔ "Ersin"
    const similar = x => {
      const n = N(x.name); if (!n) return [];
      const pool = [...st.teachers.map(e => e.name), ...res.teachers.filter(y => y !== x).map(y => y.name)];
      return [...new Set(pool.filter(p => { const m = N(p); return m !== n && ((m.startsWith(n + ' ') || n.startsWith(m + ' ')) || (n.length >= 4 && ImportCore.lev(n, m) <= (n.length >= 8 ? 2 : 1))); }))].slice(0, 3);
    };
    const renameRow = (kind, x, extra) => h('tr', null,
      h('td', null, h('input', { value: x.name, onchange: e => { x.name = e.target.value.trim() || x.name; this.render(); } })),
      h('td', { class: 'c' }, x.hours || ''), h('td', null, tag(kind, x)), extra);
    const tbl = (head, rows) => h('table', { class: 'tbl small' }, h('thead', null, h('tr', null, head.map(t => h('th', null, t)))), h('tbody', null, rows));
    const tnames = h('datalist', { id: 'impTeachers' }, [...new Set([...res.teachers.map(t => t.name), ...st.teachers.map(t => t.name)])].map(n => h('option', { value: n })));
    const setTeachers = (L, val) => {
      L.tch = val.split(/\s*[,;]\s*/).filter(Boolean).map(n => {
        let t = res.teachers.find(x => N(x.name) === N(n));
        if (!t) { t = { name: n, hours: 0, branch: L.sub.name }; res.teachers.push(t); }
        return t;
      });
      res.teachers.forEach(t => { t.hours = res.lessons.filter(x => x.include && x.tch.includes(t)).reduce((a, x) => a + x.hours, 0); });
      this.render();
    };
    const mode = (v, label) => h('label', { class: 'field inline' }, h('input', { type: 'radio', name: 'impmode', checked: o.mode === v, onchange: () => { o.mode = v; } }), label);
    const chk = (k, label) => h('label', { class: 'field inline' }, h('input', { type: 'checkbox', checked: o[k], onchange: e => { o[k] = e.target.checked; } }), label);
    const sc = st.school;
    return h('div', null,
      this.section('Bulunanlar', h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('b', null, res.classes.length), h('span', null, 'sınıf')),
        h('div', { class: 'stat' }, h('b', null, res.teachers.length), h('span', null, 'öğretmen')),
        h('div', { class: 'stat' }, h('b', null, res.subjects.length), h('span', null, 'ders')),
        h('div', { class: 'stat' }, h('b', null, lessons.length), h('span', null, 'ders ataması')),
        h('div', { class: 'stat' }, h('b', null, totalH), h('span', null, 'haftalık ders saati')),
        h('div', { class: 'stat' }, h('b', null, placedH), h('span', null, 'saati yerleşimli'))),
        res.warnings.length > 0 && h('ul', { class: 'issues' }, res.warnings.map(w => h('li', { class: 'warn' }, w))),
        h('details', null, h('summary', { class: 'muted' }, `Okunan sayfalar (${res.log.length})`), h('ul', { class: 'plain small' }, res.log.map(l => h('li', null, l))))),
      this.section('İçe aktarma seçenekleri', h('div', { class: 'col' },
        mode('add', 'Mevcut verilere ekle (aynı ad olan öğretmen, ders, sınıf eşleştirilir; aynı atama tekrar eklenmez)'),
        mode('replace', 'Mevcut öğretmen, ders, sınıf ve atamaları silip yerine bunları koy (okul ayarları korunur)'),
        chk('placements', 'Dosyadaki ders yerleşimlerini programa aktar (dağılım bloklar halinde korunur)'),
        chk('lock', 'Aktarılan yerleşimleri kilitle (yeniden oluştururken yerinde kalsın)'),
        (res.days > sc.days || res.periods > sc.periods) && chk('adjustTime', `Gün/saat sayısını dosyaya göre büyüt (dosyada ${res.days} gün × ${res.periods} saat, okulda ${sc.days} × ${sc.periods})`)),
        h('div', { class: 'row' }, h('button', { class: 'primary big', onclick: () => this.applyImport() }, `✓ ${lessons.length} atamayı içe aktar`),
          h('button', { onclick: () => { this.imp.res = null; this.imp.status = ''; this.render(); } }, 'Vazgeç'))),
      this.section('Gözden geçirin', h('p', { class: 'hint' }, 'Adları düzeltebilirsiniz. Aynı kişi/ders iki farklı yazımla geldiyse birinin adını ötekinin aynısı yapın; içe aktarırken birleştirilir. "mevcut" etiketliler programdaki kayıtla eşleşir.'),
        h('div', { class: 'imp-grid' },
          h('div', null, h('h4', null, `Öğretmenler (${res.teachers.length})`), tbl(['Ad', 'Saat', '', 'Benzer'], res.teachers.map(t => renameRow('teachers', t,
            h('td', null, similar(t).map(n => h('button', { class: 'link small', title: 'Bu adı kullan', onclick: () => { t.name = n; this.render(); } }, '→ ' + n))))))),
          h('div', null, h('h4', null, `Dersler (${res.subjects.length})`), tbl(['Ad', 'Saat', ''], res.subjects.map(x => renameRow('subjects', x)))),
          h('div', null, h('h4', null, `Sınıflar (${res.classes.length})`), tbl(['Ad', 'Saat', ''], res.classes.map(x => renameRow('classes', x))))),
        h('h4', null, `Ders atamaları (${res.lessons.length})`), tnames,
        tbl(['', 'Sınıf', 'Ders', 'Öğretmen', 'Saat', 'Yerleşim (dosyadaki)'], res.lessons.map(L => h('tr', { class: L.include ? (L.tch.length ? '' : 'warn-row') : 'off-row' },
          h('td', { class: 'c' }, h('input', { type: 'checkbox', checked: L.include, onchange: e => { L.include = e.target.checked; this.render(); } })),
          h('td', null, L.cls.map(c => c.name).join(', ')),
          h('td', null, L.sub.name, L.group && h('span', { class: 'tag' }, 'grup')),
          h('td', null, h('input', { list: 'impTeachers', value: L.tch.map(t => t.name).join(', '), placeholder: 'öğretmen yok', onchange: e => setTeachers(L, e.target.value) })),
          h('td', { class: 'c' }, L.hours),
          h('td', { class: 'muted small' }, ImportCore.slotText(L.slots) || '—'))))));
  },
  applyImport() {
    const im = this.imp, o = im.opt;
    if (o.mode === 'replace' && (Model.state.lessons.length || Model.state.teachers.length) &&
      !confirm('Mevcut öğretmen, ders, sınıf, derslik ve atamalar silinip dosyadakilerle değiştirilecek. Önce "Yedekle" ile yedek almanız önerilir. Devam edilsin mi?')) return;
    const r = ImportCore.apply(im.res, { replace: o.mode === 'replace', placements: o.placements, lock: o.lock, adjustTime: o.adjustTime });
    this.imp = null; this.ctx = null;
    this.touch();
    const c = r.created;
    this.modal('İçe aktarma tamamlandı', h('div', null,
      h('p', null, h('b', { class: 'ok' }, `${r.added} ders ataması eklendi`), r.skipped ? ` · ${r.skipped} tanesi zaten vardı, atlandı` : ''),
      h('p', null, `Yeni kayıtlar: ${c.teachers} öğretmen, ${c.subjects} ders, ${c.classes} sınıf${c.rooms ? ', ' + c.rooms + ' derslik' : ''}.`),
      r.placed > 0 && h('p', null, `${r.placed} ders bloğu dosyadaki yerine kondu${o.lock ? ' ve kilitlendi' : ''}. Çakışan bloklar varsa programdan çıkarılır; "Programı Oluştur → Mevcut programı iyileştir" ile tamamlanır.`),
      h('p', { class: 'hint' }, 'Sonraki adım: öğretmenlerin kapalı saatlerini (Öğretmenler sekmesi) işaretleyip programı oluşturun.')),
    [[r.placed ? 'Programı göster' : 'Atamaları göster', () => this.go(r.placed ? 'program' : 'lessons'), 'primary'], ['Ön kontrole git', () => this.go('olustur')]]);
    this.go(r.placed ? 'program' : 'lessons');
  },

  /* ======================= Program bağlamı ======================= */
  ensureCtx() {
    if (this.ctx) return this.ctx;
    const comp = Model.compile(), X = TS.createContext(comp.pb), tmp = [];
    let removed = 0;
    comp.pb.cards.forEach((c, i) => {
      if (c.init < 0) return;
      if (X.domMask[i * X.S + c.init] && X.conflicts(i, c.init, tmp) && !tmp.length) { X.place(i, c.init); if (c.locked >= 0) X.locked[i] = 1; }
      else { removed++; Model.setPlacement(comp.refs[i], -1); }
    });
    if (removed) { Model.save(); setTimeout(() => this.toast(`${removed} ders bloğu, değişen veriyle çakıştığı için programdan çıkarıldı.`), 50); }
    this.ctx = { comp, X };
    return this.ctx;
  },
  cardInfo(ci) {
    const { comp } = this.ctx, ref = comp.refs[ci], L = Model.state.lessons.find(x => x.id === ref.lessonId);
    const sub = Model.find('subjects', L.subjectId);
    return { L, sub, ref,
      classes: L.classIds.map(id => Model.name('classes', id)).join(', '),
      teachers: L.teacherIds.map(id => Model.find('teachers', id)).filter(Boolean),
      room: L.roomId ? Model.name('rooms', L.roomId) : '' };
  },
  slotText(s) { const P = Model.P; return DAY_NAMES[Math.floor(s / P)] + ' ' + (s % P + 1) + '. saat'; },

  /* ======================= Programı oluştur ======================= */
  rGenerate() {
    const { X } = this.ensureCtx();
    const pre = Model.precheck(), errs = pre.filter(x => x.lvl === 'err'), warns = pre.filter(x => x.lvl === 'warn');
    const bd = X.breakdown(), o = this.genOpts, running = !!this.run;
    const prog = h('div', { class: 'progress', id: 'genProg' }, h('div', { class: 'bar' }, h('i', { id: 'genBar' })), h('div', { id: 'genTxt', class: 'muted' }, running ? 'Çalışıyor…' : ''));
    return this.page('Programı Oluştur', 'Çözücü önce tüm zorunlu kısıtları sağlayan bir yerleşim bulur, sonra kalan sürede tercihleri iyileştirir. Arka planda çalışır; bu sırada sayfa donmaz.',
      this.section('Ön kontrol', !pre.length ? h('p', { class: 'ok' }, '✓ Sorun bulunmadı. Program oluşturulabilir.') :
        h('div', null, h('p', null, h('b', { class: errs.length ? 'err' : 'warn' }, `${errs.length} hata, ${warns.length} uyarı`),
          errs.length ? ' — hatalar giderilmeden tam program oluşamaz.' : ''),
        h('ul', { class: 'issues' }, pre.slice(0, 60).map(x => h('li', { class: x.lvl }, x.m))), pre.length > 60 && h('p', { class: 'muted' }, `… ve ${pre.length - 60} madde daha`))),
      this.section('Oluştur', h('div', { class: 'row wrap' },
        h('label', { class: 'field inline' }, 'Süre: ', h('select', { onchange: e => { o.time = +e.target.value; } },
          [[10, '10 saniye (hızlı)'], [30, '30 saniye'], [60, '1 dakika'], [120, '2 dakika'], [300, '5 dakika (en iyi sonuç)']].map(([v, l]) => h('option', { value: v, selected: o.time === v }, l)))),
        h('label', { class: 'field inline' }, h('input', { type: 'radio', name: 'mode', checked: o.mode === 'fresh', onchange: () => { o.mode = 'fresh'; } }), 'Sıfırdan oluştur (kilitli dersler korunur)'),
        h('label', { class: 'field inline' }, h('input', { type: 'radio', name: 'mode', checked: o.mode === 'improve', onchange: () => { o.mode = 'improve'; } }), 'Mevcut programı iyileştir / eksikleri tamamla')),
        h('div', { class: 'row' }, running ? h('button', { class: 'danger big', onclick: () => this.stopRun() }, '■ Durdur (en iyi sonucu al)') :
          h('button', { class: 'primary big', disabled: !Model.state.lessons.length, onclick: () => this.startRun() }, '▶ Programı oluştur')), prog),
      this.section('Mevcut programın durumu', h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('b', null, `${bd.placed} / ${bd.total}`), h('span', null, 'yerleşen ders bloğu')),
        h('div', { class: 'stat' }, h('b', null, Math.round(bd.cost)), h('span', null, 'tercih cezası (düşük = iyi)')),
        Object.entries(BREAKDOWN_LABELS).map(([k, l]) => h('div', { class: 'stat' + (bd[k] ? ' warnb' : '') }, h('b', null, bd[k]), h('span', null, l)))),
        h('div', { class: 'row' }, h('button', { onclick: () => this.go('program') }, 'Programı görüntüle →'), h('span', { class: 'spacer' }),
          h('button', { class: 'danger', onclick: () => { if (confirm('Kilitli olmayan tüm yerleşimler silinsin mi?')) { Model.clearPlacements(true); this.touch(); this.render(); } } }, 'Programı temizle'))));
  },
  makeWorker() {
    const src = `const TS=(${TimetableSolver.toString()})();self.onmessage=function(e){var d=e.data;var r=TS.solve(d.pb,d.opts,function(p){self.postMessage({type:'progress',p:p});});self.postMessage({type:'done',r:r});};`;
    return new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  },
  /* Sonuç karşılaştırma: önce yerleşmeyen blok sayısı, sonra tercih cezası */
  score(p) {
    if (!p) return [Infinity, Infinity];
    if (p.unplaced) return [p.unplaced.length, p.cost];
    return p.phase === 'ifs' ? [p.total - p.best, Infinity] : [0, p.best];
  },
  better(a, b) { return a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1]; },
  /* Birden çok çekirdekte, farklı tohumlarla paralel arama; en iyi sonuç alınır */
  startRun() {
    const comp = Model.compile(), o = this.genOpts;
    const opts = { timeLimit: o.time, useInitial: o.mode === 'improve' };
    const fallback = () => {
      this.toast('Arka plan çalışması açılamadı; program bu pencerede oluşturuluyor…');
      this.run = null; this.render();
      setTimeout(() => this.finishRun(comp, TS.solve(comp.pb, { ...opts, timeLimit: Math.min(15, o.time) })), 50);
    };
    const K = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    const workers = [];
    try { for (let i = 0; i < K; i++) workers.push(this.makeWorker()); } catch (e) { workers.forEach(w => w.terminate()); fallback(); return; }
    const run = this.run = { comp, t0: Date.now(), workers: workers.map(w => ({ w, last: null, lastScore: null, prog: null, res: null, failed: false })), ended: 0 };
    const seed0 = (Math.random() * 1e9) >>> 0;
    const end = () => {
      if (++run.ended < run.workers.length || this.run !== run) return;
      const done = run.workers.filter(x => x.res);
      if (!done.length) { fallback(); return; }
      let best = done[0].res;
      for (const x of done) if (this.better(this.score(x.res), this.score(best))) best = x.res;
      best.parallel = done.length;
      this.finishRun(comp, best);
    };
    run.workers.forEach((wk, i) => {
      wk.w.onmessage = e => {
        if (this.run !== run) return;
        const m = e.data;
        if (m.type === 'progress') { wk.prog = m.p; if (m.p.starts) { wk.last = m.p.starts; wk.lastScore = this.score(m.p); } this.showProgress(); }
        else if (m.type === 'done') { wk.res = m.r; wk.w.terminate(); end(); }
      };
      // Bazı tarayıcılar dosyadan (file://) açılan sayfada arka plan işçisine izin vermez → ana iş parçacığında çöz
      wk.w.onerror = e => { e.preventDefault(); wk.w.terminate(); wk.failed = true; end(); };
      wk.w.postMessage({ pb: comp.pb, opts: { ...opts, seed: seed0 + i * 7919 } });
    });
    this.render();
  },
  showProgress() {
    const bar = document.getElementById('genBar'), txt = document.getElementById('genTxt'), run = this.run;
    if (!bar || !run) return;
    let p = null;
    for (const x of run.workers) if (x.prog && (!p || this.better(this.score(x.prog), this.score(p)))) p = x.prog;
    if (!p) return;
    const el = Date.now() - run.t0, tl = this.genOpts.time * 1000, n = run.workers.filter(x => !x.failed).length;
    bar.style.width = Math.min(100, el / tl * 100) + '%';
    txt.textContent = (p.phase === 'ifs'
      ? `1. aşama – yerleştirme: en iyi ${p.best}/${p.total} blok`
      : `2. aşama – iyileştirme: tüm bloklar yerleşti · tercih cezası ${Math.round(p.best)}`) + ` · ${Math.round(el / 1000)} sn · ${n} paralel arama`;
  },
  stopRun() {
    const r = this.run; if (!r) return;
    this.run = null;
    let best = null, bs = null;
    for (const x of r.workers) {
      x.w.terminate();
      const cand = x.res ? [x.res.starts, this.score(x.res)] : x.last ? [x.last, x.lastScore] : null;
      if (cand && (!best || this.better(cand[1], bs))) { best = cand[0]; bs = cand[1]; }
    }
    if (best) { this.applyStarts(r.comp, best); this.toast('Durduruldu; o ana kadarki en iyi sonuç alındı.'); }
    else this.toast('Durduruldu.');
    this.render();
  },
  applyStarts(comp, starts) {
    comp.refs.forEach((ref, i) => {
      const c = comp.pb.cards[i];
      Model.setPlacement(ref, starts[i], c.locked >= 0 && starts[i] === c.locked);
    });
    this.touch();
  },
  finishRun(comp, r) {
    if (this.run) this.run.workers.forEach(x => x.w.terminate());
    this.run = null;
    this.applyStarts(comp, r.starts);
    this.render();
    const bd = r.breakdown, lines = [];
    lines.push(h('p', null, h('b', { class: r.unplaced.length ? 'warn' : 'ok' }, `${bd.placed} / ${bd.total} ders bloğu yerleşti`),
      ` · ${(r.time / 1000).toFixed(1)} sn` + (r.parallel > 1 ? ` · ${r.parallel} paralel aramanın en iyisi` : '')));
    if (r.unplaced.length) {
      const names = [...new Set(r.unplaced.map(i => Model.lessonLabel(Model.state.lessons.find(L => L.id === comp.refs[i].lessonId))))];
      lines.push(h('p', null, 'Yerleşemeyenler (Program sekmesinde sağdaki listeden elle yerleştirebilir veya kısıtları gevşetebilirsiniz):'),
        h('ul', { class: 'issues' }, names.slice(0, 20).map(n => h('li', { class: 'warn' }, n))));
    }
    if (r.lockedBad.length) lines.push(h('p', { class: 'err' }, `${r.lockedBad.length} kilitli ders, kısıtlarla çakıştığı için yerinde tutulamadı.`));
    lines.push(h('table', { class: 'tbl small' }, h('tbody', null, Object.entries(BREAKDOWN_LABELS).map(([k, l]) => h('tr', null, h('td', null, l), h('td', { class: 'c' }, bd[k]))))));
    this.modal('Program oluşturuldu', h('div', null, lines), [['Programı göster', () => this.go('program'), 'primary'], ['Kapat', () => {}]]);
  },

  /* ======================= Program görünümü & düzenleme ======================= */
  rProgram() {
    const { comp, X } = this.ensureCtx(), st = Model.state, v = this.view;
    const types = [['class', 'Sınıf'], ['teacher', 'Öğretmen'], ['room', 'Derslik'], ['sheetC', 'Çarşaf: sınıflar'], ['sheetT', 'Çarşaf: öğretmenler']];
    const kindOf = { class: 'classes', teacher: 'teachers', room: 'rooms' };
    const bar = h('div', { class: 'row wrap toolbar' }, h('div', { class: 'seg' }, types.map(([k, l]) =>
      h('button', { class: v.type === k ? 'active' : '', onclick: () => { v.type = k; v.id = null; this.selCard = -1; this.render(); } }, l))));
    if (!st.lessons.length) return this.page('Program', null, bar, h('p', { class: 'empty big' }, 'Ders ataması yok.'));
    if (v.type === 'sheetC' || v.type === 'sheetT') return this.page('Program', null, bar, this.sheet(v.type === 'sheetC' ? 'classes' : 'teachers'));

    const kind = kindOf[v.type], list = st[kind];
    if (!list.length) return this.page('Program', null, bar, h('p', { class: 'empty big' }, 'Kayıt yok.'));
    if (!list.find(e => e.id === v.id)) v.id = list[0].id;
    const idx = list.findIndex(e => e.id === v.id);
    const step = dlt => { v.id = list[(idx + dlt + list.length) % list.length].id; this.selCard = -1; this.render(); };
    bar.append(h('button', { class: 'icon', onclick: () => step(-1) }, '◀'),
      h('select', { onchange: e => { v.id = e.target.value; this.selCard = -1; this.render(); } }, list.map(e => h('option', { value: e.id, selected: e.id === v.id }, e.name))),
      h('button', { class: 'icon', onclick: () => step(1) }, '▶'));

    const own = this.entityCards(kind, idx);
    const placedAll = X.start.reduce((a, s) => a + (s >= 0 ? 1 : 0), 0);
    bar.append(h('span', { class: 'spacer' }), h('span', { class: 'muted' }, `Tüm okul: ${placedAll}/${X.N} blok yerleşik`));
    const unav = comp.pb.unav[kind === 'teachers' ? idx : kind === 'classes' ? comp.classRes[idx][0] : comp.roomBase + idx];
    const grid = this.grid(kind, own, unav);
    const unplaced = own.filter(ci => X.start[ci] < 0);
    const hours = own.reduce((a, ci) => a + X.cards[ci].len, 0), placedH = own.filter(ci => X.start[ci] >= 0).reduce((a, ci) => a + X.cards[ci].len, 0);
    const side = h('div', { class: 'tt-side' },
      h('h3', null, `Yerleşmemiş (${unplaced.length})`),
      unplaced.length ? h('div', { class: 'tray' }, unplaced.map(ci => this.cardEl(ci, 0, kind, true))) : h('p', { class: 'muted' }, 'Hepsi yerleşik ✓'),
      h('p', { class: 'muted' }, `${placedH} / ${hours} saat yerleşik`),
      this.selPanel(kind));
    return this.page('Program', null, bar, h('div', { class: 'tt-wrap' }, h('div', { class: 'tt-main' }, grid,
      h('p', { class: 'hint' }, 'Dersi sürükleyip bırakarak taşıyın: yeşil = uygun, turuncu = başka dersi yerinden çıkarır, gri = kısıt nedeniyle olamaz. Kilitli dersler (🔒) yeniden oluştururken yerinde kalır.')), side));
  },
  entityCards(kind, idx) {
    const { comp, X } = this.ctx, out = [];
    X.cards.forEach((c, i) => {
      if ((kind === 'teachers' && c.teachers.includes(idx)) || (kind === 'classes' && c.classes.includes(idx)) ||
        (kind === 'rooms' && c.res.includes(comp.roomBase + idx))) out.push(i);
    });
    return out;
  },
  cardLabel(ci, kind) {
    const inf = this.cardInfo(ci);
    const sub = inf.sub ? inf.sub.short || inf.sub.name : '?';
    let second = kind === 'classes' ? inf.teachers.map(t => t.short || t.name).join(', ') : inf.classes;
    if (kind === 'rooms') second = inf.classes + ' · ' + inf.teachers.map(t => t.short).join(', ');
    if (inf.L.group) second += ' [' + inf.L.group + ']';
    return { sub, second, inf };
  },
  cardEl(ci, off, kind, tray) {
    const { X } = this.ctx, lb = this.cardLabel(ci, kind), color = lb.inf.sub ? lb.inf.sub.color : '#888';
    const isLocked = !!X.locked[ci];
    const el = h('div', { class: 'tcard' + (ci === this.selCard ? ' sel' : '') + (off > 0 ? ' cont' : '') + (isLocked ? ' locked' : ''),
      style: { background: color + '33', borderColor: color }, draggable: isLocked ? 'false' : 'true',
      title: `${lb.inf.sub ? lb.inf.sub.name : ''} · ${lb.inf.classes} · ${lb.inf.teachers.map(t => t.name).join(', ')}${lb.inf.room ? ' · ' + lb.inf.room : ''} (${X.cards[ci].len} saat)`,
      onclick: e => { e.stopPropagation(); this.selCard = ci; this.render(); },
      ondragstart: e => { e.dataTransfer.setData('text/plain', String(ci)); e.dataTransfer.effectAllowed = 'move'; this.dragStart(ci, off); },
      ondragend: () => this.dragEnd() },
    h('b', null, (isLocked ? '🔒 ' : '') + lb.sub), h('span', null, lb.second), tray && h('small', null, X.cards[ci].len + ' saat'));
    return el;
  },
  grid(kind, own, unav) {
    const { X } = this.ctx, D = Model.D, P = Model.P, times = Model.state.school.times;
    const at = Array.from({ length: D * P }, () => []);
    for (const ci of own) { const s = X.start[ci]; if (s >= 0) for (let k = 0; k < X.cards[ci].len; k++) at[s + k].push([ci, k]); }
    const tbl = h('table', { class: 'tt', id: 'ttGrid' },
      h('thead', null, h('tr', null, h('th', null), Array.from({ length: P }, (_, p) => h('th', null, p + 1, h('small', null, times[p] || ''))))),
      h('tbody', null, Array.from({ length: D }, (_, d) => h('tr', null, h('th', null, DAY_NAMES[d]),
        Array.from({ length: P }, (_, p) => {
          const s = d * P + p;
          return h('td', { 'data-s': s, class: (unav && unav[s] ? 'na' : '') + (at[s].length > 1 ? ' multi' : ''),
            ondragover: e => { if (this.drag) { e.preventDefault(); } },
            ondrop: e => { e.preventDefault(); this.drop(s); } },
          at[s].map(([ci, k]) => this.cardEl(ci, k, kind)));
        })))));
    tbl.onclick = () => { if (this.selCard >= 0) { this.selCard = -1; this.render(); } };
    return tbl;
  },
  dragStart(ci, off) {
    const { X } = this.ctx, P = Model.P, tmp = [];
    this.drag = { ci, off };
    setTimeout(() => document.querySelectorAll('#ttGrid td[data-s]').forEach(td => {
      const s0 = +td.dataset.s, s = s0 - off;
      let cls = 'drop-no';
      if (s >= 0 && Math.floor(s / P) === Math.floor(s0 / P) && X.domMask[ci * X.S + s] && X.conflicts(ci, s, tmp)) cls = tmp.length ? 'drop-bad' : 'drop-ok';
      td.classList.add(cls);
    }), 0);
  },
  dragEnd() {
    this.drag = null;
    document.querySelectorAll('#ttGrid td').forEach(td => td.classList.remove('drop-ok', 'drop-bad', 'drop-no'));
  },
  drop(s0) {
    if (!this.drag) return;
    const { ci, off } = this.drag, { comp, X } = this.ctx, P = Model.P, s = s0 - off, tmp = [];
    this.dragEnd();
    if (s < 0 || Math.floor(s / P) !== Math.floor(s0 / P) || !X.domMask[ci * X.S + s]) { this.toast('Bu saat uygun değil (kapalı saat veya blok gün dışına taşıyor).'); return; }
    if (!X.conflicts(ci, s, tmp)) { this.toast('Burada kilitli bir ders var.'); return; }
    if (tmp.length) {
      const names = tmp.map(o => { const i = this.cardInfo(o); return `• ${i.classes} ${i.sub ? i.sub.name : ''} (${this.slotText(X.start[o])})`; }).join('\n');
      if (!confirm(`Bu konuma taşımak için şu ders(ler) programdan çıkarılacak:\n${names}\n\nDevam edilsin mi? (Çıkarılanlar "Yerleşmemiş" listesine düşer.)`)) return;
      for (const o of tmp) Model.setPlacement(comp.refs[o], -1);
    }
    Model.setPlacement(comp.refs[ci], s, false);
    this.selCard = ci;
    this.touch(); this.render();
  },
  selPanel(kind) {
    const ci = this.selCard;
    if (ci < 0 || !this.ctx || ci >= this.ctx.X.N) return h('p', { class: 'hint' }, 'Ayrıntı için bir derse tıklayın.');
    const { comp, X } = this.ctx, inf = this.cardInfo(ci), s = X.start[ci], isLocked = !!X.locked[ci];
    return h('div', { class: 'selpanel' }, h('h3', null, inf.sub ? inf.sub.name : '?'),
      h('dl', null, h('dt', null, 'Sınıf'), h('dd', null, inf.classes + (inf.L.group ? ` (${inf.L.group} grubu)` : '')),
        h('dt', null, 'Öğretmen'), h('dd', null, inf.teachers.map(t => t.name).join(', ') || '—'),
        inf.room && [h('dt', null, 'Derslik'), h('dd', null, inf.room)],
        h('dt', null, 'Blok'), h('dd', null, `${X.cards[ci].len} saat (${inf.ref.k + 1}/${(Model.pieces(inf.L) || []).length}. parça)`),
        h('dt', null, 'Zaman'), h('dd', null, s >= 0 ? this.slotText(s) : 'yerleşmemiş')),
      s >= 0 && h('div', { class: 'row wrap' },
        h('button', { onclick: () => { Model.setPlacement(comp.refs[ci], s, !isLocked); this.touch(); this.render(); } }, isLocked ? '🔓 Kilidi aç' : '🔒 Kilitle'),
        h('button', { onclick: () => { Model.setPlacement(comp.refs[ci], -1); this.touch(); this.render(); } }, 'Programdan çıkar')),
      h('div', { class: 'row wrap' }, kind !== 'teachers' && inf.teachers[0] && h('button', { class: 'link', onclick: () => { this.view = { type: 'teacher', id: inf.teachers[0].id }; this.render(); } }, 'Öğretmen programı →'),
        kind !== 'classes' && h('button', { class: 'link', onclick: () => { this.view = { type: 'class', id: inf.L.classIds[0] }; this.render(); } }, 'Sınıf programı →')));
  },
  sheet(kind) {
    const { X } = this.ctx, D = Model.D, P = Model.P, list = Model.state[kind];
    const rows = list.map((e, idx) => {
      const at = new Array(D * P).fill(null).map(() => []);
      for (const ci of this.entityCards(kind, idx)) { const s = X.start[ci]; if (s >= 0) for (let k = 0; k < X.cards[ci].len; k++) at[s + k].push(ci); }
      return h('tr', null, h('th', { class: 'clk', onclick: () => { this.view = { type: kind === 'classes' ? 'class' : 'teacher', id: e.id }; this.render(); } }, e.name),
        at.map((cs, s) => h('td', { class: s % P === 0 ? 'dstart' : '' }, cs.map(ci => {
          const inf = this.cardInfo(ci);
          const txt = kind === 'classes' ? (inf.sub ? inf.sub.short : '?') : inf.classes;
          return h('span', { class: 'sc', title: `${inf.sub ? inf.sub.name : ''} · ${inf.classes} · ${inf.teachers.map(t => t.name).join(', ')}`,
            style: { background: (inf.sub ? inf.sub.color : '#888') + '40' } }, txt);
        }))));
    });
    return h('div', { class: 'sheet-wrap' }, h('table', { class: 'sheet' },
      h('thead', null, h('tr', null, h('th', { rowspan: 2 }, kind === 'classes' ? 'Sınıf' : 'Öğretmen'), Array.from({ length: D }, (_, d) => h('th', { colspan: P, class: 'dstart' }, DAY_NAMES[d]))),
        h('tr', null, Array.from({ length: D * P }, (_, s) => h('th', { class: s % P === 0 ? 'dstart' : '' }, s % P + 1)))),
      h('tbody', null, rows)));
  },

  /* ======================= Çıktı ======================= */
  rOutput() {
    const { X } = this.ensureCtx();
    const placed = X.start.reduce((a, s) => a + (s >= 0 ? 1 : 0), 0);
    const btn = (label, fn, cls) => h('button', { class: cls || '', onclick: fn }, label);
    return this.page('Yazdır / Dışa Aktar', `Program durumu: ${placed}/${X.N} blok yerleşik. Yazdırırken tarayıcının "PDF olarak kaydet" seçeneğiyle PDF de alabilirsiniz.`,
      this.section('Yazdır / PDF', h('div', { class: 'row wrap' },
        btn('Sınıf programları (her sınıf bir sayfa)', () => Output.print('classes'), 'primary'),
        btn('Öğretmen programları (tebliğ imzalı)', () => Output.print('teachers'), 'primary'),
        btn('Derslik programları', () => Output.print('rooms')),
        btn('Çarşaf liste – sınıflar', () => Output.print('sheetC')),
        btn('Çarşaf liste – öğretmenler', () => Output.print('sheetT')))),
      this.section('Dışa aktar', h('div', { class: 'row wrap' },
        btn('Excel (.xls) – tüm programlar', () => Output.excel(), 'primary'),
        btn('Yedek dosyası (.json)', () => Output.downloadJSON()),
        btn('Ders atamaları (.csv)', () => Output.lessonsCSV())),
        h('p', { class: 'hint' }, 'Excel dosyasında çarşaf listeler ve her sınıf/öğretmen için ayrı sayfa bulunur. Yedek dosyası, başka bir bilgisayarda "Aç…" ile açılabilir.')));
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());
