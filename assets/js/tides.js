/* TeriLabs Virtual Lab: tides.
   Mode "moon": the equilibrium tide at one observer,
     eta = Am[(3/2)cos^2(psi_m) - 1/2] + 0.46 Am[(3/2)cos^2(psi_s) - 1/2]   (cm)
     cos(psi) = sin(lat) sin(dec) + cos(lat) cos(dec) cos(H)
   seen in a frame where the Sun direction is fixed: the Earth turns once per solar day,
   the Moon goes round once per synodic month, so the Moon's hour angle repeats every 24.84 h.
   Mode "harm": harmonic synthesis, eta = sum A_i cos(w_i t - g_i), five constituents.
   Time t is in days. Day 0 is noon on the day of a new Moon. */
(() => {
  const root = document.querySelector("[data-tank]");
  if (!root) return;
  if (location.hash === "#poster") document.documentElement.classList.add("wt-poster");

  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const SYN = 29.530589, TROP = 27.321582, AM = 27, SUN = 0.46, DAYS = 30, DMOON = 23;
  const LDAY = 1 / (1 - 1 / SYN); // lunar day in solar days: 1.0350 d = 24.84 h
  const CONS = [ // name, period (h), phase g (rad, illustrative)
    ["M2", 12.4206012, 0.0], ["S2", 12.0, 0.6], ["N2", 12.65834751, -0.5],
    ["K1", 23.93447213, 0.3], ["O1", 25.81933871, -0.2],
  ].map(([n, T, g]) => ({ n, T, w: TAU * 24 / T, g, semi: T < 13 })); // w in rad per day
  const PLACES = { // approximate amplitudes (m)
    ne: { M2: 1.37, S2: 0.22, N2: 0.31, K1: 0.14, O1: 0.11 },
    pnw: { M2: 1.07, S2: 0.26, N2: 0.21, K1: 0.83, O1: 0.45 },
    gulf: { M2: 0.03, S2: 0.01, N2: 0.01, K1: 0.17, O1: 0.17 },
    fundy: { M2: 5.0, S2: 0.8, N2: 1.0, K1: 0.15, O1: 0.12 },
  };

  const cv = root.querySelector(".tank__cv"), ctx = cv.getContext("2d");
  const q = s => root.querySelector(s);
  const ui = {
    mode: q("#td-mode"), lat: q("#td-lat"), sun: q("#td-sun"), decl: q("#td-decl"), sdec: q("#td-sdec"),
    place: q("#td-place"), speed: q("#td-speed"),
    play: q("[data-td-play]"), restart: q("[data-td-restart]"),
  };
  CONS.forEach(c => { ui[c.n] = q("#td-" + c.n); });
  const out = name => q(`[data-td="${name}"]`);

  const S = { mode: "moon", lat: 45, sun: true, decl: true, sdec: 0, speed: 0.25, A: { ...PLACES.ne } };
  let t = 0, running = true;

  /* ---------- physics ---------- */
  const P2 = c => 1.5 * c * c - 0.5;
  const moonAngle = tt => TAU * tt / SYN;                         // Moon's direction, from the Sun direction (counterclockwise)
  const moonDec = tt => S.decl ? DMOON * Math.sin(TAU * tt / TROP) : 0; // degrees
  const cosPsi = (phi, dec, H) => Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H);
  function eqParts(tt) { // [moon, sun] in cm at the observer
    const phi = S.lat * RAD;
    const Hm = TAU * tt - moonAngle(tt), Hs = TAU * tt; // observer's meridian minus the body's direction
    const m = AM * P2(cosPsi(phi, moonDec(tt) * RAD, Hm));
    const s = S.sun ? SUN * AM * P2(cosPsi(phi, S.sdec * RAD, Hs)) : 0;
    return [m, s];
  }
  const eqTide = tt => { const [m, s] = eqParts(tt); return m + s; };
  // ocean surface around the equator at angle th (from the Sun direction), for the drawing
  function equatorTide(th, tt) {
    const am = moonAngle(tt);
    let e = AM * P2(Math.cos(moonDec(tt) * RAD) * Math.cos(th - am));
    if (S.sun) e += SUN * AM * P2(Math.cos(S.sdec * RAD) * Math.cos(th));
    return e;
  }
  function harm(tt, which) { // metres; which: undefined = all, "semi", "diu"
    let e = 0;
    for (const c of CONS) {
      if (which === "semi" && !c.semi) continue;
      if (which === "diu" && c.semi) continue;
      const A = S.A[c.n];
      if (A) e += A * Math.cos(c.w * tt - c.g);
    }
    return e;
  }
  const level = tt => S.mode === "moon" ? eqTide(tt) : harm(tt);

  // sampled 30-day series, rebuilt when settings change
  const NS = DAYS * 96, DT = DAYS / NS;
  let ser = new Float32Array(NS + 1), smin = 0, smax = 0;
  function rebuild() {
    smin = Infinity; smax = -Infinity;
    for (let i = 0; i <= NS; i++) { const v = level(i * DT); ser[i] = v; if (v < smin) smin = v; if (v > smax) smax = v; }
    if (S.mode === "harm") harmStats();
  }

  // local highs and lows of f over [a, b], sampled every 5 minutes and refined with a parabola
  function extrema(f, a, b) {
    const h = 5 / 1440, n = Math.ceil((b - a) / h), res = [];
    let y0 = f(a - h), y1 = f(a);
    for (let i = 0; i <= n; i++) {
      const x = a + i * h, y2 = f(x + h);
      const hi = y1 > y0 && y1 >= y2, lo = y1 < y0 && y1 <= y2;
      if (hi || lo) {
        const d = y0 - 2 * y1 + y2, off = d ? 0.5 * (y0 - y2) / d : 0;
        res.push({ t: x + off * h, v: y1 - 0.25 * (y0 - y2) * off, hi });
      }
      y0 = y1; y1 = y2;
    }
    return res;
  }

  /* ---------- readouts ---------- */
  const fmt = (v, d = 1) => v.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });
  const sgn = (v, d = 1) => (v >= 0 ? "+" : "−") + fmt(Math.abs(v), d);
  const PHASES = ["New Moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full Moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  const phaseName = tt => PHASES[Math.floor(((tt / SYN) % 1 + 1 / 16) * 8) % 8];
  const clock = tt => { const m = Math.round((((tt + 0.5) % 1 + 1) % 1) * 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

  function moonReadouts() {
    const age = ((t % SYN) + SYN) % SYN;
    out("phase").textContent = `${phaseName(t)}, ${Math.round((1 - Math.cos(TAU * age / SYN)) / 2 * 100)}% lit, ${fmt(age)} days old`;
    if (!S.sun) out("spring").textContent = "None: without the Sun there is no spring–neap cycle";
    else {
      const half = SYN / 2, d = half - (age % half), toFull = age < half;
      out("spring").textContent = d < 0.5 || d > half - 0.5 ? `Now (${age < 1 || age > SYN - 1 ? "new" : "full"} Moon)` :
        `In ${fmt(d)} days, at ${toFull ? "full" : "new"} Moon`;
    }
    const a = t - LDAY / 2, b = t + LDAY / 2, ex = extrema(eqTide, a, b);
    let lo = Infinity, hi = -Infinity;
    for (let x = a; x <= b; x += 5 / 1440) { const v = eqTide(x); if (v < lo) lo = v; if (v > hi) hi = v; }
    out("range").textContent = `${fmt(hi - lo)} cm`;
    const highs = ex.filter(e => e.hi);
    if (highs.length < 2) out("ineq").textContent = "One high tide a day";
    else {
      let best = 0;
      for (let i = 1; i < highs.length - 1; i++) if (Math.abs((highs[i].t + highs[i + 1].t) / 2 - t) < Math.abs((highs[best].t + highs[best + 1].t) / 2 - t)) best = i;
      const d = Math.abs(highs[best].v - highs[best + 1].v);
      out("ineq").textContent = d < 0.5 ? "Under 0.5 cm: the two high tides are nearly equal" : `${fmt(d)} cm between the two high tides`;
    }
    out("lday").textContent = `${fmt(LDAY * 24, 2)} h (lunar day)`;
    out("note").textContent = `Day ${fmt(t)}, ${clock(t)} solar time. Sea level at the observer ${sgn(eqTide(t))} cm. ` +
      `Moon's declination ${sgn(moonDec(t), 0)}°.`;
  }

  let harmMaxRange = 0;
  function harmStats() {
    const ex = extrema(harm, 0, DAYS);
    harmMaxRange = 0;
    for (let i = 1; i < ex.length; i++) if (ex[i].hi !== ex[i - 1].hi) harmMaxRange = Math.max(harmMaxRange, Math.abs(ex[i].v - ex[i - 1].v));
  }
  function harmReadouts(full) {
    if (full) {
      const A = S.A, den = A.M2 + A.S2, F = den > 0 ? (A.K1 + A.O1) / den : Infinity;
      out("F").textContent = isFinite(F) ? fmt(F, 2) : "No semidiurnal constituents";
      out("type").textContent = F < 0.25 ? "Semidiurnal: two nearly equal tides a day" :
        F < 1.5 ? "Mixed, mainly semidiurnal" : F <= 3 ? "Mixed, mainly diurnal" : "Diurnal: one tide a day";
      const sn = 1 / (1 / CONS[1].T - 1 / CONS[0].T) / 24;
      out("sn").textContent = A.M2 > 0 && A.S2 > 0 ? `${fmt(sn, 2)} days` : "None: needs both M2 and S2";
      out("maxr").textContent = `${fmt(harmMaxRange, 2)} m`;
    }
    const nx = extrema(harm, t + 2 / 1440, t + 1.2).find(e => e.hi && e.t > t);
    out("note").textContent = `Day ${fmt(t)}: sea level ${sgn(harm(t), 2)} m.` +
      (nx ? ` Next high tide in ${fmt((nx.t - t) * 24)} h, at ${sgn(nx.v, 2)} m.` : "");
  }
  let lastRead = 0;
  function readouts(force) {
    const now = performance.now();
    if (!force && now - lastRead < 120) return;
    lastRead = now;
    if (S.mode === "moon") moonReadouts(); else harmReadouts(force);
  }

  /* ---------- drawing helpers ---------- */
  const C = { navy: "#041E42", blue: "#0B6FB8", cyan: "#03C0FD", yellow: "#FCD34D", ink: "#0B1B33", ink2: "#4A5A70", line: "#DCE3EB", off: "#F5F7FA", water: "#2a83c4", deep: "#0a2f5c" };
  const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";
  let W = 0, Hc = 0, dpr = 1, wide = true, plots = [];
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth; wide = W >= 620;
    if (S.mode === "moon") Hc = wide ? Math.round(Math.min(440, Math.max(300, W * 0.42))) : Math.round(W * 0.92 + 230);
    else Hc = wide ? Math.round(Math.min(480, Math.max(360, W * 0.5))) : 470;
    cv.style.height = Hc + "px"; cv.width = W * dpr; cv.height = Hc * dpr;
  }
  function niceStep(span, n) {
    const raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }
  // axes with ticks; returns mapping functions
  function axes(r, x0, x1, xStep, y0, y1, yUnit, title, sub) {
    const L = r.x + 44, R = r.x + r.w - 10, T = r.y + (sub ? 50 : 26), B = r.y + r.h - 28;
    const X = v => L + (v - x0) / (x1 - x0) * (R - L), Y = v => B - (v - y0) / (y1 - y0) * (B - T);
    ctx.fillStyle = "#fff"; ctx.fillRect(L, T, R - L, B - T);
    ctx.lineWidth = 1; ctx.font = `500 10.5px ${MONO}`; ctx.fillStyle = C.ink2;
    const ys = niceStep(y1 - y0, (B - T) > 150 ? 5 : 3);
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let v = Math.ceil(y0 / ys) * ys; v <= y1 + 1e-9; v += ys) {
      const y = Math.round(Y(v)) + .5;
      ctx.strokeStyle = Math.abs(v) < 1e-9 ? "#b8c4d1" : C.line;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke();
      const vv = Math.abs(v) < ys * 1e-6 ? 0 : v;
      ctx.fillText(fmt(vv, ys < 0.1 ? 2 : ys < 1 ? 1 : 0).replace("-", "−"), L - 6, y);
    }
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (let v = Math.ceil(x0 / xStep - 1e-9) * xStep; v <= x1 + 1e-9; v += xStep) {
      const x = Math.round(X(v)) + .5;
      ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, B); ctx.stroke();
      ctx.strokeStyle = C.ink2; ctx.beginPath(); ctx.moveTo(x, B); ctx.lineTo(x, B + 4); ctx.stroke();
      ctx.fillText(fmt(Math.abs(v) < 1e-9 ? 0 : v, xStep < 1 ? 1 : 0), x, B + 6);
    }
    ctx.strokeStyle = "#9fb0c2"; ctx.strokeRect(L + .5, T + .5, R - L - 1, B - T - 1);
    ctx.font = `500 11px ${SANS}`; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = C.ink;
    ctx.fillText(title, L, r.y + 14);
    if (sub) { ctx.fillStyle = C.ink2; ctx.fillText(sub, L, r.y + 29); }
    ctx.fillStyle = C.ink2; ctx.textAlign = "right"; ctx.fillText("days", R, B + 24);
    ctx.save(); ctx.translate(r.x + 10, (T + B) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center"; ctx.fillText(yUnit, 0, 0); ctx.restore();
    return { X, Y, L, R, T, B, x0, x1 };
  }
  function line(f, ax, color, width, dash) {
    const n = Math.max(2, Math.round((ax.R - ax.L) * 1.5));
    ctx.save(); ctx.beginPath(); ctx.rect(ax.L, ax.T, ax.R - ax.L, ax.B - ax.T); ctx.clip();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = "round"; if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const x = ax.x0 + (ax.x1 - ax.x0) * i / n, y = ax.Y(f(x)); i ? ctx.lineTo(ax.X(x), y) : ctx.moveTo(ax.X(x), y); }
    ctx.stroke(); ctx.restore();
  }
  const fromSeries = x => { const u = Math.min(NS, Math.max(0, x / DT)), i = Math.min(NS - 1, Math.floor(u)), f = u - i; return ser[i] * (1 - f) + ser[i + 1] * f; };
  function cursor(ax, val) {
    const x = Math.round(ax.X(t)) + .5;
    ctx.strokeStyle = C.navy; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, ax.T); ctx.lineTo(x, ax.B); ctx.stroke();
    ctx.fillStyle = C.yellow; ctx.strokeStyle = C.navy; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, ax.Y(val), 4.5, 0, TAU); ctx.fill(); ctx.stroke();
  }
  function moonGlyph(cx, cy, r, e, litColor = "#f4f1e8", darkColor = "#4a5a70") {
    // Moon as seen from the northern hemisphere at elongation e (0 = new)
    e = ((e % TAU) + TAU) % TAU;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fillStyle = darkColor; ctx.fill(); ctx.clip();
    ctx.fillStyle = litColor; ctx.beginPath();
    if (e < Math.PI) ctx.arc(cx, cy, r, -Math.PI / 2, Math.PI / 2); else ctx.arc(cx, cy, r, Math.PI / 2, Math.PI * 1.5);
    ctx.fill();
    const rx = r * Math.abs(Math.cos(e));
    ctx.fillStyle = Math.cos(e) > 0 ? darkColor : litColor;
    ctx.beginPath(); ctx.ellipse(cx, cy, Math.max(0.01, rx), r, 0, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.ink2; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  }
  function arrow(x0, y0, x1, y1) {
    const a = Math.atan2(y1 - y0, x1 - x0);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - 8 * Math.cos(a - 0.4), y1 - 8 * Math.sin(a - 0.4));
    ctx.lineTo(x1 - 8 * Math.cos(a + 0.4), y1 - 8 * Math.sin(a + 0.4)); ctx.closePath(); ctx.fill();
  }

  /* ---------- mode 1: Moon, Sun and Earth ---------- */
  function drawOrbit(r) {
    const P = Math.min(r.w, r.h), cx = r.x + P * 0.46, cy = r.y + r.h / 2;
    ctx.fillStyle = C.off; ctx.fillRect(r.x, r.y, r.w, r.h);
    const R = P * 0.17, Rs = R * 0.8, orbit = P * 0.37, ex = 0.13 * R / AM;
    // Moon's orbit and the line to the Moon
    const am = moonAngle(t), mx = cx + orbit * Math.cos(am), my = cy - orbit * Math.sin(am);
    ctx.strokeStyle = "#b8c4d1"; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.arc(cx, cy, orbit, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(mx, my); ctx.stroke();
    ctx.setLineDash([]);
    // ocean: the equilibrium surface around the equator, exaggerated
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const th = TAU * i / 180, rr = R + ex * equatorTide(th, t);
      const x = cx + rr * Math.cos(th), y = cy - rr * Math.sin(th);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath(); ctx.fillStyle = C.water; ctx.fill();
    ctx.strokeStyle = C.deep; ctx.lineWidth = 1; ctx.stroke();
    // undisturbed sea level
    ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    // solid Earth
    ctx.fillStyle = "#d9d3c4"; ctx.beginPath(); ctx.arc(cx, cy, Rs, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#8a8170"; ctx.lineWidth = 1; ctx.stroke();
    // night side (away from the Sun, on the left)
    ctx.fillStyle = "rgba(4,30,66,.28)";
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, Math.PI / 2, Math.PI * 1.5); ctx.closePath();
    ctx.save(); ctx.beginPath();
    for (let i = 0; i <= 180; i++) { const th = TAU * i / 180, rr = R + ex * equatorTide(th, t); i ? ctx.lineTo(cx + rr * Math.cos(th), cy - rr * Math.sin(th)) : ctx.moveTo(cx + rr * Math.cos(th), cy - rr * Math.sin(th)); }
    ctx.closePath(); ctx.clip();
    ctx.fillRect(cx - R * 1.3, cy - R * 1.3, R * 1.3, R * 2.6);
    ctx.restore();
    // observer's latitude circle and meridian, turning with the Earth
    const ao = TAU * t, ro = S.lat > 0.5 ? R * Math.cos(S.lat * RAD) : R + ex * equatorTide(ao, t);
    if (S.lat > 0.5) { ctx.strokeStyle = "rgba(4,30,66,.45)"; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(cx, cy, ro, 0, TAU); ctx.stroke(); ctx.setLineDash([]); }
    const ox = cx + ro * Math.cos(ao), oy = cy - ro * Math.sin(ao);
    ctx.strokeStyle = C.navy; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ox, oy); ctx.stroke();
    ctx.fillStyle = C.navy; ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, TAU); ctx.fill();
    ctx.fillStyle = C.yellow; ctx.strokeStyle = C.navy; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ox, oy, 5.5, 0, TAU); ctx.fill(); ctx.stroke();
    // Moon in orbit: the half facing the Sun is lit
    const mr = Math.max(7, P * 0.03);
    ctx.save(); ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fillStyle = "#4a5a70"; ctx.fill(); ctx.clip();
    ctx.fillStyle = "#f4f1e8"; ctx.fillRect(mx, my - mr, mr, 2 * mr); ctx.restore();
    ctx.strokeStyle = C.ink2; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.stroke();
    // Sun direction
    // sunlight arrives as parallel rays from the right; the arrow sits in the lower right corner
    const sx1 = r.x + r.w - 10, sx0 = sx1 - 64, sy = r.y + r.h - 36;
    ctx.strokeStyle = C.ink2; ctx.fillStyle = C.ink2; ctx.lineWidth = 1.5;
    arrow(sx0, sy, sx1, sy);
    // labels
    ctx.font = `500 11px ${SANS}`; ctx.fillStyle = C.ink; ctx.textBaseline = "alphabetic";
    ctx.textAlign = "right"; ctx.fillText("To the Sun", sx1, sy - 8);
    ctx.textAlign = "left"; ctx.fillText("Moon", mx + mr + 5, my + 4);
    const lx = cx + (ro + 16) * Math.cos(ao), ly = cy - (ro + 16) * Math.sin(ao);
    if (S.lat <= 0.5 || Math.hypot(lx - mx, ly - my) > 30) {
      ctx.textAlign = Math.cos(ao) > 0.3 ? "left" : Math.cos(ao) < -0.3 ? "right" : "center";
      ctx.fillText("Observer", S.lat > 0.5 ? cx + (ro + 10) * Math.cos(ao) : lx, (S.lat > 0.5 ? cy - (ro + 10) * Math.sin(ao) : ly) + 4);
    }
    ctx.fillStyle = C.ink2; ctx.font = `500 10.5px ${SANS}`; ctx.textAlign = "left";
    ctx.fillText("Seen from above the North Pole.", r.x + 10, r.y + r.h - 24);
    ctx.fillText("Not to scale; ocean bulges exaggerated.", r.x + 10, r.y + r.h - 10);
    ctx.textAlign = "center"; ctx.fillText("N", cx, cy - 6);
    // phase as seen from Earth, top left
    moonGlyph(r.x + 26, r.y + 28, 14, am);
    ctx.textAlign = "left"; ctx.fillStyle = C.ink; ctx.font = `500 11px ${SANS}`;
    ctx.fillText(phaseName(t), r.x + 48, r.y + 25);
    ctx.fillStyle = C.ink2; ctx.font = `500 10.5px ${SANS}`; ctx.fillText("Moon as seen from Earth", r.x + 48, r.y + 39);
    ctx.textAlign = "right"; ctx.font = `500 11px ${MONO}`; ctx.fillStyle = C.ink;
    ctx.fillText(`Day ${fmt(t)}`, r.x + r.w - 10, r.y + 22);
    ctx.fillStyle = C.ink2; ctx.fillText(`${clock(t)} solar time`, r.x + r.w - 10, r.y + 37);
  }
  function drawMoonMode() {
    let ro, rp;
    if (wide) { const P = Math.min(Hc, W * 0.5); ro = { x: 0, y: 0, w: P, h: Hc }; rp = { x: P + 8, y: 8, w: W - P - 12, h: Hc - 12 }; }
    else { const P = W * 0.92; ro = { x: 0, y: 0, w: W, h: P }; rp = { x: 0, y: P + 10, w: W, h: Hc - P - 14 }; }
    drawOrbit(ro);
    const m = Math.max(Math.abs(smin), Math.abs(smax), 10), ys = niceStep(2 * m, 4);
    const ymax = Math.ceil(m * 1.08 / ys) * ys;
    const ax = axes(rp, 0, DAYS, 5, -ymax, ymax, "sea level (cm)",
      `Sea level at the observer, ${fmt(S.lat, 0)}°N: equilibrium tide`, "Real coasts amplify and reshape it.");
    // new and full Moon markers
    ctx.font = `500 10px ${SANS}`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    for (let k = 0; k * SYN / 2 <= DAYS; k++) {
      const x = ax.X(k * SYN / 2), y = ax.T - 8;
      moonGlyph(x, y, 5, k % 2 ? Math.PI : 0);
    }
    line(fromSeries, ax, C.blue, 1.2);
    cursor(ax, eqTide(t));
    plots = [ax];
  }

  /* ---------- mode 2: real places ---------- */
  function drawHarmMode() {
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, Hc);
    const h1 = Math.round(Hc * 0.5);
    const top = { x: 0, y: 4, w: W, h: h1 - 4 }, bot = { x: 0, y: h1 + 8, w: W, h: Hc - h1 - 10 };
    const m = Math.max(Math.abs(smin), Math.abs(smax), 0.05), ys = niceStep(2 * m, 4), ymax = Math.ceil(m * 1.1 / ys) * ys;
    const ax = axes(top, 0, DAYS, 5, -ymax, ymax, "sea level (m)", wide ? "Predicted sea level over 30 days, from approximate constituents" : "Sea level over 30 days (approximate)");
    const z0 = Math.min(DAYS - 3, Math.max(0, t - 1.5)), z1 = z0 + 3;
    ctx.fillStyle = "rgba(3,192,253,.14)";
    ctx.fillRect(Math.max(ax.L, ax.X(z0)), ax.T, Math.min(ax.R, ax.X(z1)) - Math.max(ax.L, ax.X(z0)), ax.B - ax.T);
    line(fromSeries, ax, C.blue, 1.1);
    cursor(ax, harm(t));
    const az = axes(bot, z0, z1, 0.5, -ymax, ymax, "sea level (m)", "Three days around the cursor (shaded above)", wide ? null : " ");
    line(x => harm(x, "semi"), az, "#4393c3", 1, [4, 3]);
    line(x => harm(x, "diu"), az, "#d6604d", 1, [4, 3]);
    line(x => harm(x), az, C.blue, 2);
    cursor(az, harm(t));
    // legend
    ctx.font = `500 10.5px ${SANS}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    const items = [["Total", C.blue, null], [wide ? "Semidiurnal: M2+S2+N2" : "Semidiurnal", "#4393c3", [4, 3]], [wide ? "Diurnal: K1+O1" : "Diurnal", "#d6604d", [4, 3]]];
    let x = az.R - 8;
    const widths = items.map(it => ctx.measureText(it[0]).width + 30);
    x -= widths.reduce((a, b) => a + b, 0);
    const ly = bot.y + 14;
    if (!wide) x = az.L; // narrow: legend on its own line under the title
    const lyy = x === az.L ? bot.y + 29 : ly;
    items.forEach((it, i) => {
      ctx.strokeStyle = it[1]; ctx.lineWidth = it[2] ? 1.2 : 2; ctx.setLineDash(it[2] || []);
      ctx.beginPath(); ctx.moveTo(x, lyy); ctx.lineTo(x + 20, lyy); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.ink2; ctx.fillText(it[0], x + 24, lyy);
      x += widths[i];
    });
    ctx.textBaseline = "alphabetic";
    plots = [ax];
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, Hc);
    if (S.mode === "moon") drawMoonMode(); else drawHarmMode();
  }

  /* ---------- loop ---------- */
  let last = 0, visible = true;
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (running && visible) { t += dt * S.speed; if (t > DAYS) t -= DAYS; }
    if (visible) { draw(); readouts(false); }
    requestAnimationFrame(frame);
  }

  /* ---------- controls ---------- */
  const fmtA = v => `${fmt(v, 2)} m`;
  function readUI() {
    S.mode = ui.mode.value; S.lat = +ui.lat.value; S.sun = ui.sun.checked; S.decl = ui.decl.checked;
    S.sdec = +ui.sdec.value; S.speed = +ui.speed.value;
    CONS.forEach(c => { S.A[c.n] = +ui[c.n].value; q(`[data-v="${c.n}"]`).textContent = fmtA(S.A[c.n]); });
    q('[data-v="lat"]').textContent = `${fmt(S.lat, 0)}°N`;
    ui.sdec.disabled = !S.sun;
    root.querySelectorAll("[data-group]").forEach(g => { g.hidden = g.dataset.group !== S.mode; });
    out("modehelp").textContent = S.mode === "moon" ?
      "The equilibrium tide: the tide the Moon and Sun would raise on an Earth covered by a deep ocean." :
      "Tide predictions for real places, built by adding five harmonic constituents.";
    out("hint").textContent = S.mode === "moon" ?
      "Click or drag on the sea level graph to jump to a day. The yellow dot is the observer, turning with the Earth." :
      "Click or drag on the 30-day graph to jump to a day. Move the sliders to change each constituent.";
    out("ve").textContent = S.mode === "moon" ? `Equilibrium tide, Moon amplitude ${AM} cm` : "Amplitudes approximate";
    cv.setAttribute("aria-label", S.mode === "moon" ?
      "Top-down view over the North Pole: the Earth turns under two exaggerated ocean bulges raised by the Moon and Sun, beside a graph of sea level at the observer over 30 days" :
      "Graphs of predicted sea level over 30 days and over 3 days, made by adding five tidal constituents");
  }
  function setPlace(key) {
    const p = PLACES[key];
    if (!p) return;
    CONS.forEach(c => { ui[c.n].value = p[c.n]; });
  }
  let curMode = S.mode;
  function changed(e) {
    if (e && e.target === ui.place) setPlace(ui.place.value);
    if (e && CONS.some(c => e.target === ui[c.n])) ui.place.value = "custom";
    readUI();
    if (S.mode !== curMode) { curMode = S.mode; size(); }
    rebuild(); draw(); readouts(true);
  }
  root.querySelectorAll(".tank__ctrl input, .tank__ctrl select, #td-speed").forEach(el => el.addEventListener("input", changed));
  ui.play.addEventListener("click", () => { running = !running; ui.play.textContent = running ? "Pause" : "Play"; ui.play.setAttribute("aria-pressed", String(!running)); });
  ui.restart.addEventListener("click", () => { t = 0; if (!running) ui.play.click(); readouts(true); });

  // click or drag on the 30-day graph to set the day
  let dragging = false;
  const hit = e => {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    return plots.find(a => x >= a.L - 4 && x <= a.R + 4 && y >= a.T && y <= a.B + 20) ? { x, ax: plots.find(a => x >= a.L - 4 && x <= a.R + 4 && y >= a.T && y <= a.B + 20) } : null;
  };
  const setT = (x, ax) => { t = Math.min(DAYS, Math.max(0, ax.x0 + (x - ax.L) / (ax.R - ax.L) * (ax.x1 - ax.x0))); draw(); readouts(true); };
  cv.addEventListener("pointerdown", e => { const h = hit(e); if (!h) return; dragging = h.ax; cv.setPointerCapture(e.pointerId); setT(h.x, h.ax); });
  cv.addEventListener("pointermove", e => {
    if (dragging) { const r = cv.getBoundingClientRect(); setT(e.clientX - r.left, dragging); return; }
    cv.style.cursor = hit(e) ? "ew-resize" : "default";
  });
  const stop = () => { dragging = false; };
  cv.addEventListener("pointerup", stop); cv.addEventListener("pointercancel", stop);

  // ready-made experiments
  document.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
    const p = JSON.parse(b.dataset.preset);
    if (p.mode) ui.mode.value = p.mode;
    if (p.lat != null) ui.lat.value = p.lat;
    if (p.sun != null) ui.sun.checked = p.sun;
    if (p.decl != null) ui.decl.checked = p.decl;
    if (p.sdec != null) ui.sdec.value = String(p.sdec);
    if (p.speed != null) ui.speed.value = String(p.speed);
    if (p.place) { ui.place.value = p.place; setPlace(p.place); }
    if (p.amps) CONS.forEach(c => { if (p.amps[c.n] != null) ui[c.n].value = p.amps[c.n]; });
    readUI();
    if (S.mode !== curMode) { curMode = S.mode; size(); }
    rebuild();
    t = p.t || 0;
    if (!running) ui.play.click();
    draw(); readouts(true);
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  new ResizeObserver(() => { size(); draw(); }).observe(cv);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; last = 0; }).observe(cv);
  document.addEventListener("visibilitychange", () => { last = 0; });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { running = false; ui.play.textContent = "Play"; ui.play.setAttribute("aria-pressed", "true"); }

  readUI(); rebuild(); size(); draw(); readouts(true); requestAnimationFrame(frame);
})();
