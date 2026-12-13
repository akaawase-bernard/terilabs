/* TeriLabs Virtual Lab: stratification and mixing.
   A one-dimensional mixed-layer model after Price, Weller and Pinkel (1986).
   The water column is 200 levels of 1 m. Each time step: sunlight is absorbed with depth,
   surface cooling and fresh water act on the top level, static instability is removed,
   the wind accelerates the mixed layer while the Earth's rotation turns the current,
   and the bulk and gradient Richardson criteria decide how much water is mixed.
   Depth in metres (positive down), time in seconds, heat fluxes in W/m². */
(() => {
  const root = document.querySelector("[data-strat]");
  if (!root) return;
  const poster = location.hash === "#poster";
  if (poster) document.documentElement.classList.add("wt-poster");

  /* ---------- model ---------- */
  const NZ = 200, DZ = 1, DT = 600, g = 9.81, RHO0 = 1025, CP = 3990, OMEGA = 7.292e-5;
  const RHO_AIR = 1.22, CD = 1.3e-3, RB_CRIT = 0.65, RG_CRIT = 0.25;
  const R_SW = 0.58, Z1 = 0.35, Z2 = 23;

  // EOS-80 density at one atmosphere, kg/m³
  function dens(S, T) {
    const T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    const rw = 999.842594 + 6.793952e-2 * T - 9.095290e-3 * T2 + 1.001685e-4 * T3 - 1.120083e-6 * T4 + 6.536332e-9 * T4 * T;
    const s = Math.max(0, S);
    return rw + s * (0.824493 - 4.0899e-3 * T + 7.6438e-5 * T2 - 8.2467e-7 * T3 + 5.3875e-9 * T4)
      + s * Math.sqrt(s) * (-5.72466e-3 + 1.0227e-4 * T - 1.6546e-6 * T2) + 4.8314e-4 * s * s;
  }

  // share of the surface shortwave absorbed in each level (double exponential)
  const light = z => R_SW * Math.exp(-z / Z1) + (1 - R_SW) * Math.exp(-z / Z2);
  const absorb = new Float64Array(NZ);
  for (let k = 0; k < NZ; k++) absorb[k] = light(k * DZ) - light((k + 1) * DZ);

  // smooth step from 1 (above z1) to 0 (below z2)
  const taper = (z, z1, z2) => z <= z1 ? 1 : z >= z2 ? 0 : 0.5 * (1 + Math.cos(Math.PI * (z - z1) / (z2 - z1)));
  const PROFILES = {
    winter: z => [12 - 0.6 * (1 - taper(z, 150, 200)), 35.2],
    summer: z => [12 + taper(z, 60, 200) + 6 * taper(z, 15, 90), 35.2 - 0.2 * taper(z, 15, 90)],
    tropical: z => [13 + taper(z, 100, 200) + 15 * taper(z, 50, 150), 35.2 - 0.7 * taper(z, 50, 120)],
    estuary: z => [8 + 6 * taper(z, 4, 20), 34.6 - 0.6 * taper(z, 20, 200) - 22 * taper(z, 4, 14)],
  };

  const T = new Float64Array(NZ), Sa = new Float64Array(NZ), U = new Float64Array(NZ), V = new Float64Array(NZ), R = new Float64Array(NZ);
  const T0 = new Float64Array(NZ), S0 = new Float64Array(NZ), R0 = new Float64Array(NZ);
  const P = { sun: 150, day: false, cool: 100, wind: 6, rain: 0, lat: 45 };
  let time = 0;

  const fCor = () => 2 * OMEGA * Math.sin(P.lat * Math.PI / 180);
  const localHour = tt => (6 + tt / 3600) % 24; // the run starts at 06:00
  function shortwave(tt) {
    if (!P.day) return P.sun;
    const h = localHour(tt);
    // half-sine between 06:00 and 18:00 with the same daily mean: peak = π × mean
    return h > 6 && h < 18 ? Math.PI * P.sun * Math.sin(Math.PI * (h - 6) / 12) : 0;
  }

  const setRho = k => { R[k] = dens(Sa[k], T[k]); };
  function mixTop(n) { // homogenise levels 0..n-1
    let t = 0, s = 0, u = 0, v = 0;
    for (let k = 0; k < n; k++) { t += T[k]; s += Sa[k]; u += U[k]; v += V[k]; }
    t /= n; s /= n; u /= n; v /= n;
    for (let k = 0; k < n; k++) { T[k] = t; Sa[k] = s; U[k] = u; V[k] = v; }
    const r = dens(s, t);
    for (let k = 0; k < n; k++) R[k] = r;
  }
  function removeStaticInstability() {
    for (let guard = 0; guard < NZ; guard++) {
      let j = -1;
      for (let k = 0; k < NZ - 1; k++) if (R[k] > R[k + 1] + 1e-10) { j = k; break; }
      if (j < 0) return;
      mixTop(j + 2);
    }
  }
  function mixedLevels() { // levels in the homogeneous surface layer
    for (let k = 0; k < NZ - 1; k++) if (R[k + 1] - R[k] > 1e-4) return k + 1;
    return NZ;
  }
  function rotate(a) {
    const c = Math.cos(a), s = Math.sin(a);
    for (let k = 0; k < NZ; k++) { const u = U[k]; U[k] = u * c - V[k] * s; V[k] = u * s + V[k] * c; }
  }
  function bulkRi(m) {
    while (m < NZ) {
      const dv2 = (U[m] - U[0]) ** 2 + (V[m] - V[0]) ** 2;
      if (dv2 < 1e-12) break;
      const rb = g * (R[m] - R[0]) * (m * DZ) / (RHO0 * dv2);
      if (rb >= RB_CRIT) break;
      mixTop(m + 1); m++;
    }
  }
  const rg = new Float64Array(NZ - 1);
  function rgAt(j) {
    const dv2 = (U[j + 1] - U[j]) ** 2 + (V[j + 1] - V[j]) ** 2;
    rg[j] = dv2 < 1e-14 ? Infinity : g * (R[j + 1] - R[j]) * DZ / (RHO0 * dv2);
  }
  function gradientRi() {
    for (let j = 0; j < NZ - 1; j++) rgAt(j);
    for (let it = 0; it < 3000; it++) {
      let j = -1, r = RG_CRIT;
      for (let k = 0; k < NZ - 1; k++) if (rg[k] < r) { r = rg[k]; j = k; }
      if (j < 0) return;
      // partial mixing of the two levels so that Ri rises just above the critical value (PWP)
      const rnew = RG_CRIT + (0.02 + (RG_CRIT - r) / 2) / 5, f = Math.min(1, 1 - r / rnew);
      for (const x of [T, Sa, U, V]) { const d = (x[j + 1] - x[j]) * f / 2; x[j + 1] -= d; x[j] += d; }
      setRho(j); setRho(j + 1);
      if (j > 0) rgAt(j - 1);
      rgAt(j);
      if (j < NZ - 2) rgAt(j + 1);
    }
  }

  function step() {
    const qsw = shortwave(time + DT / 2), c = DT / (RHO0 * CP * DZ);
    for (let k = 0; k < NZ; k++) T[k] += qsw * absorb[k] * c;
    T[0] -= P.cool * c;
    Sa[0] -= Sa[0] * (P.rain / 1000 / 86400) * DT / DZ;
    for (let k = 0; k < NZ; k++) T[k] = Math.max(T[k], -0.054 * Sa[k]); // no sea ice: hold at the freezing point
    for (let k = 0; k < NZ; k++) setRho(k);
    removeStaticInstability();
    const m = mixedLevels(), tau = RHO_AIR * CD * P.wind * P.wind, a = -fCor() * DT;
    rotate(a / 2);
    const du = tau * DT / (RHO0 * m * DZ); // wind blows toward the east (+u)
    for (let k = 0; k < m; k++) U[k] += du;
    rotate(a / 2);
    bulkRi(m);
    gradientRi();
    time += DT;
  }

  function reset(name) {
    const fn = PROFILES[name] || PROFILES.summer;
    for (let k = 0; k < NZ; k++) {
      const [t, s] = fn((k + 0.5) * DZ);
      T[k] = t; Sa[k] = s; U[k] = 0; V[k] = 0; setRho(k);
    }
    removeStaticInstability();
    T0.set(T); S0.set(Sa); R0.set(R);
    time = 0;
  }

  // diagnostics
  const zc = k => (k + 0.5) * DZ;
  function mld() { // depth where σt first exceeds the surface value by 0.03 kg/m³
    const lim = R[0] + 0.03;
    for (let k = 1; k < NZ; k++) if (R[k] > lim) return zc(k - 1) + (lim - R[k - 1]) / (R[k] - R[k - 1]) * DZ;
    return null;
  }
  function maxN2() {
    let best = 0, at = 0;
    for (let k = 0; k < NZ - 1; k++) { const n2 = g / RHO0 * (R[k + 1] - R[k]) / DZ; if (n2 > best) { best = n2; at = (k + 1) * DZ; } }
    return [best, at];
  }
  function thermocline() {
    let best = 0, at = 0;
    for (let k = 0; k < NZ - 1; k++) { const d = (T[k] - T[k + 1]) / DZ; if (d > best) { best = d; at = (k + 1) * DZ; } }
    return best >= 0.02 ? [best, at] : null;
  }
  /* ---------- end model ---------- */

  /* ---------- page wiring ---------- */
  const q = s => root.querySelector(s);
  const cv = q(".tank__cv"), ctx = cv.getContext("2d");
  const ui = {
    profile: q("#st-profile"), sun: q("#st-sun"), day: q("#st-day"), cool: q("#st-cool"), wind: q("#st-wind"),
    rain: q("#st-rain"), lat: q("#st-lat"), speed: q("#st-speed"),
    play: q("[data-st-play]"), restart: q("[data-st-restart]"),
  };
  const out = name => q(`[data-st="${name}"]`);
  const fmt = (v, d = 1) => v.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });
  const SUP = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  const sci = x => { const e = Math.floor(Math.log10(x)), m = x / 10 ** e; return `${fmt(m, 1)} × 10${String(e).replace(/./g, c => SUP[c])}`; };
  const DIRS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

  let running = true, speed = 6, profile = "summer", acc = 0, mldLog = [], stopMsg = "";
  // axis ranges only grow during a run, so the plots do not jump about
  const rng = { T: null, S: null, D: null };
  function grow(key, lo, hi, pad, minW) {
    let a = lo - pad, b = hi + pad;
    if (b - a < minW) { const c = (a + b) / 2; a = c - minW / 2; b = c + minW / 2; }
    const r = rng[key];
    if (!r) { rng[key] = [Math.floor(a), Math.ceil(b)]; return; }
    if (lo < r[0] + pad / 4) r[0] = Math.floor(lo - pad);
    if (hi > r[1] - pad / 4) r[1] = Math.ceil(hi + pad);
  }
  const minmax = a => { let lo = Infinity, hi = -Infinity; for (const x of a) { if (x < lo) lo = x; if (x > hi) hi = x; } return [lo, hi]; };
  function ranges() {
    const [tl, th] = minmax(T), [sl, sh] = minmax(Sa), [rl, rh] = minmax(R);
    grow("T", tl, th, 1, 4); grow("S", sl, sh, 0.3, 1); grow("D", rl - 1000, rh - 1000, 0.3, 1);
  }
  function restart() {
    reset(profile); rng.T = rng.S = rng.D = null;
    const [tl, th] = minmax(T); rng.T = [Math.floor(tl - 1), Math.ceil(th + 4)];
    ranges(); acc = 0; mldLog = []; stopMsg = "";
    readouts();
  }

  /* ---------- colour ---------- */
  const RDBU = ["#053061", "#2166ac", "#4393c3", "#92c5de", "#d1e5f0", "#f7f7f7", "#fddbc7", "#f4a582", "#d6604d", "#b2182b", "#67001f"]
    .map(h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)));
  function rdbu(f) {
    f = Math.min(1, Math.max(0, f)) * 10;
    const i = Math.min(9, Math.floor(f)), w = f - i, a = RDBU[i], b = RDBU[i + 1];
    return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * w)).join(",")})`;
  }

  /* ---------- drawing ---------- */
  const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";
  const INK = "#0B1B33", INK2 = "#4A5A70", LINE = "#DCE3EB";
  let W = 0, Hc = 0, dpr = 1, L = null;
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth;
    const narrow = W < 560;
    Hc = poster ? 440 : narrow ? 690 : Math.round(Math.min(500, Math.max(400, W * 0.55)));
    cv.style.height = Hc + "px"; cv.width = W * dpr; cv.height = Hc * dpr;
    layout(narrow);
    draw();
  }
  function layout(narrow) {
    const HT = 62, BOT = 14, AX = 46, sw = narrow ? 56 : Math.round(Math.min(120, Math.max(70, W * 0.12)));
    const cb = { w: 10, lab: 30 };
    if (!narrow) {
      const top = HT, h = Hc - HT - BOT, x0 = AX, xc = x0 + sw + 10, xp = xc + cb.w + cb.lab + 18;
      const pw = (W - xp - 8 - 2 * 18) / 3;
      L = { rows: [{ top, h }], strip: { x: x0, w: sw, row: 0 }, cbar: { x: xc, w: cb.w, row: 0 },
        plots: ["T", "S", "D"].map((key, i) => ({ key, x: xp + i * (pw + 18), w: pw, row: 0 })), HT };
    } else {
      const h = (Hc - 2 * HT - 2 * BOT - 8) / 2, r0 = { top: HT, h }, r1 = { top: HT + h + BOT + 8 + HT, h };
      const x0 = AX, xc = x0 + sw + 8, xp = xc + cb.w + cb.lab + 12;
      const pw2 = (W - x0 - 8 - 16) / 2;
      L = { rows: [r0, r1], strip: { x: x0, w: sw, row: 0 }, cbar: { x: xc, w: cb.w, row: 0 },
        plots: [{ key: "T", x: xp, w: W - xp - 8, row: 0 }, { key: "S", x: x0, w: pw2, row: 1 }, { key: "D", x: x0 + pw2 + 16, w: pw2, row: 1 }], HT };
    }
  }
  function niceTicks(lo, hi, maxN) {
    const span = hi - lo;
    const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20].find(s => span / s <= maxN) || 50;
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(3));
    return { ticks: out, dec: step < 1 ? 1 : 0 };
  }
  const PLOT = {
    T: { title: "Temperature (°C)", data: () => T, init: T0, col: "#b2182b", off: 0 },
    S: { title: "Salinity", data: () => Sa, init: S0, col: "#2166ac", off: 0 },
    D: { title: "Density σt (kg/m³)", data: () => R, init: R0, col: "#041E42", off: 1000 },
  };

  function draw() {
    if (!L) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, Hc);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, Hc);
    const md = mld();
    const yOf = (row, z) => L.rows[row].top + z / (NZ * DZ) * L.rows[row].h;
    const depthStep = L.rows[0].h > 300 ? 25 : 50;

    // depth axes (one per row), shared by the strip and the profiles
    L.rows.forEach((r, ri) => {
      ctx.font = `400 11px ${MONO}`; ctx.fillStyle = INK2; ctx.textAlign = "right"; ctx.textBaseline = "middle";
      for (let z = 0; z <= NZ; z += depthStep) {
        if (depthStep === 25 && z % 50 && L.rows[0].h < 360) continue;
        ctx.fillText(String(z), 40, yOf(ri, z));
      }
      ctx.save(); ctx.translate(11, r.top + r.h / 2); ctx.rotate(-Math.PI / 2);
      ctx.font = `500 11px ${SANS}`; ctx.textAlign = "center"; ctx.fillText("Depth (m)", 0, 0); ctx.restore();
    });

    // water-column strip coloured by temperature
    const st = L.strip, r0 = L.rows[st.row], [tlo, thi] = rng.T;
    for (let k = 0; k < NZ; k++) {
      ctx.fillStyle = rdbu((T[k] - tlo) / (thi - tlo));
      const y = yOf(0, k * DZ), y1 = yOf(0, (k + 1) * DZ);
      ctx.fillRect(st.x, Math.floor(y), st.w, Math.ceil(y1) - Math.floor(y));
    }
    ctx.strokeStyle = INK2; ctx.lineWidth = 1; ctx.strokeRect(st.x + 0.5, r0.top + 0.5, st.w - 1, r0.h - 1);
    ctx.strokeStyle = INK2; ctx.beginPath();
    for (let z = 0; z <= NZ; z += depthStep) { const y = Math.round(yOf(0, z)) + 0.5; ctx.moveTo(st.x - 4, y); ctx.lineTo(st.x, y); }
    ctx.stroke();

    // colour bar
    const cb = L.cbar;
    for (let i = 0; i < r0.h; i++) { ctx.fillStyle = rdbu(1 - i / r0.h); ctx.fillRect(cb.x, r0.top + i, cb.w, 1.5); }
    ctx.strokeStyle = INK2; ctx.strokeRect(cb.x + 0.5, r0.top + 0.5, cb.w - 1, r0.h - 1);
    const ct = niceTicks(tlo, thi, Math.max(3, Math.floor(r0.h / 40)));
    ctx.font = `400 11px ${MONO}`; ctx.fillStyle = INK2; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.beginPath();
    for (const v of ct.ticks) {
      const y = Math.round(r0.top + (thi - v) / (thi - tlo) * r0.h) + 0.5;
      ctx.moveTo(cb.x + cb.w, y); ctx.lineTo(cb.x + cb.w + 3, y);
      ctx.fillText(fmt(v, ct.dec), cb.x + cb.w + 5, y);
    }
    ctx.stroke();
    ctx.font = `500 11px ${SANS}`; ctx.textBaseline = "alphabetic"; ctx.fillText("°C", cb.x, r0.top - 8);

    // sun and wind indicators above the water column
    const qsw = shortwave(time), hx = st.x + 8;
    ctx.lineWidth = 1.2; ctx.strokeStyle = INK;
    ctx.beginPath(); ctx.arc(hx, 16, 6, 0, Math.PI * 2);
    ctx.fillStyle = qsw > 0 ? "#FCD34D" : "#ffffff"; ctx.fill(); ctx.stroke();
    if (qsw > 0) {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.moveTo(hx + 8.5 * Math.cos(a), 16 + 8.5 * Math.sin(a)); ctx.lineTo(hx + 11 * Math.cos(a), 16 + 11 * Math.sin(a)); }
      ctx.stroke();
    }
    ctx.fillStyle = INK; ctx.font = `400 11px ${MONO}`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(`${Math.round(qsw)} W/m²`, hx + 16, 16);
    const wl = Math.min(40, 10 + P.wind * 1.2), wy = 40;
    if (P.wind > 0) {
      ctx.beginPath(); ctx.moveTo(hx - 6, wy); ctx.lineTo(hx - 6 + wl, wy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(hx - 6 + wl + 1, wy); ctx.lineTo(hx - 6 + wl - 5, wy - 3.5); ctx.lineTo(hx - 6 + wl - 5, wy + 3.5); ctx.closePath();
      ctx.fillStyle = INK; ctx.fill();
    }
    ctx.fillText(P.wind > 0 ? `${P.wind} m/s` : "Calm", hx + Math.max(16, wl), wy);

    // profile plots
    for (const p of L.plots) {
      const def = PLOT[p.key], r = L.rows[p.row], [lo, hi] = rng[p.key];
      const xOf = v => p.x + (v - def.off - lo) / (hi - lo) * p.w;
      ctx.fillStyle = "#F5F7FA"; ctx.fillRect(p.x, r.top, p.w, r.h);
      const tk = niceTicks(lo, hi, Math.max(3, Math.floor(p.w / 45)));
      ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.beginPath();
      for (const v of tk.ticks) { const x = Math.round(p.x + (v - lo) / (hi - lo) * p.w) + 0.5; ctx.moveTo(x, r.top); ctx.lineTo(x, r.top + r.h); }
      for (let z = depthStep; z < NZ; z += depthStep) { const y = Math.round(yOf(p.row, z)) + 0.5; ctx.moveTo(p.x, y); ctx.lineTo(p.x + p.w, y); }
      ctx.stroke();
      ctx.strokeStyle = INK2; ctx.strokeRect(p.x + 0.5, r.top + 0.5, p.w - 1, r.h - 1);
      ctx.fillStyle = INK2; ctx.font = `400 11px ${MONO}`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      ctx.beginPath();
      for (const v of tk.ticks) {
        const x = Math.round(p.x + (v - lo) / (hi - lo) * p.w) + 0.5;
        ctx.moveTo(x, r.top); ctx.lineTo(x, r.top - 3);
        ctx.fillText(fmt(v, tk.dec), Math.min(p.x + p.w - 10, Math.max(p.x + 10, x)), r.top - 7);
      }
      ctx.stroke();
      ctx.fillStyle = INK; ctx.font = `600 11.5px ${SANS}`; ctx.textAlign = "left";
      ctx.fillText(def.title, p.x, r.top - 30);
      // starting profile (thin grey) and current profile
      const line = (arr, col, lw) => {
        ctx.save(); ctx.beginPath(); ctx.rect(p.x, r.top, p.w, r.h); ctx.clip();
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = "round"; ctx.beginPath();
        for (let k = 0; k < NZ; k++) {
          const x = xOf(arr[k]);
          if (k) ctx.lineTo(x, yOf(p.row, k * DZ)); else ctx.moveTo(x, r.top);
          ctx.lineTo(x, yOf(p.row, (k + 1) * DZ));
        }
        ctx.stroke(); ctx.restore();
      };
      line(def.init, "#9AA8B8", 1);
      line(def.data(), def.col, 2);
    }

    // mixed-layer depth across every panel
    if (md !== null) {
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
      const spans = [{ x: st.x, w: st.w, row: 0 }, ...L.plots];
      ctx.beginPath();
      for (const s of spans) { const y = Math.round(yOf(s.row, md)) + 0.5; ctx.moveTo(s.x, y); ctx.lineTo(s.x + s.w, y); }
      ctx.stroke(); ctx.restore();
      const p = L.plots[0], y = yOf(p.row, md), lab = `Mixed layer ${fmt(md, md < 10 ? 1 : 0)} m`;
      ctx.font = `500 11px ${SANS}`; ctx.textAlign = "right"; ctx.textBaseline = y > L.rows[0].top + L.rows[0].h - 20 ? "bottom" : "top";
      const tx = p.x + p.w - 5, ty = y + (ctx.textBaseline === "top" ? 3 : -3), tw = ctx.measureText(lab).width;
      ctx.fillStyle = "rgba(245,247,250,.9)"; ctx.fillRect(tx - tw - 3, ctx.textBaseline === "top" ? ty - 1 : ty - 14, tw + 6, 15);
      ctx.fillStyle = INK; ctx.fillText(lab, tx, ty);
    }
  }

  /* ---------- readouts ---------- */
  function elapsed() {
    const h = Math.round(time / 3600), d = Math.floor(h / 24), hh = h % 24;
    return `${d} ${d === 1 ? "day" : "days"} ${hh} h`;
  }
  function readouts() {
    const md = mld(), [n2, n2z] = maxN2(), tc = thermocline(), fc = fCor();
    const clock = localHour(time), hh = Math.floor(clock + 1e-6), mm = Math.round((clock - hh) * 60) % 60;
    out("time").textContent = elapsed() + (P.day ? `, local time ${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` : "");
    out("sst").textContent = `${fmt(T[0], 2)} °C`;
    out("mld").textContent = md === null ? "Mixed to the bottom (200 m)" : `${fmt(md, md < 10 ? 1 : 0)} m`;
    out("t100").textContent = `${fmt((T[99] + T[100]) / 2, 2)} °C`;
    out("drho").textContent = `${fmt(R[NZ - 1] - R[0], 2)} kg/m³`;
    out("n2").textContent = n2 > 1e-7 ? `${sci(n2)} s⁻² at ${Math.round(n2z)} m` : "None: the column is mixed";
    out("tc").textContent = tc ? `${Math.round(tc[1])} m (${fmt(tc[0], 2)} °C per metre)` : "None";
    const sp = Math.hypot(U[0], V[0]);
    out("cur").textContent = sp < 0.005 ? "Still" : `${fmt(sp, 2)} m/s toward the ${DIRS[Math.round(((Math.atan2(U[0], V[0]) * 180 / Math.PI + 360) % 360) / 45) % 8]}`;
    out("ip").textContent = `${fmt(2 * Math.PI / fc / 3600, 1)} h`;

    // live sentence: trend of the mixed layer over the last 6 simulated hours
    const now = md === null ? NZ : md;
    const past = mldLog.length ? mldLog[0][1] : now, d = now - past;
    const trend = time < 3600 ? "" : d > 1.5 ? ", deepening" : d < -1.5 ? ", getting shallower" : ", steady";
    const net = shortwave(time) - P.cool;
    out("note").textContent = stopMsg || `After ${elapsed()}: mixed layer ${md === null ? "reaches the bottom" : fmt(md, md < 10 ? 1 : 0) + " m deep"}${trend}; surface ${fmt(T[0], 1)} °C; ` +
      (Math.abs(net) < 1 ? "no net surface heat flux." : `the sea is ${net > 0 ? "gaining" : "losing"} ${Math.round(Math.abs(net))} W/m² of heat.`);
  }

  /* ---------- loop ---------- */
  let last = 0, visible = true, lastNote = 0;
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (running && visible && dt) {
      acc += dt * speed * 3600;
      let n = 0;
      while (acc >= DT && n < 40) {
        step(); acc -= DT; n++;
        const md = mld();
        mldLog.push([time, md === null ? NZ : md]);
        while (mldLog.length && mldLog[0][0] < time - 6 * 3600) mldLog.shift();
        if (T[0] > 35) { stopMsg = "Paused: the surface passed 35 °C. With little wind, the heat stays in the top metres. Add wind or cooling, then press Play."; ui.play.click(); break; }
      }
      if (n >= 40) acc = 0;
      if (n) { ranges(); if (now - lastNote > 150) { readouts(); lastNote = now; } }
    }
    if (visible) draw();
    requestAnimationFrame(frame);
  }

  /* ---------- controls ---------- */
  function readUI() {
    P.sun = +ui.sun.value; P.day = ui.day.checked; P.cool = +ui.cool.value; P.wind = +ui.wind.value;
    P.rain = +ui.rain.value; P.lat = +ui.lat.value; speed = +ui.speed.value;
    q('[data-v="sun"]').textContent = `${P.sun} W/m²`;
    q('[data-v="cool"]').textContent = `${P.cool} W/m²`;
    q('[data-v="wind"]').textContent = `${P.wind} m/s`;
    q('[data-v="rain"]').textContent = `${P.rain} mm/day`;
    q('[data-v="lat"]').textContent = `${P.lat}° N`;
  }
  function setPlaying(on) {
    running = on; ui.play.textContent = on ? "Pause" : "Play"; ui.play.setAttribute("aria-pressed", String(!on));
    if (on) stopMsg = "";
  }
  root.querySelectorAll(".tank__ctrl input, #st-speed").forEach(el => el.addEventListener("input", () => { readUI(); readouts(); draw(); }));
  ui.profile.addEventListener("input", () => { profile = ui.profile.value; restart(); draw(); });
  ui.play.addEventListener("click", () => { setPlaying(!running); readouts(); });
  ui.restart.addEventListener("click", () => { restart(); setPlaying(true); draw(); });

  // ready-made experiments
  document.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
    const p = JSON.parse(b.dataset.preset);
    const set = (el, v) => { if (v != null) el.value = v; };
    set(ui.profile, p.profile); set(ui.sun, p.sun); set(ui.cool, p.cool); set(ui.wind, p.wind);
    set(ui.rain, p.rain); set(ui.lat, p.lat); set(ui.speed, p.speed);
    ui.day.checked = !!p.day;
    profile = ui.profile.value;
    readUI(); restart(); setPlaying(true); draw();
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  new ResizeObserver(size).observe(cv);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; last = 0; }).observe(cv);
  document.addEventListener("visibilitychange", () => { last = 0; });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(false);

  profile = ui.profile.value;
  readUI(); restart(); size(); requestAnimationFrame(frame);
})();
