/* TeriLabs Virtual Lab: wave tank.
   Linear wave theory with slowly varying depth: each wave component keeps its period,
   its wavenumber follows the dispersion relation w^2 = g k tanh(k h) at the local depth,
   height grows by energy-flux shoaling, and waves break when they reach the depth or
   steepness limit. Water particles follow the linear orbit solution.
   Distances in metres, time in seconds. */
(() => {
  const root = document.querySelector("[data-tank]");
  if (!root) return;
  if (location.hash === "#poster") document.documentElement.classList.add("wt-poster");

  const g = 9.81, LX = 300, XS = 272, N = 500, DX = LX / N, TAU = Math.PI * 2;
  const cv = root.querySelector(".tank__cv"), ctx = cv.getContext("2d");
  const gcv = root.querySelector(".tank__gauge"), gctx = gcv.getContext("2d");
  const q = s => root.querySelector(s);
  const ui = {
    T: q("#wt-T"), H: q("#wt-H"), h: q("#wt-h"), beach: q("#wt-beach"),
    groups: q("#wt-groups"), orbits: q("#wt-orbits"), speed: q("#wt-speed"),
    play: q("[data-wt-play]"), restart: q("[data-wt-restart]"), scale: q("[data-wt-scale]"),
  };
  const out = name => q(`[data-wt="${name}"]`);

  const S = { T: 8, H: 1.2, h0: 12, beach: 15, groups: false, orbits: true, speed: 1, trueScale: false };
  let comps = [], fb = new Float32Array(N + 1), hcol = new Float32Array(N + 1);
  let iShore = N, iBreak = -1, Hbreak = 0, t = 0, running = true, gaugeX = 150;
  let rec = [], waves = [];

  /* ---------- physics ---------- */
  const depth = x => S.beach ? Math.min(S.h0, (XS - x) / S.beach) : S.h0; // < 0 means dry land
  function waveK(w, h) {
    const k0 = w * w / g;
    let k = k0 / Math.sqrt(Math.tanh(k0 * h));
    for (let i = 0; i < 5; i++) {
      const th = Math.tanh(k * h);
      k -= (g * k * th - w * w) / (g * th + g * k * h * (1 - th * th));
    }
    return k;
  }
  const cgOf = (w, k, h) => { const kh = k * h; return (w / k) * 0.5 * (1 + (kh > 20 ? 0 : 2 * kh / Math.sinh(2 * kh))); };
  const fCosh = (k, z, h) => k * h > 12 ? Math.exp(k * z) : Math.cosh(k * (z + h)) / Math.sinh(k * h);
  const fSinh = (k, z, h) => k * h > 12 ? Math.exp(k * z) : Math.sinh(k * (z + h)) / Math.sinh(k * h);

  function setup() {
    const spec = S.groups ? [[0.82, 0.25], [1, 0.5], [1.22, 0.25]] : [[1, 1]];
    iShore = N;
    for (let i = 0; i <= N; i++) { hcol[i] = depth(i * DX); if (hcol[i] <= 0.04 && iShore === N) iShore = i - 1; }
    comps = spec.map(([tf, af]) => {
      const T = S.T * tf, w = TAU / T;
      const k = new Float32Array(N + 1), phi = new Float32Array(N + 1), cg = new Float32Array(N + 1),
            ks = new Float32Array(N + 1), arr = new Float32Array(N + 1);
      const cg0 = cgOf(w, waveK(w, hcol[0]), hcol[0]);
      for (let i = 0; i <= N; i++) {
        const h = Math.max(hcol[i], 0.04);
        k[i] = waveK(w, h); cg[i] = cgOf(w, k[i], h);
        ks[i] = Math.sqrt(cg0 / cg[i]);
        if (i) { phi[i] = phi[i - 1] + 0.5 * (k[i] + k[i - 1]) * DX; arr[i] = arr[i - 1] + DX / (0.5 * (cg[i] + cg[i - 1])); }
      }
      return { T, w, a: S.H / 2 * af, k, phi, cg, ks, arr };
    });
    // Breaking: the biggest wave (all components in step) may not exceed the depth limit
    // (0.78 h) or the steepness limit (Miche); once broken it stays broken shoreward.
    const c = comps[S.groups ? 1 : 0];
    iBreak = -1; Hbreak = 0;
    let f = 1;
    for (let i = 0; i <= N; i++) {
      const h = hcol[i];
      if (h <= 0.04) { fb[i] = 0; continue; }
      const Htot = comps.reduce((s, cp) => s + 2 * cp.a * cp.ks[i], 0);
      const Hmax = Math.min(0.78 * h, 0.142 * (TAU / c.k[i]) * Math.tanh(c.k[i] * h));
      const lim = Htot > 0 ? Hmax / Htot : 1;
      if (lim < f) { if (iBreak < 0) { iBreak = i; Hbreak = Htot * f; } f = lim; }
      fb[i] = f;
    }
    readouts();
  }

  // fresh = calm tank, waves arrive from the wavemaker; otherwise start with the tank already full
  function restart(fresh) {
    rec = []; waves = [];
    if (fresh) { t = 0; return; }
    const i = Math.max(0, Math.min(N, iShore));
    t = Math.max(...comps.map(cp => cp.arr[i] + 3 * cp.T));
  }

  /* Water level and particle displacement at column i, time t */
  const ramp = (cp, i, tt = t) => { const s = Math.min(1, Math.max(0, (tt - cp.arr[i]) / (1.5 * cp.T))); return s * s * (3 - 2 * s); };
  function eta(i) {
    if (hcol[i] <= 0.04) return null;
    let e = 0;
    for (const cp of comps) {
      const A = cp.a * cp.ks[i] * fb[i] * ramp(cp, i);
      if (!A) continue;
      const th = cp.phi[i] - cp.w * t, k = cp.k[i], sg = Math.tanh(k * hcol[i]);
      const s2 = Math.min(0.3, k * A * (3 - sg * sg) / (4 * sg * sg * sg)); // Stokes second-order sharpening
      e += A * (Math.cos(th) + s2 * Math.cos(2 * th));
    }
    return e;
  }
  function disp(i, z, tt = t) {
    let dx = 0, dz = 0, ax = 0, az = 0;
    const h = hcol[i];
    for (const cp of comps) {
      const A = cp.a * cp.ks[i] * fb[i] * ramp(cp, i, tt);
      if (!A) continue;
      const th = cp.phi[i] - cp.w * tt, k = cp.k[i];
      const cx = A * fCosh(k, z, h), cz = A * fSinh(k, z, h);
      dx -= cx * Math.sin(th); dz += cz * Math.cos(th); ax += cx; az += cz;
    }
    return [dx, dz, ax, az];
  }
  function swash() {
    if (!S.beach || iShore >= N || iBreak < 0) return null;
    const i = Math.max(0, iShore - 2);
    let num = 0, den = 0;
    for (const cp of comps) { num += cp.a * ramp(cp, i) * Math.cos(cp.phi[i] - cp.w * t); den += cp.a; }
    return 0.45 * Hbreak * num / den;
  }

  /* ---------- readouts ---------- */
  const fmt = (v, d = 1) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
  function readouts() {
    const c = comps[S.groups ? 1 : 0], h = hcol[0], k = c.k[0], L = TAU / k, cph = c.w / k, cg = c.cg[0];
    const r = h / L;
    out("L").textContent = `${fmt(L, L < 20 ? 1 : 0)} m`;
    out("c").textContent = `${fmt(cph)} m/s (${fmt(cph * 3.6, 0)} km/h)`;
    out("cg").textContent = `${fmt(cg)} m/s, ${Math.round(cg / cph * 100)}% of crest speed`;
    out("type").textContent = r > 0.5 ? `Deep water (depth is ${fmt(r, 2)} of a wavelength)` :
      r < 0.05 ? `Shallow water (depth is ${fmt(r, 2)} of a wavelength)` : `In between (depth is ${fmt(r, 2)} of a wavelength)`;
    const bk = out("break");
    if (iBreak < 0) bk.textContent = S.beach ? "Not breaking" : "No beach: waves leave the tank";
    else if (iBreak === 0) bk.textContent = "Too big for this depth: breaking at the wavemaker";
    else {
      const L0 = g * S.T * S.T / TAU, ir = S.beach ? (1 / S.beach) / Math.sqrt(S.H / L0) : 0;
      const kind = !S.beach ? "" : ir < 0.5 ? "spilling" : ir < 3.3 ? "plunging" : "surging";
      bk.textContent = `${fmt(Hbreak)} m tall, ${Math.round(S.beach ? XS - iBreak * DX : LX - iBreak * DX)} m from shore${kind ? `, ${kind}` : ""}`;
    }
  }

  /* ---------- drawing ---------- */
  let W = 0, Hc = 0, dpr = 1, sx = 1, sz = 1, y0 = 0;
  const X = x => x * sx, Y = z => y0 - z * sz;
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth; Hc = Math.round(Math.min(440, Math.max(250, W * 0.4)));
    cv.style.height = Hc + "px"; cv.width = W * dpr; cv.height = Hc * dpr;
    gcv.width = gcv.clientWidth * dpr; gcv.height = gcv.clientHeight * dpr;
    scale();
  }
  function scale() {
    sx = W / LX; y0 = Hc * 0.36;
    sz = S.trueScale ? sx : (Hc - y0 - 22) / S.h0;
    const ve = sz / sx;
    ui.scale.textContent = S.trueScale ? "Stretch heights" : "True proportions";
    out("ve").textContent = S.trueScale ? "True proportions" : `Heights drawn ${fmt(ve, ve < 10 ? 1 : 0)}× taller than lengths`;
  }

  /* Drawn like a photo through the glass wall of a lab flume: backlit panel behind,
     tinted water, steel frame, tape measure, tracer beads photographed with a long exposure. */
  let bg = null, sandPat = null, concPat = null;
  function grain(base, spread, n) {
    const c = document.createElement("canvas"); c.width = c.height = 160;
    const g = c.getContext("2d"); g.fillStyle = base; g.fillRect(0, 0, 160, 160);
    for (let j = 0; j < n; j++) {
      const v = Math.random();
      g.fillStyle = v < .5 ? `rgba(40,30,15,${.08 + v * spread})` : `rgba(255,250,235,${(v - .5) * spread})`;
      g.fillRect(Math.random() * 160, Math.random() * 160, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
    }
    return ctx.createPattern(c, "repeat");
  }
  function textures() {
    bg = document.createElement("canvas"); bg.width = W * dpr; bg.height = Hc * dpr;
    const b = bg.getContext("2d"); b.scale(dpr, dpr);
    b.fillStyle = "#c9d0d3"; b.fillRect(0, 0, W, Hc);
    const r = b.createRadialGradient(W * .55, Hc * .35, 10, W * .55, Hc * .4, W * .75);
    r.addColorStop(0, "rgba(250,252,252,.95)"); r.addColorStop(.55, "rgba(222,228,230,.5)"); r.addColorStop(1, "rgba(120,130,135,.55)");
    b.fillStyle = r; b.fillRect(0, 0, W, Hc);
    for (let j = 0; j < 900; j++) { b.fillStyle = `rgba(90,100,105,${Math.random() * .05})`; b.fillRect(Math.random() * W, Math.random() * Hc, 1, 1); }
    sandPat = grain("#b49d72", .35, 5200);
    concPat = grain("#8e9396", .22, 3000);
  }
  const steel = (x0, y0_, x1, y1, vertical) => {
    const g = vertical ? ctx.createLinearGradient(x0, 0, x1, 0) : ctx.createLinearGradient(0, y0_, 0, y1);
    g.addColorStop(0, "#3c4347"); g.addColorStop(.35, "#a9b1b5"); g.addColorStop(.6, "#6b7378"); g.addColorStop(1, "#2c3236");
    return g;
  };

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!bg || bg.width !== W * dpr || bg.height !== Hc * dpr) textures();
    ctx.drawImage(bg, 0, 0, W, Hc);

    // water level along the tank, with a thin swash film on the beach
    const ys = new Float32Array(N + 1), wet = new Uint8Array(N + 1), sw = swash();
    for (let i = 0; i <= N; i++) {
      const zb = -hcol[i], e = eta(i);
      if (e !== null) { ys[i] = Math.max(e, zb + 0.02); wet[i] = 1; }
      else if (sw !== null && sw > zb) { ys[i] = zb + Math.min(sw - zb, 0.25); wet[i] = 1; }
      else ys[i] = zb;
    }
    const bedPath = () => { ctx.beginPath(); ctx.moveTo(0, Hc); for (let i = 0; i <= N; i++) ctx.lineTo(X(i * DX), Y(-hcol[i])); ctx.lineTo(W, Hc); ctx.closePath(); };

    // bed: painted concrete floor offshore, sand on the beach
    const toe = S.beach ? Math.max(0, XS - S.h0 * S.beach) : LX;
    bedPath(); ctx.save(); ctx.clip();
    ctx.fillStyle = concPat; ctx.fillRect(0, 0, W, Hc);
    if (S.beach) { ctx.fillStyle = sandPat; ctx.beginPath(); ctx.moveTo(X(toe) - 2, Hc); ctx.lineTo(X(toe) - 2, Y(-S.h0) - 2); ctx.lineTo(W, 0); ctx.lineTo(W, Hc); ctx.fill(); }
    const wetS = ctx.createLinearGradient(0, y0 - 18, 0, y0 + 10);
    wetS.addColorStop(0, "rgba(60,42,18,0)"); wetS.addColorStop(1, "rgba(60,42,18,.32)");
    ctx.fillStyle = wetS; ctx.fillRect(0, y0 - 18, W, Hc);
    const sh = ctx.createLinearGradient(0, Y(-S.h0) - 30, 0, Hc); sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(20,15,5,.35)");
    ctx.fillStyle = sh; ctx.fillRect(0, 0, W, Hc);
    ctx.restore();

    // water seen through the glass
    const surf = () => { for (let i = 0; i <= N; i++) i ? ctx.lineTo(X(i * DX), Y(ys[i])) : ctx.moveTo(0, Y(ys[0])); };
    const wg = ctx.createLinearGradient(0, y0 - 10, 0, Y(-S.h0));
    wg.addColorStop(0, "rgba(42,131,196,.92)"); wg.addColorStop(1, "rgba(10,47,92,.97)");
    const waterPath = () => { ctx.beginPath(); surf(); for (let i = N; i >= 0; i--) ctx.lineTo(X(i * DX), Y(-hcol[i]) + 1); ctx.closePath(); };
    waterPath(); ctx.fillStyle = wg; ctx.fill();
    // underside of the surface: the silvery band you see through a flume wall
    ctx.save(); waterPath(); ctx.clip();
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(226,240,240,.32)"; ctx.lineWidth = 9; ctx.beginPath(); surf(); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 3; ctx.beginPath(); surf(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "rgba(12,58,104,.9)"; ctx.lineWidth = 1.2; ctx.beginPath(); // meniscus line
    let on = false;
    for (let i = 0; i <= N; i++) { if (wet[i]) { on ? ctx.lineTo(X(i * DX), Y(ys[i])) : ctx.moveTo(X(i * DX), Y(ys[i])); on = true; } else on = false; }
    ctx.stroke();

    // aerated water and foam where waves break
    if (iBreak >= 0) {
      for (let i = Math.max(1, iBreak); i <= N; i += 2) {
        if (!wet[i] || hcol[i] <= 0.04) continue;
        const front = ys[i] - ys[i - 1] < 0, hi = ys[i] > 0.1 * Hbreak;
        if (front && hi) {
          const cx = X(i * DX), cy = Y(ys[i]), rr = Math.max(4, Math.min(28, (ys[i] + 0.3 * hcol[i]) * sz * .9));
          const gr = ctx.createRadialGradient(cx, cy + rr * .35, 1, cx, cy + rr * .35, rr);
          gr.addColorStop(0, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = gr; ctx.fillRect(cx - rr, cy - 2, rr * 2, rr * 1.6);
          for (let j = 0; j < 4; j++) {
            const q1 = ((i * 131 + j * 71 + Math.floor(t * 14)) % 97) / 97, q2 = ((i * 57 + j * 29 + Math.floor(t * 11)) % 89) / 89;
            ctx.fillStyle = `rgba(255,255,255,${.5 + q1 * .45})`;
            ctx.beginPath(); ctx.arc(cx + (q1 - .5) * 8, cy + q2 * rr * .9, .6 + q2 * 1.4, 0, TAU); ctx.fill();
          }
        }
      }
    }

    // tracer beads, photographed with a long exposure: each leaves a fading streak along its orbit
    if (S.orbits) {
      const step = Math.max(10, 30 / sx), exp = Math.min(0.85, 0.75) * S.T, K = 14, pts = [];
      for (let x = 5; x < LX; x += step) {
        const i = Math.round(x / DX), h = hcol[i];
        if (h < 0.6) continue;
        for (const f of [0.08, 0.28, 0.5, 0.74]) {
          const z = -h * f, [, , ax, az] = disp(i, z);
          const m = Math.min(sz, ax > 0 ? 5 * sx / ax : sz, az > 0 ? 0.11 * h * sz / az : sz);
          const tr = [];
          for (let j = 0; j <= K; j++) { const [dx, dz] = disp(i, z, t - exp * j / K); tr.push([X(x) + dx * m, Y(z) - dz * m]); }
          pts.push(tr);
        }
      }
      ctx.lineCap = "round"; ctx.lineWidth = 1.6;
      for (let j = K; j >= 1; j--) {
        ctx.strokeStyle = `rgba(250,252,250,${(0.55 * (1 - j / K)).toFixed(3)})`;
        ctx.beginPath();
        for (const tr of pts) { ctx.moveTo(tr[j][0], tr[j][1]); ctx.lineTo(tr[j - 1][0], tr[j - 1][1]); }
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,.95)";
      ctx.beginPath(); for (const tr of pts) { ctx.moveTo(tr[0][0] + 1.6, tr[0][1]); ctx.arc(tr[0][0], tr[0][1], 1.6, 0, TAU); } ctx.fill();
    }

    // wave group outline (an overlay to read, not part of the tank)
    if (S.groups) {
      ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.2; ctx.setLineDash([4, 4]); ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= N; i++) {
        if (hcol[i] <= 0.04) break;
        let re = 0, im = 0;
        for (const cp of comps) {
          const A = cp.a * cp.ks[i] * fb[i] * ramp(cp, i), th = cp.phi[i] - cp.w * t;
          re += A * Math.cos(th); im += A * Math.sin(th);
        }
        const yy = Y(Math.hypot(re, im)) - 4;
        pen ? ctx.lineTo(X(i * DX), yy) : ctx.moveTo(X(i * DX), yy); pen = true;
      }
      ctx.stroke(); ctx.setLineDash([]);
    }

    // wavemaker: a steel flap on a piston rod
    // the stroke is drawn at the same magnification as the particle orbits so it is easy to see
    const [px, , pax] = disp(0, -0.2), pm = pax > 0 ? Math.min(sz, 28 / pax) : sz;
    const stroke = Math.max(26, pax * pm), fx = 6 + stroke + (pax > 0 ? px * pm * stroke / (pax * pm) : 0);
    const ftop = Math.min(y0 - 26, Y(S.H + 1));
    ctx.drawImage(bg, 0, 0, fx * dpr, Hc * dpr, 0, 0, fx, Hc); // dry space behind the flap
    ctx.fillStyle = steel(fx, 0, fx + 8, 0, true); ctx.fillRect(fx, ftop, 8, Y(-S.h0) - ftop);
    ctx.fillStyle = "#59626a"; ctx.fillRect(0, ftop + 10, fx + 2, 4);

    // wave gauge: a thin probe hanging from a carriage on the top rail
    const gi = Math.round(gaugeX / DX), gxp = X(gaugeX), gz = wet[gi] ? ys[gi] : -hcol[gi];
    ctx.strokeStyle = "#041E42"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(gxp, Y(-hcol[gi])); ctx.lineTo(gxp, Math.min(y0 - 46, Y(gz) - 14)); ctx.stroke();
    ctx.fillStyle = "#FCD34D"; ctx.strokeStyle = "#041E42"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(gxp, Y(gz), 5.5, 0, TAU); ctx.fill(); ctx.stroke();

    // glass panel joints, top rail and floor rail with a tape measure
    ctx.fillStyle = steel(0, 0, 0, 10, false); ctx.fillRect(0, 0, W, 10);
    ctx.fillStyle = steel(0, Hc - 16, 0, Hc, false); ctx.fillRect(0, Hc - 16, W, 16);
    ctx.fillStyle = "#e9e4d2"; ctx.fillRect(0, Hc - 13, W, 9);
    ctx.fillStyle = "#3a3a36"; ctx.font = "500 8px 'IBM Plex Mono', monospace"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    for (let m = 0; m <= LX; m += 5) {
      const x = X(m), big = m % 50 === 0, mid = m % 10 === 0;
      if (!mid && sx * 5 < 6) continue;
      ctx.fillRect(x, Hc - 13, 1, big ? 8 : mid ? 5 : 3);
      if (big && m && m < LX) ctx.fillText(`${m} m`, x + 2, Hc - 5.5);
    }
    // glare on the glass
    const gl = ctx.createLinearGradient(W * .15, 0, W * .45, Hc);
    gl.addColorStop(0, "rgba(255,255,255,0)"); gl.addColorStop(.48, "rgba(255,255,255,.07)"); gl.addColorStop(.52, "rgba(255,255,255,.11)"); gl.addColorStop(.6, "rgba(255,255,255,0)");
    ctx.fillStyle = gl; ctx.fillRect(0, 10, W, Hc - 26);

    // small labels, like notes on the glass
    ctx.font = "500 11px 'IBM Plex Sans', system-ui, sans-serif"; ctx.fillStyle = "rgba(30,38,42,.85)";
    ctx.textAlign = "left"; ctx.fillText("Wavemaker", fx + 14, 24);
    ctx.textAlign = gxp > W - 90 ? "right" : "left"; ctx.fillText("Wave gauge", gxp + (gxp > W - 90 ? -10 : 10), Math.min(y0 - 50, Y(gz) - 18));
    if (iBreak > 0 && Math.abs(X(iBreak * DX) - gxp) > 80) {
      const bx = X(iBreak * DX); ctx.textAlign = "center"; ctx.fillText("Breaking", Math.min(W - 30, bx), Math.max(40, y0 - 34));
      ctx.fillRect(Math.min(W - 30, bx) - .5, Math.max(44, y0 - 30), 1, 10);
    }
    return { gz: wet[gi] ? ys[gi] : null };
  }

  /* ---------- gauge record ---------- */
  const SPAN = 40;
  function record(z) {
    rec.push([t, z]);
    while (rec.length && rec[0][0] < t - SPAN) rec.shift();
    const n = rec.length;
    if (n > 2 && rec[n - 2][1] < 0 && rec[n - 1][1] >= 0) { // zero up-crossing closes a wave
      const last = waves.length ? waves[waves.length - 1].t : null;
      const seg = rec.filter(r => last !== null && r[0] >= last);
      if (seg.length > 3) {
        const zs = seg.map(r => r[1]);
        waves.push({ t, H: Math.max(...zs) - Math.min(...zs), T: t - last });
      } else waves.push({ t, H: 0, T: 0 });
      if (waves.length > 30) waves.shift();
    }
  }
  function drawGauge() {
    const w = gcv.clientWidth, h = gcv.clientHeight;
    gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gctx.clearRect(0, 0, w, h);
    gctx.fillStyle = "#F5F7FA"; gctx.fillRect(0, 0, w, h);
    const amp = Math.max(0.5, S.H * 1.6, ...rec.map(r => Math.abs(r[1]))) , mid = h / 2;
    gctx.strokeStyle = "#DCE3EB"; gctx.lineWidth = 1;
    gctx.beginPath(); gctx.moveTo(0, mid); gctx.lineTo(w, mid); gctx.stroke();
    gctx.strokeStyle = "#0B6FB8"; gctx.lineWidth = 2; gctx.beginPath();
    rec.forEach(([tt, z], j) => { const x = w - (t - tt) / SPAN * w, y = mid - z / amp * (h / 2 - 10); j ? gctx.lineTo(x, y) : gctx.moveTo(x, y); });
    gctx.stroke();
    gctx.fillStyle = "#4A5A70"; gctx.font = "500 11px 'IBM Plex Sans', system-ui, sans-serif";
    gctx.textAlign = "left"; gctx.fillText(`${SPAN} s ago`, 8, h - 7);
    gctx.textAlign = "right"; gctx.fillText("now", w - 8, h - 7);
    gctx.textAlign = "left"; gctx.fillText(`+${fmt(amp, 1)} m`, 8, 14);
    const good = waves.filter(v => v.H > 0).slice(-6);
    const gOut = out("gauge"), d = hcol[Math.round(gaugeX / DX)];
    if (d <= 0.04) gOut.textContent = `Gauge at ${Math.round(gaugeX)} m is on dry sand. Drag it back into the water.`;
    else if (!good.length) gOut.textContent = `Gauge at ${Math.round(gaugeX)} m from the wavemaker, ${fmt(d)} m deep. Waiting for waves…`;
    else {
      const v = good[good.length - 1], Hmax = Math.max(...good.map(x => x.H));
      gOut.textContent = `Gauge at ${Math.round(gaugeX)} m, ${fmt(d)} m deep. Last wave ${fmt(v.H)} m high, ${fmt(v.T)} s long` +
        (good.length > 2 ? `; biggest of the last ${good.length}: ${fmt(Hmax)} m.` : ".");
    }
  }

  /* ---------- loop ---------- */
  let last = 0, visible = true;
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (running && visible) t += dt * S.speed;
    const { gz } = draw();
    if (running && visible && dt) record(gz === null ? 0 : gz);
    drawGauge();
    requestAnimationFrame(frame);
  }

  /* ---------- controls ---------- */
  function readUI() {
    S.T = +ui.T.value; S.H = +ui.H.value; S.h0 = +ui.h.value; S.beach = +ui.beach.value;
    S.groups = ui.groups.checked; S.orbits = ui.orbits.checked; S.speed = +ui.speed.value;
    q('[data-v="T"]').textContent = `${fmt(S.T, 1)} s`;
    q('[data-v="H"]').textContent = `${fmt(S.H, 1)} m`;
    q('[data-v="h"]').textContent = `${fmt(S.h0, 0)} m`;
  }
  function changed(e) {
    const groupsFlip = e && e.target === ui.groups;
    readUI(); setup(); scale();
    if (groupsFlip || (e && e.target === ui.beach)) restart();
    if (hcol[Math.round(gaugeX / DX)] <= 0.04) gaugeX = Math.min(gaugeX, (iShore - 4) * DX);
  }
  root.querySelectorAll(".tank__ctrl input, .tank__ctrl select, #wt-speed").forEach(el => el.addEventListener("input", changed));
  ui.play.addEventListener("click", () => { running = !running; ui.play.textContent = running ? "Pause" : "Play"; ui.play.setAttribute("aria-pressed", String(!running)); });
  ui.restart.addEventListener("click", () => { restart(true); if (!running) ui.play.click(); });
  ui.scale.addEventListener("click", () => { S.trueScale = !S.trueScale; scale(); });

  // drag the gauge along the tank
  let dragging = false;
  const moveGauge = e => {
    const r = cv.getBoundingClientRect();
    gaugeX = Math.min(LX - 2, Math.max(4, (e.clientX - r.left) / sx));
    rec = []; waves = [];
  };
  cv.addEventListener("pointerdown", e => { dragging = true; cv.setPointerCapture(e.pointerId); moveGauge(e); });
  cv.addEventListener("pointermove", e => { if (dragging) moveGauge(e); });
  cv.addEventListener("pointerup", () => { dragging = false; });

  // ready-made experiments
  document.querySelectorAll("[data-wt-preset]").forEach(b => b.addEventListener("click", () => {
    const p = JSON.parse(b.dataset.wtPreset);
    if (p.T != null) ui.T.value = p.T;
    if (p.H != null) ui.H.value = p.H;
    if (p.h != null) ui.h.value = p.h;
    if (p.beach != null) ui.beach.value = p.beach;
    ui.groups.checked = !!p.groups; ui.orbits.checked = p.orbits !== false;
    if (p.gauge != null) gaugeX = p.gauge;
    S.trueScale = !!p.trueScale;
    readUI(); setup(); scale(); restart(!!p.fresh);
    if (!running) ui.play.click();
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  new ResizeObserver(size).observe(cv);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; last = 0; }).observe(cv);
  document.addEventListener("visibilitychange", () => { last = 0; });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { running = false; ui.play.textContent = "Play"; }

  readUI(); setup(); size(); restart(); requestAnimationFrame(frame);
})();
