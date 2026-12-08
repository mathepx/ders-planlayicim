/* DersPlan – çıktılar
 * Yazdırma (sınıf / öğretmen / derslik programları, çarşaf liste; tarayıcıdan PDF de alınabilir),
 * Excel (SpreadsheetML .xls, çok sayfalı; Excel ve LibreOffice açar), JSON yedek, CSV.
 */
'use strict';
const Output = {
  esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); },
  download(name, data, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },
  fileBase() { return (Model.state.school.name || 'okul').replace(/[^\wçğıöşüÇĞİÖŞÜ-]+/g, '_'); },
  downloadJSON() {
    this.download(this.fileBase() + '_dersplan_' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(Model.state, null, 1), 'application/json');
  },
  lessonsCSV() {
    const st = Model.state, q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const rows = [['Sınıf', 'Ders', 'Öğretmen', 'Saat', 'Dağılım', 'Grup', 'Derslik']].concat(st.lessons.map(L => [
      L.classIds.map(id => Model.name('classes', id)).join(','), Model.name('subjects', L.subjectId),
      L.teacherIds.map(id => Model.name('teachers', id)).join(','), L.hours, L.split, L.group, L.roomId ? Model.name('rooms', L.roomId) : '']));
    this.download(this.fileBase() + '_ders_atamalari.csv', '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n'), 'text/csv');
  },

  /* Bir varlığın (sınıf/öğretmen/derslik) gün × saat tablosu: her hücre [satır1, satır2] */
  matrix(kind, idx) {
    const { X } = App.ensureCtx(), D = Model.D, P = Model.P;
    const m = Array.from({ length: D * P }, () => []);
    for (const ci of App.entityCards(kind, idx)) {
      const s = X.start[ci]; if (s < 0) continue;
      const inf = App.cardInfo(ci), sub = inf.sub ? inf.sub.name : '?';
      const l2 = kind === 'classes' ? inf.teachers.map(t => t.name).join(', ') : kind === 'teachers' ? inf.classes : inf.classes + ' – ' + inf.teachers.map(t => t.short).join(', ');
      for (let k = 0; k < X.cards[ci].len; k++) m[s + k].push([sub + (inf.L.group ? ' (' + inf.L.group + ')' : ''), l2]);
    }
    return m;
  },
  gridHTML(m) {
    const D = Model.D, P = Model.P, times = Model.state.school.times;
    let s = '<table class="pgrid"><thead><tr><th></th>';
    for (let p = 0; p < P; p++) s += `<th>${p + 1}<small>${this.esc(times[p] || '')}</small></th>`;
    s += '</tr></thead><tbody>';
    for (let d = 0; d < D; d++) {
      s += `<tr><th>${DAY_NAMES[d]}</th>`;
      for (let p = 0; p < P; p++) s += '<td>' + m[d * P + p].map(([a, b]) => `<b>${this.esc(a)}</b><span>${this.esc(b)}</span>`).join('<hr>') + '</td>';
      s += '</tr>';
    }
    return s + '</tbody></table>';
  },
  header(title) {
    const sc = Model.state.school;
    return `<div class="phead"><div>${this.esc(sc.name)}</div><div>${this.esc(sc.year)} Eğitim-Öğretim Yılı</div></div><h2>${this.esc(title)}</h2>`;
  },
  print(kind) {
    const st = Model.state, sc = st.school, area = document.getElementById('print-area');
    let html = '';
    const today = new Date().toLocaleDateString('tr-TR');
    if (kind === 'sheetC' || kind === 'sheetT') {
      const k = kind === 'sheetC' ? 'classes' : 'teachers', D = Model.D, P = Model.P;
      html += `<div class="ppage">${this.header(kind === 'sheetC' ? 'Sınıf Çarşaf Ders Programı' : 'Öğretmen Çarşaf Ders Programı')}<table class="psheet"><thead><tr><th rowspan="2"></th>`;
      for (let d = 0; d < D; d++) html += `<th colspan="${P}" class="ds">${DAY_NAMES[d]}</th>`;
      html += '</tr><tr>';
      for (let s = 0; s < D * P; s++) html += `<th class="${s % P ? '' : 'ds'}">${s % P + 1}</th>`;
      html += '</tr></thead><tbody>';
      st[k].forEach((e, idx) => {
        const { X } = App.ensureCtx(), cells = new Array(D * P).fill('');
        for (const ci of App.entityCards(k, idx)) {
          const s = X.start[ci]; if (s < 0) continue;
          const inf = App.cardInfo(ci), txt = k === 'classes' ? (inf.sub ? inf.sub.short : '?') : inf.classes;
          for (let j = 0; j < X.cards[ci].len; j++) cells[s + j] += (cells[s + j] ? '/' : '') + this.esc(txt);
        }
        html += `<tr><th>${this.esc(e.name)}</th>` + cells.map((c, s) => `<td class="${s % P ? '' : 'ds'}">${c}</td>`).join('') + '</tr>';
      });
      html += '</tbody></table></div>';
    } else {
      const list = st[kind];
      if (!list.length) { alert('Yazdırılacak kayıt yok.'); return; }
      list.forEach((e, idx) => {
        const m = this.matrix(kind, idx);
        const lessons = st.lessons.filter(L => kind === 'classes' ? L.classIds.includes(e.id) : kind === 'teachers' ? L.teacherIds.includes(e.id) : L.roomId === e.id);
        const total = lessons.reduce((a, L) => a + (+L.hours || 0), 0);
        const title = kind === 'classes' ? `${e.name} Sınıfı Haftalık Ders Programı` : kind === 'teachers' ? `${e.name} – Haftalık Ders Programı` : `${e.name} – Kullanım Programı`;
        html += `<div class="ppage">${this.header(title)}${this.gridHTML(m)}<div class="pbottom"><table class="plist"><thead><tr><th>Ders</th><th>${kind === 'classes' ? 'Öğretmen' : 'Sınıf'}</th><th>Saat</th></tr></thead><tbody>`;
        for (const L of lessons) html += `<tr><td>${this.esc(Model.name('subjects', L.subjectId))}${L.group ? ' (' + this.esc(L.group) + ')' : ''}</td><td>${this.esc(kind === 'classes' ? L.teacherIds.map(id => Model.name('teachers', id)).join(', ') : L.classIds.map(id => Model.name('classes', id)).join(', '))}</td><td>${L.hours}</td></tr>`;
        html += `<tr class="tot"><td colspan="2">Toplam</td><td>${total}</td></tr></tbody></table>`;
        if (kind === 'teachers') {
          html += `<div class="sign"><p>Yukarıdaki haftalık ders programı ${this.esc(sc.year)} eğitim-öğretim yılında uygulanacaktır.</p><div class="sig2">
            <div>Tebliğ Eden<br><br><br>${this.esc(sc.principal || '................')}<br>Okul Müdürü</div>
            <div>Tebellüğ Eden<br><br><br>${this.esc(e.name)}<br>Tarih: ${today}</div></div></div>`;
        } else if (kind === 'classes') {
          html += `<div class="sign"><div class="sig2"><div>Sınıf Rehber Öğretmeni<br><br><br>${this.esc(e.advisor || '................')}</div>
            <div>Onaylayan<br><br><br>${this.esc(sc.principal || '................')}<br>Okul Müdürü</div></div></div>`;
        }
        html += '</div></div>';
      });
    }
    area.innerHTML = html;
    setTimeout(() => { window.print(); }, 50);
  },

  /* Excel 2003 XML (SpreadsheetML): bağımlılıksız, çok sayfalı */
  excel() {
    const st = Model.state, D = Model.D, P = Model.P, x = s => this.esc(s).replace(/\n/g, '&#10;');
    const used = new Set();
    const sheetName = n => { let b = String(n).replace(/[\[\]:*?/\\]/g, '-').slice(0, 28) || 'Sayfa', s = b, i = 2; while (used.has(s)) s = b + ' ' + i++; used.add(s); return s; };
    const cell = (v, style) => `<Cell${style ? ` ss:StyleID="${style}"` : ''}><Data ss:Type="${typeof v === 'number' ? 'Number' : 'String'}">${x(v)}</Data></Cell>`;
    const sheets = [];
    const sheetXML = (name, rows, widths) => `<Worksheet ss:Name="${x(sheetName(name))}"><Table>${(widths || []).map(w => `<Column ss:Width="${w}"/>`).join('')}${rows.map(r => `<Row>${r}</Row>`).join('')}</Table></Worksheet>`;
    const { X } = App.ensureCtx();
    for (const k of ['classes', 'teachers']) {
      const head = cell(k === 'classes' ? 'Sınıf' : 'Öğretmen', 'h') + Array.from({ length: D * P }, (_, s) => cell(DAY_NAMES[Math.floor(s / P)].slice(0, 3) + ' ' + (s % P + 1), 'h')).join('');
      const rows = [head];
      st[k].forEach((e, idx) => {
        const cells = new Array(D * P).fill('');
        for (const ci of App.entityCards(k, idx)) {
          const s = X.start[ci]; if (s < 0) continue;
          const inf = App.cardInfo(ci), txt = k === 'classes' ? (inf.sub ? inf.sub.short : '') + ' ' + inf.teachers.map(t => t.short).join(',') : inf.classes + ' ' + (inf.sub ? inf.sub.short : '');
          for (let j = 0; j < X.cards[ci].len; j++) cells[s + j] += (cells[s + j] ? ' / ' : '') + txt;
        }
        rows.push(cell(e.name, 'b') + cells.map(c => cell(c, 'w')).join(''));
      });
      sheets.push(sheetXML(k === 'classes' ? 'Çarşaf Sınıf' : 'Çarşaf Öğretmen', rows, [110].concat(new Array(D * P).fill(48))));
    }
    for (const k of ['classes', 'teachers']) st[k].forEach((e, idx) => {
      const m = this.matrix(k, idx);
      const rows = [cell(e.name, 'h'), cell('Gün', 'h') + Array.from({ length: P }, (_, p) => cell((p + 1) + '. ders ' + (st.school.times[p] || ''), 'h')).join('')];
      for (let d = 0; d < D; d++) rows.push(cell(DAY_NAMES[d], 'b') + Array.from({ length: P }, (_, p) => cell(m[d * P + p].map(([a, b]) => a + '\n' + b).join('\n'), 'w')).join(''));
      sheets.push(sheetXML(e.name, rows, [80].concat(new Array(P).fill(95))));
    });
    const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#DDE6F3" ss:Pattern="Solid"/><Alignment ss:WrapText="1" ss:Vertical="Center"/></Style>
<Style ss:ID="b"><Font ss:Bold="1"/></Style><Style ss:ID="w"><Alignment ss:WrapText="1" ss:Vertical="Top"/></Style></Styles>
${sheets.join('\n')}</Workbook>`;
    this.download(this.fileBase() + '_ders_programi.xls', xml, 'application/vnd.ms-excel');
  },
};
