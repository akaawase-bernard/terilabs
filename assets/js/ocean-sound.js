/* TeriLabs Virtual Lab: sound in the ocean.
   Acoustic ray tracing through a range-independent sound-speed profile c(z).
   z is depth (positive down), theta the ray angle from horizontal (positive down).
   Ray equations, integrated with RK4 along the path length s:
     dr/ds = cos theta, dz/ds = sin theta, dtheta/ds = -(c'(z)/c(z)) cos theta, dt/ds = 1/c
   which keeps cos(theta)/c constant along each ray (Snell's law).
   The surface and the flat seabed reflect perfectly: the profile is mirrored about both,
   so a step that crosses a boundary is folded back exactly.
   Sound speed from Mackenzie (1981), or the Munk (1974) canonical profile.
   Distances in metres, time in seconds. */
(() => {
  const root = document.querySelector("[data-os]");
  if (!root) return;
  const poster = location.hash === "#poster";
  if (poster) document.documentElement.classList.add("wt-poster");

  /* ---------- physics ---------- */
  const ZB = 5000, DS = 30, RAD = Math.PI / 180, NEAR = 50;

  // Mackenzie (1981): T in degrees C, S in psu, D depth in m
  const mackenzie = (T, S, D) =>
    1448.96 + 4.591 * T - 5.304e-2 * T * T + 2.374e-4 * T * T * T + 1.340 * (S - 35) +
    1.630e-2 * D + 1.675e-7 * D * D - 1.025e-2 * T * (S - 35) - 7.139e-13 * T * D * D * D;

  // smooth decay: 1 at z0, 0 at z1, e-folding scale H
  const decay = (z, z0, z1, H) => (Math.exp(-(z - z0) / H) - Math.exp(-(z1 - z0) / H)) / (1 - Math.exp(-(z1 - z0) / H));

  const PROFILES = {
    munk: { // Munk canonical: axis at 1300 m, c = 1500 m/s there
      c: z => { const e = 2 * (z - 1300) / 1300; return 1500 * (1 + 0.00737 * (e - 1 + Math.exp(-e))); },
    },
    tropical: { // 50 m mixed layer at 28 C, thermocline to 5 C at 1000 m, 1.5 C at 5000 m
      T: z => z <= 50 ? 28 : z <= 1000 ? 5 + 23 * decay(z, 50, 1000, 200) : 1.5 + 3.5 * decay(z, 1000, 5000, 1200),
    },
    summer: { // 80 m mixed layer at 16 C, thermocline to 4 C at 1000 m, 2 C at depth
      T: z => z <= 80 ? 16 : z <= 1000 ? 4 + 12 * decay(z, 80, 1000, 250) : 2 + 2 * decay(z, 1000, 5000, 800),
    },
    polar: { // -1.5 C at the surface, +0.5 C at 300 m, then 0 C at depth
      T: z => z <= 300 ? -1.5 + 2 * Math.sin(Math.PI * z / 600) ** 2 : 0.5 * Math.exp(-(z - 300) / 400),
    },
  };
  const SAL = 35;

  // c and dc/dz on a 1 m grid from the surface to the seabed
  function buildProfile(key) {
    const p = PROFILES[key], c = new Float64Array(ZB + 1), dc = new Float64Array(ZB + 1);
    const T = p.T ? new Float64Array(ZB + 1) : null;
    for (let z = 0; z <= ZB; z++) {
      if (T) { T[z] = p.T(z); c[z] = mackenzie(T[z], SAL, z); } else c[z] = p.c(z);
    }
    // round off the corner at the base of a mixed layer (a 3 x 15 m running mean), as in real profiles;
    // a sharp corner in c'(z) would cost the integrator accuracy
    if (T) for (let pass = 0; pass < 3; pass++) {
      const src = c.slice();
      for (let z = 0; z <= ZB; z++) {
        let s = 0, k = 0;
        for (let j = z - 7; j <= z + 7; j++) if (j >= 0 && j <= ZB) { s += src[j]; k++; }
        c[z] = s / k;
      }
    }
    for (let z = 0; z <= ZB; z++) dc[z] = z === 0 ? c[1] - c[0] : z === ZB ? c[ZB] - c[ZB - 1] : (c[z + 1] - c[z - 1]) / 2;
    let iMin = 0;
    for (let z = 1; z <= ZB; z++) if (c[z] < c[iMin]) iMin = z;
    return { key, c, dc, T, zAxis: iMin, cMin: c[iMin] };
  }

  // c and c' at depth z in the medium mirrored about the surface and the seabed
  let SC = 0, SD = 0;
  function sample(P, z) {
    let s = 1;
    if (z < 0) { z = -z; s = -1; } else if (z > ZB) { z = 2 * ZB - z; s = -1; }
    if (z < 0) z = 0; else if (z > ZB) z = ZB;
    const i = Math.min(ZB - 1, Math.floor(z)), f = z - i;
    SC = P.c[i] + f * (P.c[i + 1] - P.c[i]);
    SD = s * (P.dc[i] + f * (P.dc[i + 1] - P.dc[i]));
  }
  const cAt = (P, z) => { sample(P, z); return SC; };
  const turn = (P, z, th) => { sample(P, z); return -(SD / SC) * Math.cos(th); };

  // one ray from depth z0 at launch angle th0 (radians, positive down) out to range rmax
  function trace(P, z0, th0, rmax, ds = DS) {
    const c0 = cAt(P, z0), cosMin = Math.max(0.05, Math.cos(th0) * P.cMin / c0);
    const nmax = Math.ceil(rmax / (ds * cosMin)) + 8;
    const R = new Float32Array(nmax), Z = new Float32Array(nmax), Tt = new Float32Array(nmax);
    let r = 0, z = z0, th = th0, t = 0, n = 0, surf = 0, bot = 0, snell = 0;
    const inv0 = Math.cos(th0) / c0;
    R[0] = 0; Z[0] = z; Tt[0] = 0; n = 1;
    while (r < rmax && n < nmax) {
      const h = ds;
      const a1 = turn(P, z, th), b1 = 1 / SC;
      const th2 = th + 0.5 * h * a1, z2 = z + 0.5 * h * Math.sin(th);
      const a2 = turn(P, z2, th2), b2 = 1 / SC;
      const th3 = th + 0.5 * h * a2, z3 = z + 0.5 * h * Math.sin(th2);
      const a3 = turn(P, z3, th3), b3 = 1 / SC;
      const th4 = th + h * a3, z4 = z + h * Math.sin(th3);
      const a4 = turn(P, z4, th4), b4 = 1 / SC;
      let rn = r + h / 6 * (Math.cos(th) + 2 * Math.cos(th2) + 2 * Math.cos(th3) + Math.cos(th4));
      let zn = z + h / 6 * (Math.sin(th) + 2 * Math.sin(th2) + 2 * Math.sin(th3) + Math.sin(th4));
      let thn = th + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4);
      let tn = t + h / 6 * (b1 + 2 * b2 + 2 * b3 + b4);
      if (zn < 0) { zn = -zn; thn = -thn; surf++; } else if (zn > ZB) { zn = 2 * ZB - zn; thn = -thn; bot++; }
      if (rn > rmax) { // finish exactly at rmax
        const f = (rmax - r) / (rn - r);
        if (Math.sign(zn - z) === Math.sign(thn) || zn === z) { zn = z + f * (zn - z); }
        tn = t + f * (tn - t); rn = rmax;
      }
      r = rn; z = zn; th = thn; t = tn;
      R[n] = r; Z[n] = z; Tt[n] = t; n++;
      const err = Math.abs(Math.cos(th) / cAt(P, z) / inv0 - 1);
      if (err > snell) snell = err;
    }
    return { th0, R, Z, T: Tt, n, surf, bot, snell, tEnd: Tt[n - 1] };
  }

  // range at which a ray that is horizontal at the near-surface sound-speed maximum
  // (the top of the thermocline) comes back up to that depth: the convergence-zone spacing
  function czSpacing(P) {
    let zL = 0;
    for (let z = 1; z <= 400; z++) if (P.c[z] > P.c[zL]) zL = z;
    if (zL >= 400) return { none: "increase" };
    let r = 0, z = zL, th = 0.1 * RAD, deep = zL;
    const h = 20;
    while (r < 400000) {
      const a1 = turn(P, z, th), th2 = th + 0.5 * h * a1, z2 = z + 0.5 * h * Math.sin(th);
      const a2 = turn(P, z2, th2), th3 = th + 0.5 * h * a2, z3 = z + 0.5 * h * Math.sin(th2);
      const a3 = turn(P, z3, th3), th4 = th + h * a3, z4 = z + h * Math.sin(th3);
      const a4 = turn(P, z4, th4);
      const rn = r + h / 6 * (Math.cos(th) + 2 * Math.cos(th2) + 2 * Math.cos(th3) + Math.cos(th4));
      const zn = z + h / 6 * (Math.sin(th) + 2 * Math.sin(th2) + 2 * Math.sin(th3) + Math.sin(th4));
      th += h / 6 * (a1 + 2 * a2 + 2 * a3 + a4);
      if (zn >= ZB) return { none: "bottom", zL };
      if (zn > deep) deep = zn;
      if (deep > zL + 10 && zn <= zL && th < 0) return { r: r + (rn - r) * (z - zL) / (z - zn), zL, deep };
      r = rn; z = zn;
    }
    return { none: "far", zL };
  }

  // where a ray crosses range R: depth, travel time and angle
  function atRange(ray, R) {
    const A = ray.R;
    if (R > A[ray.n - 1]) return null;
    let lo = 0, hi = ray.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (A[m] <= R) lo = m; else hi = m; }
    const dr = A[hi] - A[lo], f = dr > 0 ? (R - A[lo]) / dr : 0;
    let dz = ray.Z[hi] - ray.Z[lo];
    // a reflection inside this step folds the depth: use the slope of the neighbouring step instead
    if (lo > 0 && Math.sign(dz) !== Math.sign(ray.Z[lo] - ray.Z[lo - 1]) && Math.abs(dz) > 1e-6) dz = ray.Z[lo] - ray.Z[lo - 1];
    return { z: ray.Z[lo] + f * (ray.Z[hi] - ray.Z[lo]), t: ray.T[lo] + f * (ray.T[hi] - ray.T[lo]), th: Math.atan2(dz, dr || 1) };
  }

  /* ---------- state ---------- */
  const q = s => root.querySelector(s);
  const out = name => q(`[data-os="${name}"]`);
  const ui = {
    prof: q("#os-prof"), zs: q("#os-zs"), ang: q("#os-ang"), n: q("#os-n"), range: q("#os-range"), depth: q("#os-depth"),
    speed: q("#os-speed"), play: q("[data-os-play]"), restart: q("[data-os-restart]"),
  };
  const cv = root.querySelector(".tank__cv"), ctx = cv.getContext("2d");
  const pcv = root.querySelector(".sim-os__prof"), pctx = pcv.getContext("2d");
  const S = { prof: "munk", zs: 1300, ang: 12, n: 31, range: 100, depth: 5000, speed: 10 };
  const cache = {};
  let P = null, rays = [], tEnd = 0, cz = null, rx = { r: 60000, z: 1300 };
  let tNow = Infinity, tDrawn = 0, running = !poster, visible = true, dirty = true;

  function compute() {
    P = cache[S.prof] || (cache[S.prof] = buildProfile(S.prof));
    rays = [];
    const n = S.n, a = S.ang * RAD;
    for (let k = 0; k < n; k++) rays.push(trace(P, S.zs, n > 1 ? -a + 2 * a * k / (n - 1) : 0, S.range * 1000));
    tEnd = Math.max(...rays.map(r => r.tEnd));
    cz = czSpacing(P);
    rx.r = Math.min(rx.r, S.range * 1000 - 100); rx.z = Math.min(rx.z, S.depth);
    readouts(); note();
  }

  /* ---------- readouts ---------- */
  const fmt = (v, d = 1) => v.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d, useGrouping: false });
  function readouts() {
    const cs = P.c[0], cb = P.c[ZB], za = P.zAxis;
    out("axis").textContent = za < 5 ? "At the surface (surface channel)" : za > ZB - 5 ? "At the seabed" : `${fmt(za, 0)} m`;
    out("cmin").textContent = `${fmt(P.cMin)} m/s`;
    out("crit").textContent = za < 5
      ? `${fmt(Math.acos(cs / cb) / RAD)}° for a source at the surface; steeper rays reach the seabed`
      : `${fmt(Math.acos(P.cMin / Math.min(cs, cb)) / RAD)}° for a source on the axis`;
    out("cz").textContent = cz.r ? `About ${fmt(cz.r / 1000, 0)} km` :
      cz.none === "increase" ? "None: sound speed increases with depth, so rays bend up" :
      cz.none === "bottom" ? "None: near-surface rays reach the seabed first" : "None within 400 km";
    out("csrc").textContent = `${fmt(cAt(P, S.zs))} m/s`;
  }
  function note() {
    const hits = [];
    for (const ray of rays) {
      const p = atRange(ray, rx.r);
      if (p && Math.abs(p.z - rx.z) * Math.cos(p.th) <= NEAR) hits.push(p.t);
    }
    const where = `Receiver at ${fmt(rx.r / 1000)} km range, ${fmt(rx.z, 0)} m deep: `;
    hits.sort((a, b) => a - b);
    out("rx").textContent = !hits.length ? where + `no ray of this fan passes within ${NEAR} m.` :
      hits.length === 1 ? where + `1 ray passes within ${NEAR} m, arriving ${fmt(hits[0], 2)} s after the pulse.` :
      hits[hits.length - 1] - hits[0] < 0.005 ? where + `${hits.length} rays pass within ${NEAR} m, all arriving ${fmt(hits[0], 2)} s after the pulse.` :
      where + `${hits.length} rays pass within ${NEAR} m. First arrival ${fmt(hits[0], 2)} s, last ${fmt(hits[hits.length - 1], 2)} s after the pulse.`;
  }

  /* ---------- drawing ---------- */
  const FONT = "500 11px 'IBM Plex Sans', system-ui, sans-serif", MONO = "11px 'IBM Plex Mono', ui-monospace, monospace";
  const M = { l: 52, r: 14, t: 22, b: 36 }, PM = { l: 44, r: 10, t: 22, b: 36 };
  let W = 0, H = 0, PW = 0, PH = 0, dpr = 1, sx = 1, sy = 1;
  let bg = null, layer = null, lctx = null;
  const X = r => M.l + r * sx, Y = z => M.t + z * sy;

  const mix = (a, b, f) => {
    const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
    const A = p(a), B = p(b);
    return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * f)).join(",")})`;
  };
  const ramp = (stops, f) => { const x = Math.min(1, Math.max(0, f)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)); return mix(stops[i], stops[i + 1], x - i); };
  // refracted-only rays in the blue half of RdBu, rays that reflect in the red half; steeper = further from horizontal
  const BLUES = ["#053061", "#2166ac", "#4393c3"], REDS = ["#d6604d", "#b2182b", "#67001f"];
  const rayColour = ray => {
    const f = S.ang > 0 ? Math.abs(ray.th0) / (S.ang * RAD) : 0;
    return ray.surf || ray.bot ? ramp(REDS, f) : ramp(BLUES, f);
  };

  // small label with a white halo so it stays readable over the rays
  function label(g, txt, x, y) {
    g.save(); g.strokeStyle = "rgba(255,255,255,.85)"; g.lineWidth = 3; g.lineJoin = "round";
    g.strokeText(txt, x, y); g.restore(); g.fillText(txt, x, y);
  }

  function niceStep(span, px, minPx) {
    for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000]) if (span / s * minPx <= px) return s;
    return 5000;
  }

  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth;
    H = Math.round(Math.min(440, Math.max(280, W * 0.6)));
    cv.style.height = H + "px"; cv.width = W * dpr; cv.height = H * dpr;
    PW = pcv.clientWidth;
    const stacked = pcv.offsetTop > cv.offsetTop + 10;
    PH = stacked ? 280 : H;
    pcv.style.height = PH + "px"; pcv.width = PW * dpr; pcv.height = PH * dpr;
    rebuild();
  }

  // static background: water, grid, axes, seabed and the channel axis
  function rebuild() {
    if (!W) return;
    sx = (W - M.l - M.r) / (S.range * 1000); sy = (H - M.t - M.b) / S.depth;
    bg = document.createElement("canvas"); bg.width = W * dpr; bg.height = H * dpr;
    const b = bg.getContext("2d"); b.scale(dpr, dpr);
    const x0 = M.l, x1 = W - M.r, y0 = M.t, y1 = H - M.b;
    b.fillStyle = "#ffffff"; b.fillRect(0, 0, W, H);
    b.fillStyle = "#dceaf6"; b.fillRect(x0, y0, x1 - x0, y1 - y0);
    // grid and ticks
    const rs = niceStep(S.range, x1 - x0, 60), zs = niceStep(S.depth, y1 - y0, 34);
    b.strokeStyle = "rgba(255,255,255,.8)"; b.lineWidth = 1; b.beginPath();
    for (let k = rs; k < S.range; k += rs) { const x = Math.round(X(k * 1000)) + .5; b.moveTo(x, y0); b.lineTo(x, y1); }
    for (let z = zs; z < S.depth; z += zs) { const y = Math.round(Y(z)) + .5; b.moveTo(x0, y); b.lineTo(x1, y); }
    b.stroke();
    b.fillStyle = "#4A5A70"; b.font = MONO; b.textBaseline = "top"; b.textAlign = "center";
    b.strokeStyle = "#4A5A70"; b.beginPath();
    for (let k = 0; k <= S.range; k += rs) { const x = Math.round(X(k * 1000)) + .5; b.moveTo(x, y1); b.lineTo(x, y1 + 4); b.fillText(String(k), Math.min(x, x1 - 8), y1 + 6); }
    b.textAlign = "right"; b.textBaseline = "middle";
    for (let z = 0; z <= S.depth; z += zs) { const y = Math.round(Y(z)) + .5; b.moveTo(x0 - 4, y); b.lineTo(x0, y); b.fillText(String(z), x0 - 6, Math.max(y0 + 5, y)); }
    b.stroke();
    b.font = FONT; b.textAlign = "center"; b.textBaseline = "alphabetic";
    b.fillText("Range (km)", (x0 + x1) / 2, H - 4);
    b.save(); b.translate(12, (y0 + y1) / 2); b.rotate(-Math.PI / 2); b.fillText("Depth (m)", 0, 0); b.restore();
    // sea surface and seabed
    b.fillStyle = "#2a83c4"; b.fillRect(x0, y0 - 1, x1 - x0, 2);
    b.font = FONT; b.textAlign = "left"; b.fillStyle = "#0a2f5c"; b.fillText("Sea surface", x0 + 2, y0 - 6);
    if (S.depth >= ZB) { b.fillStyle = "#8c7b57"; b.fillRect(x0, y1 - 1, x1 - x0, 3); }
    else { b.fillStyle = "#4A5A70"; b.textAlign = "right"; b.fillText(`Upper ${fmt(S.depth, 0)} m of ${fmt(ZB, 0)} m shown`, x1, y0 - 6); }
    // channel axis
    const za = P.zAxis;
    if (za >= 5 && za <= S.depth) {
      const y = Math.round(Y(za)) + .5;
      b.strokeStyle = "rgba(4,30,66,.55)"; b.setLineDash([5, 4]); b.beginPath(); b.moveTo(x0, y); b.lineTo(x1, y); b.stroke(); b.setLineDash([]);
      b.fillStyle = "#041E42"; b.textAlign = "right"; label(b, `Channel axis, ${fmt(za, 0)} m`, x1 - 4, y + 14);
    }
    // ray layer, redrawn up to the current time
    layer = document.createElement("canvas"); layer.width = W * dpr; layer.height = H * dpr;
    lctx = layer.getContext("2d"); lctx.scale(dpr, dpr);
    lctx.beginPath(); lctx.rect(x0, y0 - 1, x1 - x0, y1 - y0 + 2); lctx.clip();
    lctx.lineWidth = 1; lctx.lineJoin = "round"; lctx.globalAlpha = .62;
    tDrawn = 0; paintRays(tNow);
    drawProfile();
    dirty = true;
  }

  // a ray's position at time t, interpolated between stored points
  function headAt(ray, t, from = 0) {
    let lo = from, hi = ray.n - 1;
    if (t >= ray.T[hi]) return { i: hi, r: ray.R[hi], z: ray.Z[hi] };
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ray.T[m] <= t) lo = m; else hi = m; }
    const f = (t - ray.T[lo]) / (ray.T[hi] - ray.T[lo] || 1);
    let z = ray.Z[lo] + f * (ray.Z[hi] - ray.Z[lo]);
    return { i: lo, r: ray.R[lo] + f * (ray.R[hi] - ray.R[lo]), z };
  }

  // add ray segments between tDrawn and t to the layer
  function paintRays(t) {
    if (!lctx || !rays.length) return;
    const t0 = tDrawn, t1 = Math.min(t, tEnd + 1);
    if (t1 <= t0) return;
    for (const ray of rays) {
      if (t0 >= ray.tEnd) continue;
      const a = headAt(ray, t0), bb = headAt(ray, t1, a.i);
      lctx.strokeStyle = rayColour(ray);
      lctx.beginPath(); lctx.moveTo(X(a.r), Y(a.z));
      for (let i = a.i + 1; i <= bb.i; i++) lctx.lineTo(X(ray.R[i]), Y(ray.Z[i]));
      lctx.lineTo(X(bb.r), Y(bb.z));
      lctx.stroke();
    }
    tDrawn = t1;
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    ctx.drawImage(layer, 0, 0, W, H);
    const x0 = M.l, x1 = W - M.r, y0 = M.t, y1 = H - M.b;
    // wavefront: the head of each ray while a pulse is travelling
    if (tNow < tEnd) {
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0 - 2, x1 - x0, y1 - y0 + 4); ctx.clip();
      for (const ray of rays) {
        if (tNow >= ray.tEnd) continue;
        const h = headAt(ray, tNow);
        ctx.fillStyle = rayColour(ray); ctx.beginPath(); ctx.arc(X(h.r), Y(h.z), 2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    // source
    if (S.zs <= S.depth) {
      ctx.fillStyle = "#041E42"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x0, Y(S.zs), 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.font = FONT; ctx.textAlign = "left"; ctx.fillStyle = "#041E42";
      label(ctx, "Source", x0 + 8, Math.max(y0 + 12, Y(S.zs) - 7));
    }
    // receiver
    const rxp = X(rx.r), ryp = Y(rx.z);
    ctx.fillStyle = "#FCD34D"; ctx.strokeStyle = "#041E42"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(rxp, ryp, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.font = FONT; ctx.fillStyle = "#041E42";
    const right = rxp > x1 - 70;
    ctx.textAlign = right ? "right" : "left";
    label(ctx, "Receiver", rxp + (right ? -10 : 10), ryp < y0 + 16 ? ryp + 16 : ryp - 8);
    // legend
    if (W >= 480) {
      ctx.font = FONT; ctx.textAlign = "left";
      const items = [["Refracted only", BLUES[1]], ["Reflects at surface or seabed", REDS[1]]];
      const wL = Math.max(...items.map(i => ctx.measureText(i[0]).width)) + 34, lx = x1 - wL - 6, ly = y1 - 42;
      ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(lx, ly, wL, 36);
      items.forEach(([txt, col], j) => {
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(lx + 8, ly + 12 + j * 14); ctx.lineTo(lx + 24, ly + 12 + j * 14); ctx.stroke();
        ctx.fillStyle = "#0B1B33"; ctx.fillText(txt, lx + 30, ly + 16 + j * 14);
      });
    }
    out("time").textContent = tNow < tEnd ? `${fmt(tNow, 1)} s after the pulse` : `Full paths to ${S.range} km`;
  }

  function drawProfile() {
    if (!PW) return;
    const g = pctx, w = PW, h = PH;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    const x0 = PM.l, x1 = w - PM.r, y0 = PM.t, y1 = h - PM.b, zmax = S.depth, py = z => y0 + z / zmax * (y1 - y0);
    let lo = Infinity, hi = -Infinity;
    for (let z = 0; z <= zmax; z++) { lo = Math.min(lo, P.c[z]); hi = Math.max(hi, P.c[z]); }
    const cs = niceStep(hi - lo + 4, x1 - x0, 52);
    const cl = Math.floor((lo - 1) / cs) * cs, ch = Math.ceil((hi + 1) / cs) * cs, px = c => x0 + (c - cl) / (ch - cl) * (x1 - x0);
    g.fillStyle = "#F5F7FA"; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.strokeStyle = "#DCE3EB"; g.lineWidth = 1; g.strokeRect(x0 + .5, y0 + .5, x1 - x0 - 1, y1 - y0 - 1);
    const zs = niceStep(zmax, y1 - y0, 34);
    g.font = MONO; g.fillStyle = "#4A5A70"; g.strokeStyle = "#4A5A70";
    g.textAlign = "right"; g.textBaseline = "middle"; g.beginPath();
    for (let z = 0; z <= zmax; z += zs) { const y = Math.round(py(z)) + .5; g.moveTo(x0 - 4, y); g.lineTo(x0, y); g.fillText(String(z), x0 - 6, Math.max(y0 + 5, y)); }
    g.textAlign = "center"; g.textBaseline = "top";
    for (let c = cl; c <= ch + 1e-6; c += cs) { const x = Math.round(px(c)) + .5; g.moveTo(x, y1); g.lineTo(x, y1 + 4); g.fillText(String(c), Math.min(x, w - g.measureText(String(c)).width / 2 - 1), y1 + 6); }
    g.stroke();
    g.font = FONT; g.textBaseline = "alphabetic"; g.fillStyle = "#0B6FB8"; g.textAlign = "center";
    g.fillText("Sound speed (m/s)", (x0 + x1) / 2, h - 4);
    // temperature on its own scale, labelled along the top
    if (P.T) {
      let tl = Infinity, th = -Infinity;
      for (let z = 0; z <= zmax; z++) { tl = Math.min(tl, P.T[z]); th = Math.max(th, P.T[z]); }
      const ts = th - tl > 12 ? 10 : th - tl > 4 ? 5 : 1;
      const T0 = Math.floor(tl / ts) * ts, T1 = Math.max(T0 + ts, Math.ceil(th / ts) * ts), pt = T => x0 + (T - T0) / (T1 - T0) * (x1 - x0);
      g.strokeStyle = "#d6604d"; g.lineWidth = 1.3; g.setLineDash([4, 3]); g.beginPath();
      for (let z = 0; z <= zmax; z += Math.max(1, Math.round(zmax / 400))) { const x = pt(P.T[z]), y = py(z); z ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke(); g.setLineDash([]);
      g.font = MONO; g.fillStyle = "#b2182b"; g.textBaseline = "alphabetic";
      g.textAlign = "left"; g.fillText(String(T0).replace("-", "−"), x0, y0 - 6);
      g.textAlign = "right"; g.fillText(`${T1} °C`, x1, y0 - 6);
      g.font = FONT; g.textAlign = "center"; g.fillText("Temp.", (x0 + x1) / 2, y0 - 6);
    }
    // sound speed
    g.strokeStyle = "#0B6FB8"; g.lineWidth = 1.8; g.beginPath();
    for (let z = 0; z <= zmax; z += Math.max(1, Math.round(zmax / 600))) { const x = px(P.c[z]), y = py(z); z ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.lineTo(px(P.c[zmax]), py(zmax)); g.stroke();
    // channel axis and source depth
    if (P.zAxis >= 5 && P.zAxis <= zmax) {
      const y = Math.round(py(P.zAxis)) + .5;
      g.strokeStyle = "rgba(4,30,66,.55)"; g.lineWidth = 1; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.setLineDash([]);
      g.font = FONT; g.fillStyle = "#041E42"; g.textAlign = "right"; g.textBaseline = "alphabetic";
      g.fillText("Axis", x1 - 3, y - 4);
    }
    if (S.zs <= zmax) {
      g.fillStyle = "#041E42"; g.strokeStyle = "#fff"; g.lineWidth = 1.5;
      g.beginPath(); g.arc(px(P.c[S.zs]), py(S.zs), 4, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }

  /* ---------- loop ---------- */
  let last = 0;
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (running && visible && !document.hidden && tNow < Infinity) {
      tNow += dt * S.speed;
      if (tNow >= tEnd) { tNow = Infinity; stop(); }
      paintRays(tNow); dirty = true;
    }
    if (dirty && bg) { draw(); dirty = false; }
    requestAnimationFrame(frame);
  }
  function stop() { running = false; ui.play.textContent = "Play"; ui.play.setAttribute("aria-pressed", "true"); }
  function go() { running = true; ui.play.textContent = "Pause"; ui.play.setAttribute("aria-pressed", "false"); }
  function pulse() { tNow = 0; rebuild(); go(); }

  /* ---------- controls ---------- */
  function readUI() {
    S.prof = ui.prof.value; S.zs = +ui.zs.value; S.ang = +ui.ang.value; S.n = +ui.n.value;
    S.range = +ui.range.value; S.depth = +ui.depth.value; S.speed = +ui.speed.value;
    q('[data-v="zs"]').textContent = `${fmt(S.zs, 0)} m`;
    q('[data-v="ang"]').textContent = `±${fmt(S.ang, S.ang % 1 ? 1 : 0)}°`;
    q('[data-v="n"]').textContent = String(S.n);
  }
  function changed(e) {
    readUI();
    if (e && e.target === ui.speed) return;
    compute();
    if (running) pulse(); else rebuild();
  }
  root.querySelectorAll(".tank__ctrl input, .tank__ctrl select, #os-speed").forEach(el => el.addEventListener("input", changed));
  ui.play.addEventListener("click", () => {
    if (running) stop();
    else if (tNow === Infinity) pulse();
    else go();
  });
  ui.restart.addEventListener("click", pulse);

  // move the receiver: click, drag or arrow keys
  let dragging = false;
  const moveRx = e => {
    const b = cv.getBoundingClientRect();
    rx.r = Math.min(S.range * 1000, Math.max(0, (e.clientX - b.left - M.l) / sx));
    rx.z = Math.min(S.depth, Math.max(0, (e.clientY - b.top - M.t) / sy));
    note(); dirty = true;
  };
  cv.addEventListener("pointerdown", e => { dragging = true; cv.setPointerCapture(e.pointerId); moveRx(e); });
  cv.addEventListener("pointermove", e => { if (dragging) moveRx(e); });
  cv.addEventListener("pointerup", () => { dragging = false; });
  cv.addEventListener("pointercancel", () => { dragging = false; });
  cv.addEventListener("keydown", e => {
    const dr = S.range * 10, dz = S.depth / 100;
    const k = { ArrowLeft: [-dr, 0], ArrowRight: [dr, 0], ArrowUp: [0, -dz], ArrowDown: [0, dz] }[e.key];
    if (!k) return;
    e.preventDefault();
    rx.r = Math.min(S.range * 1000, Math.max(0, rx.r + k[0])); rx.z = Math.min(S.depth, Math.max(0, rx.z + k[1]));
    note(); dirty = true;
  });

  // ready-made experiments
  document.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
    const p = JSON.parse(b.dataset.preset);
    const set = (el, v) => { if (v != null) el.value = v; };
    set(ui.prof, p.prof); set(ui.zs, p.zs); set(ui.ang, p.ang); set(ui.n, p.n); set(ui.range, p.range); set(ui.depth, p.depth);
    readUI();
    if (p.rx) rx = { r: p.rx[0] * 1000, z: p.rx[1] };
    compute(); pulse();
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  new ResizeObserver(size).observe(cv);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; last = 0; }).observe(cv);
  document.addEventListener("visibilitychange", () => { last = 0; });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || poster) { running = false; tNow = Infinity; ui.play.textContent = "Play"; ui.play.setAttribute("aria-pressed", "true"); }
  else tNow = 0;

  readUI(); compute(); size(); requestAnimationFrame(frame);
})();
