/* DersPlan – dosyadan içe aktarma
 * Excel/ODS/CSV (SheetJS), PDF (pdf.js; taranmış sayfada OCR) ve resim (Tesseract, Türkçe) okunur.
 * Her sayfa önce düz bir tabloya (satır × sütun metin) çevrilir, sonra ders programı olarak yorumlanır:
 * sınıf / öğretmen programı (günler satırda veya sütunda), çarşaf liste, "Sınıf | Ders | Öğretmen | Saat" listesi.
 * Sonuç (sınıf, öğretmen, ders, atama, mevcut yerleşim) kullanıcıya gösterilir, onaylanınca modele eklenir.
 * ImportCore DOM'suz saf fonksiyonlardır (Node'da test edilir); Importer tarayıcıda dosya okur.
 */
'use strict';
const ImportCore = (() => {
  /* ---------- Metin yardımcıları ---------- */
  const TRMAP = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  const norm = s => String(s ?? '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .normalize('NFC').replace(/[çğıöşüâîû]/g, c => TRMAP[c] || c).replace(/[^a-z0-9]+/g, ' ').trim();
  const up = s => String(s ?? '').toLocaleUpperCase('tr');
  const clean = s => String(s ?? '').replace(/\r/g, '').replace(/[ \t ]+/g, ' ').split('\n').map(x => x.trim()).filter(Boolean).join('\n');
  const EMPTY = new Set(['', '-', '—', '–', '?', '.', '0', 'yok', 'bos']);
  const isEmpty = s => EMPTY.has(norm(s)) && !/\d/.test(String(s ?? '').replace(/^0$/, ''));
  const titleCase = s => String(s).split(/(\s+|-)/).map(w => w.length > 1 && w === up(w) && /[A-ZÇĞİÖŞÜ]/.test(w) ? w[0] + w.slice(1).toLocaleLowerCase('tr') : w).join('');
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 3) return 9;
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return d[b.length];
  }

  /* ---------- Gün, ders saati, sınıf adı tanıma ---------- */
  const DAYS = ['pazartesi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi', 'pazar'];
  const DAY_ABBR = { pzt: 0, pts: 0, pazt: 0, pzrt: 0, sal: 1, car: 2, crs: 2, cars: 2, per: 3, prs: 3, pers: 3, prsb: 3, cum: 4, cmt: 5, cts: 5, cumt: 5, paz: 6, pzr: 6 };
  function dayIndex(s, fuzzy) {
    const n = norm(s).replace(/ /g, '');
    if (!n || n.length > 12) return -1;
    const i = DAYS.indexOf(n); if (i >= 0) return i;
    if (n in DAY_ABBR) return DAY_ABBR[n];
    if (fuzzy && n.length >= 5) {
      let best = -1, bd = 9;
      DAYS.forEach((d, k) => { if (d.length < 5) return; const x = lev(n, d), lim = d.length >= 8 ? 2 : 1; if (x <= lim && x < bd) { bd = x; best = k; } });
      return best;
    }
    return -1;
  }
  function periodNum(s) {
    const t = String(s ?? '').trim();
    const m = t.match(/^(\d{1,2})\s*[.)]?\s*(?:\.?\s*(?:ders|saat|DERS|SAAT|Ders|Saat)\b\.?)?\s*(?:\(?\s*\d{1,2}[:.]\d{2}.*)?$/);
    return m && +m[1] >= 1 && +m[1] <= 16 ? +m[1] - 1 : -1;
  }
  const isTime = s => /^\(?\s*\d{1,2}[:.]\d{2}\s*(?:[-–—]\s*\d{1,2}[:.]\d{2})?\s*\)?$/.test(String(s ?? '').trim());
  const LET = 'A-ZÇĞİÖŞÜ';
  /* Metindeki sınıf/şube adları → anahtar ("9-A"). Konumları da döner (öğretmen hücresinden ayıklamak için). */
  function classTokens(text) {
    const U = up(text), out = [];
    const push = (key, i, len) => { if (!out.some(o => o.key === key)) out.push({ key, i, len }); else out.push({ key, i, len, dup: true }); };
    let m;
    const re1 = new RegExp(`(\\d{1,2})\\s*\\.?\\s*SINIF[Iİ]?\\s*[·\\-,/:]*\\s*([${LET}])\\s*ŞUBE(?:S[İI])?`, 'g');
    while ((m = re1.exec(U))) push(+m[1] + '-' + m[2], m.index, m[0].length);
    const re3 = new RegExp(`ANA\\s*SINIF[Iİ]?\\s*[-/ ]?\\s*([${LET}])(?![${LET}])`, 'g');
    while ((m = re3.exec(U))) push('Anasınıfı-' + m[1], m.index, m[0].length);
    if (!out.length) {
      const re2 = new RegExp(`(^|[^0-9${LET}])(\\d{1,2})\\s*[-/.]?\\s*([${LET}])(?![${LET}0-9])`, 'g');
      while ((m = re2.exec(U))) {
        const n = +m[2]; if (n < 1 || n > 12) continue;
        push(n + '-' + m[3], m.index + m[1].length, m[0].length - m[1].length);
        re2.lastIndex = m.index + m[0].length;
      }
    }
    return out.filter(o => !o.dup);
  }
  const classesIn = text => classTokens(text).map(o => o.key);
  /* Ad tümüyle bir sınıf adıysa anahtarı, değilse normalleştirilmiş adı döner (eşleştirme için). */
  function classKey(name) {
    const t = classTokens(name);
    if (t.length === 1 && norm(name).replace(/\b(sinifi|sinif|subesi|sube)\b/g, '').replace(/ /g, '').length <= 4) return t[0].key;
    return norm(name);
  }
  const STOP = new Set(['ogretmen', 'ogretmeni', 'ogretmenin', 'ogretmenler', 'haftalik', 'ders', 'dersi', 'dersleri', 'programi', 'program', 'sayin',
    'adi', 'soyadi', 'ad', 'soyad', 'egitim', 'ogretim', 'yili', 'yil', 'donem', 'donemi', 'brans', 'bransi', 'okulu', 'mudurlugu', 'lisesi', 'ortaokulu',
    'ilkokulu', 'ilkokul', 'ortaokul', 'lise', 'mudur', 'muduru', 'tarih', 'imza', 've', 'ile', 'kullanim', 'sinif', 'sinifi', 'sube', 'subesi', 'carsaf', 'liste', 'cizelgesi', 'tablo', 'tablosu', 'no', 'kodu']);
  function personFromText(text) {
    const words = String(text).replace(/[–—·:|,()]/g, ' ').split(/\s+/).filter(Boolean)
      .filter(w => !STOP.has(norm(w)) && !/\d/.test(w) && norm(w).length >= 2);
    if (words.length < 1 || words.length > 4) return '';
    const name = words.join(' ');
    return name === up(name) ? titleCase(name) : name;
  }

  /* ---------- Sayfa düzeni: konumlu sözcükler (PDF / OCR) → tablo(lar) ---------- */
  const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  function groupLines(words, h) {
    const ws = [...words].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2), lines = [];
    for (const w of ws) {
      const cy = (w.y0 + w.y1) / 2, L = lines[lines.length - 1];
      if (L && Math.abs(cy - L.cy) < 0.5 * h) { L.words.push(w); L.cy = (L.cy * (L.words.length - 1) + cy) / L.words.length; }
      else lines.push({ cy, words: [w] });
    }
    for (const L of lines) {
      L.words.sort((a, b) => a.x0 - b.x0);
      L.chunks = [];
      for (const w of L.words) {
        const c = L.chunks[L.chunks.length - 1];
        if (c && w.x0 - c.x1 < 1.1 * h) { c.t += ' ' + w.t; c.x1 = Math.max(c.x1, w.x1); c.y0 = Math.min(c.y0, w.y0); c.y1 = Math.max(c.y1, w.y1); }
        else L.chunks.push({ t: w.t, x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 });
      }
      L.y0 = Math.min(...L.words.map(w => w.y0)); L.y1 = Math.max(...L.words.map(w => w.y1));
    }
    return lines;
  }
  const cx = o => (o.x0 + o.x1) / 2, cy = o => (o.y0 + o.y1) / 2;
  function bounds(centers) {
    const b = [];
    for (let i = 0; i < centers.length; i++) {
      const lo = i ? (centers[i - 1] + centers[i]) / 2 : centers[0] - (centers.length > 1 ? (centers[1] - centers[0]) / 2 : 1e4);
      const hi = i < centers.length - 1 ? (centers[i] + centers[i + 1]) / 2 : centers[i] + (centers.length > 1 ? (centers[i] - centers[i - 1]) / 2 : 1e4);
      b.push([lo, hi]);
    }
    return b;
  }
  const findBin = (b, v) => b.findIndex(([lo, hi]) => v >= lo && v < hi);
  function cellText(ws, h) {
    const ls = groupLines(ws, h);
    return ls.map(L => L.words.map(w => w.t).join(' ')).join('\n');
  }
  /* Başlık satırı tablosuna dönüştürülmüş satırları x konumuna göre hizala (özet / liste tabloları için) */
  function alignLines(lines) {
    const rows = []; let anchors = null;
    for (const L of lines) {
      const ch = L.chunks;
      const headerLike = ch.length >= 2 && ch.some(c => /^(saat|ogretmen|ogretmeni|ders|sinif|sube|dagilim|derslik|grup)$/.test(norm(c.t)));
      if (headerLike) anchors = ch.map(cx);
      if (anchors && ch.length >= 1 && !headerLike) {
        const row = new Array(anchors.length).fill('');
        for (const c of ch) { let k = 0, bd = Infinity; anchors.forEach((a, i) => { const d = Math.abs(a - cx(c)); if (d < bd) { bd = d; k = i; } }); row[k] = row[k] ? row[k] + ' ' + c.t : c.t; }
        rows.push(row);
      } else rows.push(ch.map(c => c.t));
    }
    return rows;
  }
  /* Gri tonlu resimde tablo çizgileri: yatay {y,x0,x1} ve dikey {x,y0,y1} parçalar */
  function detectRules(gray, W, H) {
    const dark = 150, tol = 3;
    const hRaw = [], vRaw = [], minH = Math.max(40, W * 0.12), minV = Math.max(30, H * 0.04);
    for (let y = 0; y < H; y++) {
      let s = -1, gap = 0;
      for (let x = 0; x <= W; x++) {
        const d = x < W && gray[y * W + x] < dark;
        if (d) { if (s < 0) s = x; gap = 0; } else if (s >= 0 && ++gap > tol) { const e = x - gap; if (e - s >= minH) hRaw.push({ y, x0: s, x1: e }); s = -1; gap = 0; }
      }
    }
    for (let x = 0; x < W; x++) {
      let s = -1, gap = 0;
      for (let y = 0; y <= H; y++) {
        const d = y < H && gray[y * W + x] < dark;
        if (d) { if (s < 0) s = y; gap = 0; } else if (s >= 0 && ++gap > tol) { const e = y - gap; if (e - s >= minV) vRaw.push({ x, y0: s, y1: e }); s = -1; gap = 0; }
      }
    }
    const merge = (arr, pos, a, b) => {
      const out = [];
      for (const s of arr.sort((p, q) => p[pos] - q[pos])) {
        const o = out.find(o => s[pos] - o.last <= 3 && s[a] < o[b] && s[b] > o[a]);
        if (o) { o.sum += s[pos]; o.n++; o.last = s[pos]; o[a] = Math.min(o[a], s[a]); o[b] = Math.max(o[b], s[b]); }
        else out.push({ ...s, sum: s[pos], n: 1, last: s[pos] });
      }
      return out.map(o => ({ [pos]: o.sum / o.n, [a]: o[a], [b]: o[b] }));
    };
    return { h: merge(hRaw, 'y', 'x0', 'x1'), v: merge(vRaw, 'x', 'y0', 'y1') };
  }
  const dedupe = (xs, d) => xs.sort((a, b) => a - b).filter((x, i, a) => !i || x - a[i - 1] > d);
  function ruleGrid(rules, H, dcols, h, yMax) {
    const vs = dedupe(rules.v.filter(s => s.y0 <= H.cy && s.y1 >= H.cy + 3 * h).map(s => s.x), h * 0.5);
    const cb = dcols.map(c => [Math.max(...vs.filter(x => x < c.x)), Math.min(...vs.filter(x => x > c.x))]);
    if (cb.some(([lo, hi]) => !isFinite(lo) || !isFinite(hi) || hi - lo < h)) return null;
    if (cb.some((b, i) => i && b[0] < cb[i - 1][1] - 1)) return null;
    const hs = dedupe(rules.h.filter(s => s.x0 <= cb[0][0] + h && s.x1 >= cb[cb.length - 1][1] - h && s.y > H.cy && s.y < yMax).map(s => s.y), h * 0.6);
    const rows = [];
    for (let i = 1; i < hs.length; i++) if (hs[i] - hs[i - 1] > 0.8 * h) rows.push([hs[i - 1], hs[i]]);
    return rows.length >= 2 ? { cb, rows } : null;
  }
  function layoutToTables(words, opt) {
    opt = opt || {};
    words = words.filter(w => w.t && w.t.trim() && !/^[|_\-–—=.,:;'"`~]+$/.test(w.t.trim())).map(w => ({ ...w, t: w.t.trim() }));
    if (!words.length) return [];
    const h = median(words.map(w => w.y1 - w.y0)) || 10;
    const lines = groupLines(words, h);
    const fz = !!opt.fuzzy;
    // Gün başlığı satırları (yatay) – her satırda en az 3 farklı gün
    const dayLines = [];
    lines.forEach((L, li) => {
      const ds = L.words.map(w => ({ w, d: dayIndex(w.t, fz) })).filter(x => x.d >= 0);
      if (new Set(ds.map(x => x.d)).size >= 3) dayLines.push({ li, ds });
    });
    const tables = [];
    if (dayLines.length) {
      let prevEnd = -1;
      dayLines.forEach((DL, k) => {
        const H = lines[DL.li], nextLi = k + 1 < dayLines.length ? dayLines[k + 1].li : lines.length;
        // Çarşaf mı? (gün başlığının altında gün sayısının en az iki katı kadar saat numarası)
        const below = lines[DL.li + 1];
        const pnums = below ? below.words.filter(w => periodNum(w.t) >= 0) : [];
        const distinctDays = new Set(DL.ds.map(x => x.d)).size;
        let titleFrom = prevEnd + 1;
        // önceki tablonun altında kalan satırlar: büyük boşluğa kadar öncekine, sonrası başlığa
        if (k > 0 && tables.length) {
          const mid = lines.slice(prevEnd + 1, DL.li);
          let cut = 0, gap = 0;
          for (let i = 1; i < mid.length; i++) { const g = mid[i].y0 - mid[i - 1].y1; if (g > gap) { gap = g; cut = i; } }
          if (mid.length <= 3) cut = 0;
          tables[tables.length - 1].rows.push(...alignLines(mid.slice(0, cut)));
          titleFrom = prevEnd + 1 + cut;
        }
        const titleRows = lines.slice(titleFrom, DL.li).map(L => [L.chunks.map(c => c.t).join('  ')]);
        if (pnums.length >= distinctDays * 2) {
          // ---- Çarşaf: sütunlar = saat numaraları, satırlar = sınıf/öğretmen adları
          const ps = [...pnums].sort((a, b) => a.x0 - b.x0);
          const dayStart = Math.min(...DL.ds.map(x => x.d));
          let d = dayStart, prev = 99;
          const cols = ps.map(w => { const p = periodNum(w.t); if (p <= prev && prev !== 99) d++; prev = p; return { x: cx(w), d, p }; });
                    const cb = bounds(cols.map(c => c.x)), left = cb[0][0];
          const ents = [];
          for (let i = DL.li + 2; i < nextLi; i++) {
            const L = lines[i], nameCh = L.chunks.filter(c => c.x1 <= left + h * 0.5);
            if (nameCh.length) ents.push({ y: L.cy, name: nameCh.map(c => c.t).join(' '), li: i });
          }
          if (!ents.length) { prevEnd = nextLi - 1; return; }
          const rb = bounds(ents.map(e => e.y));
          const grid = ents.map(() => cols.map(() => []));
          const lastLi = ents[ents.length - 1].li;
          for (let i = DL.li + 2; i <= lastLi + 1 && i < nextLi; i++) for (const w of lines[i].words) {
            if (cx(w) < left) continue;
            const r = findBin(rb, cy(w)), c = findBin(cb, cx(w));
            if (r >= 0 && c >= 0) grid[r][c].push(w);
          }
          const lab = H.chunks.filter(c => c.x1 <= left).map(c => c.t).join(' ') || lines[DL.li + 1].chunks.filter(c => c.x1 <= left).map(c => c.t).join(' ');
          const rows = [...titleRows, [lab, ...cols.map(c => DAY_NAMES_TR[c.d] || '')], ['', ...cols.map(c => String(c.p + 1))]];
          ents.forEach((e, r) => rows.push([e.name, ...grid[r].map(ws => cellText(ws, h))]));
          tables.push({ rows });
          prevEnd = Math.min(nextLi - 1, lastLi + 1);
          return;
        }
        // ---- Sınıf/öğretmen programı: günler sütunda
        const seen = new Set(), dcols = [];
        for (const x of [...DL.ds].sort((a, b) => a.w.x0 - b.w.x0)) if (!seen.has(x.d)) { seen.add(x.d); dcols.push({ d: x.d, x: cx(x.w) }); }
        let cb = bounds(dcols.map(c => c.x)), left = cb[0][0];
        const yMax = nextLi < lines.length ? lines[nextLi].y0 : Infinity;
        const ruled = opt.rules && ruleGrid(opt.rules, H, dcols, h, yMax);
        let anchors = [];
        if (ruled) {
          // Resimdeki tablo çizgileri: hücre sınırları doğrudan çizgilerden
          cb = ruled.cb; left = cb[0][0];
          let last = -1;
          anchors = ruled.rows.map(([lo, hi], i) => {
            const lab = words.filter(w => cx(w) < left && cy(w) >= lo && cy(w) < hi).map(w => w.t).join(' ');
            let p = periodNum(lab); if (p < 0 || p <= last) p = last + 1; last = p;
            return { y: (lo + hi) / 2, p, lo, hi };
          });
        }
        // satır çapaları: soldaki saat numaraları (yoksa saat aralıkları)
        if (!ruled) for (let i = DL.li + 1; i < nextLi; i++) for (const c of lines[i].chunks) {
          if (cx(c) >= left) continue;
          const first = c.t.split(' ')[0];
          const p = periodNum(c.t) >= 0 ? periodNum(c.t) : periodNum(first);
          if (p >= 0) anchors.push({ y: cy(c), p, li: i, t: c.t });
        }
        // saat numaraları sırayla artmalı; artmayan ilk çapada tablo biter
        const clean_ = []; for (const a of anchors) { if (clean_.length && a.p <= clean_[clean_.length - 1].p) break; clean_.push(a); }
        anchors = clean_;
        if (anchors.length < 2) {
          anchors = [];
          for (let i = DL.li + 1; i < nextLi; i++) for (const c of lines[i].chunks) if (cx(c) < left && isTime(c.t)) anchors.push({ y: cy(c), p: anchors.length, li: i, t: c.t });
        }
        let rb, lastLi;
        if (ruled) {
          rb = anchors.map(a => [a.lo, a.hi]); lastLi = DL.li;
          for (let i = DL.li + 1; i < nextLi; i++) if (lines[i].cy < rb[rb.length - 1][1]) lastLi = i;
        } else if (anchors.length >= 1) {
          rb = bounds(anchors.map(a => a.y));
          rb[0][0] = Math.max(rb[0][0], H.y1);
          lastLi = DL.li;
          for (let i = DL.li + 1; i < nextLi; i++) if (lines[i].cy < rb[rb.length - 1][1]) lastLi = i;
        } else {
          // Saat etiketi yok: her metin satırı bir ders saati sayılır (uyarı ile)
          anchors = []; lastLi = DL.li;
          for (let i = DL.li + 1; i < nextLi; i++) {
            if (!lines[i].words.some(w => cx(w) >= left)) break;
            anchors.push({ y: lines[i].cy, p: anchors.length, li: i, t: String(anchors.length + 1) }); lastLi = i;
          }
          rb = bounds(anchors.map(a => a.y));
        }
        const grid = anchors.map(() => dcols.map(() => []));
        for (let i = DL.li + 1; i <= lastLi; i++) for (const w of lines[i].words) {
          if (cx(w) < left) continue;
          const r = findBin(rb, cy(w)), c = findBin(cb, cx(w));
          if (r >= 0 && c >= 0) grid[r][c].push(w);
        }
        const rows = [...titleRows, ['', ...dcols.map(c => DAY_NAMES_TR[c.d])]];
        anchors.forEach((a, r) => rows.push([String(a.p + 1), ...grid[r].map(ws => cellText(ws, h))]));
        rows.push([]);
        const tail = lines.slice(lastLi + 1, nextLi);
        if (k === dayLines.length - 1) rows.push(...alignLines(tail));
        tables.push({ rows });
        prevEnd = lastLi;
      });
      return tables;
    }
    // Günler satır başlarında (dikey)
    const dws = words.map(w => ({ w, d: dayIndex(w.t, fz) })).filter(x => x.d >= 0);
    if (new Set(dws.map(x => x.d)).size >= 3) {
      const xs = median(dws.map(x => cx(x.w)));
      const col = dws.filter(x => Math.abs(cx(x.w) - xs) < 4 * h).sort((a, b) => cy(a.w) - cy(b.w));
      const seen = new Set(), drows = [];
      for (const x of col) if (!seen.has(x.d)) { seen.add(x.d); drows.push({ d: x.d, y: cy(x.w), x1: x.w.x1 }); }
      const right = Math.max(...drows.map(r => r.x1)) + h * 0.3;
      const top = drows[0].y - h;
      const pa = words.filter(w => cy(w) < top && cx(w) > right && periodNum(w.t) >= 0);
      // en çok numara içeren satırı seç
      const pl = groupLines(pa, h).sort((a, b) => b.words.length - a.words.length)[0];
      if (pl && pl.words.length >= 2) {
        const pcols = pl.words.map(w => ({ x: cx(w), p: periodNum(w.t) }));
        const cb = bounds(pcols.map(c => c.x)), rb = bounds(drows.map(r => r.y));
        rb[0][0] = Math.max(rb[0][0], pl.y1);
        const grid = drows.map(() => pcols.map(() => []));
        for (const w of words) {
          if (cx(w) <= right || cy(w) <= pl.y1) continue;
          const r = findBin(rb, cy(w)), c = findBin(cb, cx(w));
          if (r >= 0 && c >= 0) grid[r][c].push(w);
        }
        const titleRows = lines.filter(L => L.y1 < pl.y0).map(L => [L.chunks.map(c => c.t).join('  ')]);
        const rows = [...titleRows, ['', ...pcols.map(c => String(c.p + 1))]];
        drows.forEach((r, i) => rows.push([DAY_NAMES_TR[r.d], ...grid[i].map(ws => cellText(ws, h))]));
        rows.push([]);
        const bottom = rb[rb.length - 1][1];
        rows.push(...alignLines(lines.filter(L => L.y0 > bottom)));
        return [{ rows }];
      }
    }
    return [{ rows: alignLines(lines) }];
  }
  const DAY_NAMES_TR = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];

  /* ---------- Tablo yorumlama ---------- */
  const HDR = {
    cls: /^(sinif|siniflar|sube|subeler|sinif sube|sinif adi)$/, sub: /^(ders|dersler|ders adi|dersin adi)$/,
    tch: /^(ogretmen|ogretmeni|ogretmenler|ogretmen adi|ogretmen adi soyadi|ad soyad|adi soyadi)$/,
    hrs: /^(saat|saati|haftalik saat|ders saati|haftalik ders saati|hds|s)$/, split: /^(dagilim|blok|bloklar)$/,
    group: /^(grup|grubu)$/, room: /^(derslik|mekan|salon)$/,
  };
  function headerMap(row) {
    const m = {};
    row.forEach((c, i) => { const n = norm(c); for (const k in HDR) if (m[k] == null && HDR[k].test(n)) m[k] = i; });
    return m;
  }
  function interpretTable(rows0, meta) {
    meta = meta || {};
    const rows = rows0.map(r => (r || []).map(c => clean(c)));
    const R = rows.length, C = Math.max(0, ...rows.map(r => r.length));
    const at = (r, c) => (rows[r] && rows[r][c]) || '';
    const fz = !!meta.ocr;
    const out = { grids: [], list: [], summary: [], notes: [] };
    // 1) Liste biçimi (Sınıf | Ders | Öğretmen | Saat)
    for (let r = 0; r < Math.min(R, 15); r++) {
      const m = headerMap(rows[r]);
      if (m.cls != null && m.sub != null && (m.tch != null || m.hrs != null)) {
        for (let i = r + 1; i < R; i++) {
          const cls = at(i, m.cls), sub = at(i, m.sub);
          if (!cls && !sub) continue;
          const hrs = m.hrs != null ? parseInt(at(i, m.hrs), 10) : NaN;
          out.list.push({ cls: cls.split(/\s*[,;\n]\s*/).filter(Boolean), sub, tch: m.tch != null ? splitPeople(at(i, m.tch)) : [],
            hours: hrs > 0 ? hrs : 0, split: m.split != null ? at(i, m.split) : '', group: m.group != null ? at(i, m.group) : '', room: m.room != null ? at(i, m.room) : '' });
        }
        out.notes.push(`liste biçimi: ${out.list.length} satır`);
        return out;
      }
    }
    // 2) Gün ekseni
    let bestRow = null, bestCol = null;
    for (let r = 0; r < R; r++) {
      const ds = []; for (let c = 0; c < C; c++) { const d = dayIndex(at(r, c), fz); if (d >= 0) ds.push([c, d]); }
      const n = new Set(ds.map(x => x[1])).size;
      if (n >= 2 && (!bestRow || n > bestRow.n)) bestRow = { r, ds, n };
    }
    for (let c = 0; c < C; c++) {
      const ds = []; for (let r = 0; r < R; r++) { const d = dayIndex(at(r, c), fz); if (d >= 0) ds.push([r, d]); }
      const n = new Set(ds.map(x => x[1])).size;
      if (n >= 2 && (!bestCol || n > bestCol.n)) bestCol = { c, ds, n };
    }
    let gridEnd = 0;
    const titleOf = upto => rows.slice(0, upto).map(r => r.filter(Boolean).join('  ')).filter(Boolean);
    if (bestRow && (!bestCol || bestRow.n >= bestCol.n)) {
      const hr = bestRow.r;
      const nextHasPeriods = rows[hr + 1] && rows[hr + 1].filter(c => periodNum(c) >= 0).length >= bestRow.n * 2;
      if (bestRow.ds.length >= bestRow.n * 2 || nextHasPeriods) {
        // ---- Çarşaf
        const firstC = Math.min(...bestRow.ds.map(x => x[0]));
        const colMap = new Map(); let curD = -1, cnt = 0;
        for (let c = firstC; c < C; c++) {
          const d = dayIndex(at(hr, c), fz);
          if (d >= 0 && d !== curD) { curD = d; cnt = 0; }
          if (curD < 0) continue;
          let p = nextHasPeriods ? periodNum(at(hr + 1, c)) : cnt;
          if (nextHasPeriods && p < 0) continue;
          colMap.set(c, { d: curD, p }); cnt++;
        }
        const lab = norm([at(hr, 0), at(hr + 1, 0), ...(firstC > 1 ? [at(hr, 1)] : [])].join(' '));
        const etype = /ogretmen/.test(lab) ? 'teacher' : /sinif|sube/.test(lab) ? 'class' : '';
        for (let r = hr + (nextHasPeriods ? 2 : 1); r < R; r++) {
          let name = ''; for (let c = 0; c < firstC; c++) if (at(r, c)) { name = at(r, c).replace(/\n/g, ' '); break; }
          if (!name) continue;
          const cells = [];
          for (const [c, dp] of colMap) if (at(r, c) && !isEmpty(at(r, c))) cells.push({ ...dp, text: at(r, c) });
          out.grids.push({ etype, ename: name, cells, sheet: true });
          gridEnd = r;
        }
        out.notes.push(`çarşaf liste: ${out.grids.length} satır`);
        out.summary = parseSummary(rows, gridEnd + 1);
        return out;
      }
      // ---- Günler sütunda
      const dcols = []; const seen = new Set();
      for (const [c, d] of bestRow.ds) if (!seen.has(d)) { seen.add(d); dcols.push([c, d]); }
      const firstC = Math.min(...dcols.map(x => x[0]));
      const cells = new Map(); let lastP = -1, blank = 0, prevWasPeriod = false;
      for (let r = hr + 1; r < R; r++) {
        const labs = []; for (let c = 0; c < firstC; c++) if (at(r, c)) labs.push(at(r, c));
        const content = dcols.some(([c]) => at(r, c) && !isEmpty(at(r, c)));
        let p = -1;
        for (const l of labs) { const x = periodNum(l); if (x >= 0) { p = x; break; } }
        if (p < 0 && labs.some(isTime)) p = lastP + 1;
        if (p < 0) {
          if (firstC === 0 && content) p = lastP + 1;
          else if (!labs.length) {
            if (content && prevWasPeriod) p = lastP;
            else if (!content) { if (++blank >= 2 && lastP >= 0) break; prevWasPeriod = false; continue; }
            else { prevWasPeriod = false; continue; }
          } else if (/ogle|teneffus|ara|beslenme/.test(norm(labs.join(' ')))) { prevWasPeriod = false; continue; }
          else if (lastP >= 0) break; else continue;
        }
        blank = 0; prevWasPeriod = true; lastP = p; gridEnd = r;
        for (const [c, d] of dcols) {
          const t = at(r, c); if (!t || isEmpty(t)) continue;
          const k = d + '-' + p, o = cells.get(k);
          if (o) { if (!o.text.split('\n').includes(t)) o.text += '\n' + t; } else cells.set(k, { d, p, text: t });
        }
      }
      out.grids.push({ cells: [...cells.values()], title: titleOf(hr) });
    } else if (bestCol) {
      // ---- Günler satırda
      const hc = bestCol.c, firstR = Math.min(...bestCol.ds.map(x => x[0]));
      let pr = -1, colMap = new Map();
      for (let r = firstR - 1; r >= Math.max(0, firstR - 6) && pr < 0; r--) {
        const m = new Map(); for (let c = hc + 1; c < C; c++) { const p = periodNum(at(r, c)); if (p >= 0) m.set(c, p); }
        if (m.size >= 2) { pr = r; colMap = m; }
      }
      if (pr < 0) {
        for (let r = firstR - 1; r >= Math.max(0, firstR - 6) && pr < 0; r--) {
          let k = 0; const m = new Map(); for (let c = hc + 1; c < C; c++) if (isTime(at(r, c))) m.set(c, k++);
          if (m.size >= 2) { pr = r; colMap = m; }
        }
      }
      if (pr < 0) { pr = firstR - 1; for (let c = hc + 1; c < C; c++) colMap.set(c, c - hc - 1); }
      const cells = new Map(); let curD = -1, lastDayR = -1;
      for (let r = firstR; r < R; r++) {
        const lab = at(r, hc), d = dayIndex(lab, fz);
        if (d >= 0) { curD = d; lastDayR = r; }
        else if (!lab && curD >= 0 && r - lastDayR <= 3) { /* aynı günün devam satırı */ }
        else if (lab || r - lastDayR > 3) break;
        gridEnd = r;
        for (const [c, p] of colMap) {
          const t = at(r, c); if (!t || isEmpty(t)) continue;
          const k = curD + '-' + p, o = cells.get(k);
          if (o) { if (!o.text.split('\n').includes(t)) o.text += '\n' + t; } else cells.set(k, { d: curD, p, text: t });
        }
      }
      out.grids.push({ cells: [...cells.values()], title: titleOf(Math.max(0, pr)) });
    }
    out.summary = parseSummary(rows, gridEnd + 1);
    return out;
  }
  function splitPeople(s) {
    return String(s ?? '').split(/\s*[,;\n/]\s*|\s+ve\s+/).map(x => x.trim()).filter(x => x && !isEmpty(x));
  }
  /* Programın altındaki "Ders | Saat | Öğretmen" (veya "Ders | Sınıf | Saat") dağılım tablosu */
  function parseSummary(rows, from) {
    const out = [], R = rows.length;
    for (let r = Math.max(0, from); r < R; r++) {
      const row = rows[r] || [], ns = row.map(norm);
      const hc = ns.findIndex(n => /^(saat|saati|haftalik saat|ders saati|toplam saat)$/.test(n));
      const tc = ns.findIndex(n => /^(ogretmen|ogretmeni|ogretmenler|ogretmen adi soyadi|adi soyadi)$/.test(n));
      const cc = ns.findIndex(n => /^(sinif|sube|siniflar|sinif sube)$/.test(n));
      if (hc < 0 || (tc < 0 && cc < 0)) continue;
      let sc = ns.findIndex(n => /^(ders|dersler|dersin adi|ders adi)$/.test(n)); if (sc < 0) sc = 0;
      for (let i = r + 1; i < R; i++) {
        const rw = rows[i] || [], sub = (rw[sc] || '').replace(/\n/g, ' ').trim();
        if (!sub) { if (!(rw.some(Boolean))) break; continue; }
        if (/^(toplam|genel toplam|toplam saat)$/.test(norm(sub))) break;
        const hrs = parseInt(rw[hc], 10);
        out.push({ sub, hours: hrs > 0 ? hrs : 0, tch: tc >= 0 ? splitPeople(rw[tc]) : [], cls: cc >= 0 ? classesIn(rw[cc] || '') : [] });
      }
      break;
    }
    return out;
  }

  /* ---------- Hücre çözümleme ---------- */
  const ROOM_RE = /\b(lab|laboratuvar|salon|salonu|derslik|atolye|atölye|kutuphane|oda|bahce|spor salonu|konferans)\b/;
  function makeDict() {
    const map = new Map();
    return {
      add(name, canon) { const n = norm(name); if (n && !map.has(n)) map.set(n, canon || name); },
      has(name) { return map.has(norm(name)); },
      get(name) { return map.get(norm(name)); },
      // metnin başındaki en uzun bilinen ad
      prefix(text) {
        const n = norm(text); let best = null;
        for (const k of map.keys()) if ((n === k || n.startsWith(k + ' ')) && (!best || k.length > best.length)) best = k;
        return best;
      },
      keys: () => map.keys(),
    };
  }
  /* MEB öğretim programlarındaki yaygın ders adları: dar hücrede alt satıra kayan adları birleştirmek
     ve "Matematik Ali Yıldız" gibi tek satırı ders + öğretmen diye ayırmak için kullanılır. */
  const STD_SUBJECTS = ['Türkçe', 'Türk Dili ve Edebiyatı', 'Dil ve Anlatım', 'Matematik', 'Fen Bilimleri', 'Sosyal Bilgiler', 'Hayat Bilgisi',
    'T.C. İnkılap Tarihi ve Atatürkçülük', 'İngilizce', 'Almanca', 'Fransızca', 'Arapça', 'İspanyolca', 'Rusça', 'Din Kültürü ve Ahlak Bilgisi',
    "Kur'an-ı Kerim", 'Peygamberimizin Hayatı', 'Temel Dini Bilgiler', 'Beden Eğitimi ve Spor', 'Beden Eğitimi ve Oyun', 'Oyun ve Fiziki Etkinlikler',
    'Görsel Sanatlar', 'Müzik', 'Teknoloji ve Tasarım', 'Bilişim Teknolojileri ve Yazılım', 'Rehberlik', 'Rehberlik ve Yönlendirme', 'Okuma Becerileri',
    'Yazarlık ve Yazma Becerileri', 'Matematik ve Bilim Uygulamaları', 'Masal ve Destanlarımız', 'Trafik Güvenliği', 'İnsan Hakları Yurttaşlık ve Demokrasi',
    'Serbest Etkinlikler', 'Fizik', 'Kimya', 'Biyoloji', 'Tarih', 'Coğrafya', 'Felsefe', 'Psikoloji', 'Sosyoloji', 'Mantık', 'Sağlık Bilgisi ve Trafik Kültürü',
    'Çağdaş Türk ve Dünya Tarihi', 'Türk Kültür ve Medeniyet Tarihi', 'Proje Hazırlama', 'Zeka Oyunları', 'Akıl ve Zeka Oyunları', 'Medya Okuryazarlığı',
    'Çevre Eğitimi ve İklim Değişikliği', 'Hukuk ve Adalet', 'Halk Kültürü', 'Drama', 'Spor ve Fiziki Etkinlikler', 'Astronomi ve Uzay Bilimleri',
    'Bilim Uygulamaları', 'Matematik Uygulamaları', 'Yaşayan Diller ve Lehçeler', 'Osmanlı Türkçesi', 'Kültür ve Medeniyetimize Yön Verenler',
    'Seçmeli Spor Eğitimi', 'İletişim ve Sunum Becerileri', 'Girişimcilik', 'Ekonomi', 'Bilgi Kuramı', 'Matematik Tarihi ve Uygulamaları',
    'Seçmeli Matematik', 'Seçmeli Fizik', 'Seçmeli Kimya', 'Seçmeli Biyoloji', 'Seçmeli Tarih', 'Seçmeli Coğrafya', 'Seçmeli İngilizce',
    'Seçmeli Türk Dili ve Edebiyatı', 'Sosyal Etkinlik', 'Mesleki Gelişim', 'Sınıf Rehberlik', 'Kodlama', 'Robotik Kodlama'];
  const STD_KEYS = STD_SUBJECTS.map(norm);
  /* Alt satıra kaymış ders adını birleştir: ["Din Kültürü ve", "Ahlak Bilgisi", "Derya"] → ["Din Kültürü ve Ahlak Bilgisi", "Derya"] */
  function mergeWrapped(lines, subj) {
    const known = s => subj.has(s) || STD_KEYS.includes(norm(s));
    const startsKnown = s => { const n = norm(s); return STD_KEYS.some(k => k.startsWith(n + ' ')) || [...subj.keys()].some(k => k.startsWith(n + ' ')); };
    const join = (a, b) => /-$/.test(a) ? a + b : a + ' ' + b;
    for (let k = lines.length; k >= 2; k--) {
      const j = lines.slice(0, k).reduce(join);
      if (known(j)) return [j, ...lines.slice(k)];
    }
    const out = [lines[0]];
    for (let i = 1; i < lines.length; i++) {
      const prev = out[out.length - 1], cur = lines[i];
      const j = join(prev, cur);
      const cont = out.length === 1 && (/(^|\s)(ve|ile)$/i.test(prev) || /-$/.test(prev) || /^(ve|ile)\s/i.test(cur) ||
        /^[a-zçğıöşü]/.test(cur) || (!known(prev) && startsKnown(j)));
      if (cont) out[out.length - 1] = join(prev, cur); else out.push(cur);
    }
    return out;
  }
  function parseClassCell(text, subj, tchs) {
    let lines = text.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length) return [];
    if (lines.length > 1) lines = mergeWrapped(lines, subj);
    // öğretmen adı iki satıra bölünmüşse (ör. "Ayşe Nur" / "Kaya") birleştir
    if (lines.length === 3 && !tchs.has(lines[1]) && !tchs.has(lines[2]) && lines[1].split(' ').length + lines[2].split(' ').length <= 3 &&
      !ROOM_RE.test(norm(lines[2])) && !/\d/.test(lines[2]) && tchs.has(lines[1] + ' ' + lines[2])) lines = [lines[0], lines[1] + ' ' + lines[2]];
    // Aynı hücrede alt alta birden çok ders (grup dersleri: "Almanca↵A. Öğretmen↵Fransızca↵B. Öğretmen")
    if (lines.length >= 3) {
      const isSub = s => subj.has(s) || STD_KEYS.includes(norm(s));
      const starts = lines.map((l, i) => i === 0 || (isSub(l) && !tchs.has(l)) ? i : -1).filter(i => i >= 0);
      if (starts.length >= 2) return starts.map((s, k) => {
        const seg = lines.slice(s, starts[k + 1] ?? lines.length);
        return { ...parseClassCell(seg.join('\n'), subj, tchs)[0], group: '*' };
      }).filter(o => o.sub);
    }
    let sub = lines[0], tch = [], room = '';
    if (lines.length === 1) {
      const parts = lines[0].split(/\s*\/\s*/);
      if (parts.length > 1 && parts.every(p => norm(p).length >= 3 && !classesIn(p).length)) {
        return parts.map(p => ({ ...parseClassCell(p, subj, tchs)[0], group: '*' }));
      }
      const pk = subj.prefix(lines[0]);
      if (pk && norm(lines[0]) !== pk) {
        const nw = pk.split(' ').length, ws = lines[0].split(/\s+/);
        sub = ws.slice(0, nw).join(' '); tch = splitPeople(ws.slice(nw).join(' '));
      } else {
        // bilinen öğretmen adıyla bitiyorsa ayır
        for (const k of tchs.keys()) {
          const n = norm(lines[0]);
          if (n.endsWith(' ' + k)) { const nw = k.split(' ').length, ws = lines[0].split(/\s+/); sub = ws.slice(0, ws.length - nw).join(' '); tch = [ws.slice(ws.length - nw).join(' ')]; break; }
        }
      }
    } else {
      let a = lines[0], b = lines[1];
      if (tchs.has(a) && !tchs.has(b) && (subj.has(b) || !subj.has(a))) [a, b] = [b, a];
      sub = a;
      const sp = a.split(/\s*\/\s*/), tp = splitPeople(b);
      if (sp.length > 1 && sp.length === b.split(/\s*\/\s*/).length && sp.every(p => norm(p).length >= 3)) {
        const tps = b.split(/\s*\/\s*/);
        return sp.map((s, i) => ({ sub: s, tch: splitPeople(tps[i]), group: '*', room: '' }));
      }
      tch = tp;
      for (const extra of lines.slice(2)) {
        if (ROOM_RE.test(norm(extra)) || /^\d+$/.test(extra) || /^[A-Z]-?\d+$/.test(extra)) room = extra;
        else tch.push(...splitPeople(extra));
      }
    }
    if (isEmpty(sub)) return [];
    return [{ sub: sub.trim(), tch: tch.filter(t => !isEmpty(t)), group: '', room }];
  }
  function parseTeacherCell(text) {
    const toks = classTokens(text);
    if (!toks.length) return { cls: [], sub: text.replace(/\n/g, ' ').trim() };
    let rest = text;
    if (up(text).length === text.length) {
      const chars = [...text]; const U = text;
      const cut = new Array(U.length).fill(false);
      for (const t of toks) for (let i = t.i; i < t.i + t.len; i++) cut[i] = true;
      rest = chars.map((ch, i) => (cut[i] ? ' ' : ch)).join('');
    }
    const sub = rest.replace(/[,;/+&|()]+/g, ' ').replace(/(^|\s)[-–—]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    return { cls: toks.map(t => t.key), sub: norm(sub).length >= 2 ? sub : '' };
  }

  /* ---------- Tüm sayfaları birleştir → içe aktarma önerisi ---------- */
  function build(pages, existing) {
    existing = existing || { subjects: [], teachers: [], classes: [] };
    const log = [], warnings = [];
    const subj = makeDict(), tchs = makeDict();
    for (const s of existing.subjects) { subj.add(s.name); if (s.short) subj.add(s.short, s.name); }
    for (const s of STD_SUBJECTS) subj.add(s);
    for (const t of existing.teachers) { tchs.add(t.name); if (t.short) tchs.add(t.short, t.name); }

    // 1. geçiş: sayfa türü ve sözlükler
    const P = [];
    for (const pg of pages) {
      const res = interpretTable(pg.rows, pg.meta);
      const label = pg.meta && pg.meta.label || 'sayfa';
      if (res.list.length) { P.push({ kind: 'list', res, label }); log.push(`${label}: ders listesi (${res.list.length} satır)`); res.list.forEach(x => { subj.add(x.sub); x.tch.forEach(t => tchs.add(t)); }); continue; }
      for (const s of res.summary) { subj.add(s.sub); s.tch.forEach(t => tchs.add(t)); }
      if (!res.grids.length) {
        if (res.summary.length) P.push({ kind: 'summaryOnly', res, label, meta: pg.meta });
        else log.push(`${label}: gün/saat başlıklı ders programı tablosu yok (atlandı)`);
        continue;
      }
      for (const g of res.grids) {
        let etype = g.etype, ename = g.ename || '';
        const ne = g.cells.filter(c => c.text);
        if (!etype) {
          const withCls = ne.filter(c => classesIn(c.text).length).length;
          etype = ne.length && withCls >= ne.length * 0.6 ? 'teacher' : 'class';
          if (g.sheet && ename) etype = classesIn(ename).length && classKey(ename) !== norm(ename) ? 'class' : etype;
        }
        if (!ename) {
          const titles = [...(g.title || []), pg.meta && pg.meta.sheet || '', pg.meta && pg.meta.file || ''];
          if (etype === 'class') {
            // OCR'da rakam/harf karışması: "SA SINIFI" → "5A SINIFI"
            const ocrFix = t => t.replace(new RegExp(`(^|\\s)([SOIl|BZ]{1,2})(\\s*[-/.]?\\s*[${LET}])(?=\\s+(SINIF|ŞUBE|Sınıf|Şube))`, 'g'),
              (m, a, d, b) => a + d.replace(/S/g, '5').replace(/[Il|]/g, '1').replace(/O/g, '0').replace(/B/g, '8').replace(/Z/g, '2') + b);
            for (const t of [...titles, ...(pg.meta && pg.meta.ocr ? titles.map(ocrFix) : [])]) { const c = classesIn(t); if (c.length) { ename = c[0]; break; } }
          } else {
            const pref = titles.filter(t => /ogretmen|program/.test(norm(t)));
            for (const t of [...pref, ...titles]) { const n = personFromText(t); if (n) { ename = n; break; } }
          }
        }
        if (etype === 'class' && ename && classKey(ename) !== norm(ename)) ename = classKey(ename);
        if (etype === 'teacher' && ename) tchs.add(ename);
        if (etype === 'class') for (const c of ne) { const l = mergeWrapped(c.text.split('\n'), subj); if (l.length >= 2) subj.add(l[0]); }
        P.push({ kind: 'grid', etype, ename, g, res, label });
      }
    }

    // 2. geçiş: hücreleri ders oluşumlarına çevir
    const classOcc = [], tchOcc = [], listRows = [];
    let unnamed = 0;
    for (const x of P) {
      if (x.kind === 'list') { listRows.push(...x.res.list); continue; }
      if (x.kind === 'summaryOnly') {
        const t = [...(x.res.grids[0] && x.res.grids[0].title || []), x.meta && x.meta.sheet || '', x.meta && x.meta.file || ''];
        let cls = ''; for (const s of t) { const c = classesIn(s); if (c.length) { cls = c[0]; break; } }
        if (cls) { for (const s of x.res.summary) if (s.hours) listRows.push({ cls: [cls], sub: s.sub, tch: s.tch, hours: s.hours, split: '', group: '', room: '' }); log.push(`${x.label}: ${cls} ders dağılımı (yerleşimsiz)`); }
        continue;
      }
      let name = x.ename;
      if (!name) { name = (x.etype === 'class' ? 'Sınıf ' : 'Öğretmen ') + (++unnamed); warnings.push(`${x.label}: ${x.etype === 'class' ? 'sınıf' : 'öğretmen'} adı bulunamadı, "${name}" dendi – listeden düzeltin.`); }
      const sumMap = new Map();
      for (const s of x.res.summary) if (s.tch.length) sumMap.set(norm(s.sub), s.tch);
      let hours = 0;
      if (x.etype === 'class') {
        for (const c of x.g.cells) for (const o of parseClassCell(c.text, subj, tchs)) {
          const tch = o.tch.length ? o.tch : (sumMap.get(norm(o.sub)) || []);
          classOcc.push({ cls: [name], sub: o.sub, tch, group: o.group, room: o.room, d: c.d, p: c.p, src: 'c' }); hours++;
        }
      } else {
        for (const c of x.g.cells) {
          const o = parseTeacherCell(c.text);
          if (!o.cls.length) { if (o.sub) warnings.push(`${name}: ${DAY_NAMES_TR[c.d]} ${c.p + 1}. saat "${o.sub}" – sınıf okunamadı, atlandı.`); continue; }
          tchOcc.push({ tch: name, cls: o.cls, sub: o.sub, d: c.d, p: c.p }); hours++;
        }
      }
      log.push(`${x.label}: ${name} ${x.etype === 'class' ? 'sınıf' : 'öğretmen'} programı – ${hours} ders saati`);
    }

    // 2b. OCR yazım hataları: bir kez geçen ve bilinen/sık geçen bir ada çok benzeyen adları düzelt ("jmer" → "Ömer")
    if (pages.some(p => p.meta && p.meta.ocr)) {
      const fix = (get, set, list, dict, extra) => {
        const cnt = new Map();
        for (const o of list) for (const n of get(o)) cnt.set(norm(n), (cnt.get(norm(n)) || 0) + 1);
        // önce sözlükteki (özet tablo, mevcut kayıtlar, MEB ders adları) adlara; bulunamazsa tek geçenleri sık geçenlere
        const known = new Map(), freq = new Map();
        for (const o of list) for (const n of get(o)) { if (dict.has(n)) known.set(norm(n), dict.get(n)); else if (cnt.get(norm(n)) >= 2) freq.set(norm(n), n); }
        for (const n of extra) known.set(norm(n), n);
        const closest = (k, pool, lim) => { let best = null, bd = lim + 1, tie = false; for (const [ck, cn] of pool) { const d = lev(k, ck); if (d < bd) { bd = d; best = cn; tie = false; } else if (d === bd) tie = true; } return tie ? null : best; };
        const map = new Map();
        for (const [k, c] of cnt) {
          if (known.has(k) || k.length < 3) continue;
          const best = closest(k, known, k.length >= 7 ? 2 : 1) || (c === 1 && k.length >= 5 ? closest(k, freq, 1) : null);
          if (best && norm(best) !== k) map.set(k, best);
        }
        for (const o of list) set(o, get(o).map(n => map.get(norm(n)) || n));
        return map.size;
      };
      let n = fix(o => o.tch, (o, v) => { o.tch = v; }, classOcc, tchs, []);
      n += fix(o => [o.sub], (o, v) => { o.sub = v[0]; }, classOcc, subj, STD_SUBJECTS);
      if (n) log.push(`Metin tanımada ${n} yazım hatası benzer adlarla düzeltildi (kontrol edin)`);
    }

    // 3. sınıf ve öğretmen programlarını eşleştir (öğretmen adı / ders adı tamamlama)
    const tIdx = new Map();
    tchOcc.forEach((o, i) => { for (const c of o.cls) { const k = `${o.d}-${o.p}-${classKey(c)}`; (tIdx.get(k) || tIdx.set(k, []).get(k)).push(i); } });
    const used = new Uint8Array(tchOcc.length), tAlias = new Map(), sAlias = new Map();
    const vote = (m, a, b) => { if (norm(a) === norm(b)) return; const k = norm(a); const v = m.get(k) || m.set(k, new Map()).get(k); v.set(b, (v.get(b) || 0) + 1); };
    for (const o of classOcc) {
      const ms = tIdx.get(`${o.d}-${o.p}-${classKey(o.cls[0])}`) || [];
      if (!ms.length) continue;
      let pick = ms;
      if (o.group && ms.length > 1) { const f = ms.filter(i => tchOcc[i].sub && norm(tchOcc[i].sub) === norm(o.sub)); if (f.length) pick = f; }
      if (!o.tch.length) o.tch = [...new Set(pick.map(i => tchOcc[i].tch))];
      else if (pick.length === 1 && o.tch.length === 1) vote(tAlias, o.tch[0], tchOcc[pick[0]].tch);
      if (pick.length === 1 && tchOcc[pick[0]].sub && o.sub) vote(sAlias, o.sub, tchOcc[pick[0]].sub);
      pick.forEach(i => { used[i] = 1; });
    }
    const resolve = (m, longer) => {
      const out = new Map();
      for (const [k, v] of m) {
        const [best, n] = [...v].sort((a, b) => b[1] - a[1])[0];
        if (n >= 1 && (!longer || norm(best).length >= k.length)) out.set(k, best);
      }
      return out;
    };
    const tA = resolve(tAlias, false), sA = resolve(sAlias, true);
    const occ = [];
    for (const o of classOcc) occ.push({ ...o, tch: o.tch.map(t => tA.get(norm(t)) || t), sub: sA.get(norm(o.sub)) || o.sub });
    tchOcc.forEach((o, i) => {
      if (used[i]) return;
      occ.push({ cls: o.cls, sub: o.sub || '?', tch: [o.tch], group: '', room: '', d: o.d, p: o.p, src: 't' });
    });
    if (tA.size) log.push(`${tA.size} öğretmen kısa adı tam adla eşleştirildi`);

    // 4. aynı saatte aynı öğretmenle aynı dersi alan sınıflar → birleştirilmiş ders
    const byTSlot = new Map();
    occ.forEach((o, i) => { if (!o.tch.length || o.cls.length > 1) return; const k = `${o.d}-${o.p}|${o.tch.map(norm).sort().join(',')}|${norm(o.sub)}`; (byTSlot.get(k) || byTSlot.set(k, []).get(k)).push(i); });
    const drop = new Set();
    for (const ids of byTSlot.values()) if (ids.length > 1) {
      const keys = [...new Set(ids.map(i => classKey(occ[i].cls[0])))];
      if (keys.length < 2) continue;
      occ[ids[0]].cls = [...new Set(ids.map(i => occ[i].cls[0]))];
      ids.slice(1).forEach(i => drop.add(i));
    }
    const occ2 = occ.filter((_, i) => !drop.has(i));

    // 5. aynı sınıfta aynı saatte birden çok ders → gruplar
    const grouped = new Map();
    const slotMap = new Map();
    for (const o of occ2) for (const c of o.cls) { const k = `${classKey(c)}|${o.d}-${o.p}`; (slotMap.get(k) || slotMap.set(k, []).get(k)).push(o); }
    for (const [k, os] of slotMap) {
      const subs = new Set(os.map(o => norm(o.sub)));
      if (os.length > 1 && subs.size > 1) { const ck = k.split('|')[0]; const g = grouped.get(ck) || grouped.set(ck, new Set()).get(ck); subs.forEach(s => g.add(s)); }
    }
    for (const o of occ2) {
      const isG = o.group === '*' || o.cls.some(c => (grouped.get(classKey(c)) || new Set()).has(norm(o.sub)));
      o.group = isG ? o.sub : '';
    }

    // 6. varlıklar ve atamalar
    const ents = { classes: new Map(), teachers: new Map(), subjects: new Map(), rooms: new Map() };
    const ent = (kind, name) => {
      const k = kind === 'classes' ? classKey(name) : norm(name);
      if (!ents[kind].has(k)) ents[kind].set(k, { name: kind === 'subjects' || kind === 'teachers' ? (name === up(name) && name.length > 3 ? titleCase(name) : name) : name, hours: 0 });
      return ents[kind].get(k);
    };
    const lessons = new Map();
    const lessonOf = (cls, sub, tch, group, room) => {
      const C = cls.map(c => ent('classes', c)), S = ent('subjects', sub), T = tch.map(t => ent('teachers', t)), Rm = room ? ent('rooms', room) : null;
      const key = [C.map(x => x.name).sort().join(','), S.name, T.map(x => x.name).sort().join(','), group].map(norm).join('|');
      if (!lessons.has(key)) lessons.set(key, { cls: C, sub: S, tch: T, group: group || '', room: Rm, slots: new Set(), hours: 0, include: true });
      return lessons.get(key);
    };
    let maxD = -1, maxP = -1;
    for (const o of occ2) {
      if (!o.sub || isEmpty(o.sub)) continue;
      const L = lessonOf(o.cls, o.sub, o.tch, o.group, o.room);
      L.slots.add(o.d + '-' + o.p);
      maxD = Math.max(maxD, o.d); maxP = Math.max(maxP, o.p);
    }
    for (const x of listRows) {
      if (!x.cls.length || !x.sub) continue;
      const L = lessonOf(x.cls, x.sub, x.tch, x.group || '', x.room || '');
      if (!L.slots.size) { L.hours += x.hours || 0; if (x.split) L.split = x.split; }
    }
    const out = [...lessons.values()].map(L => {
      const slots = [...L.slots].map(s => s.split('-').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const hours = slots.length || L.hours;
      return { ...L, slots, hours };
    }).filter(L => L.hours > 0);
    for (const L of out) {
      for (const c of L.cls) c.hours += L.hours;
      for (const t of L.tch) { t.hours += L.hours; t.subj = t.subj || {}; t.subj[L.sub.name] = (t.subj[L.sub.name] || 0) + L.hours; }
      L.sub.hours += L.hours * L.cls.length;
    }
    const teachers = [...ents.teachers.values()];
    for (const t of teachers) { const e = Object.entries(t.subj || {}).sort((a, b) => b[1] - a[1])[0]; t.branch = e ? e[0] : ''; delete t.subj; }
    const sortName = (a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true });
    out.sort((a, b) => sortName(a.cls[0], b.cls[0]) || sortName(a.sub, b.sub));
    // Dosyanın kendisindeki çakışmalar (aynı öğretmen aynı saatte iki farklı derste)
    const tSlot = new Map(), clashes = [];
    for (const L of out) for (const t of L.tch) for (const [d, p] of L.slots) {
      const k = `${norm(t.name)}|${d}-${p}`, o = tSlot.get(k);
      if (o && o !== L) clashes.push(`${t.name}: ${DAY_NAMES_TR[d]} ${p + 1}. saat hem ${o.cls.map(c => c.name).join(',')} ${o.sub.name} hem ${L.cls.map(c => c.name).join(',')} ${L.sub.name}`);
      else tSlot.set(k, L);
    }
    if (clashes.length) warnings.push(`Dosyadaki programda ${clashes.length} öğretmen çakışması var (bu bloklardan biri programa yerleşmez, sonra "Programı Oluştur" ile tamamlanır): ` + clashes.slice(0, 8).join('; ') + (clashes.length > 8 ? ' …' : ''));
    const noT = out.filter(L => !L.tch.length).length;
    if (noT) warnings.push(`${noT} atamada öğretmen yok (ör. dosyada yazmıyor). Listeden öğretmen yazabilir veya sonra ekleyebilirsiniz.`);
    return {
      classes: [...ents.classes.values()].sort(sortName), teachers: teachers.sort(sortName), subjects: [...ents.subjects.values()].sort(sortName),
      rooms: [...ents.rooms.values()], lessons: out, days: maxD + 1, periods: maxP + 1, log, warnings,
    };
  }

  /* Yerleşimden blok yapısı: aynı gün art arda saatler tek blok */
  function blocksOf(slots) {
    const out = [];
    for (const [d, p] of [...slots].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      const b = out[out.length - 1];
      if (b && b.d === d && b.p + b.len === p) b.len++; else out.push({ d, p, len: 1 });
    }
    return out;
  }
  const DAY_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  const slotText = slots => blocksOf(slots).map(b => DAY_SHORT[b.d] + ' ' + (b.len > 1 ? `${b.p + 1}-${b.p + b.len}` : b.p + 1)).join(', ');

  /* pdf.js metin öğeleri → konumlu sözcükler. Bitişik öğeler (Türkçe harfin ayrı parça gelmesi: "Pazartes"+"i") birleştirilir. */
  function pdfWords(items, pageH) {
    const words = []; let last = null;
    for (const it of items) {
      const s = it.str; if (!s) { last = null; continue; }
      const [a, b, , , e, f] = it.transform, fs = Math.hypot(a, b) || it.height || 10;
      const y0 = pageH - f - fs * 0.8, w = it.width || fs * s.length * 0.5;
      const re = /\S+/g; let m, first = true;
      while ((m = re.exec(s))) {
        const x0 = e + w * m.index / s.length, x1 = e + w * (m.index + m[0].length) / s.length;
        if (first && m.index === 0 && last && Math.abs(last.y0 - y0) < fs * 0.3 && Math.abs(x0 - last.x1) < fs * 0.15) { last.t += m[0]; last.x1 = x1; }
        else { last = { t: m[0], x0, x1, y0, y1: y0 + fs }; words.push(last); }
        first = false;
      }
      if (/\s$/.test(s)) last = null;
    }
    return words.map(w => ({ ...w, t: w.t.normalize('NFC').replace(/ı̇/g, 'i') }));
  }

  return { norm, dayIndex, periodNum, classesIn, classKey, personFromText, interpretTable, layoutToTables, build, blocksOf, slotText, isEmpty, pdfWords, detectRules, lev };
})();

