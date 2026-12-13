/* TeriLabs Virtual Lab: shear and internal waves.
   A 2D Boussinesq fluid in a vertical slice: x horizontal and periodic, z vertical between
   two free-slip walls. Vorticity-streamfunction form (ζ is the vorticity):
     u = ∂ψ/∂z,  w = −∂ψ/∂x,  ζ = ∂w/∂x − ∂u/∂z,  ∇²ψ = −ζ
     Dζ/Dt = ∂b/∂x + ν∇²ζ + ∂F/∂x        (F: vertical body force of the wave source)
     Db/Dt = κ∇²b
   Poisson solve: FFT in x for each row, then for each wavenumber a tridiagonal (Thomas) solve
   in z, with ψ = 0 and ζ = 0 on the walls. Advection: semi-Lagrangian, midpoint back-trajectory,
   bilinear interpolation. Buoyancy is advanced before vorticity, so the buoyancy oscillation is
   integrated with a stable symplectic Euler step.
   Non-dimensional units. Shear mode: lengths in d (shear-layer half-thickness), speeds in U0.
   Wave mode: lengths in r0 (source radius), times in 1/N. */
(() => {
  const root = document.querySelector("[data-iw]");
  if (!root) return;
  const poster = location.hash === "#poster";
  if (poster) document.documentElement.classList.add("wt-poster");

  const TAU = Math.PI * 2;

  /* ---------- solver ---------- */
  function makeSolver(NX, NZ) {
    const n = NX * NZ, F = () => new Float64Array(n);
    const s = {
      NX, NZ, zeta: F(), b: F(), psi: F(), u: F(), w: F(), t: 0,
      Lx: 1, Lz: 1, dx: 1, dz: 1, x0: 0, dt: 0.1, nu: 0, kappa: 0, bLo: 0, bHi: 0,
      fIdx: null, fG: null, amp: 0, omega: 0, phase: 0, ramp: 1, rampT: 0,
      sponge: null, bBg: null, lap0z: new Float64Array(NZ), lap0b: new Float64Array(NZ),
    };
    const A = F(), B = F(), C = F(), D = F(), re = F(), im = F(), cp = F();
    const bits = Math.round(Math.log2(NX)), rev = new Uint16Array(NX);
    for (let i = 0; i < NX; i++) { let r = 0; for (let k = 0; k < bits; k++) r |= ((i >> k) & 1) << (bits - 1 - k); rev[i] = r; }
    const cosT = new Float64Array(NX / 2), sinT = new Float64Array(NX / 2);
    for (let k = 0; k < NX / 2; k++) { cosT[k] = Math.cos(TAU * k / NX); sinT[k] = Math.sin(TAU * k / NX); }

    // Geometry: nodes at x = x0 + i dx and z = −Lz/2 + (j+1) dz; the walls sit one dz beyond the end rows.
    s.geom = (Lx, Lz, x0) => {
      s.Lx = Lx; s.Lz = Lz; s.x0 = x0; s.dx = Lx / NX; s.dz = Lz / (NZ + 1);
      const dz2 = s.dz * s.dz;
      for (let k = 0; k < NX; k++) {
        // modified wavenumber, consistent with the centred differences used for the velocities
        const K2 = (2 - 2 * Math.cos(TAU * k / NX)) / (s.dx * s.dx), beta = -(2 + K2 * dz2);
        let c = 1 / beta; cp[k * NZ] = c;
        for (let j = 1; j < NZ; j++) { c = 1 / (beta - c); cp[k * NZ + j] = c; }
      }
    };
    s.z = j => -s.Lz / 2 + (j + 1) * s.dz;
    // store the vertical Laplacian of the current, horizontally uniform, state as the background
    s.keepBackground = () => {
      const idz2 = 1 / (s.dz * s.dz);
      for (let j = 0; j < NZ; j++) {
        const p = j * NX, zU = j < NZ - 1 ? s.zeta[p + NX] : 0, zD = j > 0 ? s.zeta[p - NX] : 0;
        const bU = j < NZ - 1 ? s.b[p + NX] : s.bHi, bD = j > 0 ? s.b[p - NX] : s.bLo;
        s.lap0z[j] = (zU + zD - 2 * s.zeta[p]) * idz2; s.lap0b[j] = (bU + bD - 2 * s.b[p]) * idz2;
      }
    };
    s.x = i => s.x0 + i * s.dx;

    function fft(o, inv) {
      for (let i = 0; i < NX; i++) {
        const r = rev[i];
        if (r > i) { let t = re[o + i]; re[o + i] = re[o + r]; re[o + r] = t; t = im[o + i]; im[o + i] = im[o + r]; im[o + r] = t; }
      }
      for (let size = 2; size <= NX; size <<= 1) {
        const half = size >> 1, step = NX / size;
        for (let st = 0; st < NX; st += size) {
          for (let k = 0; k < half; k++) {
            const c = cosT[k * step], sn = inv ? sinT[k * step] : -sinT[k * step];
            const a = o + st + k, bb = a + half;
            const tr = re[bb] * c - im[bb] * sn, ti = re[bb] * sn + im[bb] * c;
            re[bb] = re[a] - tr; im[bb] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
        }
      }
    }
    // ∇²ψ = −ζ: per wavenumber k, ψ_{j−1} − (2 + k̃²dz²) ψ_j + ψ_{j+1} = −dz² ζ_j, ψ = 0 at the walls
    function poisson() {
      re.set(s.zeta); im.fill(0);
      for (let j = 0; j < NZ; j++) fft(j * NX, false);
      const dz2 = s.dz * s.dz;
      for (let k = 0; k < NX; k++) {
        const ck = k * NZ;
        let pr = 0, pi = 0;
        for (let j = 0; j < NZ; j++) {
          const p = j * NX + k, c = cp[ck + j];
          pr = (-dz2 * re[p] - pr) * c; pi = (-dz2 * im[p] - pi) * c;
          re[p] = pr; im[p] = pi;
        }
        for (let j = NZ - 2; j >= 0; j--) {
          const p = j * NX + k, c = cp[ck + j];
          re[p] -= c * re[p + NX]; im[p] -= c * im[p + NX];
        }
      }
      for (let j = 0; j < NZ; j++) fft(j * NX, true);
      const psi = s.psi, inv = 1 / NX;
      for (let p = 0; p < n; p++) psi[p] = re[p] * inv;
    }
    function velocity() {
      const { psi, u, w } = s, iz = 0.5 / s.dz, ix = 0.5 / s.dx;
      for (let j = 0; j < NZ; j++) {
        const r = j * NX;
        for (let i = 0; i < NX; i++) {
          const p = r + i;
          const up = j < NZ - 1 ? psi[p + NX] : 0, dn = j > 0 ? psi[p - NX] : 0;
          const e = i < NX - 1 ? psi[p + 1] : psi[r], wv = i > 0 ? psi[p - 1] : psi[r + NX - 1];
          u[p] = (up - dn) * iz;
          w[p] = -(e - wv) * ix;
        }
      }
    }
    s.solve = () => { poisson(); velocity(); };

    const Xa = F(), Za = F(), Amin = F(), Amax = F(), Bmin = F(), Bmax = F();

    function step() {
      const { dt, zeta, b, u, w } = s;
      s.solve();
      // Semi-Lagrangian advection of ζ and b with a MacCormack correction: trace back and interpolate
      // (bilinear), trace the result forward again, and correct by half the round-trip error. A limiter keeps
      // each value within the four it was interpolated from. This removes most of the numerical diffusion
      // of plain bilinear interpolation. The loops are written out by hand because this is the hot spot.
      // Index coordinates: X periodic; rows −1 and NZ are the walls, where ζ = 0 and b = bLo, bHi.
      const ux = dt / s.dx, wz = dt / s.dz, bLo = s.bLo, bHi = s.bHi, top = NZ - 1;
      for (let j = 0; j < NZ; j++) {
        for (let i = 0; i < NX; i++) {
          const p = j * NX + i, up = u[p] * ux, wp = w[p] * wz;
          for (let dir = -1; dir <= 1; dir += 2) {
            // velocity at the midpoint of the trajectory (rows clamped to the domain)
            const X = i + 0.5 * dir * up;
            let Z = j + 0.5 * dir * wp; Z = Z < 0 ? 0 : Z > top ? top : Z;
            let i0 = Math.floor(X), j0 = Math.floor(Z), tz = Z - j0;
            const tx = X - i0;
            if (j0 >= top) { j0 = top - 1; tz = 1; }
            i0 %= NX; if (i0 < 0) i0 += NX;
            const i1 = i0 + 1 === NX ? 0 : i0 + 1, q0 = j0 * NX, q1 = q0 + NX;
            const um = (u[q0 + i0] + (u[q0 + i1] - u[q0 + i0]) * tx) * (1 - tz) + (u[q1 + i0] + (u[q1 + i1] - u[q1 + i0]) * tx) * tz;
            const wm = (w[q0 + i0] + (w[q0 + i1] - w[q0 + i0]) * tx) * (1 - tz) + (w[q1 + i0] + (w[q1 + i1] - w[q1 + i0]) * tx) * tz;
            if (dir > 0) { Xa[p] = i + ux * um; Za[p] = j + wz * wm; continue; }
            // departure point: interpolate ζ and b, and keep the range of the corner values
            const xd = i - ux * um;
            let zd = j - wz * wm; zd = zd < -1 ? -1 : zd > NZ ? NZ : zd;
            let k0 = Math.floor(xd), m0 = Math.floor(zd), sz = zd - m0;
            const sx = xd - k0;
            if (m0 >= NZ) { m0 = NZ - 1; sz = 1; }
            k0 %= NX; if (k0 < 0) k0 += NX;
            const k1 = k0 + 1 === NX ? 0 : k0 + 1;
            let a0, a1, a2, a3, b0, b1, b2, b3;
            if (m0 < 0) { a0 = a1 = 0; b0 = b1 = bLo; } else { const r = m0 * NX; a0 = zeta[r + k0]; a1 = zeta[r + k1]; b0 = b[r + k0]; b1 = b[r + k1]; }
            if (m0 + 1 >= NZ) { a2 = a3 = 0; b2 = b3 = bHi; } else { const r = (m0 + 1) * NX; a2 = zeta[r + k0]; a3 = zeta[r + k1]; b2 = b[r + k0]; b3 = b[r + k1]; }
            A[p] = (a0 + (a1 - a0) * sx) * (1 - sz) + (a2 + (a3 - a2) * sx) * sz;
            B[p] = (b0 + (b1 - b0) * sx) * (1 - sz) + (b2 + (b3 - b2) * sx) * sz;
            let lo = a0 < a1 ? a0 : a1, hi = a0 > a1 ? a0 : a1;
            if (a2 < lo) lo = a2; if (a3 < lo) lo = a3; if (a2 > hi) hi = a2; if (a3 > hi) hi = a3;
            Amin[p] = lo; Amax[p] = hi;
            lo = b0 < b1 ? b0 : b1; hi = b0 > b1 ? b0 : b1;
            if (b2 < lo) lo = b2; if (b3 < lo) lo = b3; if (b2 > hi) hi = b2; if (b3 > hi) hi = b3;
            Bmin[p] = lo; Bmax[p] = hi;
          }
        }
      }
      // forward trace of the advected fields, then the correction
      for (let p = 0; p < n; p++) {
        let Z = Za[p]; Z = Z < -1 ? -1 : Z > NZ ? NZ : Z;
        const X = Xa[p];
        let k0 = Math.floor(X), m0 = Math.floor(Z), sz = Z - m0;
        const sx = X - k0;
        if (m0 >= NZ) { m0 = NZ - 1; sz = 1; }
        k0 %= NX; if (k0 < 0) k0 += NX;
        const k1 = k0 + 1 === NX ? 0 : k0 + 1;
        let a0, a1, a2, a3, b0, b1, b2, b3;
        if (m0 < 0) { a0 = a1 = 0; b0 = b1 = bLo; } else { const r = m0 * NX; a0 = A[r + k0]; a1 = A[r + k1]; b0 = B[r + k0]; b1 = B[r + k1]; }
        if (m0 + 1 >= NZ) { a2 = a3 = 0; b2 = b3 = bHi; } else { const r = (m0 + 1) * NX; a2 = A[r + k0]; a3 = A[r + k1]; b2 = B[r + k0]; b3 = B[r + k1]; }
        const at = (a0 + (a1 - a0) * sx) * (1 - sz) + (a2 + (a3 - a2) * sx) * sz;
        const bt = (b0 + (b1 - b0) * sx) * (1 - sz) + (b2 + (b3 - b2) * sx) * sz;
        let v = A[p] + 0.5 * (zeta[p] - at);
        C[p] = v < Amin[p] ? Amin[p] : v > Amax[p] ? Amax[p] : v;
        v = B[p] + 0.5 * (b[p] - bt);
        D[p] = v < Bmin[p] ? Bmin[p] : v > Bmax[p] ? Bmax[p] : v;
      }
      A.set(C); B.set(D);
      // buoyancy torque and diffusion (explicit), using the advected fields. Only the departure from the
      // initial (background) profiles diffuses: the background is held fixed, as if maintained by a weak forcing.
      const L0z = s.lap0z, L0b = s.lap0b;
      const kx = 0.5 / s.dx, idx2 = 1 / (s.dx * s.dx), idz2 = 1 / (s.dz * s.dz), nu = s.nu, ka = s.kappa;
      for (let j = 0; j < NZ; j++) {
        const r = j * NX, l0z = L0z[j], l0b = L0b[j];
        for (let i = 0; i < NX; i++) {
          const p = r + i, pl = i > 0 ? p - 1 : r + NX - 1, pr = i < NX - 1 ? p + 1 : r;
          const a = A[p], bb = B[p];
          const aU = j < NZ - 1 ? A[p + NX] : 0, aD = j > 0 ? A[p - NX] : 0;
          const bU = j < NZ - 1 ? B[p + NX] : bHi, bD = j > 0 ? B[p - NX] : bLo;
          const lapA = (A[pl] + A[pr] - 2 * a) * idx2 + (aU + aD - 2 * a) * idz2;
          const lapB = (B[pl] + B[pr] - 2 * bb) * idx2 + (bU + bD - 2 * bb) * idz2;
          zeta[p] = a + dt * ((B[pr] - B[pl]) * kx + nu * (lapA - l0z));
          b[p] = bb + dt * ka * (lapB - l0b);
        }
      }
      // oscillating source: F = A sin(Ωt) exp(−r²/r0²) in the w equation enters as ∂F/∂x
      if (s.fIdx) {
        const ph = s.phase + 0.5 * s.omega * dt;
        const ramp = s.rampT > 0 ? Math.min(1, s.t / s.rampT) : 1;
        const f = s.amp * Math.sin(ph) * ramp * ramp * (3 - 2 * ramp) * dt;
        const idx = s.fIdx, G = s.fG;
        for (let m = 0; m < idx.length; m++) zeta[idx[m]] += f * G[m];
        s.phase += s.omega * dt;
      }
      // sponge layers: relax ζ to 0 and b to the background (implicit, so always stable)
      if (s.sponge) {
        const sp = s.sponge, bg = s.bBg;
        for (let j = 0; j < NZ; j++) {
          const r = j * NX, bgj = bg[j];
          for (let i = 0; i < NX; i++) {
            const p = r + i, sg = sp[p];
            if (sg > 0) { const f = 1 / (1 + sg * dt); zeta[p] *= f; b[p] = (b[p] + sg * dt * bgj) * f; }
          }
        }
      }
      s.t += dt;
    }
    s.step = step;

    // perturbation kinetic energy: ½ ⟨u′² + w²⟩, u′ = u minus its horizontal mean
    s.ke = () => {
      const { u, w } = s;
      let e = 0;
      for (let j = 0; j < NZ; j++) {
        const r = j * NX;
        let m = 0;
        for (let i = 0; i < NX; i++) m += u[r + i];
        m /= NX;
        for (let i = 0; i < NX; i++) { const du = u[r + i] - m, wv = w[r + i]; e += du * du + wv * wv; }
      }
      return 0.5 * e / n;
    };
    // bilinear sample of a field at a physical point
    s.at = (f, x, z) => {
      let X = (x - s.x0) / s.dx, Z = (z + s.Lz / 2) / s.dz - 1;
      Z = Math.max(0, Math.min(NZ - 1.000001, Z));
      let i0 = Math.floor(X); const tx = X - i0, j0 = Math.floor(Z), tz = Z - j0;
      i0 %= NX; if (i0 < 0) i0 += NX;
      const i1 = (i0 + 1) % NX, q0 = j0 * NX, q1 = q0 + NX;
      return (f[q0 + i0] * (1 - tx) + f[q0 + i1] * tx) * (1 - tz) + (f[q1 + i0] * (1 - tx) + f[q1 + i1] * tx) * tz;
    };
    return s;
  }
  /* ---------- end solver ---------- */

  /* ---------- the two set-ups ---------- */
  // Shear layer: U = U0 tanh(z/d), b = Δb tanh(z/d), U0 = d = 1, so Ri0 = Δb.
  // Fastest-growing wavenumber of a tanh shear layer: k d ≈ 0.4446, wavelength ≈ 14.1 d.
  // end of a shear run: some time after the billows have formed and mixed (onset ≈ 48, 60, 170 at Ri 0.05, 0.1, 0.2)
  function khEnd() {
    const Ri = S.Ri;
    if (Ri >= 0.25) return 300;
    const pts = [[0, 120], [0.05, 120], [0.1, 140], [0.15, 220], [0.2, 300], [0.25, 360]];
    for (let i = 1; i < pts.length; i++) if (Ri <= pts[i][0]) {
      const [a, A] = pts[i - 1], [b, B] = pts[i]; return Math.round((A + (B - A) * (Ri - a) / (b - a)) / 10) * 10;
    }
    return 300;
  }
  const KH = { Lx: 4 * TAU / 0.4446, Lz: 20, dt: 0.15, nu: 1e-3, kappa: 1e-3, eps: 0.004 };
  // Internal waves: N = 1, source radius r0 = 1, square cells.
  const IW = { Lx: 64, dt: 0.1, nu: 2e-3, kappa: 2e-3, amp: 0.3, R: 10, side: 12, top: 6, spMax: 0.6 };

  function rng(seed) { // small deterministic generator, so a set-up always starts the same way
    return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  function setupKH(s, Ri) {
    const { NX, NZ } = s;
    s.geom(KH.Lx, KH.Lz, 0);
    const g2 = (256 / NX) ** 2; // the coarse grid needs more diffusion to stay free of grid-scale noise
    s.dt = KH.dt; s.nu = KH.nu * g2; s.kappa = KH.kappa * g2;
    s.fIdx = null; s.sponge = null; s.t = 0;
    s.bLo = Ri * Math.tanh(-KH.Lz / 2); s.bHi = Ri * Math.tanh(KH.Lz / 2);
    const R = rng(7), modes = [];
    for (let m = 1; m <= 16; m++) modes.push([m, 0.5 + 0.5 * R(), TAU * R()]);
    for (let j = 0; j < NZ; j++) {
      const z = s.z(j);
      for (let i = 0; i < NX; i++) { s.zeta[j * NX + i] = -1 / Math.cosh(z) ** 2; s.b[j * NX + i] = Ri * Math.tanh(z); } // ζ = −dU/dz
    }
    s.keepBackground();
    for (let j = 0; j < NZ; j++) {
      const sech2 = 1 / Math.cosh(s.z(j)) ** 2;
      for (let i = 0; i < NX; i++) {
        const x = s.x(i);
        let nz = 0;
        for (const [m, a, ph] of modes) nz += a * Math.cos(TAU * m * x / KH.Lx + ph);
        s.zeta[j * NX + i] += KH.eps * sech2 * nz / 4; // small seed disturbance in the shear layer
      }
    }
    s.solve();
  }

  function setupIW(s, f) {
    const { NX, NZ } = s, dx = IW.Lx / NX;
    s.geom(IW.Lx, (NZ + 1) * dx, -IW.Lx / 2);
    const g2 = (256 / NX) ** 2; // more diffusion on the coarse grid, as in the shear set-up
    s.dt = IW.dt; s.nu = IW.nu * g2; s.kappa = IW.kappa * g2; s.t = 0;
    s.bLo = -s.Lz / 2; s.bHi = s.Lz / 2;
    s.bBg = new Float64Array(NZ);
    for (let j = 0; j < NZ; j++) s.bBg[j] = s.z(j); // b = N² z with N = 1
    const idx = [], G = [];
    s.sponge = new Float64Array(NX * NZ);
    for (let j = 0; j < NZ; j++) {
      const z = s.z(j);
      for (let i = 0; i < NX; i++) {
        const x = s.x(i), p = j * NX + i, r2 = x * x + z * z;
        s.zeta[p] = 0; s.b[p] = z;
        if (r2 < 16) { idx.push(p); G.push(-2 * x * Math.exp(-r2)); } // ∂/∂x of exp(−r²/r0²)
        const ds = Math.max(0, (Math.abs(x) - (IW.Lx / 2 - IW.side)) / IW.side);
        const dt = Math.max(0, (Math.abs(z) - (s.Lz / 2 - IW.top)) / IW.top);
        const sg = Math.max(Math.sin(Math.PI / 2 * Math.min(1, ds)) ** 2, Math.sin(Math.PI / 2 * Math.min(1, dt)) ** 2);
        s.sponge[p] = IW.spMax * sg;
      }
    }
    s.keepBackground();
    s.fIdx = Int32Array.from(idx); s.fG = Float64Array.from(G);
    s.amp = IW.amp; s.omega = f; s.phase = 0; s.rampT = 2 * TAU / Math.max(f, 0.3);
    s.solve();
  }

  /* ---------- page state ---------- */
  const q = sel => root.querySelector(sel);
  const out = name => q(`[data-iw="${name}"]`);
  const cv = q(".tank__cv"), ctx = cv.getContext("2d");
  const gcv = q(".tank__gauge"), gctx = gcv.getContext("2d");
  const ui = {
    mode: q("#iw-mode"), ri: q("#iw-ri"), f: q("#iw-f"), show: q("#iw-show"), guide: q("#iw-guide"), iso: q("#iw-iso"),
    speed: q("#iw-speed"), play: q("[data-iw-play]"), restart: q("[data-iw-restart]"),
  };
  const S = { mode: "kh", Ri: 0.1, f: 0.7, show: "w", guide: true, iso: true, speed: 1 };
  let sim = null, hiRes = true, running = true, visible = true;
  let hist = [], ring = new Float64Array(91), ringRef = 0, slowFrames = 0, msStep = 0;

  const fmt = (v, d = 2) => v.toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });
  const thetaOf = f => f < 1 ? Math.acos(f) * 180 / Math.PI : null;

  function restart() {
    const [nx, nz] = hiRes ? [256, 128] : [128, 64];
    if (!sim || sim.NX !== nx) sim = makeSolver(nx, nz);
    if (S.mode === "kh") setupKH(sim, S.Ri); else setupIW(sim, S.f);
    hist = []; ring.fill(0); ringRef = 0;
    readouts(); draw(); drawGauge();
  }

  // Too slow for the fine grid: carry the current state over to the 128 × 64 grid.
  function dropRes() {
    const old = sim;
    hiRes = false;
    sim = makeSolver(128, 64);
    if (S.mode === "kh") setupKH(sim, S.Ri); else { setupIW(sim, S.f); sim.phase = old.phase; }
    for (let j = 0; j < sim.NZ; j++) for (let i = 0; i < sim.NX; i++) {
      const p = j * sim.NX + i, x = sim.x(i), z = sim.z(j);
      sim.zeta[p] = old.at(old.zeta, x, z); sim.b[p] = old.at(old.b, x, z);
    }
    sim.t = old.t; sim.solve();
    ring.fill(0); ringRef = 0;
    readouts();
  }

  /* ---------- diagnostics ---------- */
  function diagnose(dtSim) {
    if (S.mode === "kh") {
      hist.push([sim.t, sim.ke()]);
      if (hist.length > 1600) hist = hist.filter((_, k) => k % 2 === 0 || k === hist.length - 1);
      return;
    }
    // time-averaged w² on a circle of radius R around the source, folded into angle from the vertical
    const tau = Math.max(2 * TAU / S.f, 12), a = 1 - Math.exp(-dtSim / tau);
    for (let d = 0; d <= 90; d++) {
      const th = d * Math.PI / 180, sx = IW.R * Math.sin(th), sz = IW.R * Math.cos(th);
      let e = 0;
      for (const [px, pz] of [[sx, sz], [-sx, sz], [sx, -sz], [-sx, -sz]]) { const v = sim.at(sim.w, px, pz); e += v * v; }
      ring[d] += a * (e / 4 - ring[d]);
    }
    // reference: w² just outside the source
    let e0 = 0;
    for (let k = 0; k < 16; k++) { const v = sim.at(sim.w, 1.5 * Math.cos(k * TAU / 16), 1.5 * Math.sin(k * TAU / 16)); e0 += v * v; }
    ringRef += a * (e0 / 16 - ringRef);
  }
  function measuredAngle() {
    let k = 0;
    for (let d = 1; d <= 90; d++) if (ring[d] > ring[k]) k = d;
    if (!ringRef || ring[k] < 0.08 * ringRef) return null;
    let off = 0;
    if (k > 0 && k < 90) { const a = ring[k - 1], b = ring[k], c = ring[k + 1], den = a - 2 * b + c; if (den < 0) off = 0.5 * (a - c) / den; }
    return k + off;
  }
  function growth() { // σ from the slope of ln E over the last 25 time units (E grows as e^{2σt})
    const n = hist.length;
    if (n < 10) return null;
    const t1 = hist[n - 1][0], j = hist.findIndex(h => h[0] >= t1 - 25);
    if (t1 - hist[j][0] < 15) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
    for (let k = j; k < n; k++) { const x = hist[k][0], y = Math.log(hist[k][1]); sx += x; sy += y; sxx += x * x; sxy += x * y; m++; }
    return 0.5 * (m * sxy - sx * sy) / (m * sxx - sx * sx);
  }

  /* ---------- readouts ---------- */
  function readouts() {
    const kh = S.mode === "kh";
    root.querySelectorAll("[data-mode]").forEach(el => { el.hidden = el.dataset.mode !== S.mode; });
    q('[data-v="ri"]').textContent = fmt(S.Ri, 2);
    q('[data-v="f"]').textContent = fmt(S.f, 2);
    out("mode").textContent = kh ? "Shear instability" : "Internal wave beams";
    out("t").textContent = `${fmt(sim.t, 0)} ${kh ? "d/U₀" : "1/N"}`;
    out("grid").textContent = `${sim.NX} × ${sim.NZ}`;
    const note = out("note");
    if (kh) {
      out("ri").textContent = fmt(S.Ri, 2);
      out("mh").textContent = S.Ri < 0.25 ? "Below 0.25: unstable" : "Above 0.25: stable";
      const sg = growth(), E = hist.length ? hist[hist.length - 1][1] : 0;
      let st = "Starting…";
      if (sg !== null) st = E > 0.02 || (E > 5e-3 && sg < 0.03) ? "Billows formed, layers mixing" : E < 1e-6 && sg < 0.02 ? "Not growing: only small waves" : sg > 0.01 ? `Growing, σ = ${fmt(sg, 3)} U₀/d` : sg < -0.01 ? `Decaying, σ = ${fmt(sg, 3)} U₀/d` : "Neither growing nor decaying";
      out("grow").textContent = st;
      note.textContent = S.Ri < 0.25
        ? `Ri = ${fmt(S.Ri, 2)} is below 0.25: unstable, billows grow.`
        : `Ri = ${fmt(S.Ri, 2)} is above 0.25: stable, the stratification stops billows from forming.`;
    } else {
      const th = thetaOf(S.f), m = measuredAngle();
      out("f").textContent = fmt(S.f, 2);
      out("theta").textContent = th === null ? "None: ω ≥ N, no propagating waves" : `${fmt(th, 1)}° from vertical`;
      out("meas").textContent = m === null ? (sim.t < 30 ? "Waiting for the waves…" : "No beam on the circle") : `${fmt(m, 0)}° from vertical`;
      out("per").textContent = `${fmt(TAU / S.f, 1)} / N`;
      note.textContent = th === null
        ? `ω/N = ${fmt(S.f, 2)} is above 1: no propagating waves, the motion stays trapped near the source.`
        : `ω/N = ${fmt(S.f, 2)}: theory gives beams at ${fmt(th, 1)}° from the vertical` + (m !== null ? `; measured ${fmt(m, 0)}°.` : ".");
    }
    out("ve").textContent = kh ? `Heights drawn ${fmt(vexag(), 1)}× taller than lengths` : "True proportions";
  }

  /* ---------- drawing ---------- */
  let W = 0, Hc = 0, dpr = 1, M = { l: 40, r: 10, t: 10, b: 38 };
  const pw = () => W - M.l - M.r, ph = () => Hc - M.t - M.b;
  const vexag = () => (ph() / (KH.Lz * 128 / 129)) / (pw() / KH.Lx);
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth;
    if (poster) { M = { l: 0, r: 0, t: 0, b: 0 }; Hc = Math.round(W * 0.4); }
    else { M = W < 520 ? { l: 30, r: 6, t: 8, b: 36 } : { l: 40, r: 10, t: 10, b: 38 }; Hc = Math.round((W - M.l - M.r) / 2) + M.t + M.b; }
    cv.style.height = Hc + "px"; cv.width = W * dpr; cv.height = Hc * dpr;
    gcv.width = gcv.clientWidth * dpr; gcv.height = gcv.clientHeight * dpr;
    if (sim) { readouts(); draw(); drawGauge(); }
  }

  // RdBu: blue = low (dense, or downward), red = high (light, or upward)
  const RDBU = ["#053061", "#2166ac", "#4393c3", "#92c5de", "#d1e5f0", "#f7f7f7", "#fddbc7", "#f4a582", "#d6604d", "#b2182b", "#67001f"];
  const LUT = new Uint8ClampedArray(256 * 3);
  (() => {
    const c = RDBU.map(h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)));
    for (let k = 0; k < 256; k++) {
      const x = k / 255 * 10, a = Math.min(9, Math.floor(x)), f = x - a;
      for (let m = 0; m < 3; m++) LUT[k * 3 + m] = c[a][m] * (1 - f) + c[a + 1][m] * f;
    }
  })();
  let off = null, offCtx = null, img = null;

  const CR = 0.82; // the field's full range uses this fraction of the colour ramp, so the ends are not near-black
  // colour-scale limits in the wave mode. The source drives a similar displacement at every frequency, so w scales
  // with ω and its colour range does too; the buoyancy range is fixed.
  const scaleW = () => 0.15 * S.f, SCALE_B = 0.22;
  function draw() {
    const { NX, NZ } = sim;
    if (!off || off.width !== NX) {
      off = document.createElement("canvas"); off.width = NX; off.height = NZ;
      offCtx = off.getContext("2d"); img = offCtx.createImageData(NX, NZ);
    }
    const d = img.data, kh = S.mode === "kh";
    const f = kh ? sim.b : S.show === "w" ? sim.w : sim.b;
    const sc = kh ? 1 / Math.max(S.Ri, 1e-6) : 1 / (S.show === "w" ? scaleW() : SCALE_B);
    for (let j = 0; j < NZ; j++) {
      const bg = kh || S.show === "w" ? 0 : sim.bBg[j], row = (NZ - 1 - j) * NX;
      for (let i = 0; i < NX; i++) {
        let v = (f[j * NX + i] - bg) * sc;
        v = v < -1 ? -1 : v > 1 ? 1 : v;
        const k = Math.round((v * CR + 1) * 127.5) * 3, o = (row + i) * 4;
        d[o] = LUT[k]; d[o + 1] = LUT[k + 1]; d[o + 2] = LUT[k + 2]; d[o + 3] = 255;
      }
    }
    offCtx.putImageData(img, 0, 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, Hc);
    const x0 = M.l, y0 = M.t, w = pw(), h = ph();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, 0, 0, NX, NZ, x0, y0, w, h);

    // physical coordinates → canvas; the image spans the node rows, half a cell inside the walls
    const xa = sim.x0 - sim.dx / 2, za = sim.Lz / 2 - sim.dz / 2, zb = -za;
    const X = x => x0 + (x - xa) / sim.Lx * w, Z = z => y0 + (za - z) / (za - zb) * h;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
    const sans = "500 11px 'IBM Plex Sans', system-ui, sans-serif";
    if (!kh) {
      if (S.iso) { // isopycnals: contours of b, found column by column
        ctx.strokeStyle = "rgba(11,27,51,.55)"; ctx.lineWidth = 0.8;
        const dl = w < 500 ? 4 : 2;
        for (let lev = -16 + dl; lev <= 16 - dl; lev += dl) {
          ctx.beginPath(); let pen = false;
          for (let i = 0; i <= NX; i++) {
            const ii = i % NX;
            let j = Math.round((lev + sim.Lz / 2) / sim.dz - 1), z = null;
            for (let k = 0; k < 8 && z === null; k++) {
              for (const jj of [j - k, j + k - 1]) {
                if (jj < 0 || jj >= NZ - 1) continue;
                const b0 = sim.b[jj * NX + ii], b1 = sim.b[(jj + 1) * NX + ii];
                if ((b0 - lev) * (b1 - lev) <= 0 && b0 !== b1) { z = sim.z(jj) + (lev - b0) / (b1 - b0) * sim.dz; break; }
              }
            }
            if (z === null) { pen = false; continue; }
            const px = X(sim.x0 + i * sim.dx), py = Z(z);
            pen ? ctx.lineTo(px, py) : ctx.moveTo(px, py); pen = true;
          }
          ctx.stroke();
        }
      }
      // sponge layers, lightly shaded
      ctx.fillStyle = "rgba(245,247,250,.45)";
      const sx = IW.side, st = IW.top;
      ctx.fillRect(x0, y0, X(-IW.Lx / 2 + sx) - x0, h); ctx.fillRect(X(IW.Lx / 2 - sx), y0, x0 + w - X(IW.Lx / 2 - sx), h);
      ctx.fillRect(X(-IW.Lx / 2 + sx), y0, X(IW.Lx / 2 - sx) - X(-IW.Lx / 2 + sx), Z(sim.Lz / 2 - st) - y0);
      ctx.fillRect(X(-IW.Lx / 2 + sx), Z(-sim.Lz / 2 + st), X(IW.Lx / 2 - sx) - X(-IW.Lx / 2 + sx), y0 + h - Z(-sim.Lz / 2 + st));
      // measurement circle and source
      ctx.strokeStyle = "rgba(11,27,51,.45)"; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.ellipse(X(0), Z(0), IW.R / sim.Lx * w, IW.R / (za - zb) * h, 0, 0, TAU); ctx.stroke();
      const th = thetaOf(S.f);
      if (S.guide && th !== null) {
        const r = th * Math.PI / 180, L = 60;
        ctx.beginPath();
        for (const sg of [1, -1]) { ctx.moveTo(X(-L * Math.sin(r) * sg), Z(-L * Math.cos(r))); ctx.lineTo(X(L * Math.sin(r) * sg), Z(L * Math.cos(r))); }
        ctx.setLineDash([]); ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 3; ctx.stroke();
        ctx.setLineDash([6, 5]); ctx.strokeStyle = "#0B1B33"; ctx.lineWidth = 1.2; ctx.stroke();
        // short vertical reference and the angle label
        ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(X(0), Z(0)); ctx.lineTo(X(0), Z(5.5)); ctx.stroke();
        ctx.setLineDash([]); ctx.beginPath(); ctx.arc(X(0), Z(0), 4.5 / sim.Lx * w, -Math.PI / 2, -Math.PI / 2 + r); ctx.stroke();
        ctx.font = sans; ctx.fillStyle = "#0B1B33"; ctx.textAlign = "left"; ctx.textBaseline = "bottom";
        if (!poster) {
          const tl = `Θ = ${fmt(th, 1)}°`, tw = ctx.measureText(tl).width;
          ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(X(0) + 2, Z(5.8) - 15, tw + 6, 15);
          ctx.fillStyle = "#0B1B33"; ctx.fillText(tl, X(0) + 5, Z(5.8) - 1);
        }
      }
      ctx.setLineDash([]);
      ctx.fillStyle = "#FCD34D"; ctx.strokeStyle = "#041E42"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(X(0), Z(0), Math.max(3, 1 / sim.Lx * w), 0, TAU); ctx.fill(); ctx.stroke();
      if (!poster) {
        ctx.font = sans; ctx.fillStyle = "rgba(11,27,51,.75)"; ctx.textBaseline = "top"; ctx.textAlign = "left";
        ctx.fillText("Sponge", x0 + 5, y0 + 5);
        ctx.textAlign = "right"; ctx.fillText("Sponge", x0 + w - 5, y0 + 5);
      }
    } else if (!poster) {
      ctx.font = sans; ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.textBaseline = "top"; ctx.textAlign = "left";
      ctx.fillText("Light fluid, moving right →", x0 + 6, y0 + 6);
      ctx.textBaseline = "bottom";
      ctx.fillText("← Dense fluid, moving left", x0 + 6, y0 + h - 6);
    }
    ctx.restore();
    if (poster) return;

    // axes
    ctx.strokeStyle = "#4A5A70"; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, y0 + .5, w - 1, h - 1);
    ctx.fillStyle = "#4A5A70"; ctx.font = "400 10.5px 'IBM Plex Mono', monospace";
    const unit = kh ? "d" : "r₀";
    const xt = kh ? 10 : 8, zt = kh ? 5 : 8;
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (let x = Math.ceil(xa / xt) * xt; x <= xa + sim.Lx; x += xt) {
      const px = X(x); if (px < x0 + 2 || px > x0 + w - 2) continue;
      ctx.fillRect(px, y0 + h, 1, 4);
      if (w > 400 || Math.round(x / xt) % 2 === 0) ctx.fillText(String(x), px, y0 + h + 6);
    }
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let z = Math.ceil(zb / zt) * zt; z <= za; z += zt) {
      const py = Z(z); ctx.fillRect(x0 - 4, py, 4, 1); ctx.fillText(String(z), x0 - 6, py);
    }
    ctx.font = "500 11px 'IBM Plex Sans', system-ui, sans-serif"; ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    ctx.fillText(`x (${unit})`, x0, Hc - 6);
    ctx.save(); ctx.translate(10, y0 + h / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.fillText(`z (${unit})`, 0, -8); ctx.restore();
    // colour bar: "<what> <low> [ramp] <high>", right-aligned under the plot
    const [lo, hi] = kh ? ["dense", "light"] : S.show === "w" ? ["down", "up"] : ["denser", "lighter"];
    const lab = kh ? "buoyancy" : S.show === "w" ? "vertical velocity" : "buoyancy perturbation";
    const cw = Math.min(120, w * 0.22), base = Hc - 6, hiW = ctx.measureText(hi).width, cx = x0 + w - hiW - 6 - cw;
    for (let k = 0; k < cw; k++) {
      const m = Math.round(((k / (cw - 1)) * 2 - 1) * CR * 127.5 + 127.5) * 3;
      ctx.fillStyle = `rgb(${LUT[m]},${LUT[m + 1]},${LUT[m + 2]})`; ctx.fillRect(cx + k, base - 8, 1.2, 8);
    }
    ctx.fillStyle = "#4A5A70"; ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left"; ctx.fillText(hi, cx + cw + 5, base);
    ctx.textAlign = "right"; ctx.fillText(lo, cx - 5, base);
    if (w > 420) { ctx.fillStyle = "#0B1B33"; ctx.fillText(lab, cx - 12 - ctx.measureText(lo).width, base); }
  }

  /* ---------- small plot under the tank ---------- */
  function drawGauge() {
    const w = gcv.clientWidth, h = gcv.clientHeight;
    if (!w) return;
    const g = gctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#F5F7FA"; g.fillRect(0, 0, w, h);
    const l = 44, r = 12, t = 20, b = 22, pw2 = w - l - r, ph2 = h - t - b;
    g.strokeStyle = "#DCE3EB"; g.lineWidth = 1;
    g.fillStyle = "#4A5A70"; g.font = "400 10px 'IBM Plex Mono', monospace";
    const sans = "500 11px 'IBM Plex Sans', system-ui, sans-serif";
    if (S.mode === "kh") {
      const lo = -8, hi = 0, tMax = Math.max(100, Math.ceil((sim.t + 1) / 50) * 50);
      const X = tt => l + tt / tMax * pw2, Y = e => t + (hi - Math.log10(Math.max(e, 1e-12))) / (hi - lo) * ph2;
      g.textAlign = "right"; g.textBaseline = "middle";
      const sup = n => String(n).replace("-", "⁻").replace(/\d/g, c => "⁰¹²³⁴⁵⁶⁷⁸⁹"[c]);
      for (let p = lo; p <= hi; p += 2) {
        const y = Y(10 ** p); g.beginPath(); g.moveTo(l, y + .5); g.lineTo(l + pw2, y + .5); g.stroke();
        g.fillText(p ? `10${sup(p)}` : "1", l - 4, y);
      }
      g.textAlign = "center"; g.textBaseline = "top";
      const dtk = tMax <= 100 ? 20 : tMax <= 300 ? 50 : 100;
      for (let tt = 0; tt <= tMax; tt += dtk) g.fillText(String(tt), X(tt), t + ph2 + 4);
      g.strokeStyle = "#0B6FB8"; g.lineWidth = 2; g.beginPath();
      hist.forEach(([tt, e], k) => { const x = X(tt), y = Math.max(t, Math.min(t + ph2, Y(e))); k ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
      g.font = sans; g.fillStyle = "#0B1B33"; g.textAlign = "left"; g.textBaseline = "alphabetic";
      g.fillText(w < 520 ? "Disturbance energy (log)" : "Kinetic energy of the disturbance (log scale)", l, 14);
      g.fillStyle = "#4A5A70"; g.textAlign = "right"; g.fillText("time (d/U₀)", w - r, 14);
    } else {
      let mx = 0; for (let d = 0; d <= 90; d++) mx = Math.max(mx, ring[d]);
      const X = d => l + d / 90 * pw2, Y = v => t + ph2 - v * ph2;
      g.textAlign = "right"; g.textBaseline = "middle";
      for (const v of [0, 0.5, 1]) { const y = Y(v); g.beginPath(); g.moveTo(l, y + .5); g.lineTo(l + pw2, y + .5); g.stroke(); g.fillText(fmt(v, 1), l - 4, y); }
      g.textAlign = "center"; g.textBaseline = "top";
      for (let d = 0; d <= 90; d += 15) g.fillText(`${d}°`, X(d), t + ph2 + 4);
      const th = thetaOf(S.f);
      if (th !== null) {
        g.strokeStyle = "#0B1B33"; g.lineWidth = 1.2; g.setLineDash([5, 4]);
        g.beginPath(); g.moveTo(X(th), t); g.lineTo(X(th), t + ph2); g.stroke(); g.setLineDash([]);
      }
      if (mx > 0) {
        // normalised by the largest value, but never by less than half the level next to the source
        const norm = Math.max(mx, 0.5 * ringRef);
        g.strokeStyle = "#0B6FB8"; g.lineWidth = 2; g.beginPath();
        for (let d = 0; d <= 90; d++) { const x = X(d), y = Y(ring[d] / norm); d ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }
      g.font = sans; g.fillStyle = "#0B1B33"; g.textAlign = "left"; g.textBaseline = "alphabetic";
      g.fillText(w < 520 ? "Wave energy on the circle, by angle" : "Wave energy on the dotted circle, by angle from vertical", l, 14);
      g.fillStyle = "#4A5A70"; g.textAlign = "right"; if (w >= 520 && th !== null) g.fillText("dashed: theory", w - r, 14);
    }
  }

  /* ---------- loop ---------- */
  let frameNo = 0;
  let lastWall = 0, simAcc = 0;
  function frame() {
    const now = performance.now(), wall = lastWall ? Math.min(0.05, (now - lastWall) / 1000) : 1 / 60;
    lastWall = now;
    if (running && visible) { // (browsers stop requestAnimationFrame in hidden tabs)
      // tie simulation speed to the clock, not the screen refresh rate
      simAcc += wall * (S.mode === "kh" ? 9 : 12) * S.speed;
      const steps = Math.min(8, Math.floor(simAcc / sim.dt));
      simAcc = Math.max(0, simAcc - steps * sim.dt);
      if (steps === 0) { requestAnimationFrame(frame); return; }
      const t0 = performance.now();
      for (let k = 0; k < steps; k++) sim.step();
      const ms = (performance.now() - t0) / steps;
      msStep = msStep ? msStep * 0.9 + ms * 0.1 : ms;
      // fall back to the coarse grid if the fine one cannot keep up
      if (hiRes && frameNo > 30 && msStep * 2 > 16) { if (++slowFrames > 45) dropRes(); } else slowFrames = 0;
      diagnose(steps * sim.dt);
      // the shear run ends once the billows have had time to form and mix; after that it only smears out
      if (S.mode === "kh" && sim.t >= khEnd()) {
        running = false; ui.play.textContent = "Play"; ui.play.setAttribute("aria-pressed", "true");
        readouts(); drawGauge();
        out("note").textContent += ` Run finished at t = ${khEnd()} d/U₀; press Restart to run it again.`;
      }
      draw();
      if (++frameNo % 6 === 0) { readouts(); drawGauge(); }
    }
    requestAnimationFrame(frame);
  }

  /* ---------- controls ---------- */
  function readUI() {
    S.mode = ui.mode.value; S.Ri = +ui.ri.value; S.f = +ui.f.value; S.show = ui.show.value;
    S.guide = ui.guide.checked; S.iso = ui.iso.checked; S.speed = +ui.speed.value;
  }
  ui.mode.addEventListener("input", () => { readUI(); restart(); });
  ui.ri.addEventListener("input", () => { readUI(); restart(); });
  ui.f.addEventListener("input", () => { readUI(); sim.omega = S.f; ring.fill(0); ringRef = 0; readouts(); draw(); drawGauge(); });
  [ui.show, ui.guide, ui.iso, ui.speed].forEach(el => el.addEventListener("input", () => { readUI(); readouts(); draw(); drawGauge(); }));
  ui.play.addEventListener("click", () => { if (!running && S.mode === "kh" && sim.t >= khEnd()) restart(); running = !running; ui.play.textContent = running ? "Pause" : "Play"; ui.play.setAttribute("aria-pressed", String(!running)); });
  ui.restart.addEventListener("click", () => { restart(); if (!running) ui.play.click(); });

  document.querySelectorAll("[data-preset]").forEach(btn => btn.addEventListener("click", () => {
    const p = JSON.parse(btn.dataset.preset);
    if (p.mode) ui.mode.value = p.mode;
    if (p.Ri != null) ui.ri.value = p.Ri;
    if (p.f != null) ui.f.value = p.f;
    if (p.show) ui.show.value = p.show;
    ui.guide.checked = p.guide !== false; ui.iso.checked = p.iso !== false;
    readUI(); restart();
    if (!running) ui.play.click();
    root.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  new ResizeObserver(size).observe(cv);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(cv);
  document.addEventListener("visibilitychange", () => { msStep = 0; slowFrames = 0; });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { running = false; ui.play.textContent = "Play"; ui.play.setAttribute("aria-pressed", "true"); }

  readUI();
  size();
  restart();
  if (poster) { while (sim.t < 60) sim.step(); hist = []; draw(); } // the picture for the exhibit card: billows rolled up
  requestAnimationFrame(frame);
})();
