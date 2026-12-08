/* DersPlan – ders dağıtım çözücüsü (DOM'a bağımlı değil; Web Worker ve Node.js'te çalışır)
 *
 * 1. aşama  IFS (Iterative Forward Search): kartları en zor olandan başlayarak yerleştirir;
 *           yer yoksa en az çatışmalı yeri seçip oradaki kartları yerinden çıkarır (ejection),
 *           tabu listesiyle döngüye girmeyi önler. → Tüm ZORUNLU kısıtları sağlayan yerleşim.
 * 2. aşama  Benzetimli tavlama: kart taşıma + iki kartı takas etme hamleleriyle TERCİHLERİ
 *           (boş saat, günlük denge, boş gün, sabah dersi...) iyileştirir. Zorunlu kısıt bozulmaz.
 *
 * Kaynak (resource) modeli: öğretmen, sınıf (veya sınıfın bir grubu) ve derslik; her kaynak
 * bir zaman diliminde en fazla bir kart taşır. Grubu olan sınıfta tüm-sınıf dersi bütün grup
 * kaynaklarını kaplar; farklı grupların dersleri aynı saate gelebilir.
 */
function TimetableSolver() {
  'use strict';
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  // Tohumlu rastgele sayı üreteci (aynı tohum → aynı sonuç; paralel aramada her işçiye farklı tohum)
  function mulberry32(a) {
    a = a >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function createContext(pb) {
    const D = pb.D, P = pb.P, S = D * P, N = pb.cards.length, R = pb.nRes;
    const cards = pb.cards, lessons = pb.lessons, W = pb.weights;
    const occ = new Int32Array(R * S).fill(-1);
    const start = new Int32Array(N).fill(-1);
    const locked = new Uint8Array(N);
    const domMask = new Uint8Array(N * S);
    const domain = new Array(N);

    // Her kart için uygun başlangıç dilimleri (uygunluk kısıtları + gün içine sığma)
    for (let i = 0; i < N; i++) {
      const c = cards[i], arr = [];
      for (let s = 0; s < S; s++) {
        if ((s % P) + c.len > P) continue;
        let ok = true;
        for (let j = 0; j < c.res.length && ok; j++) {
          const u = pb.unav[c.res[j]];
          if (u) for (let k = 0; k < c.len; k++) if (u[s + k]) { ok = false; break; }
        }
        if (ok) { arr.push(s); domMask[i * S + s] = 1; }
      }
      domain[i] = arr;
    }

    const mark = new Int32Array(N);
    let stamp = 0;

    /* ci kartı s dilimine konursa çatışacağı kartları out'a yazar.
       Kilitli bir kartla çatışırsa false döner (o konum kullanılamaz). */
    function conflicts(ci, s, out) {
      out.length = 0; stamp++;
      const c = cards[ci], d = (s / P) | 0;
      let lockHit = false;
      for (let k = 0; k < c.len; k++) {
        const sl = s + k;
        for (let j = 0; j < c.res.length; j++) {
          const o = occ[c.res[j] * S + sl];
          if (o >= 0 && o !== ci && mark[o] !== stamp) { mark[o] = stamp; out.push(o); if (locked[o]) lockHit = true; }
        }
      }
      const L = lessons[c.lesson];
      if (!L.sameDay) {
        for (const sib of L.cards) {
          if (sib !== ci && start[sib] >= 0 && ((start[sib] / P) | 0) === d && mark[sib] !== stamp) {
            mark[sib] = stamp; out.push(sib); if (locked[sib]) lockHit = true;
          }
        }
      }
      return !lockHit;
    }

    function place(ci, s) {
      const c = cards[ci];
      start[ci] = s;
      for (let k = 0; k < c.len; k++) for (let j = 0; j < c.res.length; j++) occ[c.res[j] * S + s + k] = ci;
    }
    function unplace(ci) {
      const s = start[ci]; if (s < 0) return;
      const c = cards[ci];
      for (let k = 0; k < c.len; k++) for (let j = 0; j < c.res.length; j++) {
        const x = c.res[j] * S + s + k; if (occ[x] === ci) occ[x] = -1;
      }
      start[ci] = -1;
    }

    /* ---------- Tercih (yumuşak kısıt) maliyetleri ---------- */
    function tDay(t, d, bd) {
      const base = t * S + d * P, u = pb.unav[t];
      let first = -1, last = -1, cnt = 0;
      for (let p = 0; p < P; p++) if (occ[base + p] >= 0) { if (first < 0) first = p; last = p; cnt++; }
      if (!cnt) return 0;
      let gaps = 0;
      for (let p = first + 1; p < last; p++) if (occ[base + p] < 0 && !(u && u[d * P + p])) gaps++;
      const mx = pb.tMax[t], ex = mx > 0 && cnt > mx ? cnt - mx : 0;
      if (bd) { bd.tGap += gaps; bd.tMax += ex; }
      return gaps * W.tGap + ex * W.tMax;
    }
    function classBusy(rs, sl) {
      for (let j = 0; j < rs.length; j++) if (occ[rs[j] * S + sl] >= 0) return true;
      return false;
    }
    function cDay(c, d, bd) {
      const f0 = pb.classFirst[c][d];
      if (f0 < 0) return 0;
      const rs = pb.classRes[c], u = pb.unav[rs[0]], base = d * P;
      let first = -1, last = -1, cnt = 0;
      for (let p = 0; p < P; p++) if (classBusy(rs, base + p)) { if (first < 0) first = p; last = p; cnt++; }
      const bal = (cnt > pb.cHi[c] ? cnt - pb.cHi[c] : 0) + (cnt < pb.cLo[c] ? pb.cLo[c] - cnt : 0);
      if (!cnt) { if (bd) bd.cBal += bal; return bal * W.cBal; }
      let gaps = 0, late = 0;
      for (let p = first + 1; p < last; p++) if (!classBusy(rs, base + p) && !(u && u[base + p])) gaps++;
      for (let p = f0; p < first; p++) if (!(u && u[base + p])) late++;
      // Gruplu sınıf: sınıf derste iken boşta kalan grup = o grubun öğrencileri için boş saat
      if (rs.length > 1) for (let p = first; p <= last; p++) {
        let free = 0;
        for (let j = 0; j < rs.length; j++) if (occ[rs[j] * S + base + p] < 0) free++;
        if (free < rs.length) gaps += free;
      }
      if (bd) { bd.cGap += gaps; bd.cStart += late; bd.cBal += bal; }
      return gaps * W.cGap + late * W.cStart + bal * W.cBal;
    }
    function tWeek(t, bd) {
      const fd = pb.tFree[t]; if (!fd) return 0;
      let wd = 0;
      for (let d = 0; d < D; d++) {
        const base = t * S + d * P;
        for (let p = 0; p < P; p++) if (occ[base + p] >= 0) { wd++; break; }
      }
      const ex = Math.max(0, wd - (D - fd));
      if (bd) bd.free += ex;
      return ex * W.free;
    }
    function cardCost(ci, bd) {
      const s = start[ci];
      if (s < 0 || !lessons[cards[ci].lesson].early) return 0;
      const ex = Math.max(0, (s % P) + cards[ci].len - pb.earlyLimit);
      if (bd) bd.early += ex;
      return ex * W.early;
    }
    function total(bd) {
      let c = 0;
      for (let t = 0; t < pb.nT; t++) { for (let d = 0; d < D; d++) c += tDay(t, d, bd); c += tWeek(t, bd); }
      for (let x = 0; x < pb.nC; x++) for (let d = 0; d < D; d++) c += cDay(x, d, bd);
      for (let i = 0; i < N; i++) c += cardCost(i, bd);
      return c;
    }
    function breakdown() {
      const bd = { cGap: 0, cStart: 0, cBal: 0, tGap: 0, tMax: 0, free: 0, early: 0 };
      bd.cost = total(bd);
      let placed = 0; for (let i = 0; i < N; i++) if (start[i] >= 0) placed++;
      bd.placed = placed; bd.total = N;
      return bd;
    }

    // Bir hamlenin etkilediği öğretmen/sınıf/gün kümesi üzerinden yerel maliyet
    const aT = [], aC = [], aD = [], aK = [];
    function affReset() { aT.length = 0; aC.length = 0; aD.length = 0; aK.length = 0; }
    function affCard(ci) {
      const c = cards[ci];
      for (const t of c.teachers) if (!aT.includes(t)) aT.push(t);
      for (const x of c.classes) if (!aC.includes(x)) aC.push(x);
      if (!aK.includes(ci)) aK.push(ci);
    }
    function affDay(s) { const d = (s / P) | 0; if (!aD.includes(d)) aD.push(d); }
    function localCost() {
      let c = 0;
      for (const t of aT) { for (const d of aD) c += tDay(t, d); c += tWeek(t); }
      for (const x of aC) for (const d of aD) c += cDay(x, d);
      for (const k of aK) c += cardCost(k);
      return c;
    }
    function restore(arr) {
      occ.fill(-1); start.fill(-1);
      for (let i = 0; i < N; i++) if (arr[i] >= 0) place(i, arr[i]);
    }

    /* Bir yerleşimin zorunlu kısıtları sağladığını bağımsız olarak doğrular (çözücü hatasına karşı güvence) */
    function validate(arr) {
      const errs = [], use = new Int32Array(R * S).fill(-1);
      for (let i = 0; i < N; i++) {
        const s = arr[i]; if (s < 0) continue;
        const c = cards[i];
        if (!domMask[i * S + s]) { errs.push({ card: i, why: 'domain' }); continue; }
        for (let k = 0; k < c.len; k++) for (const r of c.res) {
          const x = r * S + s + k;
          if (use[x] >= 0 && use[x] !== i) errs.push({ card: i, other: use[x], why: 'overlap' }); else use[x] = i;
        }
        const L = lessons[c.lesson];
        if (!L.sameDay) for (const sib of L.cards) if (sib > i && arr[sib] >= 0 && ((arr[sib] / P) | 0) === ((s / P) | 0)) errs.push({ card: i, other: sib, why: 'sameDay' });
      }
      return errs;
    }

    return { D, P, S, N, pb, cards, lessons, occ, start, locked, domain, domMask,
      conflicts, place, unplace, total, breakdown, affReset, affCard, affDay, localCost, restore, validate };
  }

  /* ---------------- 1. aşama: IFS ---------------- */
  function ifs(X, deadline, report, t0, rnd) {
    const N = X.N, S = X.S, tmp = [];
    const U = [], pos = new Int32Array(N).fill(-1), impossible = [];
    const add = ci => { if (pos[ci] < 0) { pos[ci] = U.length; U.push(ci); } };
    const rem = ci => {
      const i = pos[ci]; if (i < 0) return;
      const last = U.pop(); if (last !== ci) { U[i] = last; pos[last] = i; }
      pos[ci] = -1;
    };
    for (let i = 0; i < N; i++) if (X.start[i] < 0) { if (!X.domain[i].length) impossible.push(i); else add(i); }

    // Zorluk: uzun blok, çok kaynak, dar zaman aralığı → önce yerleştir
    const diff = new Float64Array(N);
    let maxDiff = 1e-9;
    for (let i = 0; i < N; i++) {
      const c = X.cards[i];
      diff[i] = (c.len * c.res.length * (1 + X.lessons[c.lesson].cards.length * 0.2)) / (X.domain[i].length + 1);
      if (diff[i] > maxDiff) maxDiff = diff[i];
    }
    // Çakışma istatistiği: sık yerinden çıkarılan kart "zor" sayılır, öne alınır ve yerinden çıkarılması pahalılaşır
    const eject = new Float64Array(N);
    const prio = i => diff[i] / maxDiff + eject[i] * 0.05;
    const tabu = new Int32Array(N * S);
    let bestU = U.length, bestStart = X.start.slice(), iter = 0, lastRep = 0, lastSnap = 0, lastBest = 0, restarts = 0;
    const stall = Math.max(20000, N * 60);

    while (U.length) {
      iter++;
      if ((iter & 127) === 0) {
        const t = now();
        if (t > deadline) break;
        if (t - lastRep > 200) {
          const msg = { phase: 'ifs', placed: N - U.length, total: N, best: N - bestU, elapsed: t - t0, iter, restarts };
          if (t - lastSnap > 1000) { msg.starts = Array.from(bestStart); lastSnap = t; }
          report(msg); lastRep = t;
        }
      }
      // Uzun süre ilerleme yoksa: en iyi duruma dön, yerleşmemişlerin komşularından birkaçını sök (sarsma)
      if (iter - lastBest > stall) {
        lastBest = iter; restarts++;
        X.restore(bestStart);
        U.length = 0; pos.fill(-1);
        for (let i = 0; i < N; i++) if (X.start[i] < 0 && X.domain[i].length && !impossible.includes(i)) add(i);
        const kick = Math.min(N, 3 + (restarts % 5) * 3);
        for (let k = 0; k < kick; k++) {
          const ci = U[(rnd() * U.length) | 0]; if (ci == null) break;
          const s = X.domain[ci][(rnd() * X.domain[ci].length) | 0];
          if (!X.conflicts(ci, s, tmp)) continue;
          for (const o of tmp) { X.unplace(o); add(o); }
        }
        tabu.fill(0);
        continue;
      }
      // Değişken seçimi: 3 rastgele adaydan en zoru (turnuva)
      let ci = U[(rnd() * U.length) | 0];
      for (let k = 0; k < 2; k++) { const x = U[(rnd() * U.length) | 0]; if (prio(x) > prio(ci)) ci = x; }

      const dom = X.domain[ci];
      let bestS = -1, bestSc = Infinity;
      for (let q = 0; q < dom.length; q++) {
        const s = dom[q];
        if (!X.conflicts(ci, s, tmp)) continue;
        let sc;
        if (!tmp.length) {
          X.affReset(); X.affCard(ci); X.affDay(s);
          const b = X.localCost(); X.place(ci, s); sc = X.localCost() - b; X.unplace(ci);
        } else {
          sc = 0; for (const o of tmp) sc += 1e5 * (1 + prio(o));
        }
        if (tabu[ci * S + s] > iter) sc += 1e7;
        sc += rnd() * 20;
        if (sc < bestSc) { bestSc = sc; bestS = s; }
      }
      if (bestS < 0) { rem(ci); impossible.push(ci); continue; } // yalnız kilitli kartlarla çatışıyor

      X.conflicts(ci, bestS, tmp);
      for (const o of tmp) { tabu[o * S + X.start[o]] = iter + 10 + ((rnd() * 20) | 0); eject[o]++; X.unplace(o); add(o); }
      X.place(ci, bestS); rem(ci);
      if (U.length < bestU) { bestU = U.length; bestStart = X.start.slice(); lastBest = iter; }
    }
    if (U.length > bestU) X.restore(bestStart);
    return { iter, impossible, restarts };
  }

  /* Yerleşmemiş kartları kimseyi çıkarmadan boş bir yere koymayı dene (tavlamadan sonra yer açılmış olabilir) */
  function repair(X) {
    const tmp = []; let n = 0;
    for (let i = 0; i < X.N; i++) {
      if (X.start[i] >= 0) continue;
      let bestS = -1, bestSc = Infinity;
      for (const s of X.domain[i]) {
        if (!X.conflicts(i, s, tmp) || tmp.length) continue;
        X.affReset(); X.affCard(i); X.affDay(s);
        const b = X.localCost(); X.place(i, s); const sc = X.localCost() - b; X.unplace(i);
        if (sc < bestSc) { bestSc = sc; bestS = s; }
      }
      if (bestS >= 0) { X.place(i, bestS); n++; }
    }
    return n;
  }

  /* ---------------- 2. aşama: benzetimli tavlama ---------------- */
  function anneal(X, deadline, report, t0, rnd) {
    const N = X.N, S = X.S, tmp = [], tmp2 = [];
    const mov = [];
    for (let i = 0; i < N; i++) if (X.start[i] >= 0 && !X.locked[i] && X.domain[i].length > 1) mov.push(i);
    if (!mov.length) return 0;
    let placed = 0; for (let i = 0; i < N; i++) if (X.start[i] >= 0) placed++;
    let cur = X.total(), best = cur, bestStart = X.start.slice();
    const tStart = now(), dur = Math.max(1, deadline - tStart);
    const W = X.pb.weights;
    const T0 = Math.max(10, W.cGap, W.tGap * 2), Tend = 0.3;
    let T = T0, iter = 0, lastRep = 0, lastSnap = 0, lastImpT = tStart, lastImpI = 0, reheats = 0;

    while (cur > 0) {
      iter++;
      if ((iter & 1023) === 0) {
        const t = now();
        if (t > deadline) break;
        const frac = (t - tStart) / dur;
        T = T0 * Math.pow(Tend / T0, frac);
        if ((iter & 65535) === 0) cur = X.total();               // birikmiş yuvarlama hatasına karşı yeniden hesapla
        // Uzun süredir iyileşme yoksa en iyiye dön ve biraz ısıt
        if (iter - lastImpI > Math.max(400000, mov.length * 2000)) {
          X.restore(bestStart); cur = best; lastImpI = iter; reheats++;
          T = Math.max(T, T0 * 0.25);
        }
        // Yakınsadıysa kalan süreyi boşa harcama (süre sınırının en az %40'ı geçtiyse)
        if (frac > 0.4 && t - lastImpT > Math.max(4000, dur * 0.3)) break;
        if (t - lastRep > 200) {
          const msg = { phase: 'sa', placed, total: N, cost: cur, best, elapsed: t - t0, iter };
          if (t - lastSnap > 1000) { msg.starts = Array.from(bestStart); lastSnap = t; }
          report(msg); lastRep = t;
        }
      }
      const ci = mov[(rnd() * mov.length) | 0];
      const dom = X.domain[ci];
      const s = dom[(rnd() * dom.length) | 0], sOld = X.start[ci];
      if (s === sOld) continue;
      if (!X.conflicts(ci, s, tmp) || tmp.length > 1) continue;
      const o = tmp.length ? tmp[0] : -1;          // tek çatışma varsa takas dene
      const sO = o >= 0 ? X.start[o] : -1;
      if (o >= 0 && !X.domMask[o * S + sOld]) continue;

      X.affReset(); X.affCard(ci); X.affDay(sOld); X.affDay(s);
      if (o >= 0) { X.affCard(o); X.affDay(sO); }
      const before = X.localCost();

      X.unplace(ci); if (o >= 0) X.unplace(o);
      X.place(ci, s);
      if (o >= 0) {
        if (!X.conflicts(o, sOld, tmp2) || tmp2.length) { X.unplace(ci); X.place(ci, sOld); X.place(o, sO); continue; }
        X.place(o, sOld);
      }
      const delta = X.localCost() - before;
      if (delta <= 0 || rnd() < Math.exp(-delta / T)) {
        cur += delta;
        if (cur < best - 1e-9) { best = cur; bestStart = X.start.slice(); lastImpT = now(); lastImpI = iter; }
      } else {
        X.unplace(ci); if (o >= 0) X.unplace(o);
        X.place(ci, sOld); if (o >= 0) X.place(o, sO);
      }
    }
    X.restore(bestStart);
    return iter;
  }

  /* opts: { timeLimit (sn), useInitial (mevcut yerleşimden başla), seed (tekrarlanabilir sonuç) } */
  function solve(pb, opts, onProgress) {
    opts = opts || {};
    const t0 = now(), limit = Math.max(1, opts.timeLimit || 30) * 1000;
    const seed = opts.seed != null ? opts.seed : (Math.random() * 4294967296) >>> 0;
    const rnd = mulberry32(seed);
    const X = createContext(pb), N = X.N, S = X.S, tmp = [];
    const report = onProgress || (() => {});
    const lockedBad = [];
    for (let i = 0; i < N; i++) {
      const s = pb.cards[i].locked;
      if (s < 0) continue;
      if (X.domMask[i * S + s] && X.conflicts(i, s, tmp) && !tmp.length) { X.place(i, s); X.locked[i] = 1; }
      else lockedBad.push(i);
    }
    if (opts.useInitial) {
      for (let i = 0; i < N; i++) {
        if (X.start[i] >= 0) continue;
        const s = pb.cards[i].init;
        if (s >= 0 && X.domMask[i * S + s] && X.conflicts(i, s, tmp) && !tmp.length) X.place(i, s);
      }
    }
    const r1 = ifs(X, t0 + limit * 0.8, report, t0, rnd);
    const saIter = anneal(X, t0 + limit, report, t0, rnd);
    const repaired = repair(X);
    const bad = X.validate(X.start);
    if (bad.length) for (const e of bad) X.unplace(e.card);   // olmaması gerekir; yine de bozuk yerleşim asla dönmez
    const bd = X.breakdown();
    const unplaced = [];
    for (let i = 0; i < N; i++) if (X.start[i] < 0) unplaced.push(i);
    return { starts: Array.from(X.start), unplaced, impossible: r1.impossible, lockedBad, seed, invalid: bad.length,
      breakdown: bd, cost: bd.cost, iters: { ifs: r1.iter, sa: saIter, restarts: r1.restarts, repaired }, time: now() - t0 };
  }

  return { createContext, solve };
}

if (typeof module !== 'undefined' && module.exports) module.exports = TimetableSolver;