/* ---------- Modele uygulama (tarayıcı ve Node) ---------- */
ImportCore.apply = function (res, opt) {
  const { norm, classKey, blocksOf } = ImportCore;
  opt = opt || {};
  if (opt.replace) {
    const keep = { school: Model.state.school, weights: Model.state.weights };
    Model.state = Object.assign(Model.blank(), keep);
  }
  const st = Model.state, sc = st.school;
  if (opt.adjustTime) {
    if (res.days > sc.days && res.days <= 7) sc.days = res.days;
    if (res.periods > sc.periods && res.periods <= 16) {
      const def = defaultTimes(res.periods);
      for (let i = sc.periods; i < res.periods; i++) sc.times[i] = sc.times[i] || def[i];
      sc.periods = res.periods;
    }
  }
  const D = sc.days, P = sc.periods;
  const created = { classes: 0, teachers: 0, subjects: 0, rooms: 0 };
  const cache = new Map();
  const toEnt = (kind, obj) => {
    if (cache.has(obj)) return cache.get(obj);
    const name = String(obj.name || '').trim();
    let e;
    if (kind === 'classes') e = st.classes.find(x => classKey(x.name) === classKey(name));
    else if (kind === 'subjects') e = st.subjects.find(x => norm(x.name) === norm(name)) || st.subjects.find(x => x.short && norm(x.short) === norm(name));
    else if (kind === 'teachers') e = st.teachers.find(x => norm(x.name) === norm(name)) || st.teachers.find(x => x.short && norm(x.short) === norm(name));
    else e = st.rooms.find(x => norm(x.name) === norm(name));
    if (!e) { e = Model.newEntity(kind, name); created[kind]++; }
    if (kind === 'teachers' && !e.branch && obj.branch) e.branch = obj.branch;
    cache.set(obj, e);
    return e;
  };
  // Aynı ada getirilmiş (birleştirilmiş) atamaları topla
  const merged = new Map();
  for (const L of res.lessons) {
    if (!L.include || !L.cls.length || !String(L.sub.name).trim()) continue;
    const C = [...new Set(L.cls.map(c => toEnt('classes', c)))], S = toEnt('subjects', L.sub), T = [...new Set(L.tch.filter(t => String(t.name).trim()).map(t => toEnt('teachers', t)))];
    const room = L.room ? toEnt('rooms', L.room) : null;
    const key = [C.map(x => x.id).sort().join(','), S.id, T.map(x => x.id).sort().join(','), norm(L.group)].join('|');
    const m = merged.get(key) || merged.set(key, { C, S, T, group: L.group, room, slots: new Map(), hours: 0, split: L.split || '' }).get(key);
    for (const s of L.slots) m.slots.set(s[0] + '-' + s[1], s);
    if (!L.slots.length) m.hours += L.hours;
  }
  let added = 0, skipped = 0, placed = 0;
  for (const m of merged.values()) {
    const same = st.lessons.find(x => x.subjectId === m.S.id && norm(x.group) === norm(m.group) &&
      x.classIds.length === m.C.length && m.C.every(c => x.classIds.includes(c.id)) &&
      x.teacherIds.length === m.T.length && m.T.every(t => x.teacherIds.includes(t.id)));
    if (same) { skipped++; continue; }
    const slots = [...m.slots.values()].filter(([d, p]) => d < D && p < P);
    const blocks = blocksOf(slots);
    const hours = slots.length || m.hours;
    if (!(hours > 0)) continue;
    let split = '', sameDay = false;
    if (blocks.length && opt.placements !== false) {
      split = blocks.map(b => b.len).join('+');
      const perDay = {}; for (const b of blocks) perDay[b.d] = (perDay[b.d] || 0) + 1;
      sameDay = Object.values(perDay).some(n => n > 1);
      if (split === Model.autoSplit(hours).join('+')) split = '';
    } else if (m.split && Model.parseSplit(m.split, hours)) split = m.split;
    const L = { id: uid(), subjectId: m.S.id, classIds: m.C.map(c => c.id), teacherIds: m.T.map(t => t.id), hours, split, group: m.group || '', roomId: m.room ? m.room.id : '', sameDay };
    st.lessons.push(L); added++;
    if (blocks.length && opt.placements !== false) {
      const items = Model.placementItems(L), pcs = Model.pieces(L) || [];
      if (pcs.join('+') === blocks.map(b => b.len).join('+')) blocks.forEach((b, k) => { items[k] = { d: b.d, p: b.p, locked: !!opt.lock }; placed++; });
    }
  }
  return { added, skipped, placed, created };
};

