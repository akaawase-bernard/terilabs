/* TeriLabs Virtual Lab: coastal upwelling.
   Two-layer reduced-gravity model of a straight coast (x offshore, y alongshore), linear
   spin-up solution for a wind that starts at t = 0 and then stays steady:
     tau = rho_air Cd U10^2,  f = 2 Omega sin(lat),  M = tau / (rho0 |f|)
     g' = g drho / rho0,  c = sqrt(g' H1),  R = c / |f|
     d(x,t) = H1 -/+ (M t / R) exp(-x/R)            (upwelling / downwelling)
   Once the interface reaches the surface (t* = H1 R / M) the upwelling profile becomes
   d = 0 for x < xf, d = H1 (1 - exp(-(x - xf)/R)) beyond, with H1 xf + H1 R = M t (volume kept).
   SI units inside; km, m/day and days only for display. */
(() => {
  const root = document.querySelector("[data-tank]");
  if (!root) return;
  const poster = location.hash === "#poster";
  if (poster) document.documentElement.classList.add("wt-poster");

  const g = 9.81, RHO0 = 1025, RHOA = 1.22, CD = 1.3e-3, OMEGA = 7.2921e-5, DAY = 86400;
  const LX = 100e3, ZMAX = 200, TMAX = 10, MIX = 10, TAU2 = Math.PI * 2;
  const WARM = "#f4a582", COLD = "#4393c3", INK = "#041E42", INK2 = "#4A5A70", LINE = "#DCE3EB",
        LAND = "#d8d2c2", LANDLINE = "#9a917c";
  const SST_RAMP = ["#4393c3", "#92c5de", "#d1e5f0", "#f7f7f7", "#fddbc7", "#f4a582"]; // RdBu, cold to warm
  const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";

  const cv = root.querySelector(".tank__cv"), ctx = cv.getContext("2d");
  const mcv = root.querySelector(".tank__gauge"), mctx = mcv.getContext("2d");
  const q = s => root.querySelector(s);
  const out = name => q(`[data-up="${name}"]`);
  const ui = {
    dir: q("#up-dir"), U: q("#up-U"), lat: q("#up-lat"), H1: q("#up-H1"), drho: q("#up-drho"),
    speed: q("#up-speed"), play: q("[data-up-play]"), restart: q("[data-up-restart]"),
  };

  const S = { up: true, U: 10, lat: 40, H1: 30, drho: 1.5, speed: 0.5 };
  const P = {}; // derived physics
  let tDay = 0, running = true, dirty = true, lastLat = 40;

  /* ---------- physics ---------- */
  function physics() {
    P.tau = RHOA * CD * S.U * S.U;
    P.f = 2 * OMEGA * Math.sin(S.lat * Math.PI / 180);
    P.M = P.tau / (RHO0 * Math.abs(P.f));
    P.gp = g * S.drho / RHO0;
    P.c = Math.sqrt(P.gp * S.H1);
    P.R = P.c / Math.abs(P.f);
    P.tstar = P.M > 0 ? S.H1 * P.R / P.M : Infinity; // s
    P.w = P.M / P.R; // m/s at the coast
    P.nh = P.f > 0;
    // alongshore wind direction: +1 = into the page (toward +y). NH upwelling needs +y.
    P.windIn = (P.nh === S.up);
  }
  // offshore position of the front (m); 0 before the interface outcrops
  const front = ts => S.up && P.M * ts > S.H1 * P.R ? P.M * ts / S.H1 - P.R : 0;
  function depth(x, ts) {
    const A = P.M * ts / P.R; // interface displacement at the coast (m)
    if (!S.up) return Math.min(ZMAX, S.H1 + A * Math.exp(-x / P.R));
    if (A <= S.H1) return S.H1 - A * Math.exp(-x / P.R);
    const xf = front(ts);
    return x < xf ? 0 : S.H1 * (1 - Math.exp(-(x - xf) / P.R));
  }

  /* ---------- formatting ---------- */
  const fmt = (v, d = 1) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
  const sig = v => v >= 100 ? fmt(v, 0) : v >= 10 ? fmt(v, 1) : fmt(v, 2);
  const latTxt = v => v === 0 ? "0°" : `${Math.abs(v)}°${v > 0 ? "N" : "S"}`;
  const dayTxt = d => d < 1 ? `${fmt(d * 24, 0)} hours` : `${fmt(d, d < 10 ? 2 : 1)} days`;

  function readouts() {
    out("tau").textContent = `${fmt(P.tau, 3)} N/m²`;
    out("gp").textContent = `g′ = ${fmt(P.gp, 4)} m/s², c = ${fmt(P.c, 2)} m/s`;
    out("R").textContent = `${fmt(P.R / 1000, 1)} km` + (P.R > LX ? " (wider than the section)" : "");
    const into = P.windIn ? "into the page (⊗)" : "out of the page (⊙)";
    out("dirnote").textContent = `${P.nh ? "Northern" : "Southern"} Hemisphere: coast on the ${P.windIn ? "left" : "right"} of the wind, which blows ${into}. Ekman transport ${S.up ? "offshore" : "toward the coast"}.`;
    if (!S.U) {
      out("M").textContent = "0 (no wind)";
      out("tstar").textContent = "No wind";
      out("w").textContent = "0 m/day";
      return;
    }
    out("M").textContent = `${sig(P.M)} m²/s (${fmt(P.M * 1000, 0)} m³/s per km of coast)`;
    out("tstar").textContent = S.up ? dayTxt(P.tstar / DAY) : "Does not happen with downwelling";
    out("w").textContent = `${fmt(P.w * DAY, 1)} m/day ${S.up ? "upward" : "downward"}`;
  }

  // time-dependent readouts and the live sentence
  let lastNote = "";
  function timeReadouts() {
    const ts = tDay * DAY, A = P.M * ts / P.R;
    const rise = out("rise"), band = out("band");
    const day = `Day ${fmt(tDay, 1)}`;
    let note;
    if (!S.U) {
      rise.textContent = "0 m"; band.textContent = "None";
      note = `${day}: there is no wind, so the layers stay level.`;
    } else if (!S.up) {
      const dz = Math.min(A, ZMAX - S.H1);
      rise.textContent = `${fmt(dz, 1)} m down (downwelling)`;
      band.textContent = "None: warm water piles up at the coast";
      note = `${day}: warm surface water is pushed toward the coast and the interface there has been forced ${fmt(dz, 0)} m down` +
        (A >= ZMAX - S.H1 ? ", to the bottom of the section." : ".");
    } else if (A < S.H1) {
      rise.textContent = `${fmt(A, 1)} m`;
      band.textContent = `None yet (cold water reaches the surface on day ${fmt(P.tstar / DAY, 1)})`;
      note = `${day}: the interface at the coast has risen ${fmt(A, 0)} m and is ${fmt(S.H1 - A, 0)} m below the surface.`;
    } else {
      const xf = front(ts);
      rise.textContent = `${fmt(S.H1, 0)} m: it has reached the surface`;
      band.textContent = `${fmt(xf / 1000, 1)} km` + (xf > LX ? " (wider than the section)" : "");
      note = `${day}: cold water has reached the surface and the cold band is ${fmt(xf / 1000, 1)} km wide, growing by ${fmt(P.M / S.H1 * DAY / 1000, 1)} km a day.`;
    }
    if (tDay >= TMAX) note += " The wind has blown for 10 days; press Restart wind to run it again.";
    if (note !== lastNote) { out("note").textContent = note; lastNote = note; }
  }

  /* ---------- drawing helpers ---------- */
  let W = 0, Hc = 0, MW = 0, MH = 0, dpr = 1;
  let mL = 46, xc = 0, xr = 0, yS = 0, yB = 0;
  const X = x => xc + x / LX * (xr - xc);         // x in m -> px
  const Z = z => yS + z / ZMAX * (yB - yS);         // depth in m -> px
  function layout() {
    mL = W < 500 ? 38 : 46;
    xr = W - 12;
    xc = mL + Math.max(30, Math.round((W - mL) * 0.08));
    yS = Math.round(Math.max(52, Hc * 0.2));
    yB = Hc - 40;
    const ve = ((yB - yS) / ZMAX) / ((xr - xc) / LX);
    out("ve").textContent = `Depth drawn ${fmt(Math.round(ve / 10) * 10, 0)}× exaggerated`;
  }
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth; Hc = Math.round(Math.min(480, Math.max(320, W * 0.54)));
    if (poster) Hc = Math.max(300, Math.round(Math.min(Hc, W * 0.4)));
    cv.style.height = Hc + "px"; cv.width = W * dpr; cv.height = Hc * dpr;
    MW = mcv.clientWidth; MH = mcv.clientHeight;
    mcv.width = MW * dpr; mcv.height = MH * dpr;
    layout(); dirty = true;
  }
  function arrow(c, x1, y1, x2, y2, head = 8, lw = 1.8) {
    const a = Math.atan2(y2 - y1, x2 - x1), len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 2) return;
    const h = Math.min(head, len * 0.6);
    c.lineWidth = lw; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2 - Math.cos(a) * h * 0.6, y2 - Math.sin(a) * h * 0.6); c.stroke();
    c.beginPath(); c.moveTo(x2, y2);
    c.lineTo(x2 - h * Math.cos(a - 0.45), y2 - h * Math.sin(a - 0.45));
    c.lineTo(x2 - h * Math.cos(a + 0.45), y2 - h * Math.sin(a + 0.45));
    c.closePath(); c.fill();
  }
  function label(c, text, x, y, align = "left", color = INK, font = `500 11px ${SANS}`) {
    c.font = font; c.textAlign = align; c.fillStyle = color; c.fillText(text, x, y);
  }
  // text with a light box behind it, for labels on top of coloured layers
  function tag(c, text, x, y, align = "left", font = `500 11px ${SANS}`) {
    c.font = font; c.textAlign = align;
    const w = c.measureText(text).width, x0 = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    c.fillStyle = "rgba(255,255,255,.82)"; c.fillRect(x0 - 3, y - 10, w + 6, 14);
    c.fillStyle = INK; c.fillText(text, x, y);
  }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const RAMP = SST_RAMP.map(hex);
  function sstColor(s) {
    const u = Math.min(1, Math.max(0, s)) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(u)), r = u - i;
    const a = RAMP[i], b = RAMP[i + 1];
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * r)},${Math.round(a[1] + (b[1] - a[1]) * r)},${Math.round(a[2] + (b[2] - a[2]) * r)})`;
  }
  function landShape(c, top, bottom, coastX, slopeTo) {
    c.beginPath();
    c.moveTo(mL, bottom); c.lineTo(mL, top - 18); c.lineTo((mL + coastX) * 0.5, top - 14); c.lineTo(coastX - 6, top - 5);
    c.lineTo(coastX, top); c.lineTo(slopeTo, bottom); c.closePath();
  }

  /* ---------- cross-section ---------- */
  function drawSection() {
    const ts = tDay * DAY, small = W < 560;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#F5F7FA"; ctx.fillRect(0, 0, W, Hc);

    // layers: cold lower layer everywhere, warm upper layer above the interface
    const n = Math.max(80, Math.round(xr - xc)), ds = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) ds[i] = depth(i / n * LX, ts);
    ctx.fillStyle = COLD; ctx.fillRect(xc, yS, xr - xc, yB - yS);
    ctx.fillStyle = WARM; ctx.beginPath(); ctx.moveTo(xc, yS);
    for (let i = 0; i <= n; i++) ctx.lineTo(X(i / n * LX), Z(ds[i]));
    ctx.lineTo(xr, yS); ctx.closePath(); ctx.fill();
    // initial interface, for reference
    ctx.strokeStyle = "rgba(4,30,66,.45)"; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(xc, Z(S.H1)); ctx.lineTo(xr, Z(S.H1)); ctx.stroke(); ctx.setLineDash([]);
    // interface
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.beginPath();
    for (let i = 0; i <= n; i++) { const x = X(i / n * LX), y = Z(ds[i]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    // sea surface and section frame
    ctx.strokeStyle = "#0B6FB8"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(xc, yS); ctx.lineTo(xr, yS); ctx.stroke();
    ctx.strokeStyle = INK2; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xc, yB + .5); ctx.lineTo(xr, yB + .5); ctx.stroke();

    // flow arrows (lengths scale with the Ekman transport, capped)
    if (S.U > 0) {
      const sgn = S.up ? 1 : -1, base = Math.min(1, P.M / 3) * Math.min(46, (xr - xc) * 0.1) + 10;
      ctx.strokeStyle = INK; ctx.fillStyle = INK;
      // Ekman transport in the top ~20 m
      const ye = Z(Math.min(10, ZMAX)), xs = small ? [0.3, 0.7] : [0.22, 0.47, 0.72];
      for (const fx of xs) {
        const x0 = X(fx * LX);
        arrow(ctx, x0 - sgn * base / 2, ye, x0 + sgn * base / 2, ye);
      }
      // onshore (offshore) return flow in the lower layer, growing away from the coast as M(1 - e^{-x/R})
      const xr2 = small ? [0.25, 0.6, 0.9] : [0.15, 0.35, 0.55, 0.75, 0.93];
      for (const fx of xr2) {
        const x = fx * LX, frac = 1 - Math.exp(-Math.max(0, x - front(ts)) / P.R), d = depth(x, ts);
        const y = Z(d + 0.5 * (ZMAX - d)), L = base * frac, x0 = X(x);
        if (ZMAX - d > 25) arrow(ctx, x0 + sgn * L / 2, y, x0 - sgn * L / 2, y);
      }
      // vertical motion of the interface near the coast (or near the front once it has outcropped)
      const xv = front(ts) + 0.5 * P.R;
      if (xv < LX * 0.97) {
        const xp = Math.max(xc + 10, X(xv)), dv = depth(xv, ts), yv = Z(dv), L = 14 + Math.min(1, P.w * DAY / 40) * 16;
        if (S.up) arrow(ctx, xp, Math.min(yB - 4, yv + L + 6), xp, yv + 4);
        else if (dv < ZMAX - 5) arrow(ctx, xp, Math.max(yS + 4, yv - L - 6), xp, yv - 4);
      }
      // labels for the flows
      if (!small) {
        const lx = X(xs[1] * LX);
        tag(ctx, S.up ? "Ekman transport, offshore" : "Ekman transport, toward the coast", lx, ye + 18, "center");
        const rx = X(0.65 * LX), rd = depth(0.65 * LX, ts);
        if (ZMAX - rd > 40) tag(ctx, S.up ? "Return flow toward the coast" : "Return flow offshore", rx, Z(rd + 0.5 * (ZMAX - rd)) - 9, "center");
      }
    }

    // land with a steep coast (the model treats the coast as a wall)
    ctx.fillStyle = LAND; ctx.strokeStyle = LANDLINE; ctx.lineWidth = 1;
    landShape(ctx, yS, yB, xc, xc); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#F5F7FA"; ctx.fillRect(0, yB + 1, W, Hc - yB);
    label(ctx, "Land", (mL + xc) / 2, yS + 18, "center", INK2);

    // depth axis (left), drawn over the land
    ctx.strokeStyle = INK2; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(mL - .5, yS); ctx.lineTo(mL - .5, yB); ctx.stroke();
    ctx.font = `500 10.5px ${MONO}`; ctx.fillStyle = INK2; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let z = 0; z <= ZMAX; z += 50) {
      const y = Z(z); ctx.beginPath(); ctx.moveTo(mL - 4, y); ctx.lineTo(mL, y); ctx.stroke();
      ctx.fillText(String(z), mL - 6, y);
    }
    ctx.textBaseline = "alphabetic";
    ctx.save(); ctx.translate(11, (yS + yB) / 2); ctx.rotate(-Math.PI / 2);
    label(ctx, "Depth (m)", 0, 0, "center", INK2); ctx.restore();
    // distance axis (bottom)
    ctx.font = `500 10.5px ${MONO}`; ctx.textAlign = "center"; ctx.fillStyle = INK2;
    const step = (xr - xc) < 300 ? 25 : 20;
    for (let km = 0; km <= 100; km += step) {
      const x = X(km * 1000); ctx.beginPath(); ctx.moveTo(x, yB); ctx.lineTo(x, yB + 4); ctx.stroke();
      ctx.fillText(String(km), x, yB + 15);
    }
    label(ctx, "Distance offshore (km)", (xc + xr) / 2, yB + 31, "center", INK2);
    // Rossby radius marker
    if (P.R < LX) {
      const x = X(P.R); ctx.strokeStyle = INK; ctx.beginPath(); ctx.moveTo(x, yB - 6); ctx.lineTo(x, yB); ctx.stroke();
      label(ctx, "R", x + 3, yB - 4, "left", INK, `600 10.5px ${MONO}`);
    }

    // above the sea: wind symbol, front marker, clock
    const ya = yS / 2 + 2, wx = X(small ? 0.42 * LX : 0.36 * LX);
    if (S.U > 0) {
      ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(wx, ya, 9, 0, TAU2); ctx.stroke();
      if (P.windIn) {
        const k = 9 * 0.62; ctx.beginPath(); ctx.moveTo(wx - k, ya - k); ctx.lineTo(wx + k, ya + k); ctx.moveTo(wx + k, ya - k); ctx.lineTo(wx - k, ya + k); ctx.stroke();
      } else { ctx.beginPath(); ctx.arc(wx, ya, 2.6, 0, TAU2); ctx.fill(); }
      label(ctx, `Wind ${P.windIn ? "into" : "out of"} the page, ${fmt(S.U, S.U % 1 ? 1 : 0)} m/s`, wx + 16, ya + 4, "left", INK);
    } else label(ctx, "No wind", wx, ya + 4, "left", INK2);
    const xf = front(ts);
    if (xf > 0 && xf < LX) {
      const x = X(xf); ctx.strokeStyle = INK; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, yS - 10); ctx.lineTo(x, yS); ctx.stroke();
      if (Math.abs(x - wx) > 40 || x > wx + 230) label(ctx, "Front", x, yS - 13, "center", INK);
    }
    label(ctx, `Day ${fmt(tDay, 1)}`, xr, 18, "right", INK, `600 12px ${MONO}`);
    if (!small) {
      label(ctx, "Warm upper layer", xr - 6, Math.min(Z(S.H1) - 6, yS + 16), "right", INK);
      label(ctx, "Cold lower layer", xr - 6, yB - 8, "right", INK);
    }
  }

  /* ---------- sea surface temperature map ---------- */
  function drawMap() {
    const ts = tDay * DAY, top = 6, bot = MH - 24, small = MW < 560;
    // same horizontal layout as the section, scaled to this canvas width
    const xc2 = xc * MW / W, xr2 = xr * MW / W, mL2 = mL * MW / W, XM = x => xc2 + x / LX * (xr2 - xc2);
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mctx.fillStyle = "#F5F7FA"; mctx.fillRect(0, 0, MW, MH);
    for (let px = Math.floor(xc2); px < xr2; px++) {
      const x = (px + 0.5 - xc2) / (xr2 - xc2) * LX;
      mctx.fillStyle = sstColor(depth(x, ts) / MIX); mctx.fillRect(px, top, 1.5, bot - top);
    }
    mctx.fillStyle = LAND; mctx.fillRect(mL2, top, xc2 - mL2, bot - top);
    mctx.strokeStyle = LANDLINE; mctx.lineWidth = 1; mctx.beginPath(); mctx.moveTo(xc2, top); mctx.lineTo(xc2, bot); mctx.stroke();
    mctx.strokeStyle = INK2; mctx.strokeRect(mL2 + .5, top + .5, xr2 - mL2 - 1, bot - top - 1);
    label(mctx, "Land", (mL2 + xc2) / 2, (top + bot) / 2 + 4, "center", INK2);
    mctx.save(); mctx.translate(11, (top + bot) / 2); mctx.rotate(-Math.PI / 2);
    label(mctx, "Alongshore", 0, 0, "center", INK2); mctx.restore();
    // km axis
    mctx.font = `500 10.5px ${MONO}`; mctx.fillStyle = INK2; mctx.textAlign = "center"; mctx.strokeStyle = INK2;
    const step = (xr2 - xc2) < 300 ? 25 : 20;
    for (let km = 0; km <= 100; km += step) {
      const x = XM(km * 1000); mctx.beginPath(); mctx.moveTo(x, bot); mctx.lineTo(x, bot + 4); mctx.stroke();
      mctx.fillText(String(km), x, bot + 15);
    }
    // wind and Ekman transport seen from above: +y (into the page in the section) is up here
    const midY = (top + bot) / 2;
    if (S.U > 0) {
      const ax = XM(small ? 0.62 * LX : 0.7 * LX), len = Math.min(44, (bot - top) * 0.55), dy = P.windIn ? -1 : 1;
      mctx.strokeStyle = INK; mctx.fillStyle = INK;
      arrow(mctx, ax, midY - dy * len / 2, ax, midY + dy * len / 2, 7, 2);
      label(mctx, "Wind", ax - 8, midY + 4, "right", INK);
      const ex = ax + 18, sgn = S.up ? 1 : -1, el = 34;
      arrow(mctx, sgn > 0 ? ex : ex + el, midY + 14, sgn > 0 ? ex + el : ex, midY + 14, 7, 2);
      if (!small) label(mctx, `Ekman transport, 90° to the ${P.nh ? "right" : "left"}`, ex, midY + 32, "left", INK);
      else label(mctx, "Ekman", ex, midY + 32, "left", INK);
    }
    const xf = front(ts);
    if (xf > 0 && XM(Math.min(xf, LX)) - xc2 > 72) label(mctx, "Cold band", (xc2 + XM(Math.min(xf, LX))) / 2, top + 16, "center", "#fff", `600 11px ${SANS}`);
    tag(mctx, "Sea surface temperature, from above", xr2 - 6, top + 16, "right");
  }

  function draw() { drawSection(); drawMap(); timeReadouts(); }

  /* ---------- loop ---------- */
  let last = 0, visible = true;
  function setPlaying(on) {
    running = on; ui.play.textContent = on ? "Pause" : "Play"; ui.play.setAttribute("aria-pressed", String(!on));
  }
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (running && visible && dt) {
      tDay = Math.min(TMAX, tDay + dt * S.speed); dirty = true;
      if (tDay >= TMAX) setPlaying(false);
    }
    if (dirty && visible && W) { draw(); dirty = false; }
    requestAnimationFrame(frame);
  }

  /* ---------- controls ---------- */
  function readUI() {
    S.up = ui.dir.value === "up"; S.U = +ui.U.value; S.H1 = +ui.H1.value; S.drho = +ui.drho.value; S.speed = +ui.speed.value;
    let lat = +ui.lat.value, snapped = false;
    if (Math.abs(lat) < 5) { lat = lat > 0 || (lat === 0 && lastLat > 0) ? 5 : -5; ui.lat.value = lat; snapped = true; }
    S.lat = lat; lastLat = lat;
    out("latnote").textContent = snapped
      ? "Within 5° of the equator f is close to zero and Ekman theory breaks down, so those latitudes are skipped."
      : `Sets the Coriolis parameter: f = ${(2 * OMEGA * Math.sin(lat * Math.PI / 180) * 1e5).toFixed(2).replace("-", "−")} × 10⁻⁵ s⁻¹`;
    q('[data-v="U"]').textContent = `${fmt(S.U, 1)} m/s`;
    q('[data-v="lat"]').textContent = latTxt(S.lat);
    q('[data-v="H1"]').textContent = `${S.H1} m`;
    q('[data-v="drho"]').textContent = `${fmt(S.drho, 1)} kg/m³`;
    physics(); readouts(); dirty = true;
  }
  function restart() { tDay = 0; dirty = true; }
  root.querySelectorAll(".tank__ctrl input, .tank__ctrl select").forEach(el => el.addEventListener("input", () => { readUI(); restart(); }));
  ui.speed.addEventListener("input", readUI);
  ui.play.addEventListener("click", () => { if (!running && tDay >= TMAX) restart(); setPlaying(!running); });
  ui.restart.addEventListener("click", () => { restart(); setPlaying(true); });

  document.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
    const p = JSON.parse(b.dataset.preset);
    if (p.dir != null) ui.dir.value = p.dir;
    if (p.U != null) ui.U.value = p.U;
    if (p.lat != null) ui.lat.value = p.lat;
    if (p.H1 != null) ui.H1.value = p.H1;
    if (p.drho != null) ui.drho.value = p.drho;
    readUI(); restart(); setPlaying(true);
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  new ResizeObserver(size).observe(cv);
  new ResizeObserver(size).observe(mcv);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; last = 0; dirty = true; }).observe(root);
  document.addEventListener("visibilitychange", () => { last = 0; });

  readUI();
  if (poster) { tDay = 3; setPlaying(false); }
  else if (matchMedia("(prefers-reduced-motion: reduce)").matches) { tDay = 3; setPlaying(false); }
  size(); requestAnimationFrame(frame);
})();
