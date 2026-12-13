/* TeriLabs Virtual Lab: Earth's rotation and currents.
   Mode 1, rotating table: a frictionless puck on a flat disc of radius 1 m. Its motion is
   computed in the non-rotating (inertial) frame, where it is a straight line, and then turned
   into the table's frame with x_table = R(-theta) x_inertial, theta = integral of Omega dt.
   The launcher stands on the table, so the puck leaves it with the launch velocity relative
   to the table plus the table's own velocity Omega x r at the launch point.
   Mode 2, inertial oscillation: du/dt = f v, dv/dt = -f u with f = 2 Omega_E sin(lat),
   solved exactly: u = U cos ft, v = -U sin ft (clockwise for f > 0).
   Distances in metres, time in seconds. */
(() => {
  const root = document.querySelector("[data-rot]");
  if (!root) return;
  if (location.hash === "#poster") document.documentElement.classList.add("wt-poster");

  const TAU = Math.PI * 2, OMEGA_E = 7.292e-5, RT = 1, RL = 0.9, HOUR = 3600, DAY = 86400, DRIFT = 0.03;
  const q = s => root.querySelector(s);
  const out = name => q(`[data-rt="${name}"]`);
  const cvIn = q('[data-cv="in"]'), cvRot = q('[data-cv="rot"]'), cvOc = q('[data-cv="ocean"]'), gcv = q(".tank__gauge");
  const cxIn = cvIn.getContext("2d"), cxRot = cvRot.getContext("2d"), cxOc = cvOc.getContext("2d"), gctx = gcv.getContext("2d");
  const ui = {
    rpm: q("#rt-rpm"), v: q("#rt-v"), dir: q("#rt-dir"), pos: q("#rt-pos"), speed: q("#rt-speed"),
    lat: q("#rt-lat"), U: q("#rt-U"), tsp: q("#rt-tsp"), drift: q("#rt-drift"),
    play: q("[data-rt-play]"), launch: q("[data-rt-launch]"), reset: q("[data-rt-reset]"),
    modes: root.querySelectorAll("[data-mode]"),
  };
  const S = { mode: "table", rpm: 10, v: 0.5, dir: 0, pos: "centre", speed: 1, lat: 45, U: 0.2, tsp: 2, drift: false };

  const fmt = (v, d = 1) => v.toLocaleString("en", { maximumFractionDigits: d, minimumFractionDigits: d });
  const SUP = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  const sci = (x, d = 3) => {
    if (!x) return "0";
    const e = Math.floor(Math.log10(Math.abs(x))), m = x / 10 ** e;
    return `${fmt(m, d).replace("-", "−")} × 10${String(e).replace(/./g, c => SUP[c])}`;
  };
  const rot = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };
  const SANS = "'IBM Plex Sans', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, monospace";
  const C = { navy: "#041E42", blue: "#0B6FB8", yellow: "#FCD34D", ink: "#0B1B33", ink2: "#4A5A70", line: "#DCE3EB", off: "#F5F7FA", red: "#d6604d" };

  /* ================= rotating table ================= */
  let th = 0, tt = 0, puck = null, ghost = null, pending = 0.6, compare = null;
  const omega = () => S.rpm * TAU / 60;
  const launcherPos = () => S.pos === "edge" ? [0, -RL] : [0, 0];   // in table coordinates
  const aimDir = () => rot([0, 1], S.dir * Math.PI / 180);           // 0 deg = along the reference line

  function launch() {
    if (compare != null) { const c = compare; compare = null; ghost = simulate(c); } // comparison run at another rate
    else if (puck && puck.inR.length > 2) ghost = { inR: puck.inR, rot: puck.rot, label: "Grey: previous launch" }; // previous run stays in grey
    const Om = omega(), x0 = rot(launcherPos(), th), a = rot(aimDir(), th);
    // launch velocity relative to the table + velocity of the table at the launch point (Omega z x r)
    const u = [S.v * a[0] - Om * x0[1], S.v * a[1] + Om * x0[0]];
    puck = { x0, u, age: 0, turned: 0, out: false, inR: [x0], rot: [launcherPos()] };
    pending = 0;
  }

  // the puck's straight-line motion, sub-stepped so the turning frame is sampled finely
  function advance(p, dt, getTh, setTh, Om) {
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      setTh(getTh() + Om * h);
      if (!p || p.out) continue;
      p.age += h; p.turned += Om * h;
      let x = [p.x0[0] + p.u[0] * p.age, p.x0[1] + p.u[1] * p.age];
      if (Math.hypot(x[0], x[1]) >= RT) { // left the table: find the exact crossing of the rim
        const A = p.u[0] ** 2 + p.u[1] ** 2, B = 2 * (p.x0[0] * p.u[0] + p.x0[1] * p.u[1]), Cc = p.x0[0] ** 2 + p.x0[1] ** 2 - RT * RT;
        const tau = (-B + Math.sqrt(Math.max(0, B * B - 4 * A * Cc))) / (2 * A);
        p.turned -= Om * (p.age - tau); p.age = tau;
        x = [p.x0[0] + p.u[0] * tau, p.x0[1] + p.u[1] * tau];
        p.out = true;
      }
      p.inR.push(x); p.rot.push(rot(x, -getTh()));
    }
  }
  function stepTable(dt) {
    tt += dt;
    if (pending > 0) {
      const d = Math.min(dt, pending);
      th += omega() * d; pending -= d; dt -= d;
      if (pending <= 0) launch(); else return;
    }
    advance(puck, dt, () => th, v => { th = v; }, omega());
  }
  // a complete run at a fixed rotation rate, used for the grey comparison path
  function simulate(rpm) {
    const keep = [S.rpm, th, puck, pending];
    S.rpm = rpm; launch();
    const p = puck;
    for (let i = 0; i < 4000 && !p.out; i++) advance(p, 1 / 60, () => th, v => { th = v; }, omega());
    [S.rpm, th, puck, pending] = keep;
    return { inR: p.inR, rot: p.rot, label: `Grey: ${rpm} rev/min` };
  }
  function resetTable(delay = 0.6) { puck = null; ghost = null; compare = null; th = 0; tt = 0; pending = delay; }

  function drawTable(cv, ctx, frame) {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.off; ctx.fillRect(0, 0, w, h);
    const m = Math.min(w, h), s = 0.38 * m / RT, cx = w / 2, cy = h / 2 + 0.035 * m;
    const A = frame === "in" ? th : 0;   // orientation of the table in this view
    const B = frame === "in" ? 0 : -th;  // orientation of the room in this view
    const P = p => [cx + p[0] * s, cy - p[1] * s];
    const line = (pts, close) => { ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = P(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); if (close) ctx.closePath(); };

    // fixed marks on the floor around the table
    ctx.strokeStyle = "#8193A8"; ctx.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) { const a = B + k * Math.PI / 2; line([rot([RT * 1.06, 0], a), rot([RT * 1.16, 0], a)]); ctx.stroke(); }

    // the table: disc, rim ticks, reference line and a few marks
    ctx.beginPath(); ctx.arc(cx, cy, RT * s, 0, TAU);
    ctx.fillStyle = "#E3EBF3"; ctx.fill(); ctx.strokeStyle = C.ink2; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.strokeStyle = "#8193A8"; ctx.lineWidth = 1;
    for (let k = 0; k < 24; k++) { const a = A + k * TAU / 24; line([rot([RT * (k % 2 ? 0.96 : 0.92), 0], a), rot([RT, 0], a)]); ctx.stroke(); }
    ctx.fillStyle = "#8193A8";
    for (const [r, deg] of [[0.55, 20], [0.35, 150], [0.7, 215], [0.5, 320]]) {
      const [x, y] = P(rot([r, 0], A + deg * Math.PI / 180)); ctx.beginPath(); ctx.arc(x, y, 2.6, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = C.navy; ctx.lineWidth = 1.6; line([[0, 0], rot([0, RT], A)]); ctx.stroke();
    { const [x, y] = P([0, 0]); ctx.fillStyle = C.navy; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill(); }

    const L = launcherPos(), a = aimDir();
    // aim line, seen from the table: where the puck would go if the table were still
    if (frame === "rot") {
      const b = L[0] * a[0] + L[1] * a[1], tau = -b + Math.sqrt(b * b - (L[0] ** 2 + L[1] ** 2 - RT * RT));
      ctx.setLineDash([4, 4]); ctx.strokeStyle = C.ink2; ctx.lineWidth = 1;
      line([L, [L[0] + a[0] * tau, L[1] + a[1] * tau]]); ctx.stroke(); ctx.setLineDash([]);
    }

    // paths: the comparison run in grey, the current run in blue
    const path = (pts, col, wid) => { if (!pts || pts.length < 2) return; ctx.strokeStyle = col; ctx.lineWidth = wid; ctx.lineJoin = "round"; line(pts); ctx.stroke(); };
    if (ghost) path(frame === "in" ? ghost.inR : ghost.rot, "#A7B4C4", 2);
    if (puck) path(frame === "in" ? puck.inR : puck.rot, C.blue, 2.2);

    // launcher: a small yellow wedge fixed to the table, pointing along the aim
    const n = [-a[1], a[0]], tri = [[L[0] + a[0] * 0.1, L[1] + a[1] * 0.1], [L[0] - a[0] * 0.05 + n[0] * 0.055, L[1] - a[1] * 0.05 + n[1] * 0.055], [L[0] - a[0] * 0.05 - n[0] * 0.055, L[1] - a[1] * 0.05 - n[1] * 0.055]];
    line(tri.map(p => rot(p, A)), true); ctx.fillStyle = C.yellow; ctx.fill(); ctx.strokeStyle = C.navy; ctx.lineWidth = 1.2; ctx.stroke();

    // puck
    let pp, hollow = false;
    if (puck) { const tr = frame === "in" ? puck.inR : puck.rot; pp = tr[tr.length - 1]; hollow = puck.out; }
    else pp = rot(L, A);
    { const [x, y] = P(pp); ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU);
      ctx.fillStyle = hollow ? C.off : C.navy; ctx.fill(); ctx.strokeStyle = hollow ? C.navy : "#fff"; ctx.lineWidth = 1.5; ctx.stroke(); }

    // rotation arrow, in the fixed view
    const Om = omega();
    if (frame === "in" && Om) {
      const sg = Math.sign(Om), a0 = sg > 0 ? 0.35 : 1.05, a1 = sg > 0 ? 1.05 : 0.35, pts = [];
      for (let j = 0; j <= 16; j++) pts.push(rot([RT * 1.1, 0], a0 + (a1 - a0) * j / 16));
      ctx.strokeStyle = C.ink2; ctx.lineWidth = 1.3; line(pts); ctx.stroke();
      const e = pts[16], tg = rot([0, sg], a1), nn = [tg[1], -tg[0]];
      line([[e[0] + tg[0] * 0.07, e[1] + tg[1] * 0.07], [e[0] + nn[0] * 0.035, e[1] + nn[1] * 0.035], [e[0] - nn[0] * 0.035, e[1] - nn[1] * 0.035]], true);
      ctx.fillStyle = C.ink2; ctx.fill();
    }

    // labels
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    ctx.fillStyle = C.ink; ctx.font = `600 12px ${SANS}`;
    ctx.fillText(frame === "in" ? "Seen from above" : "Seen from the table", 12, 20);
    ctx.fillStyle = C.ink2; ctx.font = `400 11px ${SANS}`;
    ctx.fillText(frame === "in" ? "(not rotating)" : "(rotating with it)", 12, 35);
    ctx.textAlign = "right";
    if (frame === "in") {
      ctx.fillStyle = C.ink; ctx.font = `500 11px ${MONO}`;
      ctx.fillText(S.rpm ? `${S.rpm > 0 ? "+" : "−"}${Math.abs(S.rpm)} rev/min` : "0 rev/min", w - 12, 20);
      ctx.fillStyle = C.ink2; ctx.font = `400 11px ${SANS}`;
      ctx.fillText(S.rpm > 0 ? "anticlockwise" : S.rpm < 0 ? "clockwise" : "table still", w - 12, 35);
    } else {
      ctx.fillStyle = C.ink2; ctx.font = `400 11px ${SANS}`;
      ctx.fillText("table at rest;", w - 12, 20);
      ctx.fillText(S.rpm ? "floor marks turn" : "floor marks still", w - 12, 35);
    }
    // scale bar and clock
    const sb = 0.5 * s, y = h - 14;
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2; ctx.beginPath();
    ctx.moveTo(12, y - 4); ctx.lineTo(12, y); ctx.lineTo(12 + sb, y); ctx.lineTo(12 + sb, y - 4); ctx.stroke();
    ctx.fillStyle = C.ink; ctx.font = `500 11px ${MONO}`; ctx.textAlign = "center"; ctx.fillText("0.5 m", 12 + sb / 2, y - 6);
    if (puck) { ctx.textAlign = "right"; ctx.fillText(`t = ${fmt(puck.age, 1)} s`, w - 12, y); }
    if (ghost && frame === "rot") { ctx.textAlign = "left"; ctx.fillStyle = C.ink2; ctx.font = `400 11px ${SANS}`; ctx.fillText(ghost.label, 12, h - 36); }
  }

  /* ================= inertial oscillation ================= */
  let ot = 0;
  const latEff = () => (S.lat < 0 ? -1 : 1) * Math.max(3, Math.abs(S.lat));
  const fCor = () => 2 * OMEGA_E * Math.sin(latEff() * Math.PI / 180);
  const drift = () => S.drift ? DRIFT : 0;
  const posAt = (t, f) => { const k = S.U / f; return [drift() * t + k * Math.sin(f * t), k * (Math.cos(f * t) - 1)]; };
  const velAt = (t, f) => [drift() + S.U * Math.cos(f * t), -S.U * Math.sin(f * t)];
  const niceStep = x => { const e = 10 ** Math.floor(Math.log10(x)), m = x / e; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e; };
  const latText = v => v === 0 ? "0°" : `${Math.abs(v)}° ${v > 0 ? "N" : "S"}`;
  const COMPASS = ["east", "north-east", "north", "north-west", "west", "south-west", "south", "south-east"];
  const compass = (u, v) => COMPASS[((Math.round(Math.atan2(v, u) / (Math.PI / 4)) % 8) + 8) % 8];
  const windowLen = f => Math.max(4 * DAY, 1.5 * TAU / Math.abs(f));

  function drawOcean() {
    const w = cvOc.clientWidth, h = cvOc.clientHeight;
    if (!w || !h) return;
    const ctx = cxOc, f = fCor(), r = S.U / Math.abs(f), D = windowLen(f), t0 = Math.max(0, ot - D);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.off; ctx.fillRect(0, 0, w, h);
    const ml = 52, mr = 12, mt = 12, mb = 38, pw = w - ml - mr, ph = h - mt - mb;
    // view: the inertial circles from the start of the shown track to now, with a margin
    const yc = -S.U / f, x0 = drift() * t0 - r, x1 = drift() * ot + r;
    const vx = (x0 + x1) / 2, vy = yc, hx = (x1 - x0) / 2 * 1.3, hy = r * 1.3;
    const top = 42, ah = ph - top; // keep the top strip clear for the title and north arrow
    const sc = Math.min(pw / (2 * hx), ah / (2 * hy)); // px per metre, same in both directions
    const X = x => ml + pw / 2 + (x - vx) * sc, Y = y => mt + top + ah / 2 - (y - vy) * sc;

    ctx.fillStyle = "#E4EFF7"; ctx.fillRect(ml, mt, pw, ph);
    // km grid and axes
    const stepKm = niceStep(pw / sc / 1000 / 7), st = stepKm * 1000;
    const kmTxt = v => { const k = v / 1000; return Math.abs(k) < 1e-9 ? "0" : fmt(k, stepKm < 1 ? 1 : 0).replace("-", "−"); };
    ctx.strokeStyle = "#C6D8E7"; ctx.lineWidth = 1; ctx.font = `500 11px ${MONO}`; ctx.fillStyle = C.ink2;
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (let gx = Math.ceil((vx - pw / 2 / sc) / st) * st; X(gx) <= ml + pw; gx += st) {
      const px = Math.round(X(gx)) + 0.5; ctx.beginPath(); ctx.moveTo(px, mt); ctx.lineTo(px, mt + ph); ctx.stroke();
      ctx.fillText(kmTxt(gx), px, mt + ph + 4);
    }
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let gy = Math.ceil((vy - ah / 2 / sc) / st) * st; Y(gy) >= mt; gy += st) {
      const py = Math.round(Y(gy)) + 0.5; ctx.beginPath(); ctx.moveTo(ml, py); ctx.lineTo(ml + pw, py); ctx.stroke();
      ctx.fillText(kmTxt(gy), ml - 6, py);
    }
    ctx.strokeStyle = C.ink2; ctx.strokeRect(ml + 0.5, mt + 0.5, pw - 1, ph - 1);
    ctx.fillStyle = C.ink2; ctx.font = `400 11px ${SANS}`; ctx.textBaseline = "alphabetic";
    ctx.textAlign = "center"; ctx.fillText("Distance east of the release point (km)", ml + pw / 2, h - 4);
    ctx.save(); ctx.translate(13, mt + ph / 2); ctx.rotate(-Math.PI / 2); ctx.fillText("Distance north (km)", 0, 0); ctx.restore();

    ctx.save(); ctx.beginPath(); ctx.rect(ml, mt, pw, ph); ctx.clip();
    // release point
    const [sx, sy] = [X(0), Y(0)];
    ctx.strokeStyle = C.navy; ctx.lineWidth = 1.2; ctx.strokeRect(sx - 4, sy - 4, 8, 8);
    if (t0 === 0) { ctx.fillStyle = C.ink; ctx.font = `400 11px ${SANS}`; ctx.textAlign = "center"; ctx.fillText("Wind stops here", sx, f > 0 ? sy - 9 : sy + 18); }
    // drifter track, older parts fainter
    const NS = 600, pts = [];
    for (let i = 0; i <= NS; i++) { const p = posAt(t0 + (ot - t0) * i / NS, f); pts.push([X(p[0]), Y(p[1])]); }
    ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.lineCap = "round";
    for (let c = 0; c < 10; c++) {
      ctx.strokeStyle = `rgba(10,47,92,${(0.2 + 0.8 * (c + 1) / 10).toFixed(2)})`; ctx.beginPath();
      for (let i = c * NS / 10; i <= (c + 1) * NS / 10; i++) i === c * NS / 10 ? ctx.moveTo(...pts[i]) : ctx.lineTo(...pts[i]);
      ctx.stroke();
    }
    // drifter and its velocity
    const [dx, dy] = pts[NS], vel = velAt(ot, f), sp = Math.hypot(...vel), al = 30;
    if (sp > 0) {
      const ux = vel[0] / sp, uy = -vel[1] / sp, ex = dx + ux * al, ey = dy + uy * al;
      ctx.strokeStyle = C.navy; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex + ux * 2, ey + uy * 2); ctx.lineTo(ex - ux * 7 - uy * 4, ey - uy * 7 + ux * 4); ctx.lineTo(ex - ux * 7 + uy * 4, ey - uy * 7 - ux * 4); ctx.closePath();
      ctx.fillStyle = C.navy; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(dx, dy, 6, 0, TAU); ctx.fillStyle = C.yellow; ctx.fill(); ctx.strokeStyle = C.navy; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();

    // title, north arrow, scale bar
    ctx.textAlign = "left"; ctx.fillStyle = C.ink; ctx.font = `600 12px ${SANS}`;
    ctx.fillText(`Drifter at ${latText(latEff())}`, ml + 10, mt + 19);
    ctx.fillStyle = C.ink2; ctx.font = `400 11px ${SANS}`;
    ctx.fillText(`Track of the last ${fmt(Math.min(ot, D) / DAY, 1)} days`, ml + 10, mt + 34);
    const nx = ml + pw - 22, ny = mt + 16;
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(nx, ny + 4); ctx.lineTo(nx - 6, ny + 22); ctx.lineTo(nx, ny + 18); ctx.lineTo(nx + 6, ny + 22); ctx.closePath(); ctx.fill();
    ctx.font = `600 11px ${SANS}`; ctx.textAlign = "center"; ctx.fillText("N", nx, ny);
    const bl = st * sc, bx = ml + pw - 14 - bl, by = mt + ph - 12;
    ctx.fillStyle = "rgba(245,247,250,.85)"; ctx.fillRect(bx - 6, by - 20, bl + 12, 26);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by); ctx.lineTo(bx + bl, by); ctx.lineTo(bx + bl, by - 4); ctx.stroke();
    ctx.fillStyle = C.ink; ctx.font = `500 11px ${MONO}`; ctx.fillText(`${fmt(stepKm, stepKm < 1 ? 1 : 0)} km`, bx + bl / 2, by - 7);
  }

  // east and north components of the current over the last 72 hours
  const SPAN = 72 * HOUR;
  function drawVel() {
    const w = gcv.clientWidth, h = gcv.clientHeight;
    if (!w || !h) return;
    const f = fCor(), ml = 58, mr = 10, mt = 8, mb = 20, pw = w - ml - mr, ph = h - mt - mb;
    gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gctx.fillStyle = "#fff"; gctx.fillRect(0, 0, w, h);
    const amp = (S.U + drift()) * 1.15, X = s => ml + pw * (1 - s / SPAN), Y = v => mt + ph / 2 - v / amp * ph / 2;
    gctx.font = `500 11px ${MONO}`; gctx.fillStyle = C.ink2; gctx.strokeStyle = C.line; gctx.lineWidth = 1;
    gctx.textAlign = "center"; gctx.textBaseline = "top";
    for (let s = 0; s <= SPAN; s += 12 * HOUR) {
      const x = Math.round(X(s)) + 0.5; gctx.beginPath(); gctx.moveTo(x, mt); gctx.lineTo(x, mt + ph); gctx.stroke();
      const lab = s ? `−${s / HOUR} h` : "now";
      if (pw < 420 && s % (24 * HOUR)) continue;
      gctx.textAlign = s === SPAN ? "left" : s === 0 ? "right" : "center"; gctx.fillText(lab, s === SPAN ? x - 2 : s === 0 ? x + 2 : x, mt + ph + 4);
    }
    gctx.textAlign = "right"; gctx.textBaseline = "middle";
    for (const v of [-S.U, 0, S.U]) {
      const y = Math.round(Y(v)) + 0.5; gctx.strokeStyle = v ? C.line : "#A7B4C4"; gctx.beginPath(); gctx.moveTo(ml, y); gctx.lineTo(ml + pw, y); gctx.stroke();
      gctx.fillText(v ? `${v > 0 ? "+" : "−"}${fmt(Math.abs(v), 2)}` : "0", ml - 5, y);
    }
    gctx.save(); gctx.translate(11, mt + ph / 2); gctx.rotate(-Math.PI / 2); gctx.textAlign = "center"; gctx.font = `400 11px ${SANS}`; gctx.fillText("m/s", 0, 0); gctx.restore();
    const series = (k, col) => {
      gctx.strokeStyle = col; gctx.lineWidth = 1.8; gctx.beginPath();
      let on = false;
      for (let i = 0; i <= 300; i++) {
        const s = SPAN * (1 - i / 300), t = ot - s;
        if (t < 0) continue;
        const v = velAt(t, f)[k], x = X(s), y = Y(v);
        on ? gctx.lineTo(x, y) : gctx.moveTo(x, y); on = true;
      }
      gctx.stroke();
    };
    series(0, C.blue); series(1, C.red);
    gctx.font = `400 11px ${SANS}`; gctx.textAlign = "left"; gctx.textBaseline = "middle";
    gctx.fillStyle = C.blue; gctx.fillRect(ml + 8, mt + 8, 14, 2); gctx.fillStyle = C.ink; gctx.fillText("east (u)", ml + 26, mt + 9);
    gctx.fillStyle = C.red; gctx.fillRect(ml + 90, mt + 8, 14, 2); gctx.fillStyle = C.ink; gctx.fillText("north (v)", ml + 108, mt + 9);
  }

  /* ================= readouts ================= */
  function readouts() {
    const Om = omega();
    out("period").textContent = S.rpm ? `${fmt(60 / Math.abs(S.rpm), 1)} s per turn` : "Not rotating";
    out("ftab").textContent = S.rpm ? `${fmt(2 * Om, 2).replace("-", "−")} s⁻¹, about ${fmt(Math.round(Math.abs(2 * Om) / (2 * OMEGA_E * Math.SQRT1_2) / 100) * 100, 0)} × the Earth's at 45°` : "0 s⁻¹";
    out("defl").textContent = S.rpm > 0 ? "To the right (as in the Northern Hemisphere)" : S.rpm < 0 ? "To the left (as in the Southern Hemisphere)" : "None: the path is straight";
    const f = fCor(), T = TAU / Math.abs(f);
    out("f").textContent = `${sci(f)} s⁻¹`;
    out("T").textContent = `${fmt(T / HOUR, 1)} h`;
    out("r").textContent = `${fmt(S.U / Math.abs(f) / 1000, 2)} km`;
    out("sense").textContent = f > 0 ? "Clockwise (Northern Hemisphere)" : "Anticlockwise (Southern Hemisphere)";
    out("latnote").textContent = Math.abs(S.lat) < 3
      ? "Within 3° of the equator f is close to zero and this approximation breaks down. Using 3°."
      : "Negative latitudes are in the Southern Hemisphere. The approximation breaks down within 3° of the equator.";
    out("ve").textContent = S.mode === "table" ? "Table 2 m across, frictionless puck" : "No friction or pressure gradients";
  }
  let noteT = -1, lastNote = "";
  function note(force) {
    const now = performance.now();
    if (!force && now - noteT < 250) return;
    noteT = now;
    let s;
    if (S.mode === "table") {
      const p = puck;
      if (!p) s = pending > 0 ? "The puck is about to be launched." : "Press Launch to send the puck across the table.";
      else {
        const deg = Math.round(Math.abs(p.turned) * 180 / Math.PI), sp = Math.hypot(...p.u);
        out("uin").textContent = `${fmt(sp, 2)} m/s`;
        if (!p.out) s = `Puck sliding for ${fmt(p.age, 1)} s; the table has turned ${deg}° under it.`;
        else s = Math.abs(p.turned) < 1e-6 ? `The puck crossed the table in ${fmt(p.age, 1)} s along a straight line in both views.`
          : `The puck left the table after ${fmt(p.age, 1)} s while the table turned ${deg}°. Seen from the table, its path ${p.turned > 0 ? "curved to the right" : "curved to the left"}.`;
      }
      if (!p) out("uin").textContent = "–";
    } else {
      const f = fCor(), [u, v] = velAt(ot, f), hrs = ot / HOUR, loops = Math.floor(Math.abs(f) * ot / TAU);
      s = `${fmt(hrs, 0)} h after the wind stopped: current ${fmt(Math.hypot(u, v), 2)} m/s toward the ${compass(u, v)}; ${loops} full ${loops === 1 ? "circle" : "circles"} so far.`;
    }
    if (s !== lastNote) { out("note").textContent = s; lastNote = s; }
  }

  /* ================= sizing and loop ================= */
  let dpr = 1;
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [cvIn, cvRot, cvOc, gcv]) if (c.clientWidth) { c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr); }
    draw();
  }
  function draw() {
    if (S.mode === "table") { drawTable(cvIn, cxIn, "in"); drawTable(cvRot, cxRot, "rot"); }
    else { drawOcean(); drawVel(); }
  }
  let last = 0, visible = true, running = true;
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (running && visible && dt) {
      if (S.mode === "table") stepTable(dt * S.speed); else ot += dt * S.tsp * HOUR;
    }
    if (visible) { draw(); note(); }
    requestAnimationFrame(frame);
  }

  /* ================= controls ================= */
  function readUI() {
    S.rpm = +ui.rpm.value; S.v = +ui.v.value; S.dir = +ui.dir.value; S.pos = ui.pos.value; S.speed = +ui.speed.value;
    S.lat = +ui.lat.value; S.U = +ui.U.value; S.tsp = +ui.tsp.value; S.drift = ui.drift.checked;
    q('[data-v="rpm"]').textContent = S.rpm ? `${S.rpm > 0 ? "+" : "−"}${Math.abs(S.rpm)} rev/min` : "0 rev/min";
    q('[data-v="v"]').textContent = `${fmt(S.v, 2)} m/s`;
    q('[data-v="dir"]').textContent = S.dir ? `${Math.abs(S.dir)}° ${S.dir > 0 ? "left" : "right"}` : "0°";
    q('[data-v="lat"]').textContent = latText(S.lat);
    q('[data-v="U"]').textContent = `${fmt(S.U, 2)} m/s`;
    readouts(); note(true);
  }
  function setMode(m) {
    S.mode = m;
    ui.modes.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
    root.querySelectorAll("[data-for]").forEach(el => { el.hidden = el.dataset.for !== m; });
    ui.reset.textContent = m === "table" ? "Reset" : "Restart";
    out("hint").textContent = m === "table"
      ? "Press Launch to send the puck. The launcher turns with the table, so the puck also carries the table's own motion at the launch point. The dashed line shows where it was aimed."
      : "The wind has just stopped at the square. The current keeps its speed while its direction turns, so the drifter moves in circles. Change the latitude to see the period and radius change.";
    readouts(); size(); note(true);
  }
  function play(on) { running = on; ui.play.textContent = on ? "Pause" : "Play"; ui.play.setAttribute("aria-pressed", String(!on)); }

  root.querySelectorAll(".tank__ctrl input, .tank__ctrl select, #rt-speed").forEach(el => el.addEventListener("input", readUI));
  ui.modes.forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  ui.play.addEventListener("click", () => play(!running));
  ui.launch.addEventListener("click", () => { launch(); if (!running) play(true); note(true); });
  ui.reset.addEventListener("click", () => { if (S.mode === "table") resetTable(0); else ot = 0; note(true); });

  document.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
    const p = JSON.parse(b.dataset.preset);
    for (const k of ["rpm", "v", "dir", "pos", "lat", "U", "tsp"]) if (p[k] != null) ui[k].value = p[k];
    if (p.drift != null) ui.drift.checked = !!p.drift;
    ui.speed.value = 1;
    readUI(); setMode(p.mode || "table");
    if (S.mode === "table") {
      resetTable(0.5);
      if (p.compare != null) compare = p.compare;
    } else ot = 0;
    if (!running) play(true);
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  const ro = new ResizeObserver(size);
  [cvIn, cvRot, cvOc, gcv].forEach(c => ro.observe(c));
  new IntersectionObserver(es => { visible = es[0].isIntersecting; last = 0; }).observe(q(".tank__stage"));
  document.addEventListener("visibilitychange", () => { last = 0; });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) play(false);

  readUI(); setMode("table");
  // the poster picture shows a run that is already under way
  if (document.documentElement.classList.contains("wt-poster")) { for (let i = 0; i < 100; i++) stepTable(0.026); draw(); }
  requestAnimationFrame(frame);
})();