/* ---------- Tarayıcıda dosya okuma ---------- */
const Importer = {
  _scripts: {},
  load(src) {
    return this._scripts[src] || (this._scripts[src] = new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = src;
      s.onload = ok; s.onerror = () => { delete this._scripts[src]; no(new Error(src + ' yüklenemedi. "lib" klasörünün program klasöründe olduğundan emin olun.')); };
      document.head.append(s);
    }));
  },
  kindOf(file) {
    const n = file.name.toLowerCase(), t = file.type || '';
    if (/\.pdf$/.test(n) || t === 'application/pdf') return 'pdf';
    if (/\.(xlsx|xlsm|xls|ods|csv|tsv)$/.test(n)) return 'sheet';
    if (/\.(jpe?g|png|webp|bmp|gif|heic|tiff?)$/.test(n) || t.startsWith('image/')) return 'image';
    if (/\.(txt)$/.test(n)) return 'text';
    return '';
  },
  /* files → [{rows, meta}] ; status(msg) ilerleme bildirir */
  async readFiles(files, status) {
    const pages = [];
    try {
      for (const f of files) {
        const k = this.kindOf(f);
        status(`${f.name} okunuyor…`);
        if (k === 'sheet') pages.push(...await this.readSheet(f));
        else if (k === 'pdf') pages.push(...await this.readPdf(f, status));
        else if (k === 'image') pages.push(...await this.readImage(f, status));
        else if (k === 'text') { const t = await f.text(); pages.push({ rows: t.split(/\r?\n/).map(l => l.split(l.includes('\t') ? '\t' : ';')), meta: { file: f.name, label: f.name } }); }
        else throw new Error(`${f.name}: desteklenmeyen dosya türü. PDF, Excel (.xlsx/.xls/.ods/.csv) veya resim (.jpg/.png) seçin.`);
      }
    } finally { await this.endOcr(); }
    return pages;
  },
  async readSheet(file) {
    await this.load('lib/xlsx.full.min.js');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    return wb.SheetNames.map(name => {
      const ws = wb.Sheets[name];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true });
      for (const m of ws['!merges'] || []) {
        const v = (rows[m.s.r] || [])[m.s.c] || '';
        for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) { rows[r] = rows[r] || []; if (!rows[r][c]) rows[r][c] = v; }
      }
      return { rows, meta: { file: file.name, sheet: name, label: `${file.name} › ${name}` } };
    });
  },
  async readPdf(file, status) {
    await this.load('lib/pdf.worker.min.js');   // ana iş parçacığında çalışır (file:// için)
    await this.load('lib/pdf.min.js');
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      status(`${file.name}: sayfa ${i}/${doc.numPages}`);
      const page = await doc.getPage(i), vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const words = ImportCore.pdfWords(tc.items, vp.height);
      let tables;
      if (words.length < 8) {
        status(`${file.name}: sayfa ${i} taranmış görünüyor, metin tanıma (OCR) yapılıyor…`);
        const scale = 2.5, v2 = page.getViewport({ scale }), cv = document.createElement('canvas');
        cv.width = v2.width; cv.height = v2.height;
        await page.render({ canvasContext: cv.getContext('2d'), viewport: v2 }).promise;
        tables = ImportCore.layoutToTables(await this.ocr(cv, status), { fuzzy: true, rules: this.rulesOf(cv) });
        tables.forEach(t => { t.ocr = true; });
      } else tables = ImportCore.layoutToTables(words, {});
      tables.forEach((t, k) => out.push({ rows: t.rows, meta: { file: file.name, label: `${file.name} › s.${i}${tables.length > 1 ? '/' + (k + 1) : ''}`, ocr: !!t.ocr } }));
    }
    return out;
  },
  async readImage(file, status) {
    const img = await new Promise((ok, no) => {
      const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error(`${file.name}: resim açılamadı (HEIC ise JPG olarak kaydedin).`));
      im.src = URL.createObjectURL(file);
    });
    // küçük resimleri en fazla 2 kat büyüt, çok büyük fotoğrafları küçült (fazla büyütme OCR'ı bozar); gri tonlama + kontrast
    const side = Math.max(img.width, img.height), k = side > 3200 ? 3000 / side : Math.min(2, Math.max(1, 1600 / side));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, cv.width, cv.height);
    const id = g.getImageData(0, 0, cv.width, cv.height), px = id.data;
    for (let i = 0; i < px.length; i += 4) { let y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; y = Math.max(0, Math.min(255, (y - 128) * 1.4 + 140)); px[i] = px[i + 1] = px[i + 2] = y; }
    g.putImageData(id, 0, 0);
    URL.revokeObjectURL(img.src);
    const tables = ImportCore.layoutToTables(await this.ocr(cv, status), { fuzzy: true, rules: this.rulesOf(cv) });
    return tables.map((t, i) => ({ rows: t.rows, meta: { file: file.name, label: file.name + (tables.length > 1 ? ` (${i + 1})` : ''), ocr: true } }));
  },
  /* Tablo çizgilerini bul (hücre sınırları için) */
  rulesOf(cv) {
    const W = cv.width, H = cv.height, px = cv.getContext('2d').getImageData(0, 0, W, H).data, gray = new Uint8Array(W * H);
    for (let i = 0, j = 0; j < gray.length; i += 4, j++) gray[j] = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
    return ImportCore.detectRules(gray, W, H);
  },
  async ocr(canvas, status) {
    if (!this._ocr) {
      status('Metin tanıma (OCR) hazırlanıyor… (ilk seferde birkaç saniye sürer)');
      await this.load('lib/ocr/tesseract.min.js');
      await this.load('lib/ocr/ocr-worker.js');
      await this.load('lib/ocr/tur-data.js');
      const b = atob(window.DP_OCR_TUR), data = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) data[i] = b.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([window.DP_OCR_WORKER_SRC], { type: 'text/javascript' }));
      this._ocr = Tesseract.createWorker([{ code: 'tur', data }], 1, {
        workerPath: url, workerBlobURL: false, corePath: url, cacheMethod: 'none',
        logger: m => { if (m.status === 'recognizing text') status(`Metin tanınıyor… %${Math.round(m.progress * 100)}`); },
      }).then(async w => { await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' }); return w; });
    }
    const w = await this._ocr;
    const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
    const words = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const wd of l.words) {
      if (wd.confidence < 25) continue;
      words.push({ t: wd.text, x0: wd.bbox.x0, y0: wd.bbox.y0, x1: wd.bbox.x1, y1: wd.bbox.y1 });
    }
    return words;
  },
  async endOcr() {
    if (this._ocr) { try { (await this._ocr).terminate(); } catch (e) { /* yok say */ } this._ocr = null; }
  },
};

if (typeof module !== 'undefined' && module.exports) module.exports = { ImportCore };
