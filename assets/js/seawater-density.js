/* TeriLabs Virtual Lab: seawater density and water masses.
   A temperature–salinity diagram. Density is the UNESCO EOS-80 equation of state at
   atmospheric pressure (sigma-t = rho - 1000). Two parcels A and B mix along a straight
   line (salt and heat are conserved); the mixture at fraction f of B is compared with both.
   Temperature in °C, salinity on the practical salinity scale, density in kg/m³. */
(() => {
  const root = document.querySelector("[data-sd]");
  if (!root) return;
  if (location.hash === "#poster") document.documentElement.classList.add("wt-poster");

  const q = s => root.querySelector(s);
  const out = name => document.querySelector(`[data-sd="${name}"]`);
  const cv = q(".tank__cv"), ctx = cv.getContext("2d");
  const ccv = q(".sim-sd__col"), cctx = ccv.getContext("2d");
  const ui = {
    f: q("#sd-f"), zoom: q("#sd-zoom"), shade: q("#sd-shade"),
    play: q("[data-sd-play]"), restart: q("[data-sd-restart]"),
  };
  const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";

  /* ---------- equation of state (EOS-80, surface pressure) ---------- */
  function rho(S, T) {
    const T2 = T * T, T3 = T2 * T, T4 = T3 * T, T5 = T4 * T;
    const rw = 999.842594 + 6.793952e-2 * T - 9.095290e-3 * T2 + 1.001685e-4 * T3 - 1.120083e-6 * T4 + 6.536332e-9 * T5;
    const a = 0.824493 - 4.0899e-3 * T + 7.6438e-5 * T2 - 8.2467e-7 * T3 + 5.3875e-9 * T4;
    const b = -5.72466e-3 + 1.0227e-4 * T - 1.6546e-6 * T2;
    const s = Math.max(0, S);
    return rw + a * s + b * s * Math.sqrt(s) + 4.8314e-4 * s * s;
  }
  const sig = (S, T) => rho(S, T) - 1000;
  const Tf = S => -0.0575 * S + 1.710523e-3 * Math.pow(Math.max(0, S), 1.5) - 2.154996e-4 * S * S;
  const dRdT = (S, T) => (rho(S, T + 1e-3) - rho(S, T - 1e-3)) / 2e-3;
  const dRdS = (S, T) => S >= 1e-3 ? (rho(S + 1e-3, T) - rho(S - 1e-3, T)) / 2e-3 : (rho(S + 1e-3, T) - rho(S, T)) / 1e-3;
  // salinity on the isopycnal sigma at temperature T (density rises with S, so bisection works)
  function sOn(sg, T) {
    let lo = 0, hi = 45;
    if (sig(lo, T) > sg || sig(hi, T) < sg) return null;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (sig(m, T) < sg) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  // temperature of maximum density: where dρ/dT = 0, found from the equation of state itself
  function tMax(S) {
    let lo = -4, hi = 5;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (dRdT(S, m) > 0) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  let sMd = 0; // salinity where T_md meets the freezing line (about 24.7)
  { let lo = 0, hi = 40; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (tMax(m) > Tf(m)) lo = m; else hi = m; } sMd = lo; }

  /* ---------- state ---------- */
  const VIEWS = {
    full: { s0: 0, s1: 40, t0: -2, t1: 32, ds: 1, sTick: 5, sMinor: 1, tTick: 5, tMinor: 1 },
    ocean: { s0: 33, s1: 38, t0: -2, t1: 30, ds: 0.5, sTick: 1, sMinor: 0.5, tTick: 5, tMinor: 1 },
  };
  const P = { A: { T: 25, S: 36.3 }, B: { T: 2.5, S: 34.9 } };
  let view = VIEWS.full, sel = "A", fTarget = 0.5, prog = 1, running = true, visible = true, dirty = true;
  let hover = null, drag = null;
  const MIXDUR = 3.2; // seconds for the mixing animation
  const ease = x => x * x * (3 - 2 * x);
  const fNow = () => fTarget * ease(prog);
  const poster = () => document.documentElement.classList.contains("wt-poster");
  const mix = f => ({ T: (1 - f) * P.A.T + f * P.B.T, S: (1 - f) * P.A.S + f * P.B.S });

  /* ---------- colour ---------- */
  const RDBU = ["#053061", "#2166ac", "#4393c3", "#92c5de", "#d1e5f0", "#f7f7f7", "#fddbc7", "#f4a582", "#d6604d", "#b2182b", "#67001f"]
    .map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
  // 0 = blue (dense), 1 = red (light)
  function ramp(x) {
    x = Math.min(1, Math.max(0, x)) * (RDBU.length - 1);
    const i = Math.min(RDBU.length - 2, Math.floor(x)), u = x - i, a = RDBU[i], b = RDBU[i + 1];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  }
  let sgLo = 0, sgHi = 30; // σt range of the current view, for the colour scale
  function viewRange() {
    sgLo = sig(view.s0, view.t1); // lightest corner: fresh and warm
    sgHi = sig(view.s1, Math.max(view.t0, Tf(view.s1))); // densest corner: salty and cold
  }
  const sgColor = sg => ramp((sgHi - sg) / (sgHi - sgLo)); // dense = blue, light = red

  /* ---------- geometry ---------- */
  let W = 0, H = 0, CW = 0, CH = 0, dpr = 1, M = { l: 50, r: 12, t: 12, b: 40 };
  const X = S => M.l + (S - view.s0) / (view.s1 - view.s0) * (W - M.l - M.r);
  const Y = T => M.t + (view.t1 - T) / (view.t1 - view.t0) * (H - M.t - M.b);
  const Sx = x => view.s0 + (x - M.l) / (W - M.l - M.r) * (view.s1 - view.s0);
  const Ty = y => view.t1 - (y - M.t) / (H - M.t - M.b) * (view.t1 - view.t0);

  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth;
    H = poster() ? Math.round(Math.min(440, Math.max(300, W * 0.4))) : Math.round(Math.min(560, Math.max(330, W * 0.66)));
    cv.style.height = H + "px"; cv.width = W * dpr; cv.height = H * dpr;
    M = W < 480 ? { l: 40, r: 10, t: 10, b: 36 } : { l: 50, r: 12, t: 12, b: 40 };
    const stacked = getComputedStyle(q(".sim-sd__plots")).flexDirection === "column";
    if (!stacked) ccv.style.height = H + "px"; else ccv.style.height = "";
    CW = ccv.clientWidth; CH = ccv.clientHeight;
    ccv.width = CW * dpr; ccv.height = CH * dpr;
    cache = null; dirty = true;
  }

  /* ---------- static layer: shading, isopycnals, freezing line ---------- */
  let cache = null;
  function buildCache() {
    const c = document.createElement("canvas"); c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext("2d"); g.scale(dpr, dpr);
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const pw = W - M.l - M.r, ph = H - M.t - M.b;

    // pale density shading
    if (ui.shade.checked) {
      const step = 3, nx = Math.ceil(pw / step), ny = Math.ceil(ph / step);
      const im = g.createImageData(nx, ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const S = Sx(M.l + (i + .5) * step), T = Ty(M.t + (j + .5) * step), c3 = sgColor(sig(S, T)), k = (j * nx + i) * 4;
        im.data[k] = 255 - (255 - c3[0]) * .42; im.data[k + 1] = 255 - (255 - c3[1]) * .42; im.data[k + 2] = 255 - (255 - c3[2]) * .42; im.data[k + 3] = 255;
      }
      const t = document.createElement("canvas"); t.width = nx; t.height = ny; t.getContext("2d").putImageData(im, 0, 0);
      g.imageSmoothingEnabled = true; g.drawImage(t, M.l, M.t, nx * step, ny * step);
      g.fillStyle = "#fff"; g.fillRect(M.l + pw, 0, W, H); g.fillRect(0, M.t + ph, W, H);
    }

    g.save(); g.beginPath(); g.rect(M.l, M.t, pw, ph); g.clip();

    // grid
    g.strokeStyle = "rgba(11,27,51,.07)"; g.lineWidth = 1;
    g.beginPath();
    for (let s = Math.ceil(view.s0 / view.sTick) * view.sTick; s <= view.s1; s += view.sTick) { g.moveTo(Math.round(X(s)) + .5, M.t); g.lineTo(Math.round(X(s)) + .5, M.t + ph); }
    for (let t = Math.ceil(view.t0 / view.tTick) * view.tTick; t <= view.t1; t += view.tTick) { g.moveTo(M.l, Math.round(Y(t)) + .5); g.lineTo(M.l + pw, Math.round(Y(t)) + .5); }
    g.stroke();

    // isopycnals
    const lines = [], nT = 90;
    const first = Math.ceil(sgLo / view.ds - 1e-9) * view.ds, last = Math.floor(sgHi / view.ds + 1e-9) * view.ds;
    for (let sg = first; sg <= last + 1e-9; sg += view.ds) {
      const pts = [];
      for (let k = 0; k <= nT; k++) {
        const T = view.t0 + (view.t1 - view.t0) * k / nT, S = sOn(sg, T);
        pts.push(S === null ? null : [X(S), Y(T)]);
      }
      lines.push({ sg, pts });
    }
    g.strokeStyle = "rgba(11,27,51,.5)"; g.lineWidth = .8;
    for (const L of lines) {
      g.beginPath(); let pen = false;
      for (const p of L.pts) { if (!p) { pen = false; continue; } pen ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); pen = true; }
      g.stroke();
    }

    // freezing: shade below the freezing line
    g.beginPath(); g.moveTo(X(view.s0), Y(Tf(view.s0)));
    for (let k = 1; k <= 80; k++) { const S = view.s0 + (view.s1 - view.s0) * k / 80; g.lineTo(X(S), Y(Tf(S))); }
    g.lineTo(X(view.s1), H); g.lineTo(X(view.s0), H); g.closePath();
    g.fillStyle = "#E3E8EE"; g.fill();
    g.strokeStyle = "#041E42"; g.lineWidth = 1.3; g.beginPath();
    for (let k = 0; k <= 80; k++) { const S = view.s0 + (view.s1 - view.s0) * k / 80; k ? g.lineTo(X(S), Y(Tf(S))) : g.moveTo(X(S), Y(Tf(S))); }
    g.stroke();

    // temperature of maximum density (dashed), up to where it meets the freezing line
    if (view.s0 < sMd) {
      g.setLineDash([5, 4]); g.strokeStyle = "#041E42"; g.lineWidth = 1.3; g.beginPath();
      for (let k = 0; k <= 40; k++) { const S = view.s0 + (sMd - view.s0) * k / 40; k ? g.lineTo(X(S), Y(tMax(S))) : g.moveTo(X(S), Y(tMax(S))); }
      g.stroke(); g.setLineDash([]);
    }
    g.restore();

    // labels for lines and curves (with a white backing so they stay readable)
    const boxes = [];
    const label = (txt, x, y, align, font, color) => {
      g.font = font; const w = g.measureText(txt).width + 6, h = 14;
      const x0 = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
      if (x0 < M.l || x0 + w > W - M.r + 1 || y - h / 2 < M.t - 1 || y + h / 2 > M.t + ph + 1) return;
      if (boxes.some(b => x0 < b[0] + b[2] + 2 && b[0] < x0 + w + 2 && y - h / 2 < b[1] + b[3] && b[1] < y + h / 2)) return;
      boxes.push([x0, y - h / 2, w, h]);
      g.fillStyle = "rgba(255,255,255,.9)"; g.fillRect(x0, y - h / 2, w, h);
      g.fillStyle = color; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(txt, x0 + 3, y + .5);
    };
    const lab = (sg) => (view.ds < 1 ? sg.toFixed(1) : String(Math.round(sg))).replace("-", "−");
    for (const L of lines) {
      // where the line leaves the plot: the highest point still inside
      let p = null;
      for (let k = L.pts.length - 1; k >= 0; k--) { const pt = L.pts[k]; if (pt && pt[0] <= W - M.r && pt[0] >= M.l) { p = pt; break; } }
      if (!p) continue;
      if (p[1] <= M.t + 1) label(lab(L.sg), p[0], M.t + 9, "center", `500 10.5px ${MONO}`, "#0B1B33");
      else label(lab(L.sg), W - M.r - 1, p[1] - 8, "right", `500 10.5px ${MONO}`, "#0B1B33");
    }
    // curve labels
    const sF = view.s0 + (view.s1 - view.s0) * (view === VIEWS.full ? .63 : .2);
    label("Freezing point", X(sF), Y(Tf(sF)) - 10, "center", `500 11px ${SANS}`, "#041E42");
    if (view.s0 < sMd) {
      const sL = 1.2;
      label("Temperature of maximum density", X(sL) + 2, Y(tMax(sL)) - 12, "left", `500 11px ${SANS}`, "#041E42");
    }

    // axes
    g.strokeStyle = "#0B1B33"; g.lineWidth = 1;
    g.strokeRect(M.l + .5, M.t + .5, pw - 1, ph - 1);
    g.fillStyle = "#0B1B33"; g.font = `500 11px ${MONO}`; g.textBaseline = "top"; g.textAlign = "center";
    g.beginPath();
    const tick = (a, b, c, d) => { g.moveTo(a, b); g.lineTo(c, d); };
    for (let s = Math.ceil(view.s0 / view.sMinor) * view.sMinor; s <= view.s1 + 1e-9; s += view.sMinor) {
      const x = Math.round(X(s)) + .5, major = Math.abs(s / view.sTick - Math.round(s / view.sTick)) < 1e-6;
      tick(x, M.t + ph, x, M.t + ph + (major ? 5 : 3));
      if (major) g.fillText(view.sTick < 1 ? s.toFixed(1) : String(Math.round(s)), x, M.t + ph + 7);
    }
    g.textAlign = "right"; g.textBaseline = "middle";
    for (let t = Math.ceil(view.t0 / view.tMinor) * view.tMinor; t <= view.t1 + 1e-9; t += view.tMinor) {
      const y = Math.round(Y(t)) + .5, major = Math.abs(t / view.tTick - Math.round(t / view.tTick)) < 1e-6;
      tick(M.l - (major ? 5 : 3), y, M.l, y);
      if (major) g.fillText(String(Math.round(t)).replace("-", "−"), M.l - 7, y);
    }
    g.stroke();
    g.font = `500 11.5px ${SANS}`; g.fillStyle = "#4A5A70"; g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillText("Salinity", M.l + pw / 2, H - 6);
    if (W > 520) { g.textAlign = "right"; g.fillText("Lines: σt = ρ − 1000 (kg/m³)", W - M.r, H - 6); g.textAlign = "center"; }
    g.save(); g.translate(13, M.t + ph / 2); g.rotate(-Math.PI / 2); g.fillText("Temperature (°C)", 0, 0); g.restore();
    cache = c;
  }

  /* ---------- drawing ---------- */
  const fmt = (v, d) => (Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v).toFixed(d).replace("-", "−");
  const signed = (v, d) => (v >= -0.5 * Math.pow(10, -d) ? "+" : "−") + Math.abs(v).toFixed(d);
  const inView = p => p.S >= view.s0 && p.S <= view.s1 && p.T >= view.t0 && p.T <= view.t1;
  const MARK = { A: { fill: "#041E42", text: "#fff", r: 10 }, B: { fill: "#FCD34D", text: "#041E42", r: 10 }, M: { fill: "#fff", text: "#041E42", r: 8 } };

  function marker(g, x, y, k, dashed) {
    const m = MARK[k];
    g.beginPath(); g.arc(x, y, m.r, 0, Math.PI * 2);
    g.fillStyle = m.fill; g.fill();
    g.lineWidth = 1.5; g.strokeStyle = "#041E42"; if (dashed) g.setLineDash([2, 2]); g.stroke(); g.setLineDash([]);
    g.fillStyle = m.text; g.font = `700 ${k === "M" ? 9.5 : 11}px ${SANS}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(k, x, y + .5);
  }

  function draw() {
    if (!cache) buildCache();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(cache, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pw = W - M.l - M.r, ph = H - M.t - M.b, f = fNow(), mx = mix(f);
    const clampX = S => Math.min(M.l + pw, Math.max(M.l, X(S))), clampY = T => Math.min(M.t + ph, Math.max(M.t, Y(T)));

    ctx.save(); ctx.beginPath(); ctx.rect(M.l, M.t, pw, ph); ctx.clip();
    // mixing line
    ctx.strokeStyle = "#041E42"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(X(P.A.S), Y(P.A.T)); ctx.lineTo(X(P.B.S), Y(P.B.T)); ctx.stroke();
    // isopycnal through the mixture (thin, blue) to compare with the parents
    ctx.strokeStyle = "#0B6FB8"; ctx.lineWidth = 1.2; ctx.setLineDash([2, 3]); ctx.beginPath();
    const sgM = sig(mx.S, mx.T); let pen = false;
    for (let k = 0; k <= 60; k++) {
      const T = view.t0 + (view.t1 - view.t0) * k / 60, S = sOn(sgM, T);
      if (S === null) { pen = false; continue; }
      pen ? ctx.lineTo(X(S), Y(T)) : ctx.moveTo(X(S), Y(T)); pen = true;
    }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();

    // markers with σt tags
    const tag = (k, p, x, y) => {
      const txt = `${k === "M" ? "Mix" : k} ${fmt(sig(p.S, p.T), 2)}`;
      ctx.font = `500 11px ${MONO}`;
      const w = ctx.measureText(txt).width + 6, right = x + 14 + w < W - M.r;
      const x0 = right ? x + 13 : x - 13 - w, y0 = k === "M" ? y + 9 : y - 20;
      ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.fillRect(x0, y0, w, 15);
      ctx.fillStyle = "#0B1B33"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(txt, x0 + 3, y0 + 8);
    };
    for (const k of ["A", "B"]) {
      const p = P[k], x = clampX(p.S), y = clampY(p.T);
      if (k === sel && !poster()) { ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.strokeStyle = "rgba(11,111,184,.7)"; ctx.lineWidth = 2; ctx.stroke(); }
      marker(ctx, x, y, k, !inView(p));
    }
    marker(ctx, clampX(mx.S), clampY(mx.T), "M", !inView(mx));
    tag("A", P.A, clampX(P.A.S), clampY(P.A.T));
    tag("B", P.B, clampX(P.B.S), clampY(P.B.T));
    tag("M", mx, clampX(mx.S), clampY(mx.T));
    const off = ["A", "B"].filter(k => !inView(P[k]));
    if (off.length) {
      ctx.font = `500 11px ${SANS}`; ctx.fillStyle = "#4A5A70"; ctx.textAlign = "right"; ctx.textBaseline = "top";
      ctx.fillText(`${off.join(" and ")} outside this view (dashed outline)`, W - M.r - 6, M.t + 22);
    }
  }

  /* ---------- water column: parcels stacked by density ---------- */
  const colY = { A: 0, B: 1, M: 2 }; // animated slot positions
  function drawColumn(mx) {
    const g = cctx; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, CW, CH); g.fillStyle = "#fff"; g.fillRect(0, 0, CW, CH);
    const items = [{ k: "A", p: P.A }, { k: "B", p: P.B }, { k: "M", p: mx }].map(o => ({ ...o, sg: sig(o.p.S, o.p.T) }));
    const order = items.slice().sort((a, b) => a.sg - b.sg || "ABM".indexOf(a.k) - "ABM".indexOf(b.k));
    order.forEach((o, i) => { o.slot = i; });
    const top = 26, bot = CH - 22, bh = (bot - top) / 3;
    g.font = `600 11px ${SANS}`; g.fillStyle = "#0B1B33"; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText("Surface", 8, 12);
    g.font = `500 10.5px ${SANS}`; g.fillStyle = "#4A5A70"; g.textAlign = "right";
    g.fillText("lightest", CW - 8, 12);
    g.fillText("densest", CW - 8, CH - 10);
    g.strokeStyle = "#0B1B33"; g.lineWidth = 1; g.beginPath(); g.moveTo(0, top - .5); g.lineTo(CW, top - .5); g.stroke();
    let moving = false;
    for (const o of items) {
      const d = o.slot - colY[o.k];
      if (Math.abs(d) > 0.002 && !reduced) { colY[o.k] += d * 0.18; moving = true; } else colY[o.k] = o.slot;
    }
    // draw in slot order of the current animated positions so the moving band stays on top
    for (const o of items.slice().sort((a, b) => Math.abs(colY[a.k] - a.slot) - Math.abs(colY[b.k] - b.slot))) {
      const y = top + colY[o.k] * bh, c = sgColor(o.sg);
      g.fillStyle = `rgb(${c.map(Math.round).join(",")})`; g.fillRect(0, y, CW, bh);
      g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 1; g.strokeRect(.5, y + .5, CW - 1, bh - 1);
      const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255, ink = lum > 0.55 ? "#0B1B33" : "#fff";
      const cy = y + bh / 2;
      marker(g, 18, cy, o.k);
      g.fillStyle = ink; g.textAlign = "left"; g.textBaseline = "middle";
      g.font = `600 11px ${MONO}`; g.fillText(`σt ${fmt(o.sg, 2)}`, 34, cy - 7);
      g.font = `500 10.5px ${MONO}`; g.fillText(`${fmt(o.p.T, 1)} °C, ${fmt(o.p.S, 2)}`, 34, cy + 8);
    }
    g.fillStyle = "#4A5A70"; g.font = `500 10.5px ${SANS}`; g.textAlign = "left";
    g.fillText("Deep", 8, CH - 10);
    g.textBaseline = "alphabetic";
    return moving;
  }

  /* ---------- readouts ---------- */
  let lastNote = "";
  function readouts() {
    const f = fNow(), mx = mix(f);
    const sA = sig(P.A.S, P.A.T), sB = sig(P.B.S, P.B.T), sM = sig(mx.S, mx.T);
    const line = (p, s) => `${fmt(p.T, 1)} °C · S ${fmt(p.S, 2)} · σt ${fmt(s, 2)}`;
    out("A").textContent = line(P.A, sA);
    out("B").textContent = line(P.B, sB);
    out("M").textContent = line(mx, sM) + (prog < 1 ? " (mixing)" : "");
    const dense = Math.max(sA, sB), avg = (1 - f) * sA + f * sB;
    out("diff").textContent = `${signed(sM - dense, 3)} kg/m³ (${signed(sM - avg, 3)} vs the weighted average)`;
    const sens = p => `${signed(sig(p.S, p.T + 1) - sig(p.S, p.T), 2)} / ${signed(sig(p.S + 0.2, p.T) - sig(p.S, p.T), 2)}`;
    out("sens").textContent = `A ${sens(P.A)} · B ${sens(P.B)} kg/m³`;
    q('[data-v="f"]').textContent = fTarget.toFixed(2);
    // α and β for parcel A, shown in the physics section
    const r = rho(P.A.S, P.A.T), al = -dRdT(P.A.S, P.A.T) / r, be = dRdS(P.A.S, P.A.T) / r;
    const sci = v => `${fmt(v * 1e4, 2)}×10⁻⁴`;
    if (out("alpha")) { out("alpha").textContent = sci(al); out("beta").textContent = sci(be); out("atxt").textContent = `${fmt(P.A.T, 1)} °C, ${fmt(P.A.S, 2)}`; }

    let note;
    const tol = 0.0005;
    if (f < 0.005) note = `The mixture is still pure A (σt ${fmt(sA, 2)}).`;
    else if (f > 0.995) note = `The mixture is pure B (σt ${fmt(sB, 2)}).`;
    else if (sM > dense + tol) note = "The mixture is denser than both: it would sink (cabbeling).";
    else if (Math.abs(sA - sB) < tol) note = `A and B have the same density; the mixture is as dense as both.`;
    else {
      const lt = sA < sB ? "A" : "B", dn = lt === "A" ? "B" : "A";
      note = `The mixture (σt ${fmt(sM, 2)}) is denser than ${lt} and lighter than ${dn}, so it would settle between them.`;
    }
    if (note !== lastNote) { out("note").textContent = note; lastNote = note; }
  }

  /* ---------- loop ---------- */
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = 0, colMoving = false;
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (visible) {
      if (running && prog < 1) { prog = Math.min(1, prog + dt / MIXDUR); dirty = true; if (prog >= 1) setPlay(false, true); }
      if (dirty || colMoving) {
        if (dirty) readouts();
        dirty = false;
        draw();
        colMoving = drawColumn(mix(fNow()));
      }
    }
    requestAnimationFrame(frame);
  }
  // running=false with prog=1 means the mixing has finished; the button then offers to replay it
  function setPlay(on, finished) {
    running = on;
    ui.play.textContent = on ? "Pause" : finished ? "Mix again" : "Play";
    ui.play.setAttribute("aria-pressed", String(!on && !finished));
  }
  function restartMix() { prog = reduced ? 1 : 0; setPlay(!reduced, reduced); dirty = true; readouts(); }

  /* ---------- controls ---------- */
  function setSel(k) {
    sel = k;
    root.querySelectorAll("[data-sd-sel]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sdSel === k)));
    dirty = true;
  }
  function place(k, T, S) {
    S = Math.min(42, Math.max(0, S));
    T = Math.min(35, Math.max(Tf(S), T));
    P[k].T = T; P[k].S = S; dirty = true; readouts();
  }
  function setView(name) {
    view = VIEWS[name]; ui.zoom.value = name; viewRange(); cache = null; dirty = true;
  }
  ui.f.addEventListener("input", () => { fTarget = +ui.f.value; prog = 1; setPlay(false, true); dirty = true; readouts(); });
  ui.zoom.addEventListener("input", () => setView(ui.zoom.value));
  ui.shade.addEventListener("input", () => { cache = null; dirty = true; });
  ui.play.addEventListener("click", () => {
    if (running) setPlay(false, false);
    else if (prog >= 1) restartMix();
    else setPlay(true, false);
  });
  ui.restart.addEventListener("click", restartMix);
  root.querySelectorAll("[data-sd-sel]").forEach(b => b.addEventListener("click", () => setSel(b.dataset.sdSel)));
  root.querySelectorAll("[data-mass]").forEach(b => b.addEventListener("click", () => {
    const [T, S] = JSON.parse(b.dataset.mass);
    place(sel, T, S);
    if (!inView(P[sel])) setView("full");
    restartMix();
  }));

  // dragging parcels (pointer events: mouse, pen and touch)
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function hit(x, y, touch) {
    let best = null, bd = touch ? 30 : 18;
    for (const k of ["A", "B"]) {
      const px = Math.min(W - M.r, Math.max(M.l, X(P[k].S))), py = Math.min(H - M.b, Math.max(M.t, Y(P[k].T)));
      const d = Math.hypot(px - x, py - y);
      if (d < bd || (d === bd && k === sel)) { bd = d; best = k; }
    }
    return best;
  }
  function dragTo(x, y) {
    x = Math.min(W - M.r, Math.max(M.l, x)); y = Math.min(H - M.b, Math.max(M.t, y));
    place(drag, Ty(y), Sx(x));
  }
  cv.addEventListener("pointerdown", e => {
    const [x, y] = local(e), k = hit(x, y, e.pointerType !== "mouse");
    if (!k) return;
    drag = k; setSel(k); cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing";
    e.preventDefault();
  });
  cv.addEventListener("pointermove", e => {
    const [x, y] = local(e);
    if (drag) { dragTo(x, y); return; }
    if (e.pointerType === "mouse") {
      cv.style.cursor = hit(x, y, false) ? "grab" : "crosshair";
      const inside = x >= M.l && x <= W - M.r && y >= M.t && y <= H - M.b;
      hover = inside ? { S: Sx(x), T: Ty(y) } : null;
      out("hover").textContent = hover ? (hover.T < Tf(hover.S) ? `S ${fmt(hover.S, 2)}, ${fmt(hover.T, 1)} °C: below freezing` :
        `Pointer: S ${fmt(hover.S, 2)}, ${fmt(hover.T, 1)} °C, σt ${fmt(sig(hover.S, hover.T), 2)}`) : "";
    }
  });
  const endDrag = () => { if (drag) { drag = null; cv.style.cursor = "grab"; } };
  cv.addEventListener("pointerup", endDrag);
  cv.addEventListener("pointercancel", endDrag);
  cv.addEventListener("pointerleave", () => { if (!drag) out("hover").textContent = ""; });
  cv.addEventListener("keydown", e => {
    const ds = view === VIEWS.full ? 0.2 : 0.02, dt = view === VIEWS.full ? 0.2 : 0.1, big = e.shiftKey ? 5 : 1;
    const p = P[sel], mv = { ArrowLeft: [-ds, 0], ArrowRight: [ds, 0], ArrowUp: [0, dt], ArrowDown: [0, -dt] }[e.key];
    if (e.key === "Tab" || !mv) { if (e.key === "a" || e.key === "b") setSel(e.key.toUpperCase()); return; }
    e.preventDefault();
    place(sel, p.T + mv[1] * big, p.S + mv[0] * big);
  });

  // ready-made experiments
  document.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
    const p = JSON.parse(b.dataset.preset);
    if (p.zoom) setView(p.zoom);
    if (p.A) place("A", p.A[0], p.A[1]);
    if (p.B) place("B", p.B[0], p.B[1]);
    if (p.f != null) { fTarget = p.f; ui.f.value = p.f; }
    if (p.sel) setSel(p.sel);
    restartMix();
    root.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }));

  new ResizeObserver(size).observe(cv);
  new IntersectionObserver(es => { visible = es.some(x => x.isIntersecting); last = 0; dirty = true; }).observe(root);
  document.addEventListener("visibilitychange", () => { last = 0; dirty = true; });

  viewRange(); size();
  if (reduced || poster()) { prog = 1; setPlay(false, true); } else prog = 0;
  readouts(); requestAnimationFrame(frame);
})();
