/* TeriLabs live world map (home page).
   Forecast fields load straight into the browser from PacIOOS ERDDAP (CORS open):
     NOAA GFS 0.5° (ncep_global): 10 m wind, 2 m temperature, rain rate, sea-level pressure
     NOAA WAVEWATCH III 0.5° (ww3_global): significant wave height, peak period, direction
   Both public domain. A quick 1° grid loads first (OPeNDAP binary, ~265 KB per field), then the
   full 0.5° grid for the time on screen. Coastlines, borders and city names: Natural Earth (public domain).
   Place search: OpenStreetMap Nominatim, only when the visitor presses Enter. */
(() => {
  const root = document.querySelector("[data-livemap]");
  if (!root || !window.L) return;
  const $ = (s, el = root) => el.querySelector(s);
  const $$ = (s, el = root) => [...el.querySelectorAll(s)];
  const ERD = "https://pae-paha.pacioos.hawaii.edu/erddap/griddap";
  const DEG = 180 / Math.PI, RAD = Math.PI / 180;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = matchMedia("(max-width: 760px)").matches;
  const touch = matchMedia("(hover: none)").matches;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- grids: quick 1° and full 0.5° ----------
  const SRC = {
    gfs: { ds: "ncep_global", times: [],
      lo: { lat0: 90, dlat: -1, nlat: 181, dlon: 1, nlon: 360, q: "[(90):2:(-90)][(0):2:(359.5)]" },
      hi: { lat0: 90, dlat: -0.5, nlat: 361, dlon: 0.5, nlon: 720, q: "[(90):1:(-90)][(0):1:(359.5)]" } },
    ww3: { ds: "ww3_global", times: [],
      lo: { lat0: -77.5, dlat: 1, nlat: 156, dlon: 1, nlon: 360, q: "[0][(-77.5):2:(77.5)][(0):2:(359.5)]" },
      hi: { lat0: -77.5, dlat: 0.5, nlat: 311, dlon: 0.5, nlon: 720, q: "[0][(-77.5):1:(77.5)][(0):1:(359.5)]" } },
  };
  SRC.crw = { ds: "dhw_5km", times: [], fixed: true, ocean: true,
    lo: { lat0: 89.975, dlat: -1, nlat: 180, lon0: -179.975, dlon: 1, nlon: 360, q: "[(89.975):20:(-89.975)][(-179.975):20:(179.975)]" },
    hi: { lat0: 89.975, dlat: -0.5, nlat: 360, lon0: -179.975, dlon: 0.5, nlon: 720, q: "[(89.975):10:(-89.975)][(-179.975):10:(179.975)]" } };
  SRC.ww3.ocean = true;
  SRC.cur = { bin: true, times: [], fixed: true, ocean: true, lo: null, hi: null };
  // extra GFS fields (gusts, clouds, CAPE, visibility, snow depth, freezing level): 1° one-byte snapshots by tools/update_gfs_extra.py
  SRC.gfsx = { u8: true, dir: "gfsx", times: [], f: {}, lo: { lat0: 90, dlat: -1, nlat: 181, dlon: 1, nlon: 360 } };
  SRC.gfsx.hi = SRC.gfsx.lo;
  // second model: ECMWF open data (CC BY 4.0), 1° one-byte snapshots by tools/update_ecmwf.py
  SRC.ecm = { u8: true, dir: "ecm", times: [], f: {}, lo: SRC.gfsx.lo, hi: SRC.gfsx.lo };
  const ECMV = { wind: [["u", "v"], (g, i) => Math.hypot(g[0][i], g[1][i])], temp: [["t"], (g, i) => g[0][i]], pres: [["p"], (g, i) => g[0][i]], rain: [["r"], (g, i) => g[0][i]] };
  // Colour scales matching the look of popular weather maps.
  const P = {
    // TeriLabs scales: calm = cool blues, building through teal and green to warm yellows, reds and magenta for extremes
    wind: [[0, "#3b4a9c"], [2, "#3c6db5"], [4, "#3a98c2"], [6, "#3cb39d"], [8, "#5ab85c"], [10, "#9fc23f"], [12, "#dcc13b"], [14, "#eb9b36"],
      [17, "#e2633a"], [20, "#cb3a4c"], [24, "#a6317b"], [28, "#7a3a9e"], [34, "#9a80c8"], [46, "#ebe3f6"]],
    temp: [[-40, "#5a2d82"], [-25, "#4b4fb0"], [-12, "#3d82c4"], [-2, "#4fb3d1"], [0, "#86ccd8"], [2, "#5fb88a"], [10, "#8cc152"], [16, "#d6cf4a"],
      [22, "#f0ad3a"], [28, "#e66b30"], [34, "#c8362a"], [42, "#8c1c2a"], [50, "#4a0e1e"]],
    waves: [[0, "#2e3f8f"], [0.5, "#3566b3"], [1, "#3a8fc4"], [1.5, "#3cb0b5"], [2, "#4cbb84"], [2.5, "#86c45a"], [3, "#c8c94a"], [4, "#f0b03a"],
      [5, "#ee8432"], [6, "#e2553a"], [8, "#c03556"], [10, "#8e3592"], [14, "#dcc0ee"]],
    rain: [[0.1, "rgba(120,200,230,0)"], [0.3, "#8fd0e8"], [1, "#46a7dc"], [2.5, "#2f72cc"], [5, "#3fae5a"], [8, "#b6cc3c"], [12, "#f1c33a"],
      [18, "#ec7a33"], [25, "#d6343e"], [35, "#a3287e"], [50, "#e3c4ef"]],
    pres: [[960, "#4a2a7a"], [985, "#3d5fb0"], [1000, "#3f94c4"], [1008, "#4fb0b4"], [1013, "#7cc28a"], [1018, "#b9cc5c"], [1024, "#e8c548"],
      [1030, "#ef9a3c"], [1040, "#d8553a"], [1050, "#9e2a3a"]],
    sst: [[-2, "#8f59a9"], [0, "#5d6fc6"], [4, "#4f8fc0"], [8, "#4fb0b8"], [12, "#4f9f74"], [16, "#7fa52e"], [20, "#c9b014"], [24, "#f3b704"],
      [27, "#e8761c"], [30, "#c9361a"], [33, "#6e1206"]],
    cur: [[0, "#1d2f6f"], [0.1, "#2f5fa8"], [0.25, "#3a93c2"], [0.5, "#46b89a"], [0.75, "#9fc84a"], [1, "#ecc23a"], [1.5, "#e8742f"], [2, "#c8304a"], [3, "#e6c6f0"]],
    ice: [[0, "rgba(160,200,240,0)"], [5, "rgba(160,200,240,.35)"], [15, "#5f86bd"], [40, "#8fb0dc"], [70, "#c6daf2"], [100, "#f4f9ff"]],
    rh: [[0, "#b06a32"], [25, "#d09a44"], [45, "#d4c766"], [60, "#86c28a"], [75, "#4fb0b8"], [88, "#3a84c4"], [100, "#2e4d9a"]],
    flux: [[0, "#1c1c3c"], [100, "#3d2a6e"], [250, "#7a3a8a"], [450, "#c4513f"], [650, "#e88a2e"], [850, "#f5c542"], [1050, "#fff3b0"]],
    per: [[0, "#2a3a8f"], [4, "#2f66a8"], [6, "#38a3a3"], [8, "#5aa83c"], [10, "#c8c03a"], [12, "#e6871e"], [15, "#d0283c"], [20, "#9c1f72"]],
    anom: [[-5, "#2a2f8f"], [-3, "#3b6fc0"], [-1.5, "#7fb2e0"], [-0.5, "#d8e6f0"], [0, "#f2f2f2"], [0.5, "#f6dcc8"], [1.5, "#f0a070"], [3, "#d9452f"], [5, "#8a1020"]],
    dhw: [[0, "#2c4f7c"], [1, "#4f93b8"], [2, "#f2e36a"], [4, "#f5a53a"], [8, "#e0362c"], [12, "#8a1020"], [16, "#4a0a40"]],
    cloud: [[0, "#1f2b45"], [20, "#36445f"], [45, "#66738a"], [70, "#a3acba"], [90, "#d9dde4"], [100, "#f4f6f9"]],
    cape: [[0, "#1f2b45"], [100, "#2f5c96"], [400, "#3d9aa8"], [800, "#7cbf5a"], [1500, "#e2c23e"], [2500, "#ec8132"], [3500, "#d2333e"], [5000, "#9c2a8a"]],
    vis: [[0, "#8a1f4a"], [1, "#c8463a"], [3, "#e8923a"], [5, "#d8c84a"], [10, "#6fb08a"], [16, "#3a93c2"], [24, "#2e4d9a"]],
    snowd: [[0, "rgba(160,200,240,0)"], [0.01, "rgba(140,180,230,.5)"], [0.05, "#5f86bd"], [0.2, "#8fb0dc"], [0.5, "#bcd1ee"], [1, "#e3ecf9"], [2.5, "#ffffff"]],
    frz: [[0, "#5a2d82"], [500, "#4b4fb0"], [1000, "#3d82c4"], [2000, "#4fb3d1"], [3000, "#7cc28a"], [4000, "#d6cf4a"], [4800, "#ec8132"], [5600, "#c8362a"]],
    pres: [[960, "#081030"], [980, "#002060"], [990, "#003492"], [1000, "#005a94"], [1008, "#007592"], [1013, "#008c76"], [1018, "#11984d"],
      [1024, "#b5c844"], [1030, "#ffe966"], [1040, "#ff9a3c"], [1050, "#d23c2e"]],
  };
  const UNITS = {
    wind: [["kt", v => v * 1.943844], ["m/s", v => v], ["km/h", v => v * 3.6], ["mph", v => v * 2.236936], ["bft", v => Math.round(Math.cbrt((v / 0.836) ** 2))]],
    temp: [["°C", v => v], ["°F", v => v * 9 / 5 + 32]],
    height: [["m", v => v], ["ft", v => v * 3.28084]],
    rain: [["mm", v => v], ["in", v => v / 25.4]],
    pres: [["hPa", v => v], ["inHg", v => v * 0.02953]],
    cur: [["m/s", v => v], ["kt", v => v * 1.943844], ["km/h", v => v * 3.6]],
    vis: [["km", v => v], ["mi", v => v / 1.609344]], depth: [["cm", v => v * 100], ["in", v => v * 39.3701]],
    alt: [["m", v => v], ["ft", v => v * 3.28084]], cape: [["J/kg", v => v]],
    pct: [["%", v => v]], flux: [["W/m²", v => v]], sec: [["s", v => v]],
    anom: [["°C", v => v], ["°F", v => v * 9 / 5]], dhw: [["°C-weeks", v => v], ["°F-weeks", v => v * 9 / 5]],
  };
  const ICON = {
    wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2" /><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2" /><path d="M9.8 4.4A2 2 0 1 1 11 8H2" />',
    rain: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" /><path d="M16 14v6" /><path d="M8 14v6" /><path d="M12 16v6" />',
    temp: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0" />',
    waves: '<path d="M2 12q2.5 2 5 0t5 0 5 0 5 0" /><path d="M2 19q2.5 2 5 0t5 0 5 0 5 0" /><path d="M2 5q2.5 2 5 0t5 0 5 0 5 0" />',
    pres: '<path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" />',
    rh: '<path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05" /><path d="M12.56 6.6A11 11 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97" />',
    sun: '<circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />',
    swell: '<path d="M12 3v6" /><path d="M2 14c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" /><path d="M2 20c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" /><path d="m9 6 3-3 3 3" />',
    chop: '<path d="M12 3v6l3-3" /><path d="M2 14c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" /><path d="M2 20c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" /><path d="m9 6 3 3" />',
    per: '<line x1="10" x2="14" y1="2" y2="2" /><line x1="12" x2="15" y1="14" y2="11" /><circle cx="12" cy="14" r="8" />',
    sst: '<path d="M12 2v2" /><path d="M12 8a4 4 0 0 0-1.645 7.647" /><path d="M2 12h2" /><path d="M20 14.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0z" /><path d="m4.93 4.93 1.41 1.41" /><path d="m6.34 17.66-1.41 1.41" />',
    anom: '<path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" />',
    coral: '<path d="M14 11a2 2 0 1 1-4 0 4 4 0 0 1 8 0 6 6 0 0 1-12 0 8 8 0 0 1 16 0 10 10 0 1 1-20 0 11.93 11.93 0 0 1 2.42-7.22 2 2 0 1 1 3.16 2.44" />',
    cur: '<circle cx="19" cy="5" r="2" /><circle cx="5" cy="19" r="2" /><path d="M5 17A12 12 0 0 1 17 5" />',
    dew: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7" />',
    ice: '<path d="m10 20-1.25-2.5L6 18" /><path d="M10 4 8.75 6.5 6 6" /><path d="m14 20 1.25-2.5L18 18" /><path d="m14 4 1.25 2.5L18 6" /><path d="m17 21-3-6h-4" /><path d="m17 3-3 6 1.5 3" /><path d="M2 12h6.5L10 9" /><path d="m20 10-1.5 2 1.5 2" /><path d="M22 12h-6.5L14 15" /><path d="m4 10 1.5 2L4 14" /><path d="m7 21 3-6-1.5-3" /><path d="m7 3 3 6h4" />',
    fire: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />',
    haze: '<path d="m5.2 6.2 1.4 1.4" /><path d="M2 13h2" /><path d="M20 13h2" /><path d="m17.4 7.6 1.4-1.4" /><path d="M22 17H2" /><path d="M22 21H2" /><path d="M16 13a4 4 0 0 0-8 0" /><path d="M12 5V2.5" />',
    snow: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" /><path d="M8 15h.01" /><path d="M8 19h.01" /><path d="M12 17h.01" /><path d="M12 21h.01" /><path d="M16 15h.01" /><path d="M16 19h.01" />',
    radar: '<path d="M19.07 4.93A10 10 0 0 0 6.99 3.34" /><path d="M4 6h.01" /><path d="M2.29 9.62a10 10 0 1 0 19.02-1.27" /><path d="M16.24 7.76a6 6 0 1 0-8.01 8.91" /><path d="M12 18h.01" /><path d="M17.99 11.66a6 6 0 0 1-2.22 5.01" /><circle cx="12" cy="12" r="2" /><path d="m13.41 10.59 5.66-5.66" />',
    gust: '<path d="M11 3v6" /><path d="M12.8 20.6A2 2 0 1 0 14 17H2" /><path d="M17.5 9a2.5 2.5 0 1 1 2 4H2" /><path d="m8 6 3 3 3-3" />',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9" />',
    cape: '<path d="M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973" /><path d="m13 12-3 5h4l-3 5" />',
    vis: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" />',
    snowd: '<path d="m4.557 12.585 3.161 3.1a1 1 0 0 0 1.475-.082l1.835-2.248a1 1 0 0 1 1.49-.068l1.407 1.438a1 1 0 0 0 1.347.076l3.821-3.114" /><path d="M9.895 2.553a1 1 0 0 0-1.777-.021l-.06.135-6 17A1 1 0 0 0 3.001 21h18a1 1 0 0 0 .941-1.336l-5-14a1 1 0 0 0-1.717-.296l-1.208 1.993a1 1 0 0 1-1.752-.067z" />',
    frz: '<path d="m10 20-1.25-2.5L6 18" /><path d="M10 4 8.75 6.5 6 6" /><path d="M10.585 15H10" /><path d="M2 12h6.5L10 9" /><path d="M20 14.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0z" /><path d="m4 10 1.5 2L4 14" /><path d="m7 21 3-6-1.5-3" /><path d="m7 3 3 6h2" />',
    air: '<path d="M18 17.5a2.5 2.5 0 1 1-4 2.03V12" /><path d="M6 12H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 8h12" /><path d="M6.6 15.572A2 2 0 1 0 10 17v-5" />',
    more: '<rect width="7" height="7" x="3" y="3" rx="1" /><rect width="7" height="7" x="14" y="3" rx="1" /><rect width="7" height="7" x="14" y="14" rx="1" /><rect width="7" height="7" x="3" y="14" rx="1" />',
    sat: '<path d="m13.5 6.5-3.148-3.148a1.205 1.205 0 0 0-1.704 0L6.352 5.648a1.205 1.205 0 0 0 0 1.704L9.5 10.5" /><path d="M16.5 7.5 19 5" /><path d="m17.5 10.5 3.148 3.148a1.205 1.205 0 0 1 0 1.704l-2.296 2.296a1.205 1.205 0 0 1-1.704 0L13.5 14.5" /><path d="M9 21a6 6 0 0 0-6-6" /><path d="M9.352 10.648a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l4.296-4.296a1.205 1.205 0 0 0 0-1.704l-2.296-2.296a1.205 1.205 0 0 0-1.704 0z" />',
  };
  ICON.check = '<path d="M21.801 10A10 10 0 1 1 17 3.335" /><path d="m9 11 3 3L22 4" />'; ICON.gaps = '<path d="M12.75 7.09a3 3 0 0 1 2.16 2.16" /><path d="M17.072 17.072c-1.634 2.17-3.527 3.912-4.471 4.727a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 1.432-4.568" /><path d="m2 2 20 20" /><path d="M8.475 2.818A8 8 0 0 1 20 10c0 1.183-.31 2.377-.81 3.533" /><path d="M9.13 9.13a3 3 0 0 0 3.74 3.74" />';
  const LAYERS = {
    wind: { label: "Wind", src: "gfs", vars: ["ugrd10m", "vgrd10m"], kind: "wind", pal: P.wind, val: (g, i) => Math.hypot(g[0][i], g[1][i]) },
    rain: { label: "Rain", src: "gfs", vars: ["pratesfc"], kind: "rain", pal: P.rain, val: (g, i) => g[0][i] * 3600 },
    temp: { label: "Temperature", src: "gfs", vars: ["tmp2m"], kind: "temp", pal: P.temp, val: (g, i) => g[0][i] - 273.15 },
    waves: { label: "Waves", src: "ww3", vars: ["Thgt"], kind: "height", pal: P.waves, val: (g, i) => g[0][i] },
    pres: { label: "Pressure", src: "gfs", vars: ["prmslmsl"], kind: "pres", pal: P.pres, val: (g, i) => g[0][i] / 100 },
    cur: { label: "Currents", src: "cur", vars: ["u", "v"], kind: "cur", pal: P.cur, val: (g, i) => Math.hypot(g[0][i], g[1][i]), flow: true, group: "Sea", note: "Surface ocean currents, animated (NOAA CoastWatch)" },
    sat: { label: "Satellite", src: "gfs", vars: [], sat: true, tile: "sat", group: "Satellite", note: "True-colour picture" },
    live: { label: "Live clouds", src: "gfs", vars: [], sat: true, tile: "live", more: true, group: "Satellite", icon: "sat", note: "Infrared cloud picture from weather satellites, updated through the day (not yet Europe and Africa)" },
    rh: { label: "Humidity", src: "gfs", vars: ["rh2m"], kind: "pct", pal: P.rh, val: (g, i) => g[0][i], more: true, group: "Weather", note: "Relative humidity at 2 m" },
    sun: { label: "Sunshine", src: "gfs", vars: ["dswrfsfc"], kind: "flux", pal: P.flux, val: (g, i) => g[0][i], more: true, group: "Weather", note: "Solar energy reaching the ground" },
    swell: { label: "Swell", src: "ww3", vars: ["shgt"], kind: "height", pal: P.waves, val: (g, i) => g[0][i], more: true, group: "Sea", note: "Height of long-period swell" },
    chop: { label: "Wind waves", src: "ww3", vars: ["whgt"], kind: "height", pal: P.waves, val: (g, i) => g[0][i], more: true, group: "Sea", note: "Height of local wind-driven waves" },
    per: { label: "Wave period", src: "ww3", vars: ["Tper"], kind: "sec", pal: P.per, val: (g, i) => g[0][i], more: true, group: "Sea", note: "Seconds between wave crests" },
    sper: { label: "Swell period", src: "ww3", vars: ["sper"], kind: "sec", pal: P.per, val: (g, i) => g[0][i], more: true, group: "Sea", note: "Seconds between swell crests", icon: "per" },
    sst: { label: "Sea temperature", src: "crw", vars: ["CRW_SST"], kind: "temp", pal: P.sst, val: (g, i) => g[0][i], more: true, group: "Sea", note: "Measured by satellite (NOAA Coral Reef Watch)" },
    anom: { label: "Sea temp anomaly", src: "crw", vars: ["CRW_SSTANOMALY"], kind: "anom", pal: P.anom, val: (g, i) => g[0][i], more: true, group: "Sea", note: "Warmer or cooler than normal for the date" },
    ice: { label: "Sea ice", src: "crw", vars: ["CRW_SEAICE"], kind: "pct", pal: P.ice, val: (g, i) => g[0][i] * 100, more: true, group: "Sea", note: "Share of the sea covered by ice (NOAA)" },
    dew: { label: "Dew point", src: "gfs", vars: ["tmp2m", "rh2m"], kind: "temp", pal: P.temp, more: true, group: "Weather", note: "Temperature at which dew or fog forms",
      val: (g, i) => { const T = g[0][i] - 273.15, rh = Math.max(1, g[1][i]), y = Math.log(rh / 100) + 17.62 * T / (243.12 + T); return 243.12 * y / (17.62 - y); } },
    radar: { label: "Rain radar", src: "gfs", vars: [], tile: "radar", more: true, group: "Weather", note: "Live weather radar, USA only (NOAA NEXRAD)" },
    air: { label: "Air quality", src: "gfs", vars: [], points: "air", more: true, group: "Land and air", note: "Fine particles (PM2.5) measured by community sensors (Sensor.Community)" },
    fires: { label: "Fires", src: "gfs", vars: [], points: "fires", more: true, group: "Land and air", note: "Active fires seen by satellite, last 24 hours (NASA FIRMS)" },
    haze: { label: "Smoke and dust haze", src: "gfs", vars: [], tile: "haze", more: true, group: "Land and air", note: "How hazy the air is, from satellite (NASA)" },
    snow: { label: "Snow cover", src: "gfs", vars: [], tile: "snow", more: true, group: "Land and air", note: "Where the ground is snow-covered, from satellite (NASA)" },
    gust: { label: "Wind gusts", src: "gfsx", vars: ["gust"], kind: "wind", pal: P.wind, val: (g, i) => g[0][i], more: true, group: "Weather", note: "Strongest short bursts of wind" },
    cloud: { label: "Clouds", src: "gfsx", vars: ["cloud"], kind: "pct", pal: P.cloud, val: (g, i) => g[0][i], more: true, group: "Weather", note: "Share of the sky covered by cloud" },
    cape: { label: "Thunderstorm energy", src: "gfsx", vars: ["cape"], kind: "cape", pal: P.cape, val: (g, i) => g[0][i], more: true, group: "Weather", note: "CAPE: energy available to build thunderstorms" },
    vis: { label: "Visibility", src: "gfsx", vars: ["vis"], kind: "vis", pal: P.vis, val: (g, i) => g[0][i], more: true, group: "Weather", note: "How far you can see: low means fog, rain or haze" },
    frz: { label: "Freezing level", src: "gfsx", vars: ["frz"], kind: "alt", pal: P.frz, val: (g, i) => g[0][i], more: true, group: "Weather", note: "Height above sea level where it drops to 0 °C" },
    snowd: { label: "Snow depth", src: "gfsx", vars: ["snowd"], kind: "depth", pal: P.snowd, val: (g, i) => g[0][i], more: true, group: "Land and air", note: "Depth of snow on the ground (forecast)" },
    check: { label: "Forecast check", src: "gfs", vars: [], points: "check", more: true, group: "Measured", note: "How close the forecast was to the latest buoy and airport readings" },
    gaps: { label: "Measurement gaps", src: "gfs", vars: [], points: "gaps", more: true, group: "Measured", note: "Coastal sea with no live buoy within 100 km" },
    coral: { label: "Coral heat stress", src: "crw", vars: ["CRW_DHW"], kind: "dhw", pal: P.dhw, val: (g, i) => g[0][i], more: true, group: "Sea", note: "Degree heating weeks: bleaching risk above 4" },
  };
  const ICONK = { fires: "fire" };
  for (const [k, l] of Object.entries(LAYERS)) { l.nofield = !!(l.tile || l.points); l.icon = ICON[l.icon || ICONK[k] || k]; l.group ||= l.src === "ww3" ? "Sea" : "Weather"; }

  // ---------- state ----------
  const saved = JSON.parse(localStorage.getItem("lm2") || "{}");
  const st = { layer: LAYERS[saved.layer] ? saved.layer : "wind", units: Object.assign({ wind: 0, temp: 0, height: 0, rain: 0, pres: 0 }, saved.units || {}),
    particles: saved.particles ?? !still, buoys: saved.buoys ?? true, cams: saved.cams2 ?? false, stations: saved.stations2 ?? true, tides: saved.tides ?? false, storms: saved.storms ?? true, warnings: saved.warnings ?? true, sensors: saved.sensors ?? false, ships: saved.ships ?? false, model: saved.model === "ecm" ? "ecm" : "gfs", t: 0, times: [], playing: false };
  const save = () => localStorage.setItem("lm2", JSON.stringify({ layer: st.layer, units: st.units, particles: st.particles, buoys: st.buoys, cams2: st.cams, stations2: st.stations, tides: st.tides, storms: st.storms, warnings: st.warnings, sensors: st.sensors, ships: st.ships, model: st.model, panel: !$(".lm__toggles")?.classList.contains("is-folded") }));
  let gaps = null, checkPct = null;   // used by drawLines and the legend before their loaders run
  const unitOf = kind => UNITS[kind][(st.units[kind] || 0) % UNITS[kind].length];

  // ---------- map ----------
  const mapEl = $(".lm__map");
  const world = { s50: null, s10: null, places: null }; let loading10 = false;
  // embed mode (?embed=1): map only, for other websites; a link back opens the full map
  const EMBED = new URLSearchParams(location.search).has("embed");
  if (EMBED) {
    document.documentElement.classList.add("lm-embed");
    const a = document.createElement("a"); a.className = "lm__brand"; a.target = "_blank"; a.rel = "noopener";
    a.href = "https://terilabs.org/" + location.hash; a.innerHTML = "Teri<b>Labs</b> live map ↗"; root.appendChild(a);
    addEventListener("hashchange", () => { a.href = "https://terilabs.org/" + location.hash; });
    root.addEventListener("click", e => { const l = e.target.closest("a[href]"); if (l && !l.target) { l.target = "_blank"; l.rel = "noopener"; } }, true);
  }
  const map = L.map(mapEl, { center: small ? [30, -30] : [35, -25], zoom: small ? 2 : 3, minZoom: 2, maxZoom: 10, worldCopyJump: true,
    zoomControl: false, attributionControl: true, maxBounds: [[-85, -Infinity], [85, Infinity]], maxBoundsViscosity: 1, wheelPxPerZoomLevel: 90 });
  L.control.zoom({ position: "topleft" }).addTo(map);
  map.attributionControl.setPrefix(false).addAttribution("NOAA GFS &amp; WW3 via PacIOOS · ECMWF open data (CC BY 4.0) · Buoys: NDBC · Natural Earth · © OpenStreetMap");
  const pane = (name, z) => { const p = map.createPane(name); p.style.zIndex = z; p.style.pointerEvents = "none"; return p; };
  const mk = p => { const c = document.createElement("canvas"); c.className = "lm__cv"; p.appendChild(c); return c; };
  const cvField = mk(pane("lmField", 250)), cvPart = mk(pane("lmPart", 300)), cvLines = mk(pane("lmLines", 320));
  const ctxF = cvField.getContext("2d"), ctxL = cvLines.getContext("2d"), ctxP = cvPart.getContext("2d");
  pane("lmSat", 240);
  const satDay = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const gibs = (id, lvl, ext, attribution, opacity = 1) => L.tileLayer(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${id}/default/${satDay}/GoogleMapsCompatible_Level${lvl}/{z}/{y}/{x}.${ext}`,
    { pane: "lmSat", maxNativeZoom: lvl, maxZoom: 10, bounds: [[-85, -180], [85, 180]], attribution, opacity });
  const TILES = {
    sat: gibs("VIIRS_NOAA20_CorrectedReflectance_TrueColor", 9, "jpg", "Satellite: NASA GIBS, NOAA-20 VIIRS"),
    haze: gibs("VIIRS_NOAA20_AOD_Deep_Blue_Land_Ocean", 6, "png", "Haze: NASA GIBS, NOAA-20 VIIRS aerosol optical depth", .85),
    snow: gibs("VIIRS_NOAA20_NDSI_Snow_Cover", 8, "png", "Snow: NASA GIBS, NOAA-20 VIIRS", .9),
    radar: L.tileLayer(`https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png?t=${Math.floor(Date.now() / 300e3)}`,
      { pane: "lmSat", maxZoom: 10, opacity: .8, attribution: "Radar: NOAA NEXRAD via Iowa Environmental Mesonet" }),
    // live infrared cloud pictures from three geostationary satellites; each is see-through outside its own view of the Earth
    live: L.layerGroup(["GOES-West_ABI_Band13_Clean_Infrared", "GOES-East_ABI_Band13_Clean_Infrared", "Himawari_AHI_Band13_Clean_Infrared"].map((id, i) =>
      L.tileLayer(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${id}/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png?t=${Math.floor(Date.now() / 600e3)}`,
        { pane: "lmSat", maxNativeZoom: 6, maxZoom: 10, opacity: .92, attribution: i ? "" : "Live clouds: NOAA GOES and JMA Himawari via NASA GIBS" }))),
  };
  const CAPTION = {
    check: () => { const [u, f] = unitOf("wind"), a = Math.round(f(2.5)), b = Math.round(f(5));
      return `<i class="lm__aq" style="background:#3fcf74"></i> within ${a} ${u} <i class="lm__aq" style="background:#f2b233"></i> ${a}–${b} ${u} <i class="lm__aq" style="background:#ef4b3f"></i> more<span class="lm__capx"> · forecast wind vs latest reading</span>${checkPct != null ? ` · <b>${checkPct}%</b> close` : ""}${verify && verify.all && verify.all[1] != null ? ` · ${verify.days} days: <b>${verify.all[1]}%</b>` : ""}`; },
    gaps: () => `<i class="lm__aq" style="background:rgba(255,122,69,.85)"></i> no<span class="lm__capx"> live</span> buoy within ${gaps ? gaps.km : 100} km${gaps ? ` · <b>${gaps.pct}%</b> of coast<span class="lm__capx">al waters</span><span class="lm__capm">s</span>` : ""} · <a href="/get-involved/#contact">Host a sensor ›</a>`,
    sat: () => `True colour · NASA NOAA-20 VIIRS · ${dayTxt(satDay)}`,
    live: () => `<i class="lm__ramp lm__ramp--ir"></i> clear → high cloud → storm tops · GOES and Himawari via NASA · Americas, Pacific, Asia, Australia`,
    haze: () => `<i class="lm__ramp lm__ramp--haze"></i> clear → thick haze · NASA · ${dayTxt(satDay)}`,
    snow: () => `<i class="lm__ramp lm__ramp--snow"></i> snow-covered ground · NASA · ${dayTxt(satDay)}`,
    radar: () => `<i class="lm__ramp lm__ramp--radar"></i> light → heavy rain · USA only · NOAA NEXRAD`,
    fires: () => `<i class="lm__fire"></i> active fires, last 24 h · bigger = more intense · NASA FIRMS`,
    air: () => `PM2.5 µg/m³ ${AIR.map(([v, n, c], i) => `<i class="lm__aq" style="background:${c}" title="${n}"></i>${i < AIR.length - 1 ? v : ""}`).join(" ")} · community sensors, last hour · Sensor.Community (ODbL)`,
  };
  const dayTxt = d => new Date(d + "T12:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const lowCv = document.createElement("canvas"), lowCtx = lowCv.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  // ---------- data ----------
  const status = $(".lm__status");
  const say = msg => { status.textContent = msg || ""; status.hidden = !msg; };
  const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");
  async function loadTimes(src) {
    const start = iso(Math.floor((Date.now() - 3 * 3600e3) / 3600e3) * 3600e3);
    const r = await fetch(`${ERD}/${src.ds}.csv?${encodeURIComponent(`time[(${start}):1:(last)]`)}`);
    if (!r.ok) throw new Error("times");
    src.times = (await r.text()).trim().split("\n").slice(2).map(Date.parse).filter(Number.isFinite);
  }
  function parseDods(buf) {   // OPeNDAP binary: DDS text, "Data:\n", then per variable two int32 lengths and big-endian values
    const b = new Uint8Array(buf); let i = 0; const key = [10, 68, 97, 116, 97, 58, 10];
    for (; i < b.length - 7; i++) { let ok = true; for (let k = 0; k < 7; k++) if (b[i + k] !== key[k]) { ok = false; break; } if (ok) break; }
    const dds = new TextDecoder().decode(b.subarray(0, i)), dv = new DataView(buf, i + 7), out = []; let off = 0, inArray = false;
    for (const line of dds.split("\n")) {
      if (/ARRAY:/.test(line)) { inArray = true; continue; } if (/MAPS:/.test(line)) { inArray = false; continue; }
      const m = line.match(/(Float32|Float64|Int32|Int16|Byte)\s+\w+\[(.+)\];/); if (!m) continue;
      const n = [...m[2].matchAll(/=\s*(\d+)/g)].reduce((a, x) => a * +x[1], 1); off += 8;
      if (inArray && m[1] === "Float32") { const a = new Float32Array(n); for (let k = 0; k < n; k++) a[k] = dv.getFloat32(off + 4 * k, false); out.push(a); }
      else if (inArray && m[1] === "Float64") { const a = new Float32Array(n); for (let k = 0; k < n; k++) { const v = dv.getFloat64(off + 8 * k, false); a[k] = v < -300 ? NaN : v; } out.push(a); }
      off += n * (m[1] === "Float64" ? 8 : 4);
    }
    return out;
  }
  const cache = new Map();
  const stepOf = (srcKey, t) => SRC[srcKey].u8 && SRC[srcKey].times.length ? SRC[srcKey].times.reduce((b, x) => Math.abs(x - t) < Math.abs(b - t) ? x : b) : SRC[srcKey].fixed ? SRC[srcKey].times[SRC[srcKey].times.length - 1] : SRC[srcKey].times.filter(x => x <= t + 60e3).pop() ?? SRC[srcKey].times[0];
  function grid(srcKey, vars, t, res = "lo") {
    const src = SRC[srcKey], tt = stepOf(srcKey, t), k = `${srcKey}|${vars}|${tt}|${res}`;
    if (!cache.has(k) && src.bin) {
      cache.set(k, fetch(`/assets/data/currents-${res}.bin`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => {
        const g = src[res], i16 = new Int16Array(b), n = g.nlat * g.nlon, u = new Float32Array(n), v = new Float32Array(n);
        for (let j = 0; j < n; j++) { const a = i16[2 * j], c = i16[2 * j + 1]; u[j] = a === -32768 ? NaN : a / 100; v[j] = c === -32768 ? NaN : c / 100; }
        const arrs = [u, v]; arrs.forEach(x => fillGaps(x, g, res === "hi" ? 3 : 2)); return { arrs, g };
      }).catch(e => { cache.delete(k); throw e; }));
    }
    if (!cache.has(k) && src.u8) {
      const stamp = new Date(tt).toISOString().slice(0, 13).replace(/[-T]/g, "");
      cache.set(k, Promise.all(vars.map(name => fetch(`/assets/data/${src.dir}/${name}-${stamp}.u8`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => {
        const [sc, off] = src.f[name] || [1, 0], u = new Uint8Array(b), a = new Float32Array(u.length);
        for (let j = 0; j < u.length; j++) a[j] = u[j] === 255 ? NaN : u[j] * sc + off;
        return a;
      }))).then(arrs => ({ arrs, g: src.lo })).catch(e => { cache.delete(k); throw e; }));
    }
    if (!cache.has(k)) {
      if (cache.size > 80) cache.delete(cache.keys().next().value);
      const q = vars.map(v => `${v}[(${iso(tt)})]${src[res].q}`).join(",");
      cache.set(k, fetch(`${ERD}/${src.ds}.dods?${encodeURIComponent(q)}`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(b => { const arrs = parseDods(b); if (src.ocean && !vars.includes("CRW_SEAICE")) arrs.forEach(a => fillGaps(a, src[res], res === "hi" ? 6 : 3)); return { arrs, g: src[res] }; })
        .catch(e => { cache.delete(k); throw e; }));
    }
    return cache.get(k);
  }
  // spread sea values a few cells into land so the field meets the drawn coastline with no grey gaps
  function fillGaps(a, { nlat, nlon }, passes) {
    for (let n = 0; n < passes; n++) {
      const src = a.slice(), N = [];
      for (let y = 0; y < nlat; y++) for (let x = 0; x < nlon; x++) {
        const i = y * nlon + x; if (src[i] === src[i]) continue;
        let sum = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= nlat) continue;
          for (let dx = -1; dx <= 1; dx++) { const v = src[yy * nlon + (x + dx + nlon) % nlon]; if (v === v) { sum += v; c++; } } }
        if (c) N.push(i, sum / c);
      }
      if (!N.length) break; for (let j = 0; j < N.length; j += 2) a[N[j]] = N[j + 1];
    }
  }
  const has = (srcKey, t) => { const s = SRC[srcKey].times; if (SRC[srcKey].fixed) return s.length > 0; return s.length > 0 && t >= s[0] - 3600e3 && t <= s[s.length - 1] + 60e3; };

  function sampler({ arrs, g }, val) {
    const { lat0, dlat, nlat, dlon, nlon } = g, lon0 = g.lon0 || 0;
    return (lat, lon) => {
      const fy = (lat - lat0) / dlat; if (fy < 0 || fy > nlat - 1) return NaN;
      const fx = ((((lon - lon0) % 360) + 360) % 360) / dlon, x0 = Math.floor(fx) % nlon, x1 = (x0 + 1) % nlon, y0 = Math.floor(fy), y1 = Math.min(y0 + 1, nlat - 1);
      const tx = fx - Math.floor(fx), ty = fy - y0;
      const a = val(arrs, y0 * nlon + x0), b = val(arrs, y0 * nlon + x1), c = val(arrs, y1 * nlon + x0), d = val(arrs, y1 * nlon + x1);
      if (a === a && b === b && c === c && d === d) return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      const near = [[a, (1 - tx) * (1 - ty)], [b, tx * (1 - ty)], [c, (1 - tx) * ty], [d, tx * ty]].filter(p => p[1] > 0.15 && p[0] === p[0]);
      return near.length ? near.reduce((s2, p) => s2 + p[0], 0) / near.length : NaN;
    };
  }
  const rgba = h => { if (h.startsWith("rgba")) { const p = h.match(/[\d.]+/g).map(Number); return [p[0], p[1], p[2], Math.round(p[3] * 255)]; } const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255, 255]; };
  function lut(stops) {
    const lo = stops[0][0], hi = stops[stops.length - 1][0], N = 1024, t = new Uint8ClampedArray(N * 4), cs = stops.map(s => [s[0], rgba(s[1])]);
    for (let i = 0; i < N; i++) {
      const v = lo + (hi - lo) * i / (N - 1); let j = 0; while (j < cs.length - 2 && v > cs[j + 1][0]) j++;
      const [v0, c0] = cs[j], [v1, c1] = cs[j + 1], f = Math.max(0, Math.min(1, (v - v0) / (v1 - v0)));
      for (let k = 0; k < 4; k++) t[i * 4 + k] = c0[k] + (c1[k] - c0[k]) * f;
    }
    return { t, lo, hi, N, at: v => { const q = Math.max(0, Math.min(N - 1, Math.round((v - lo) / (hi - lo) * (N - 1)))) * 4; return [t[q], t[q + 1], t[q + 2], t[q + 3]]; } };
  }
  for (const l of Object.values(LAYERS)) if (l.pal) l.lut = lut(l.pal);

  // ---------- geometry ----------
  let geo = null;
  function geometry() {
    const size = map.getSize(), z = map.getZoom(), scale = 256 * 2 ** z, o = map.getPixelBounds().min;
    const lat = new Float32Array(size.y), lon = new Float32Array(size.x);
    for (let y = 0; y < size.y; y++) lat[y] = Math.atan(Math.sinh(Math.PI * (1 - 2 * (o.y + y) / scale))) * DEG;
    for (let x = 0; x < size.x; x++) lon[x] = (o.x + x) / scale * 360 - 180;
    return { w: size.x, h: size.y, z, scale, o, lat, lon };
  }
  function place(cv, w, h, ratio) {
    L.DomUtil.setPosition(cv, map.containerPointToLayerPoint([0, 0]));
    cv.width = Math.round(w * ratio); cv.height = Math.round(h * ratio); cv.style.width = w + "px"; cv.style.height = h + "px";
  }
  const px = lon => (lon + 180) / 360 * geo.scale - geo.o.x;
  const py = lat => { const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * RAD); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * geo.scale - geo.o.y; };

  // ---------- field ----------
  let fieldFn = null, windFn = null, curFn = null, flowFn = null, token = 0;
  function drawField() {
    const l = LAYERS[st.layer], g = geo; if (!g) return;
    place(cvField, g.w, g.h, 1);
    if (!fieldFn) { ctxF.clearRect(0, 0, g.w, g.h); return; }
    const F = small ? 3 : 2, w = Math.ceil(g.w / F), h = Math.ceil(g.h / F);
    lowCv.width = w; lowCv.height = h;
    const img = lowCtx.createImageData(w, h), d = img.data, { t, lo, hi, N } = l.lut;
    for (let y = 0; y < h; y++) {
      const la = g.lat[Math.min(g.h - 1, y * F + (F >> 1))];
      for (let x = 0; x < w; x++) {
        const v = fieldFn(la, g.lon[Math.min(g.w - 1, x * F + (F >> 1))]), p = (y * w + x) * 4;
        if (v !== v) { d[p + 3] = 0; continue; }
        const q = Math.max(0, Math.min(N - 1, Math.round((v - lo) / (hi - lo) * (N - 1)))) * 4;
        d[p] = t[q]; d[p + 1] = t[q + 1]; d[p + 2] = t[q + 2]; d[p + 3] = t[q + 3];
      }
    }
    lowCtx.putImageData(img, 0, 0);
    ctxF.imageSmoothingEnabled = true; ctxF.clearRect(0, 0, g.w, g.h);
    ctxF.filter = `blur(${Math.max(1, Math.min(6, g.scale / 720 * 0.6)).toFixed(1)}px)`; ctxF.drawImage(lowCv, 0, 0, g.w, g.h); ctxF.filter = "none";
    // sea-only layers: paint land from the same outlines as the coastline, so shading and lines match
    const W = SRC[l.src].ocean && outlines();
    if (W) {
      const sh = shiftsOf(g); ctxF.fillStyle = "#1b2738";
      ctxF.beginPath(); tracePath(ctxF, W.l, sh, g); ctxF.fill("evenodd");
      ctxF.beginPath(); tracePath(ctxF, W.k, sh, g); ctxF.fill("evenodd");
    }
  }

  // ---------- coastlines, borders, city names ----------
  fetch("/assets/data/world-50m.json").then(r => r.json()).then(j => { world.s50 = j; drawLines(); drawField(); }).catch(() => {});
  fetch("/assets/data/world-places.json").then(r => r.json()).then(j => { world.places = j; drawLines(); }).catch(() => {});
  function outlines() {
    const g = geo; if (!g) return null;
    if (g.z >= 5 && !world.s10 && !loading10) { loading10 = true; fetch("/assets/data/world-10m.json").then(r => r.json()).then(j => { world.s10 = j; drawLines(); drawField(); }).catch(() => { loading10 = false; }); }
    return g.z >= 5 && world.s10 ? world.s10 : world.s50;
  }
  const shiftsOf = g => { const a = []; for (let k = Math.floor(g.o.x / g.scale) - 1; k <= Math.ceil((g.o.x + g.w) / g.scale); k++) a.push(k * g.scale); return a; };
  function tracePath(ctx, lines, shifts, g) {
    for (const sh of shifts) for (const ln of lines) {
      let minx = Infinity, maxx = -Infinity; for (const p of ln) { const x = p[0]; if (x < minx) minx = x; if (x > maxx) maxx = x; }
      if (px(maxx) + sh < -20 || px(minx) + sh > g.w + 20) continue;
      ctx.moveTo(px(ln[0][0]) + sh, py(ln[0][1])); for (let i = 1; i < ln.length; i++) ctx.lineTo(px(ln[i][0]) + sh, py(ln[i][1]));
    }
  }
  function drawLines() {
    const g = geo; if (!g) return;
    place(cvLines, g.w, g.h, dpr); ctxL.setTransform(dpr, 0, 0, dpr, 0, 0); ctxL.clearRect(0, 0, g.w, g.h);
    const W = outlines(), shifts = shiftsOf(g);
    const stroke = (lines, style, width) => {
      if (!lines) return; ctxL.beginPath(); tracePath(ctxL, lines, shifts, g);
      ctxL.strokeStyle = style; ctxL.lineWidth = width; ctxL.lineJoin = "round"; ctxL.lineCap = "round"; ctxL.stroke();
    };
    const wz = Math.min(1.35, 0.9 + g.z * 0.08);
    // fires: glowing dots sized by fire power, drawn under the outlines
    if (LAYERS[st.layer].points === "fires" && fires.length) {
      ctxL.save();
      const rz = Math.min(1.5, 0.35 + g.z * 0.16);
      for (const sh of shifts) for (const [la, lo, frp] of fires) {
        const x = px(lo) + sh, y = py(la); if (x < -10 || x > g.w + 10 || y < -10 || y > g.h + 10) continue;
        const r = rz * (1 + Math.min(3.5, Math.sqrt(frp) / 5));
        ctxL.fillStyle = frp > 50 ? "rgba(255,90,40,.9)" : frp > 10 ? "rgba(255,150,40,.85)" : "rgba(255,210,70,.8)";
        ctxL.beginPath(); ctxL.arc(x, y, r, 0, 7); ctxL.fill();
      }
      ctxL.restore();
    }
    if (LAYERS[st.layer].points === "gaps" && gaps) {
      ctxL.save(); ctxL.fillStyle = "rgba(255,122,69,.42)"; const h = gaps.d / 2;
      for (const sh of shifts) for (const [la, lo] of gaps.cells) {
        const x0 = Math.round(px(lo - h) + sh), x1 = Math.round(px(lo + h) + sh); if (x1 < -2 || x0 > g.w + 2) continue;
        const y0 = Math.round(py(la + h)), y1 = Math.round(py(la - h)); if (y1 < -2 || y0 > g.h + 2) continue;
        ctxL.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      ctxL.restore();
    }
    if (LAYERS[st.layer].points === "air" && air.length) {
      const r = Math.min(4.2, 1.6 + g.z * 0.35);
      ctxL.save(); ctxL.strokeStyle = "rgba(0,0,0,.75)"; ctxL.lineWidth = 1;
      for (const sh of shifts) for (const [la, lo, p2] of air) {
        const x = px(lo) + sh, y = py(la); if (x < -10 || x > g.w + 10 || y < -10 || y > g.h + 10) continue;
        ctxL.fillStyle = airBand(p2)[2]; ctxL.beginPath(); ctxL.arc(x, y, r, 0, 7); ctxL.fill(); if (g.z >= 4) ctxL.stroke();
      }
      ctxL.restore();
    }
    // borders with a soft shadow, then bold black coastlines from the same data set so they meet exactly
    if (W) {
      ctxL.shadowColor = "rgba(0,0,0,.75)"; ctxL.shadowBlur = 3; ctxL.shadowOffsetY = 1;
      stroke(W.b, "rgba(255,255,255,.6)", 0.9 * wz);
      ctxL.shadowColor = "transparent"; ctxL.shadowBlur = 0; ctxL.shadowOffsetY = 0;
      stroke(W.l, "rgba(0,0,0,.9)", 1.6 * wz);
      stroke(W.k, "rgba(0,0,0,.75)", 1.1 * wz);
    }
    if (!world.places) return;
    // city names, biggest first, skipping any that would overlap
    const boxes = [], maxZ = g.z + (small ? 0.2 : 0.6);
    ctxL.font = `500 ${g.z >= 5 ? 13 : 12}px "IBM Plex Sans", sans-serif`; ctxL.textBaseline = "middle"; ctxL.lineJoin = "round";
    for (const [name, la, lo, mz] of world.places) {
      if (mz > maxZ) break;
      for (const sh of shifts) {
        const x = px(lo) + sh, y = py(la); if (x < -50 || x > g.w + 50 || y < 0 || y > g.h) continue;
        const wTxt = ctxL.measureText(name).width, box = [x - 4, y - 8, x + 8 + wTxt, y + 8];
        if (boxes.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
        boxes.push(box);
        ctxL.fillStyle = "#fff"; ctxL.beginPath(); ctxL.arc(x, y, 2, 0, 7); ctxL.fill();
        ctxL.strokeStyle = "rgba(0,0,0,.55)"; ctxL.lineWidth = 3; ctxL.strokeText(name, x + 6, y);
        ctxL.fillStyle = "rgba(255,255,255,.95)"; ctxL.fillText(name, x + 6, y);
      }
    }
  }

  // ---------- wind particles ----------
  let parts = [], animOn = false, moving = false;
  function seed() {
    const g = geo; if (!g) return;
    const n = Math.min(small ? 2600 : 6500, Math.round(g.w * g.h / (small ? 170 : 220)));
    parts = Array.from({ length: n }, () => ({ x: Math.random() * g.w, y: Math.random() * g.h, a: Math.random() * 300 | 0, m: 180 + Math.random() * 140 | 0 }));
    place(cvPart, g.w, g.h, dpr); ctxP.setTransform(dpr, 0, 0, dpr, 0, 0); ctxP.clearRect(0, 0, g.w, g.h);
  }
  function frame() {
    if (!animOn) return; requestAnimationFrame(frame);
    const g = geo; if (!g || !flowFn || !st.particles || moving) return;
    ctxP.globalCompositeOperation = "destination-in"; ctxP.fillStyle = "rgba(0,0,0,.945)"; ctxP.fillRect(0, 0, g.w, g.h);
    ctxP.globalCompositeOperation = "source-over"; ctxP.beginPath();
    const k = 0.038 * Math.min(1.4, 0.85 + g.z * 0.06);
    for (const p of parts) {
      const xi = p.x | 0, yi = p.y | 0;
      if (p.a++ > p.m || xi < 0 || yi < 0 || xi >= g.w || yi >= g.h) { p.x = Math.random() * g.w; p.y = Math.random() * g.h; p.a = 0; continue; }
      const uv = flowFn(g.lat[yi], g.lon[xi]); if (!uv) { p.a = 999; continue; }
      const nx = p.x + uv[0] * k, ny = p.y - uv[1] * k; ctxP.moveTo(p.x, p.y); ctxP.lineTo(nx, ny); p.x = nx; p.y = ny;
    }
    ctxP.strokeStyle = "rgba(255,255,255,.85)"; ctxP.lineWidth = 1.3; ctxP.lineCap = "round"; ctxP.stroke();
  }
  const startAnim = () => { if (!animOn && st.particles) { animOn = true; requestAnimationFrame(frame); } };

  function redraw() { geo = geometry(); drawField(); drawLines(); seed(); }
  map.on("movestart zoomstart", () => { moving = true; ctxP.clearRect(0, 0, cvPart.width, cvPart.height); hidePick(); });
  map.on("zoomstart", () => { cvField.style.opacity = 0; cvLines.style.opacity = 0; });
  map.on("moveend zoomend resize", () => { moving = false; cvField.style.opacity = ""; cvLines.style.opacity = ""; redraw(); });

  // ---------- show a time step ----------
  let hiTimer = null;
  const ecmOn = t => st.model === "ecm" && has("ecm", t);
  const effL = (l, t) => ECMV[st.layer] && l === LAYERS[st.layer] && ecmOn(t) ? { ...l, src: "ecm", vars: ECMV[st.layer][0], val: ECMV[st.layer][1] } : l;
  const windSrc = t => ecmOn(t) ? ["ecm", ["u", "v"]] : ["gfs", ["ugrd10m", "vgrd10m"]];
  async function show() {
    const my = ++token, t = st.times[st.t], l = effL(LAYERS[st.layer], t), WS = windSrc(t);
    timeUI(); legend(); menuState(); clearTimeout(hiTimer); writeHash();
    if (!fieldFn && !l.nofield) say("Loading forecast…");
    try {
      for (const [k, tl] of Object.entries(TILES)) { if (k === l.tile) { if (!map.hasLayer(tl)) tl.addTo(map); } else if (map.hasLayer(tl)) map.removeLayer(tl); }
      if (l.points === "fires") loadFires();
      if (l.points === "air") loadAir();
      if (l.points === "check") loadCheck();
      if (l.points === "gaps") loadGaps();
      paintBuoys(); paintStations(); drawLines();
      const fieldOk = !l.nofield && has(l.src, t);
      const [a, w] = await Promise.all([fieldOk ? grid(l.src, l.vars, t) : null, (st.particles && !l.flow) || st.layer === "wind" || l.nofield ? grid(...WS, t) : null]);
      if (my !== token) return;
      apply(a, w, l);
      say(fieldOk || l.nofield ? "" : l.src === "crw" ? "Sea temperature is not available right now." : l.src === "cur" ? "Ocean currents are not available right now." : l.src === "gfsx" ? "This layer is not available for this time. Move the time back." : "The wave forecast ends sooner than the weather forecast. Move the time back.");
      // then the sharper 0.5° grid for this time, unless the forecast is playing
      hiTimer = setTimeout(async () => {
        if (st.playing || my !== token) return;
        try {
          const [ah, wh] = await Promise.all([fieldOk ? grid(l.src, l.vars, t, "hi") : null, w ? grid(...WS, t, "hi") : null]);
          if (my === token && !st.playing) apply(ah, wh, l);
        } catch (e) { /* keep the quick grid */ }
      }, 500);
      const nt = st.times[st.t + 1]; if (nt) { if (!l.nofield && has(l.src, nt)) grid(l.src, l.vars, nt).catch(() => {}); if (w) grid(...windSrc(nt), nt).catch(() => {}); }
    } catch (e) { if (my === token) say("Live forecast data is not available right now. Please try again later."); }
  }
  function apply(a, w, l) {
    fieldFn = a ? sampler(a, l.val) : null;
    if (w) { const u = sampler(w, (g, i) => g[0][i]), v = sampler(w, (g, i) => g[1][i]); windFn = (la, lo) => { const x = u(la, lo); return x === x ? [x, v(la, lo)] : null; }; }
    // particles follow the wind, or the ocean currents (sped up 22x so slow currents still visibly flow)
    if (l.flow && a) { const u = sampler(a, (g, i) => g[0][i]), v = sampler(a, (g, i) => g[1][i]); curFn = (la, lo) => { const x = u(la, lo); return x === x ? [x, v(la, lo)] : null; };
      flowFn = (la, lo) => { const c = curFn(la, lo); return c && [c[0] * 22, c[1] * 22]; }; }
    else if (!l.flow) flowFn = windFn;
    if (!geo) geo = geometry();
    drawField(); if (!parts.length) seed(); startAnim();
    if (sheetOpen) sheetCursor();
  }

  // ---------- measured: live buoys, coloured on the same scale as the forecast ----------
  const buoyPane = map.createPane("lmBuoy"); buoyPane.style.zIndex = 340;
  const buoyRender = L.canvas({ pane: "lmBuoy", padding: 0.3, tolerance: 6 }), buoyGroup = L.layerGroup().addTo(map);
  let buoys = [];
  const BV = { wind: b => b[7], waves: b => b[9], temp: b => b[13], pres: b => b[12], sst: b => b[14] };
  const css = c => `rgb(${c[0]},${c[1]},${c[2]})`;
  const ago = t => { const m = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60e3)); return m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
  function buoyHtml(b) {
    const [id, name, , , , t, wdir, wspd, gst, wvht, dpd, , pres, atmp, wtmp] = b, rows = [];
    const U = k => unitOf(k), fmt = (k, v, d = 0) => { const [u, f] = U(k); return `<b>${f(v).toFixed(d)}</b> ${u}`; };
    if (wspd != null) rows.push(`Wind ${fmt("wind", wspd)}${wdir != null ? ` from ${compass(wdir)}` : ""}${gst != null ? `, gusts ${fmt("wind", gst)}` : ""}`);
    if (wvht != null) rows.push(`Waves ${fmt("height", wvht, 1)}${dpd ? ` every <b>${Math.round(dpd)}</b> s` : ""}`);
    if (atmp != null) rows.push(`Air ${fmt("temp", atmp)}`);
    if (wtmp != null) rows.push(`Water ${fmt("temp", wtmp)}`);
    if (pres != null) rows.push(`Pressure ${fmt("pres", pres)}`);
    return `<div class="lm-pop__ll">Measured · ${name || "Station " + id} · ${ago(t)}</div>${rows.map(r => `<div>${r}</div>`).join("") || "<div>No recent readings</div>"}`
      + vsSlot("B" + id, b[3], b[4], t, wspd)
      + `<button type="button" class="lm-pop__go" data-past="${b[3]}|${b[4]}|${esc(name || "Station " + id)}|B|${esc(id)}">Past conditions ›</button>`
      + `<a class="lm-pop__go" href="/metocean/#buoy:${encodeURIComponent(id)}">Station details ›</a>`;
  }
  // ---------- forecast against measured (weekly scores from tools/update_verify.py) ----------
  let verify = null, verifyP = null;
  const loadVerify = () => verifyP ||= fetch("/assets/data/verify.json").then(r => r.json()).then(d => { verify = d; return d; }).catch(() => null);
  const vsSlot = (key, la, lo, t, ws) => ws == null || !t ? "" : `<div class="lm-pop__vs" data-vs="${esc(key)}|${la}|${lo}|${esc(t)}|${ws}">Checking the forecast…</div>`;
  async function fillVs(el) {
    const [key, la, lo, t, ws] = el.dataset.vs.split("|"), ot = Date.parse(t), [u, f] = unitOf("wind"), m = +ws;
    let line = "";
    try {
      if (SRC.gfs.times.length && ot >= SRC.gfs.times[0] - 3 * 3600e3) {
        const g = await grid("gfs", ["ugrd10m", "vgrd10m"], ot), us = sampler(g, (a, i) => a[0][i]), vs = sampler(g, (a, i) => a[1][i]);
        const fc = Math.hypot(us(+la, ((+lo % 360) + 360) % 360), vs(+la, ((+lo % 360) + 360) % 360));
        if (fc === fc) { const d = f(fc) - f(m), close = Math.abs(fc - m) <= 2.5;
          line = `<div>Forecast for that hour <b>${Math.round(f(fc))}</b> ${u} · measured <b>${Math.round(f(m))}</b> ${u}</div>`
            + `<div class="lm-pop__vsnote ${close ? "is-ok" : "is-off"}">${close ? "Forecast close to what was measured" : `Forecast ${d > 0 ? "too high" : "too low"} by ${Math.round(Math.abs(d))} ${u}`}</div>`; }
      }
    } catch (e) { /* forecast not available for that hour */ }
    const v = await loadVerify(), sc = v && v.s[key];
    if (sc) line += `<div class="lm-pop__vsweek">Last ${v.days} days: forecast within ${Math.round(f(v.ok_ms))} ${u} <b>${sc[1]}%</b> of the time (${sc[0]} readings)</div>`;
    el.innerHTML = line ? `<div class="lm-pop__vshead">Forecast against measured</div>` + line : "";
  }
  map.on("popupopen", e => { const el = e.popup.getElement()?.querySelector(".lm-pop__vs"); if (el) fillVs(el); });
  /* Popups tidy themselves away: closed after 5 s unless the cursor (or a finger) is on them, and shortly after the
     cursor leaves. Camera popups stay open so a feed can be watched. */
  let popT;
  map.on("popupopen", e => {
    const p = e.popup, el = p.getElement();
    clearTimeout(popT);
    if (!el || el.classList.contains("lm-pop--cam")) return;
    const close = () => map.hasLayer(p) && map.closePopup(p);
    popT = setTimeout(close, 5000);
    el.onmouseenter = el.ontouchstart = () => clearTimeout(popT);
    el.onmouseleave = () => { clearTimeout(popT); popT = setTimeout(close, 700); };
  });
  map.on("popupclose", () => clearTimeout(popT));

  function paintBuoys() {
    const CK = st.layer === "check";
    buoyGroup.clearLayers(); if ((!st.buoys && !CK) || !buoys.length) return;
    const l = LAYERS[st.layer], get = BV[st.layer], z = map.getZoom();
    // declutter: one buoy per screen cell and smaller rings when zoomed out, full detail when zoomed in
    const bb = map.getBounds().pad(0.1), cell = z < 4 ? 22 : z < 6 ? 12 : 0, used = new Set();
    for (const b of buoys) {
      if (b[2] !== "buoy" && z < 5) continue;   // fixed coastal stations only when zoomed in
      if (!bb.contains([b[3], b[4]])) continue;
      if (cell) { const pt = map.latLngToContainerPoint([b[3], b[4]]), key = `${Math.round(pt.x / cell)},${Math.round(pt.y / cell)}`; if (used.has(key)) continue; used.add(key); }
      const v = CK ? checkErr.get("B" + b[0]) : get ? get(b) : null; if ((CK || get) && v == null) continue;
      const c = CK ? errC(v) : get ? css(l.lut.at(v)) : l.sat ? "#e5262f" : "#fff";
      const r = (z < 4 ? 3 : z < 6 ? 3.8 : 4.5) - (small ? 0.4 : 0);   // black halo, then a white ring: neither colour appears in any colour scale, so buoys always stand out
      L.circleMarker([b[3], b[4]], { renderer: buoyRender, radius: r + (z < 4 ? 1.4 : 2), stroke: false, fillColor: "#000", fillOpacity: 1, interactive: false }).addTo(buoyGroup);
      L.circleMarker([b[3], b[4]], { renderer: buoyRender, radius: r, weight: 1.6, color: "#fff", fillColor: c, fillOpacity: 1, bubblingMouseEvents: false })
        .bindPopup(() => buoyHtml(b), { className: "lm-pop", closeButton: false, autoPanPadding: [40, 90] }).addTo(buoyGroup);
    }
  }
  const buoysP = fetch("/assets/data/metocean-buoys.json").then(r => r.json()).then(d => {
    // Keep readings within 6 h of the newest one in the file, so a stalled update never empties the map (popups show each reading's age).
    const all = (d.b || []).filter(b => b[3] != null && b[4] != null && b[5]), newest = Math.max(0, ...all.map(b => Date.parse(b[5]) || 0));
    buoys = all.filter(b => Date.parse(b[5]) > Math.min(Date.now(), newest) - 6 * 3600e3); paintBuoys();
  }).catch(() => {});
  // ---------- public cameras (free, openly licensed: NOAA buoys, USGS rivers, Finnish roads, DriveBC) ----------
  // Only cameras in view are drawn, thinned to one per small grid cell, so thousands of cameras stay fast.
  const camGroup = L.layerGroup().addTo(map), camIcon = L.divIcon({ className: "lm-cam", iconSize: [16, 16], iconAnchor: [8, 19],
    html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2h6l2 2h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>' });
  let cams = [], camSrc = {}, camsP = null;
  const camImgs = ([src, id, , , , views]) => src === "ndbc" ? [`https://www.ndbc.noaa.gov/buoycam.php?station=${encodeURIComponent(id)}`]
    : src === "usgs" ? [`https://usgs-nims-images.s3.amazonaws.com/720/${encodeURIComponent(id)}/${encodeURIComponent(id)}_newest.jpg`]
    : src === "fi" ? views.map(v => `https://weathercam.digitraffic.fi/${encodeURIComponent(id + v)}.jpg`)
    : [`https://www.drivebc.ca/images/${encodeURIComponent(id)}.jpg`];
  function camHtml(c) {
    const [src, , name] = c, [label, credit, lic] = camSrc[src] || ["Camera", "", ""], bust = Math.floor(Date.now() / 600e3), imgs = camImgs(c);
    return `<div class="lm-pop__ll">${esc(label)} · ${esc(name)}</div><div class="lm-camimg">${imgs.map(u => `<img alt="Latest photo: ${esc(name)}" loading="lazy" src="${u}${u.includes("?") ? "&amp;" : "?"}t=${bust}" onerror="this.remove()">`).join("")}</div>`
      + `<div class="lm-camnote">${imgs.length > 1 || src === "ndbc" ? "Scroll for more views · " : ""}Photo: <a href="${lic}" target="_blank" rel="noopener">${esc(credit)}</a></div>`;
  }
  function paintCams() {
    camGroup.clearLayers();
    if (!st.cams || map.getZoom() < 3) return;
    if (!camsP) camsP = fetch("/assets/data/cams.json").then(r => r.json()).then(d => { cams = d.c; camSrc = d.src; paintCams(); }).catch(() => {});
    const b = map.getBounds().pad(0.1), cell = 26, used = new Set();
    for (const c of cams) {
      if (!b.contains([c[3], c[4]])) continue;
      const pt = map.latLngToContainerPoint([c[3], c[4]]), key = `${Math.round(pt.x / cell)},${Math.round(pt.y / cell)}`;
      if (used.has(key)) continue; used.add(key);
      L.marker([c[3], c[4]], { icon: camIcon, pane: "lmBuoy", keyboard: true, title: `Camera: ${c[2]}`, bubblingMouseEvents: false })
        .bindPopup(() => camHtml(c), { className: "lm-pop lm-pop--cam", maxWidth: 360, minWidth: 300, autoPanPadding: [40, 90] }).addTo(camGroup);
    }
  }
  let camStale = false;
  map.on("moveend", () => { if (map._popup && map.hasLayer(map._popup)) camStale = true; else paintCams(); });
  map.on("popupclose", () => { if (camStale) { camStale = false; setTimeout(paintCams, 0); } });
  paintCams();
  let lastBz = null; map.on("zoomend", () => { const z = map.getZoom() >= 5; if (z !== lastBz) { lastBz = z; paintBuoys(); } });

  // ---------- air quality (Sensor.Community, ODbL; snapshot by tools/update_air.py) ----------
  const AIR = [[5, "Good", "#3fbf8f"], [15, "Fair", "#a6cf4f"], [50, "Moderate", "#efc23c"], [90, "Poor", "#ee8a35"], [140, "Very poor", "#d9443a"], [1e9, "Extremely poor", "#8e2f86"]];
  const airBand = v => AIR.find(([m]) => v <= m);
  let air = [], airP = null;
  const loadAir = () => airP ||= fetch("/assets/data/air.json").then(r => r.json()).then(d => { air = d.a; drawLines(); refreshPop(); }).catch(() => {});
  function airAt(la, lng) {
    if (st.layer !== "air" || !air.length) return "";
    const x = ((lng + 540) % 360) - 180, k = Math.cos(la * Math.PI / 180); let best = null, bd = 1e9;
    for (const a of air) { const d = (a[0] - la) ** 2 + ((a[1] - x) * k) ** 2; if (d < bd) { bd = d; best = a; } }
    const km = Math.sqrt(bd) * 111; if (!best || km > 25) return `<div class="lm-pop__models">No community air sensor within 25 km</div>`;
    const [, n, c] = airBand(best[2]);
    return `<div class="lm-pop__air"><i class="lm__aq" style="background:${c}"></i> Air: <b>${n}</b> · PM2.5 <b>${Math.round(best[2])}</b> µg/m³${best[3] != null ? ` · PM10 ${Math.round(best[3])}` : ""}<small>Community sensor ${km < 1 ? "under 1" : Math.round(km)} km away, last hour. Indicative, not official.</small></div>`;
  }

  // ---------- fires (NASA FIRMS, last 24 h; snapshot by tools/update_livemap_data.py) ----------
  let fires = [], firesP = null;
  const loadFires = () => firesP ||= fetch("/assets/data/fires.json").then(r => r.json()).then(d => { fires = d.f; drawLines(); }).catch(() => {});

  // ---------- airport weather stations (METAR, NOAA Aviation Weather Center): measured, thinned to fit ----------
  const stGroup = L.layerGroup().addTo(map); let stations = [], stP = null;
  const SV = { wind: s => s[7] == null ? null : s[7] * 0.514444, temp: s => s[4], dew: s => s[5], pres: s => s[10] };
  function stHtml(s) {
    const [id, , , t, tc, dc, wd, ws, wg, vis, slp, cat, raw] = s, rows = [];
    const fmt = (k, v, d = 0) => { const [u, f] = unitOf(k); return `<b>${f(v).toFixed(d)}</b> ${u}`; };
    if (ws != null) rows.push(`Wind ${fmt("wind", ws * 0.514444)}${wd ? ` from ${compass(wd)}` : ""}${wg ? `, gusts ${fmt("wind", wg * 0.514444)}` : ""}`);
    if (tc != null) rows.push(`Air ${fmt("temp", tc)}${dc != null ? ` · dew point ${fmt("temp", dc)}` : ""}`);
    if (vis != null) rows.push(`Visibility <b>${vis < 0 ? "10+" : vis}</b> km`);
    if (slp != null) rows.push(`Pressure ${fmt("pres", slp)}`);
    return `<div class="lm-pop__ll">Measured · airport ${esc(id)} · ${ago(t)}</div>${rows.map(r => `<div>${r}</div>`).join("")}`
      + vsSlot("A" + id, s[1], s[2], t, ws == null ? null : ws * 0.514444)
      + (raw ? `<div class="lm-metar">${esc(raw)}</div>` : "") + `<button type="button" class="lm-pop__go" data-past="${s[1]}|${s[2]}|Airport ${esc(id)}|A|${esc(id)}">Past conditions ›</button><div class="lm-camnote">Source: NOAA Aviation Weather Center</div>`;
  }
  const loadSt = () => stP ||= fetch("/assets/data/stations.json").then(r => r.json()).then(d => { const newest = Math.max(0, ...d.s.map(x => Date.parse(x[3]) || 0)), fresh = Math.min(Date.now(), newest) - 3 * 3600e3; stations = d.s.filter(x => Date.parse(x[3]) > fresh); paintStations(); }).catch(() => {});
  // ---------- forecast check: forecast wind for the hour of each latest reading, against the reading ----------
  const checkErr = new Map(); let checkP = null;
  const errC = e => { const a = Math.abs(e); return a <= 2.5 ? "#3fcf74" : a <= 5 ? "#f2b233" : "#ef4b3f"; };
  const loadCheck = () => checkP ||= (async () => {
    loadVerify(); await Promise.all([loadSt(), buoysP]);
    const T = SRC.gfs.times; if (!T.length) return;
    const obs = [], byT = new Map();
    for (const b of buoys) if (b[7] != null) obs.push(["B" + b[0], b[3], b[4], Date.parse(b[5]), b[7]]);
    for (const x of stations) if (x[7] != null) obs.push(["A" + x[0], x[1], x[2], Date.parse(x[3]), x[7] * 0.514444]);
    for (const o of obs) {
      const tt = T.reduce((b, x) => Math.abs(x - o[3]) < Math.abs(b - o[3]) ? x : b); if (Math.abs(tt - o[3]) > 2 * 3600e3) continue;
      if (!byT.has(tt)) byT.set(tt, []); byT.get(tt).push(o);
    }
    for (const [tt, os] of byT) {
      const g = await grid("gfs", ["ugrd10m", "vgrd10m"], tt), us = sampler(g, (a, i) => a[0][i]), vs = sampler(g, (a, i) => a[1][i]);
      for (const [k, la, lo, , m] of os) { const L0 = ((lo % 360) + 360) % 360, fc = Math.hypot(us(la, L0), vs(la, L0)); if (fc === fc) checkErr.set(k, fc - m); }
    }
    const e = [...checkErr.values()]; checkPct = e.length ? Math.round(100 * e.filter(x => Math.abs(x) <= 2.5).length / e.length) : null;
  })().catch(() => {}).then(() => { if (st.layer === "check") { paintBuoys(); paintStations(); legend(); } });
  // ---------- measurement gaps (tools/update_gaps.py): coastal sea with no live buoy within 100 km ----------
  let gapsP = null;
  const loadGaps = () => gapsP ||= fetch("/assets/data/gaps.json").then(r => r.json()).then(d => {
    let i = 0; d.cells = d.i.map(x => { i += x; const lo = (i % d.nlon) * d.d; return [d.lat0 + Math.floor(i / d.nlon) * d.d, lo > 180 ? lo - 360 : lo]; });
    gaps = d; drawLines(); legend();
  }).catch(() => {});
  const distKm = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(x))); };
  const nearest = (list, la, lo, f) => { let best = null, bd = Infinity; for (const x of list) { const [a, b] = f(x), dd = distKm(la, lo, a, b); if (dd < bd) { bd = dd; best = x; } } return best && [best, bd]; };
  function gapLine() {
    if (!point) return ""; const lng = ((point.lo + 540) % 360) - 180, n = nearest(buoys, point.la, lng, b => [b[3], b[4]]);
    return `<div class="lm-pop__gap">${n ? `Nearest live buoy: <b>${Math.round(n[1])}</b> km away` : "No live buoy nearby"}</div><a class="lm-pop__go" href="/get-involved/#contact">Host a TeriLabs sensor here ›</a>`;
  }
  // ---------- TeriLabs sensors (assets/data/sensors.json), off until switched on ----------
  const senGroup = L.layerGroup().addTo(map), senIcon = L.divIcon({ className: "lm-sensor", iconSize: [12, 12] }); let sens = null, sensP = null;
  function senHtml(x) {
    const r = x.r || {}, fmt = (k, v, d = 0) => { const [u, f] = unitOf(k); return `<b>${f(v).toFixed(d)}</b> ${u}`; }, rows = [];
    if (r.wind != null) rows.push(`Wind ${fmt("wind", r.wind)}${r.wdir != null ? ` from ${compass(r.wdir)}` : ""}${r.gust != null ? `, gusts ${fmt("wind", r.gust)}` : ""}`);
    if (r.wvht != null) rows.push(`Waves ${fmt("height", r.wvht, 1)}`);
    if (r.atmp != null) rows.push(`Air ${fmt("temp", r.atmp)}`);
    if (r.wtmp != null) rows.push(`Water ${fmt("temp", r.wtmp)}`);
    if (r.pres != null) rows.push(`Pressure ${fmt("pres", r.pres)}`);
    return `<div class="lm-pop__ll">TeriLabs sensor · ${esc(x.name || x.id)} · ${ago(x.t)}</div>${rows.map(y => `<div>${y}</div>`).join("") || "<div>No recent readings</div>"}`
      + vsSlot("S" + x.id, x.la, x.lo, x.t, r.wind) + `<div class="lm-camnote">Built and calibrated by TeriLabs</div>`;
  }
  function paintSensors(fromToggle) {
    senGroup.clearLayers(); if (!st.sensors) return;
    if (!sensP) sensP = fetch("/assets/data/sensors.json").then(r => r.json()).then(d => { sens = d.s || []; paintSensors(fromToggle); }).catch(() => { sens = []; });
    if (!sens) return;
    if (!sens.length) { if (fromToggle) { say("No TeriLabs sensors are live yet."); setTimeout(() => say(""), 3500); } return; }
    for (const x of sens) L.marker([x.la, x.lo], { icon: senIcon, pane: "lmBuoy", title: x.name || x.id, bubblingMouseEvents: false })
      .bindPopup(() => senHtml(x), { className: "lm-pop", closeButton: false, autoPanPadding: [40, 90] }).addTo(senGroup);
  }
  // ---------- ships (AIS), Baltic Sea: Fintraffic Digitraffic, CC BY 4.0, read live from the browser ----------
  const DT = "https://meri.digitraffic.fi/api/ais/v1", dtHdr = { headers: { "Digitraffic-User": "terilabs.org" } };
  const shipGroup = L.layerGroup().addTo(map); let ships = null, shipMeta = null, shipT = 0, shipTimer = null;
  const SHIP_T = t => t === 30 ? ["Fishing", "#f59e0b"] : t >= 31 && t <= 32 || t === 52 ? ["Tug", "#22d3ee"] : t === 35 ? ["Military", "#94a3b8"]
    : t === 36 ? ["Sailing", "#c084fc"] : t === 37 ? ["Pleasure craft", "#c084fc"] : t >= 40 && t < 50 ? ["High-speed craft", "#4c8dff"]
    : t >= 50 && t < 60 ? ["Service vessel", "#22d3ee"] : t >= 60 && t < 70 ? ["Passenger", "#4c8dff"] : t >= 70 && t < 80 ? ["Cargo", "#3fcf74"]
    : t >= 80 && t < 90 ? ["Tanker", "#ef4b3f"] : ["Vessel", "#e2e8f0"];
  const NAV = { 1: "at anchor", 2: "not under command", 3: "restricted manoeuvrability", 5: "moored", 6: "aground", 7: "fishing", 8: "under sail" };
  const ShipMark = L.CircleMarker.extend({
    _updatePath() {
      const r = this._renderer, ctx = r._ctx, p = this._point, o = this.options;
      if (!r._drawing || !p) return;
      ctx.save(); ctx.translate(p.x, p.y); ctx.beginPath();
      if (o.still) ctx.arc(0, 0, 3.2, 0, 7);
      else { ctx.rotate(o.rot * Math.PI / 180); ctx.moveTo(0, -9); ctx.lineTo(5.4, 6.5); ctx.lineTo(0, 3.4); ctx.lineTo(-5.4, 6.5); ctx.closePath(); }
      ctx.lineJoin = "round"; ctx.lineWidth = 3.2; ctx.strokeStyle = "#000"; ctx.stroke();      // dark outer edge
      ctx.lineWidth = 1.4; ctx.strokeStyle = "#fff"; ctx.stroke();                               // white inner ring
      ctx.fillStyle = o.fillColor; ctx.fill(); ctx.restore();
    },
  });
  function shipHtml(f) {
    const q = f.properties, m = shipMeta?.get(q.mmsi) || {}, [tn] = SHIP_T(m.shipType), still = q.sog < 0.5 || q.navStat === 1 || q.navStat === 5;
    const len = m.referencePointA + m.referencePointB, rows = [];
    rows.push(still ? `${NAV[q.navStat] ? NAV[q.navStat][0].toUpperCase() + NAV[q.navStat].slice(1) : "Stationary"}` : `<b>${q.sog.toFixed(1)}</b> kn heading ${compass(q.cog)}${NAV[q.navStat] ? ` · ${NAV[q.navStat]}` : ""}`);
    if (m.destination && m.destination.trim()) rows.push(`To ${esc(m.destination.trim())}`);
    const dims = [len > 0 && len < 500 ? `${len} m long` : "", m.draught ? `draught ${(m.draught / 10).toFixed(1)} m` : ""].filter(Boolean).join(" · ");
    if (dims) rows.push(dims);
    return `<div class="lm-pop__ll">${esc(tn)} · ${esc((m.name || "").trim() || "MMSI " + q.mmsi)} · ${ago(new Date(q.timestampExternal).toISOString())}</div>${rows.map(y => `<div>${y}</div>`).join("")}`
      + `<div class="lm-camnote">AIS position from Fintraffic Digitraffic (CC BY 4.0) · not for navigation</div>`;
  }
  let shipP = null;
  const loadShips = () => shipP || (shipP = (async () => {
    try {
      const [loc, ves] = await Promise.all([fetch(`${DT}/locations`, dtHdr).then(r => r.json()),
        shipMeta ? null : fetch(`${DT}/vessels`, dtHdr).then(r => r.json()).catch(() => [])]);
      if (ves) shipMeta = new Map(ves.map(v => [v.mmsi, v]));
      const cut = Date.now() - 30 * 60e3;   // drop ships not heard from in 30 min
      ships = (loc.features || []).filter(f => f.properties.timestampExternal > cut); shipT = Date.now();
    } catch { ships = ships || []; }
    shipP = null;
  })());
  async function paintShips(fromToggle) {
    if (!st.ships) { shipGroup.clearLayers(); clearInterval(shipTimer); shipTimer = null; return; }
    if (!ships || Date.now() - shipT > 60e3) await loadShips();
    if (!shipTimer) shipTimer = setInterval(() => { if (document.visibilityState === "visible") loadShips().then(() => { if (!(map._popup && map.hasLayer(map._popup))) paintShips(); }); }, 60e3);
    if (!st.ships || !ships) return;
    shipGroup.clearLayers();
    const b = map.getBounds().pad(0.1);
    let n = 0;
    for (const f of ships) {
      const [lo, la] = f.geometry.coordinates, q = f.properties;
      if (!b.contains([la, lo])) continue;
      const still = q.sog < 0.5 || q.navStat === 1 || q.navStat === 5, rot = q.heading < 360 ? q.heading : q.cog;
      new ShipMark([la, lo], { renderer: buoyRender, radius: 9, still, rot, fillColor: SHIP_T(shipMeta?.get(q.mmsi)?.shipType)[1], bubblingMouseEvents: false })
        .bindPopup(() => shipHtml(f), { className: "lm-pop", closeButton: false, autoPanPadding: [40, 90] }).addTo(shipGroup);
      n++;
    }
    if (fromToggle) {
      say(ships.length ? `${ships.length} ships live in the Baltic Sea${n ? "" : " · move the map there to see them"} · more seas to come` : "Ship positions are unavailable right now.");
      setTimeout(() => say(""), 6000);
    }
  }
  function paintStations() {
    const CK = st.layer === "check";
    stGroup.clearLayers(); if ((!st.stations && !CK) || (LAYERS[st.layer].points && !CK)) return;   // keep fire and air dots readable
    loadSt();
    const l = LAYERS[st.layer], get = SV[st.layer], b = map.getBounds().pad(0.05), z = map.getZoom(), cell = z < 5 ? 40 : z < 7 ? 26 : 16, used = new Set();
    if (z < 4) return;   // airports appear once you zoom in a little, so the world view stays clear
    for (const x of stations) {
      if (!b.contains([x[1], x[2]])) continue;
      const v = CK ? checkErr.get("A" + x[0]) : get ? get(x) : null; if ((CK || get) && v == null) continue;
      const pt = map.latLngToContainerPoint([x[1], x[2]]), key = `${Math.round(pt.x / cell)},${Math.round(pt.y / cell)}`; if (used.has(key)) continue; used.add(key);
      // same look as buoys (black halo, white ring), a little smaller, so measured points read as one family
      const r = z < 5 ? 2.6 : z < 7 ? 3.2 : 3.6;
      L.circleMarker([x[1], x[2]], { renderer: buoyRender, radius: r + (z < 5 ? 1.2 : 1.6), stroke: false, fillColor: "#000", fillOpacity: 1, interactive: false }).addTo(stGroup);
      L.circleMarker([x[1], x[2]], { renderer: buoyRender, radius: r, weight: 1.3, color: "#fff", fillColor: CK ? errC(v) : get ? css(l.lut.at(v)) : l.sat ? "#e5262f" : "#fff", fillOpacity: 1, bubblingMouseEvents: false })
        .bindPopup(() => stHtml(x), { className: "lm-pop", closeButton: false, autoPanPadding: [40, 90] }).addTo(stGroup);
    }
  }

  // ---------- tide stations (NOAA CO-OPS, USA and territories): next high and low tides on click ----------
  const tideGroup = L.layerGroup().addTo(map); let tides = [], tideP = null;
  const tideIcon = L.divIcon({ className: "lm-tide", iconSize: [14, 14], html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12q2.5 2 5 0t5 0 5 0 5 0" /><path d="M2 19q2.5 2 5 0t5 0 5 0 5 0" /><path d="M2 5q2.5 2 5 0t5 0 5 0 5 0" /></svg>' });
  async function tideHtml(id, name) {
    const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, ""), now = new Date();
    try {
      const r = await fetch(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?${new URLSearchParams({ product: "predictions", station: id, datum: "MLLW", interval: "hilo", units: "metric", time_zone: "gmt", format: "json", application: "terilabs.org", begin_date: ymd(now), end_date: ymd(new Date(now.getTime() + 2 * 864e5)) })}`);
      const p = ((await r.json()).predictions || []).filter(x => Date.parse(x.t.replace(" ", "T") + "Z") > Date.now()).slice(0, 4);
      const [u, f] = unitOf("height");
      return `<div class="lm-pop__ll">Tide predictions · ${esc(name)}</div>` + (p.map(x => { const d = new Date(x.t.replace(" ", "T") + "Z");
        return `<div>${x.type === "H" ? "High" : "Low"} <b>${f(+x.v).toFixed(1)}</b> ${u} · ${d.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</div>`; }).join("") || "<div>No predictions available</div>")
        + `<div class="lm-camnote">Height above mean lower low water · your local time · NOAA CO-OPS</div>`;
    } catch (e) { return `<div class="lm-pop__ll">${esc(name)}</div><div>Tide predictions are not available right now.</div>`; }
  }
  function paintTides() {
    tideGroup.clearLayers(); if (!st.tides || map.getZoom() < 4) return;
    if (!tideP) tideP = fetch("/assets/data/coast-tides.json").then(r => r.json()).then(d => { tides = d; paintTides(); }).catch(() => {});
    const b = map.getBounds().pad(0.05), cell = 24, used = new Set();
    for (const [id, name, , la, lo] of tides) {
      if (!b.contains([la, lo])) continue;
      const pt = map.latLngToContainerPoint([la, lo]), key = `${Math.round(pt.x / cell)},${Math.round(pt.y / cell)}`; if (used.has(key)) continue; used.add(key);
      const m = L.marker([la, lo], { icon: tideIcon, pane: "lmBuoy", title: `Tides: ${name}`, bubblingMouseEvents: false }).addTo(tideGroup);
      m.bindPopup("Loading tides…", { className: "lm-pop", autoPanPadding: [40, 90] }).on("popupopen", async () => m.setPopupContent(await tideHtml(id, name)));
    }
  }

  // ---------- tropical storms (National Hurricane Center): position, forecast track and cone ----------
  // ---------- official warnings (NOAA National Weather Service; snapshot by tools/update_warnings.py) ----------
  map.createPane("lmWarn").style.zIndex = 330;
  const warnRender = L.canvas({ pane: "lmWarn", padding: 0.3 }), warnGroup = L.layerGroup().addTo(map);
  const WARN_C = ["#7fb8e0", "#e8d23a", "#f0943a", "#e8413d"], WARN_K = ["Statement", "Advisory", "Watch", "Warning"];
  let warns = null, warnP = null;
  function paintWarnings() {
    warnGroup.clearLayers(); if (!st.warnings) return;
    if (!warnP) warnP = fetch("/assets/data/warnings.json").then(r => r.json()).then(d => {
      const ringsOf = id => (id[0] === "#" ? d.g[id] : d.z[id]) || [];
      warns = d.a.filter(a => !a[3] || Date.parse(a[3]) > Date.now()).map(a => ({ ev: a[0], k: a[1], head: a[2], ends: a[3], text: a[4], rings: a[5].flatMap(ringsOf) }));
      paintWarnings(); refreshPop();
    }).catch(() => {});
    if (!warns) return;
    for (const w of warns) for (const r of w.rings)
      L.polygon(r.map(([x, y]) => [y, x]), { renderer: warnRender, interactive: false, color: WARN_C[w.k], weight: w.k >= 2 ? 1.5 : 1.1, opacity: .9, dashArray: "2 4", lineCap: "round", fillColor: WARN_C[w.k], fillOpacity: (w.k >= 2 ? .07 : .04) * (map.getZoom() < 6 ? .6 : 1) }).addTo(warnGroup);
  }
  const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  function warnsAt(la, lng) {
    if (!warns || !st.warnings) return [];
    const x = ((lng + 540) % 360) - 180;
    return warns.filter(w => w.rings.some(r => inRing(x, la, r))).sort((a, b) => b.k - a.k);
  }
  const warnHtml = (la, lng) => warnsAt(la, lng).slice(0, 3).map(w => `<div class="lm-pop__warn" style="--wc:${WARN_C[w.k]}" title="${esc(w.text)}"><b>⚠ ${esc(w.ev)}</b>${w.ends ? ` until ${new Date(w.ends).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : ""}</div>`).join("");

  const stormGroup = L.layerGroup().addTo(map);
  const stormIcon = name => L.divIcon({ className: "lm-storm", iconSize: [26, 26], html: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3c-4 0-7 3-7 6 2-2 4-2.5 7-3M12 21c4 0 7-3 7-6-2 2-4 2.5-7 3"/></svg><span>${esc(name)}</span>` });
  // Storms worldwide: NHC for the Atlantic and East Pacific, GDACS for every other basin. Flipping the switch says what
  // is active (or that nothing is), since storms are often far outside the current view.
  let stormList = null, stormRecent = [];
  const stormsP = fetch("/assets/data/storms.json").then(r => r.json()).then(d => {
    stormList = d.s || []; stormRecent = d.recent || [];
    for (const s of stormList) {
      const cones = s.cones || (s.cone ? [s.cone] : []), tracks = s.tracks || (s.track ? [s.track] : []);
      for (const c of cones) if (c.length > 2) L.polygon(c, { pane: "lmBuoy", color: "#fff", weight: 1, dashArray: "4 4", fillColor: "#fff", fillOpacity: .12, interactive: false }).addTo(stormGroup);
      for (const t of tracks) if (t.length > 1) L.polyline(t, { pane: "lmBuoy", color: "#000", weight: 2.5, opacity: .8, interactive: false }).addTo(stormGroup);
      const gd = s.src === "GDACS";
      if (s.lat != null) L.marker([s.lat, s.lon], { icon: stormIcon(s.name || "Storm"), pane: "lmBuoy", title: s.name }).bindPopup(
        `<div class="lm-pop__ll">${esc(s.type || "Tropical storm")} · ${esc(s.name || "")}${s.where ? ` · ${esc(s.where)}` : ""}</div><div>Wind <b>${Math.round(s.wind_kt || 0)}</b> kt${s.pres ? ` · pressure <b>${esc(s.pres)}</b> hPa` : ""}</div>`
        + (s.url ? `<a class="lm-pop__go" href="${esc(s.url)}" target="_blank" rel="noopener">${gd ? "Storm report (GDACS) ›" : "Official advisory (NHC) ›"}</a>` : "")
        + (gd ? `<div class="lm-pop__gap">Check your national weather service for official warnings.</div>` : ""), { className: "lm-pop" }).addTo(stormGroup);
    }
  }).catch(() => { stormList = []; });
  const stormSay = () => stormsP.then(() => {
    if (!st.storms) return;
    let msg;
    if (stormList.length) {
      const inView = stormList.filter(s => s.lat != null && map.getBounds().contains([s.lat, s.lon])).length;
      msg = `${stormList.length} active tropical storm${stormList.length > 1 ? "s" : ""}: ${stormList.map(s => s.name + (s.where ? ` (${s.where})` : "")).join(", ")}`
        + (inView ? "" : " · zoom out to see");
    } else {
      const r = stormRecent[0];
      msg = "No tropical storms anywhere right now" + (r ? ` · last was ${r.name}${r.where ? ` (${r.where})` : ""}, ended ${dayTxt(r.end)}` : "");
    }
    say(msg); clearTimeout(stormSay.t); stormSay.t = setTimeout(() => say(""), 6000);
  });

  map.on("moveend", () => { if (!(map._popup && map.hasLayer(map._popup))) { paintBuoys(); paintStations(); paintTides(); paintShips(); } });

  // ---------- layer menu ----------
  const menu = $(".lm__layers");
  // on/off switches for measured points and extras, always visible under Particles
  const OVER = [["buoys", "Buoys", "Measured at sea, coloured on the map's scale"], ["stations", "Airport weather", "Measured at about 5,000 airports"],
    ["warnings", "Warnings", "Official weather warnings (USA, NOAA National Weather Service)"], ["tides", "Tides", "Next high and low tides (USA)"], ["storms", "Storms", "Tropical storms worldwide: position, track and cone (NHC, GDACS)"], ["cams", "Cameras", "Live public cameras"], ["ships", "Ships", "Live ship positions (AIS), Baltic Sea for now"], ["sensors", "TeriLabs sensors", "Instruments built and calibrated by TeriLabs"]];
  const btn = (k, l) => `<button type="button" data-layer="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${l.icon}</svg><span>${l.label}</span></button>`;
  menu.innerHTML = Object.entries(LAYERS).filter(([, l]) => !l.more).map(([k, l]) => btn(k, l)).join("")
    + `<div class="lm__extra"></div>`
    + `<button type="button" class="lm__morebtn" aria-expanded="false" aria-controls="lm-more"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.more}</svg><span>More layers</span></button>`
    + `<div class="lm__toggles"><button type="button" class="lm__fold" aria-expanded="true"><span>On the map</span><i aria-hidden="true">▾</i></button><div class="lm__tbody"><div class="lm__model" role="group" aria-label="Forecast model"><span>Model</span><button type="button" data-model="gfs" title="NOAA GFS (USA)">GFS</button><button type="button" data-model="ecm" title="ECMWF (Europe), for wind, temperature, rain and pressure">ECMWF</button></div><label class="lm__toggle"><input type="checkbox" data-particles> <span>Particles</span></label>`
    + OVER.map(([k, t, n]) => `<label class="lm__toggle" title="${n}"><input type="checkbox" data-over="${k}"> <span>${t}</span></label>`).join("") + `</div></div>`;
  const pBox = $("[data-particles]"); pBox.checked = st.particles;
  // "More layers" panel: every layer, grouped, with a one-line explanation
  const more = document.createElement("div"); more.className = "lm__more"; more.id = "lm-more"; more.hidden = true;
  more.setAttribute("role", "dialog"); more.setAttribute("aria-label", "All map layers");
  const groups = ["Weather", "Sea", "Land and air", "Measured", "Satellite"];
  more.innerHTML = `<header><h2>All layers</h2><button type="button" class="lm__moreclose" aria-label="Close">×</button></header>`
    + groups.map(gname => `<section><h3>${gname}</h3><div class="lm__grid">${Object.entries(LAYERS).filter(([, l]) => l.group === gname)
      .map(([k, l]) => `<button type="button" data-layer="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${l.icon}</svg><span><b>${l.label}</b>${l.note ? `<small>${l.note}</small>` : ""}</span></button>`).join("")}</div></section>`).join("")
    + `<section><h3>Share or embed</h3><p class="lm__sharetxt">Share exactly what you see, or put this live map on your own website (free, with the credit kept).</p>`
    + `<div class="lm__sharebtns"><button type="button" data-copylink>Copy link</button><button type="button" data-copyembed>Copy embed code</button></div></section>`
    + `<p class="lm__morefoot">Forecasts: NOAA GFS and WAVEWATCH III. Sea temperature: NOAA Coral Reef Watch. Satellite: NASA; live clouds: NOAA GOES and JMA Himawari via NASA GIBS. Second model: ECMWF open data (CC BY 4.0). Currents: NOAA CoastWatch. Gusts, clouds, thunderstorm energy, visibility, snow depth and freezing level: NOAA GFS via UCAR Unidata. Fires: NASA FIRMS. Air quality: Sensor.Community contributors (ODbL). Airport weather: NOAA Aviation Weather Center. Your rough location: GeoJS, using GeoLite data created by MaxMind. Tides: NOAA. Storms: NOAA National Hurricane Center and GDACS (UN OCHA and European Commission JRC). Warnings: NOAA National Weather Service. Radar: NOAA NEXRAD via Iowa Environmental Mesonet. Buoys: NOAA NDBC and partners. Past conditions: NOAA NDBC via US IOOS, airport history from Iowa Environmental Mesonet. Measurement gaps: TeriLabs, from the live buoy list and the WAVEWATCH III sea mask. Cameras: NOAA, USGS, Fintraffic (CC BY 4.0) and DriveBC (Open Government Licence – British Columbia). Ships: Fintraffic Digitraffic (CC BY 4.0). Icons: Lucide (ISC licence).</p>`;
  root.appendChild(more);
  const copy = async (txt, msg) => { try { await navigator.clipboard.writeText(txt); say(msg); } catch (e) { prompt("Copy this:", txt); } setTimeout(() => say(""), 2600); };
  $("[data-copylink]", more).addEventListener("click", () => { hashOn = true; writeHash(); copy(location.origin + "/" + location.hash, "Link copied."); });
  $("[data-copyembed]", more).addEventListener("click", () => { hashOn = true; writeHash();
    copy(`<iframe src="https://terilabs.org/?embed=1${location.hash}" width="100%" height="480" style="border:0" loading="lazy" allow="geolocation" title="TeriLabs live weather and ocean map"></iframe>`, "Embed code copied. Paste it into your web page."); });
  const OVERFN = { warnings: () => { paintWarnings(); refreshPop(); }, buoys: paintBuoys, stations: paintStations, tides: paintTides, cams: paintCams, sensors: () => paintSensors(true), ships: () => paintShips(true), storms: () => { if (st.storms) { stormGroup.addTo(map); stormSay(); } else map.removeLayer(stormGroup); } };
  $$("[data-over]", menu).forEach(c => { c.checked = !!st[c.dataset.over]; c.addEventListener("change", () => { st[c.dataset.over] = c.checked; save(); OVERFN[c.dataset.over](); }); });
  if (st.storms) stormGroup.addTo(map); else map.removeLayer(stormGroup);
  paintWarnings(); paintSensors(); paintShips();
  map.on("zoomend", () => paintWarnings());
  // the switch panel folds away to leave the map clear; remembered in this browser
  const tg = $(".lm__toggles", menu), fold = $(".lm__fold", menu);
  const setFold = open => { tg.classList.toggle("is-folded", !open); fold.setAttribute("aria-expanded", open); };
  setFold(saved.panel ?? !small);
  fold.addEventListener("click", () => { const open = tg.classList.contains("is-folded"); setFold(open); try { localStorage.setItem("lm2", JSON.stringify({ ...JSON.parse(localStorage.getItem("lm2") || "{}"), panel: open })); } catch (e) {} });
  const modelBtns = $$("[data-model]", menu);
  const markModel = () => modelBtns.forEach(b => b.setAttribute("aria-pressed", b.dataset.model === st.model));
  modelBtns.forEach(b => b.addEventListener("click", () => { hashOn = true; st.model = b.dataset.model; save(); markModel(); fieldFn = null; show(); refreshPop(); }));
  markModel();
  const moreBtn = $(".lm__morebtn", menu), extra = $(".lm__extra", menu);
  const setMore = open => { more.hidden = !open; moreBtn.setAttribute("aria-expanded", open); root.classList.toggle("has-more", open); };
  moreBtn.addEventListener("click", () => setMore(more.hidden));
  $(".lm__moreclose", more).addEventListener("click", () => setMore(false));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !more.hidden) setMore(false); });
  const menuState = () => {
    const l = LAYERS[st.layer]; extra.innerHTML = l.more ? btn(st.layer, l) : "";
    $$("[data-layer]", root).forEach(b => b.setAttribute("aria-pressed", b.dataset.layer === st.layer));
  };
  const pickLayer = e => { const b = e.target.closest("[data-layer]"); if (!b) return; hashOn = true; st.layer = b.dataset.layer; save(); fieldFn = null; setMore(false); show(); };
  menu.addEventListener("click", pickLayer); more.addEventListener("click", pickLayer);
  pBox.addEventListener("change", () => { st.particles = pBox.checked; save(); if (!st.particles) ctxP.clearRect(0, 0, cvPart.width, cvPart.height); else { seed(); startAnim(); show(); } });

  // ---------- legend (click to change units) ----------
  const leg = $(".lm__legend");
  function legend() {
    const nl = LAYERS[st.layer]; if (nl.nofield) { leg.innerHTML = `<span class="lm__cap">${CAPTION[nl.tile || nl.points]()}</span>`; return; }
    const l = LAYERS[st.layer], [u, f] = unitOf(l.kind), s = l.pal.filter(x => !x[1].startsWith("rgba")), n = s.length - 1;
    const step = Math.ceil(s.length / 7), dec = ["rain", "height", "anom", "cur", "depth", "vis"].includes(l.kind), num = v => { const a = Math.abs(v); return dec && a > 0 && a < 1 ? v.toFixed(1) : String(Math.round(v)); };
    leg.innerHTML = `<button type="button" class="lm__unit" title="Change units">${u}</button><div class="lm__bar" style="background:linear-gradient(90deg,${s.map(([, c], i) => `${c} ${(i / n * 100).toFixed(1)}%`).join(",")})">`
      + s.map(([v], i) => i % step === 0 ? `<span style="left:${(i / n * 100).toFixed(1)}%">${num(f(v))}</span>` : "").join("") + `</div>`
      + (ECMV[st.layer] && ecmOn(st.times[st.t]) ? `<span class="lm__date">ECMWF</span>` : "")
      + (SRC[l.src].fixed && SRC[l.src].times.length ? `<span class="lm__date">${new Date(SRC[l.src].times.at(-1)).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>` : "");
  }
  leg.addEventListener("click", () => { const k = LAYERS[st.layer].kind; if (!k) return; st.units[k] = (st.units[k] + 1) % UNITS[k].length; save(); legend(); if (sheetOpen) buildSheet(); refreshPop(); });

  // ---------- time bar ----------
  const slider = $(".lm__slider"), bubble = $(".lm__bubble"), playBtn = $(".lm__play"), daysEl = $(".lm__days");
  const fmtFull = ms => { const d = new Date(ms); return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${d.getDate()}, ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`; };
  function timeUI() {
    const t = st.times[st.t]; if (!t) return; slider.value = st.t; bubble.textContent = fmtFull(t);
    const tw = bubble.parentElement.clientWidth || 1, bw = bubble.offsetWidth || 120, x = st.t / Math.max(1, st.times.length - 1) * tw;
    bubble.style.left = `${Math.max(bw / 2, Math.min(tw - bw / 2, x))}px`;
  }
  function buildTimebar() {
    slider.max = st.times.length - 1;
    const now = Date.now(); st.t = Math.max(0, st.times.findIndex(t => t >= now - 90 * 60e3));
    const n = st.times.length - 1, days = [];
    $(".lm__track").style.setProperty("--now", `${((now - st.times[0]) / (st.times[n] - st.times[0]) * 100).toFixed(2)}%`);
    st.times.forEach((t, i) => { const d = new Date(t); const key = d.toDateString(); if (!days.length || days[days.length - 1].key !== key) days.push({ key, i, d }); });
    daysEl.innerHTML = days.map((x, j) => { const end = j + 1 < days.length ? days[j + 1].i : n + 1, wPct = (end - x.i) / (n + 1) * 100;
      return `<span style="width:${wPct.toFixed(2)}%">${wPct > 6 ? x.d.toLocaleDateString(undefined, small ? { weekday: "short" } : { weekday: "long", day: "numeric" }) : ""}</span>`; }).join("");
  }
  slider.addEventListener("input", () => { hashOn = true; st.t = +slider.value; show(); });
  let playTimer = null;
  playBtn.addEventListener("click", () => {
    st.playing = !st.playing; playBtn.setAttribute("aria-pressed", st.playing); playBtn.setAttribute("aria-label", st.playing ? "Pause" : "Play"); clearTimeout(playTimer);
    const step = async () => { if (!st.playing) return; st.t = (st.t + 1) % st.times.length; await show(); playTimer = setTimeout(step, 600); };
    if (st.playing) step(); else show();
  });

  // ---------- value under the cursor ----------
  const pick = $(".lm__pick");
  const compass = d => ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
  function readout(lat, lon) {
    const l = LAYERS[st.layer];
    if (l.flow && curFn) { const c = curFn(lat, lon); if (!c) return "land"; const [u, f] = unitOf("cur"), sp = Math.hypot(c[0], c[1]), to = (Math.atan2(c[0], c[1]) * DEG + 360) % 360;
      return `<b>${f(sp).toFixed(1)}</b> ${u} <i style="transform:rotate(${to}deg)">↑</i>`; }
    if ((st.layer === "wind" || l.nofield) && windFn) { const uv = windFn(lat, lon); if (!uv) return ""; const [u, f] = unitOf("wind"), sp = Math.hypot(uv[0], uv[1]), from = (Math.atan2(-uv[0], -uv[1]) * DEG + 360) % 360;
      return `<b>${Math.round(f(sp))}</b> ${u} <i style="transform:rotate(${from + 180}deg)">↑</i>`; }
    if (!fieldFn) return ""; const v = fieldFn(lat, lon); if (v !== v) return SRC[l.src].ocean ? "land" : "";
    const [u, f] = unitOf(l.kind), x = f(v);
    return `<b>${st.layer === "rain" ? (v < 0.1 ? "0" : x.toFixed(x < 10 ? 1 : 0)) : ["height", "anom", "dhw"].includes(l.kind) || (l.kind === "vis" && x < 10) ? x.toFixed(1) : Math.round(x)}</b> ${u}${st.layer === "rain" ? "/h" : ""}`;
  }
  function hidePick() { pick.hidden = true; }
  if (!touch) {
    let raf = 0, last = null;
    mapEl.addEventListener("mousemove", e => { last = e; if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (moving || !last) return; const r = mapEl.getBoundingClientRect(), x = last.clientX - r.left, y = last.clientY - r.top;
      const ll = map.containerPointToLatLng([x, y]), html = readout(ll.lat, ll.lng); if (!html) return hidePick(); pick.innerHTML = html; pick.hidden = false; pick.style.transform = `translate(${x + 14}px, ${y - 30}px)`; }); });
    mapEl.addEventListener("mouseleave", hidePick);
  }

  // ---------- click: popup, then detailed forecast ----------
  let point = null, pop = null;
  const fmtLL = (la, lo) => { const L0 = ((lo + 540) % 360) - 180; return `${Math.abs(la).toFixed(2)}° ${la >= 0 ? "N" : "S"}, ${Math.abs(L0).toFixed(2)}° ${L0 >= 0 ? "E" : "W"}`; };
  const csv = txt => txt.trim().split("\n").slice(2).map(l => l.split(","));
  map.on("click", e => { hashOn = true; openPoint(e.latlng); });
  async function openPoint(ll, name) {
    const la = Math.max(-85, Math.min(85, ll.lat)), lo = ((ll.lng % 360) + 360) % 360;
    point = { la, lo, lng: ll.lng, name: name || "", loading: true };
    pop = L.popup({ className: "lm-pop", closeButton: false, autoPan: true, autoPanPaddingTopLeft: [60, 70], autoPanPaddingBottomRight: [150, 70], offset: [0, -4] }).setLatLng([la, ll.lng]).setContent(popHtml()).openOn(map);
    const t0 = iso(st.times[0]);
    const gq = ["ugrd10m", "vgrd10m", "tmp2m", "pratesfc", "prmslmsl"].map(v => `${v}[(${t0}):1:(last)][(${la})][(${lo})]`).join(",");
    const wq = ["Thgt", "Tper", "Tdir"].map(v => `${v}[(${t0}):1:(last)][0][(${la})][(${lo})]`).join(",");
    const me = point;
    const [g, w] = await Promise.all([
      fetch(`${ERD}/ncep_global.csv?${encodeURIComponent(gq)}`).then(r => r.ok ? r.text() : "").catch(() => ""),
      Math.abs(la) <= 77.5 ? fetch(`${ERD}/ww3_global.csv?${encodeURIComponent(wq)}`).then(r => r.ok ? r.text() : "").catch(() => "") : "",
    ]);
    if (point !== me) return;
    point.g = g ? csv(g).map(r => ({ t: Date.parse(r[0]), u: +r[3], v: +r[4], T: +r[5] - 273.15, P: +r[6] * 3600, p: +r[7] / 100 })).filter(r => r.T === r.T) : [];
    point.w = w ? csv(w).map(r => ({ t: Date.parse(r[0]), h: parseFloat(r[4]), per: parseFloat(r[5]), dir: parseFloat(r[6]) })).filter(r => r.h === r.h) : [];
    point.loading = false; refreshPop(); if (sheetOpen) buildSheet(); writeHash();
  }
  let ecmPt = null;
  function ecmLine(t, sp, T) {
    if (!point || !has("ecm", t)) return "";
    if (!ecmPt || ecmPt.t !== stepOf("ecm", t)) {
      const tt = stepOf("ecm", t);
      if (!ecmPt || ecmPt.loading !== tt) { ecmPt = { loading: tt }; grid("ecm", ["u", "v", "t"], t).then(g => { ecmPt = { t: tt, u: sampler(g, (a, i) => a[0][i]), v: sampler(g, (a, i) => a[1][i]), T: sampler(g, (a, i) => a[2][i]) }; refreshPop(); }).catch(() => { ecmPt = null; }); }
      return "";
    }
    const es = Math.hypot(ecmPt.u(point.la, point.lo), ecmPt.v(point.la, point.lo)), eT = ecmPt.T(point.la, point.lo); if (es !== es) return "";
    const [wu, wf] = unitOf("wind"), [tu, tf] = unitOf("temp"), agree = Math.abs(es - sp) < 2.5 && Math.abs(eT - T) < 2.5;
    return `<div class="lm-pop__models">Other model (ECMWF): <b>${Math.round(wf(es))}</b> ${wu} · <b>${Math.round(tf(eT))}</b>${tu} · ${agree ? "models agree" : "<span class=\"lm-pop__differ\">models differ: less certain</span>"}</div>`;
  }
  const nearestRow = (rows, t) => rows.reduce((b, r) => (!b || Math.abs(r.t - t) < Math.abs(b.t - t) ? r : b), null);
  function popHtml() {
    if (!point) return "";
    const head = `<div class="lm-pop__ll">${esc(point.name) || fmtLL(point.la, point.lo)}</div>`;
    if (point.loading) return head + `<div class="lm-pop__row">Loading…</div>`;
    const t = st.times[st.t], g = nearestRow(point.g, t); if (!g) return head + `<div class="lm-pop__row">No forecast here</div>`;
    const [wu, wf] = unitOf("wind"), [tu, tf] = unitOf("temp"), sp = Math.hypot(g.u, g.v), from = (Math.atan2(-g.u, -g.v) * DEG + 360) % 360;
    const w = point.w.length && t <= point.w[point.w.length - 1].t + 3600e3 ? nearestRow(point.w, t) : null, [hu, hf] = unitOf("height");
    return head + (st.layer === "gaps" ? gapLine() : "") + warnHtml(point.la, point.lng) + airAt(point.la, point.lng) + `<div class="lm-pop__row"><b>${Math.round(wf(sp))}</b> ${wu} <i style="transform:rotate(${from + 180}deg)">↑</i> ${compass(from)} · <b>${Math.round(tf(g.T))}</b>${tu}${w ? ` · <b>${hf(w.h).toFixed(1)}</b> ${hu}` : ""}</div>
      ${ecmLine(t, sp, g.T)}
      <div class="lm-pop__acts" title="A rough guide from the forecast. Always check local conditions.">${acts(g, w).map(([n, v]) => `<span class="is-${v}" title="${n}: ${ACT_TXT[v]}">${n}</span>`).join("")}</div>
      <button type="button" class="lm-pop__go" data-forecast>Forecast for this place ›</button>
      <button type="button" class="lm-pop__go" data-past="${point.la}|${point.lng}|${esc(point.name)}|P|">Past conditions ›</button>
      <div class="lm-pop__tools"><button type="button" data-save>${placeIdx(point) >= 0 ? "★ Saved" : "☆ Save place"}</button><button type="button" data-share>Share link</button></div>`;
  }
  function refreshPop() { if (pop && map.hasLayer(pop)) pop.setContent(popHtml()); }
  mapEl.addEventListener("click", e => {
    if (e.target.closest("[data-forecast]")) { e.stopPropagation(); openSheet(); }
    else if (e.target.closest("[data-save]")) { e.stopPropagation(); toggleSave(); }
    else if (e.target.closest("[data-share]")) { e.stopPropagation(); shareLink(); }
    else if (e.target.closest("[data-past]")) { e.stopPropagation(); openPast(...e.target.closest("[data-past]").dataset.past.split("|")); }
  }, true);

  // ---------- past conditions: one day, at one place: nearest buoy, nearest airport, and the model at the spot ----------
  const past = document.createElement("div"); past.className = "lm__more lm__past"; past.id = "lm-past"; past.hidden = true;
  past.setAttribute("role", "dialog"); past.setAttribute("aria-label", "Past conditions"); root.appendChild(past);
  let pastAt = null, pastTok = 0;
  const day = ms => new Date(ms).toISOString().slice(0, 10);
  const getT = (url, ms = 30000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); return fetch(url, { signal: c.signal }).then(r => { clearTimeout(t); if (!r.ok) throw new Error(r.status); return r.text(); }); };
  function openPast(la, lo, name, kind, id) {
    la = +la; lo = +lo; pastAt = { la, lo, name, kind, id };
    const y = day(Date.now() - 864e5);
    past.innerHTML = `<header><h2>Past conditions</h2><button type="button" class="lm__moreclose" aria-label="Close">×</button></header>`
      + `<p class="lm__pastplace">${esc(name) || fmtLL(la, lo)}</p>`
      + `<div class="lm__pastbar"><label>Date <input type="date" value="${y}" min="2022-12-02" max="${day(Date.now())}"></label><button type="button" data-print>Print or save as PDF</button></div>`
      + `<div class="lm__pastbody"></div>`
      + `<p class="lm__morefoot">Times in UTC. Measured at sea: NOAA NDBC via the US IOOS sensor data server. Airports: Iowa Environmental Mesonet (IEM) archive of airport weather reports. Model: NOAA GFS and WAVEWATCH III via PacIOOS. Readings are shown as reported and have not been checked by TeriLabs.</p>`;
    past.hidden = false; map.closePopup(); setMore(false);
    const inp = $("input", past); inp.addEventListener("change", () => inp.value && loadPast(inp.value));
    $(".lm__moreclose", past).addEventListener("click", () => { past.hidden = true; });
    $("[data-print]", past).addEventListener("click", () => { document.documentElement.classList.add("lm-printpast"); print(); setTimeout(() => document.documentElement.classList.remove("lm-printpast"), 500); });
    loadPast(y);
  }
  addEventListener("keydown", e => { if (e.key === "Escape" && !past.hidden) past.hidden = true; });
  const hh = ms => new Date(ms).toISOString().slice(11, 16);
  function pastTable(title, rows, note) {
    if (!rows.length) return `<section><h3>${title}</h3><p class="lm__pastnone">${note || "No readings for this day."}</p></section>`;
    const [wu, wf] = unitOf("wind"), [tu, tf] = unitOf("temp"), [hu, hf] = unitOf("height"), [pu, pf] = unitOf("pres");
    const C = [["Wind", r => r.ws, v => Math.round(wf(v)) + "", wu], ["From", r => r.wd, v => compass(v), ""], ["Gusts", r => r.wg, v => Math.round(wf(v)) + "", wu],
      ["Waves", r => r.wh, v => hf(v).toFixed(1), hu], ["Period", r => r.wp, v => Math.round(v) + "", "s"], ["Air", r => r.ta, v => Math.round(tf(v)) + "", tu],
      ["Water", r => r.tw, v => Math.round(tf(v)) + "", tu], ["Rain", r => r.rr, v => v.toFixed(1), "mm/h"], ["Pressure", r => r.p, v => Math.round(pf(v)) + "", pu]]
      .filter(([, g]) => rows.some(r => g(r) != null && g(r) === g(r)));
    const mx = g => rows.reduce((b, r) => (g(r) != null && g(r) === g(r) && (b == null || g(r) > g(b)) ? r : b), null);
    const sum = [], w = mx(r => r.ws), gu = mx(r => r.wg), wv = mx(r => r.wh), ts = rows.map(r => r.ta).filter(v => v != null && v === v);
    if (w) sum.push(`strongest wind <b>${Math.round(wf(w.ws))}</b> ${wu} at ${hh(w.t)}`);
    if (gu) sum.push(`top gust <b>${Math.round(wf(gu.wg))}</b> ${wu}`);
    if (wv) sum.push(`highest waves <b>${hf(wv.wh).toFixed(1)}</b> ${hu}`);
    if (ts.length) sum.push(`air <b>${Math.round(tf(Math.min(...ts)))}</b> to <b>${Math.round(tf(Math.max(...ts)))}</b>${tu}`);
    return `<section><h3>${title}</h3>${sum.length ? `<p class="lm__pastsum">${sum.join(" · ")}</p>` : ""}<div class="lm__pastwrap"><table class="lm__pasttbl"><thead><tr><th>Time</th>${C.map(([n, , , u]) => `<th>${n}${u ? ` <small>${u}</small>` : ""}</th>`).join("")}</tr></thead><tbody>`
      + rows.map(r => `<tr><td>${hh(r.t)}</td>${C.map(([, g, f]) => { const v = g(r); return `<td>${v != null && v === v ? f(v) : "–"}</td>`; }).join("")}</tr>`).join("") + `</tbody></table></div></section>`;
  }
  const num = x => x === "" || x == null || x === "NaN" ? null : +x;
  async function loadPast(d) {
    const my = ++pastTok, body = $(".lm__pastbody", past), { la, lo, kind, id } = pastAt, lo360 = ((lo % 360) + 360) % 360, lng = ((lo + 540) % 360) - 180;
    const t0 = `${d}T00:00:00Z`, t1 = day(Date.parse(t0) + 864e5) + "T00:00:00Z";
    body.innerHTML = `<p class="lm__pastnone">Loading…</p>`;
    await Promise.all([loadSt(), buoysP]);
    if (my !== pastTok) return;
    const nb = kind === "B" ? [buoys.find(b => b[0] === id) || [id, pastAt.name, , la, lng], 0] : nearest(buoys.filter(b => /^\w{5}$/.test(b[0])), la, lng, b => [b[3], b[4]]);
    const na = kind === "A" ? [[id, la, lng], 0] : nearest(stations, la, lng, x => [x[1], x[2]]);
    const useB = nb && nb[1] <= 150 && /^\w{5}$/.test(nb[0][0]), useA = na && na[1] <= 150;
    // one slot per source, each filled in as soon as its data arrives
    const slots = [], paint = () => { if (my === pastTok) body.innerHTML = (!useB && !useA ? `<p class="lm__pastnone">No live buoy or airport within 150 km, so only the model is shown.</p>` : "") + slots.join(""); };
    const slot = (title, p, rowsOf, fail) => { const i = slots.push(`<section><h3>${title}</h3><p class="lm__pastnone">Loading…</p></section>`) - 1;
      return p.then(t => { slots[i] = pastTable(title, rowsOf(t)); }, () => { slots[i] = pastTable(title, [], fail); }).then(paint); };
    // hourly rows: the reading at the top of each hour, with gaps filled from later readings in the same hour
    const byHour = rows => { const m = new Map(); for (const r of rows) { if (r.t !== r.t) continue; const k = Math.floor(r.t / 3600e3), o = m.get(k); if (!o) m.set(k, { ...r }); else for (const f in r) if (o[f] == null || o[f] !== o[f]) o[f] = r[f]; } return [...m.values()].sort((x, y) => x.t - y.t); };
    const jobs = [];
    if (useB) {
      const v = "time,wind_speed,wind_from_direction,wind_speed_of_gust,sea_surface_wave_significant_height,sea_surface_wave_period_at_variance_spectral_density_maximum,air_temperature,sea_surface_temperature,air_pressure_at_mean_sea_level";
      jobs.push(slot(`Measured at sea · ${esc(nb[0][1] || "Buoy " + nb[0][0])}${nb[1] ? ` · ${Math.round(nb[1])} km away` : ""}`,
        getT(`https://erddap.sensors.ioos.us/erddap/tabledap/gov-ndbc-${encodeURIComponent(nb[0][0].toLowerCase())}.csv?${v}&time%3E=${t0}&time%3C${t1}`, 40000),
        t => byHour(csv(t).map(r => ({ t: Date.parse(r[0]), ws: num(r[1]), wd: num(r[2]), wg: num(r[3]), wh: num(r[4]), wp: num(r[5]), ta: num(r[6]), tw: num(r[7]), p: num(r[8]) }))),
        "No buoy readings found for this day."));
    }
    if (useA) jobs.push(slot(`Measured at airport ${esc(na[0][0])}${na[1] ? ` · ${Math.round(na[1])} km away` : ""}`,
      getT(`https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?${new URLSearchParams({ station: na[0][0], tz: "Etc/UTC", format: "onlycomma", latlon: "no", missing: "empty", trace: "empty", report_type: "3", sts: t0.slice(0, 16) + "Z", ets: t1.slice(0, 16) + "Z" })}&data=tmpc&data=sknt&data=drct&data=gust&data=mslp`),
      t => byHour(t.trim().split("\n").slice(1).map(l => l.split(",")).map(r => ({ t: Date.parse(r[1].replace(" ", "T") + "Z"), ta: num(r[2]), ws: num(r[3]) == null ? null : r[3] * 0.514444, wd: +r[3] > 0 ? num(r[4]) : null, wg: num(r[5]) == null ? null : r[5] * 0.514444, p: num(r[6]) }))),
      "Airport history could not be loaded right now. Try again later."));
    const gq = ["ugrd10m", "vgrd10m", "tmp2m", "pratesfc", "prmslmsl"].map(v => `${v}[(${t0}):1:(${d}T21:00:00Z)][(${la})][(${lo360})]`).join(",");
    const wq = ["Thgt", "Tper"].map(v => `${v}[(${t0}):1:(${d}T23:00:00Z)][0][(${la})][(${lo360})]`).join(",");
    jobs.push(slot("Model at this spot · NOAA GFS and WAVEWATCH III",
      Promise.all([getT(`${ERD}/ncep_global.csv?${encodeURIComponent(gq)}`), Math.abs(la) <= 77.5 ? getT(`${ERD}/ww3_global.csv?${encodeURIComponent(wq)}`).catch(() => "") : ""]),
      ([gt, wt]) => { const w = wt ? csv(wt).map(r => ({ t: Date.parse(r[0]), wh: parseFloat(r[4]), wp: parseFloat(r[5]) })).filter(r => r.wh === r.wh) : [];
        return csv(gt).map(r => ({ t: Date.parse(r[0]), u: +r[3], v: +r[4], ta: +r[5] - 273.15, rr: +r[6] * 3600, p: +r[7] / 100 })).filter(r => r.ta === r.ta)
          .map(r => { const x = w.find(q => q.t === r.t); return { t: r.t, ws: Math.hypot(r.u, r.v), wd: (Math.atan2(-r.u, -r.v) * DEG + 360) % 360, ta: r.ta, rr: r.rr, p: r.p, wh: x ? x.wh : null, wp: x ? x.wp : null }; }); },
      "Model data could not be loaded right now."));
    paint(); await Promise.all(jobs);
  }
  // ---------- "good for…": a rough guide from the forecast (s wind m/s, h waves m, r rain mm/h, T air °C) ----------
  const ACTS = [
    ["Swimming", true, (s, h, r, T) => h < 1 && s < 6 && r < 0.5 && T >= 18 ? 2 : h < 1.5 && s < 9 && r < 2 && T >= 14 ? 1 : 0],
    ["Boating", true, (s, h, r) => s < 7 && h < 1 && r < 2 ? 2 : s < 10.8 && h < 2 ? 1 : 0],
    ["Surfing", true, (s, h) => h >= 0.8 && h <= 3 && s < 6 ? 2 : h >= 0.5 && h <= 4 && s < 9 ? 1 : 0],
    ["Fishing", true, (s, h, r) => s < 8 && h < 1.5 && r < 1 ? 2 : s < 11 && h < 2.5 && r < 3 ? 1 : 0],
    ["Drone", false, (s, h, r) => s < 6 && r < 0.1 ? 2 : s < 9 && r < 0.5 ? 1 : 0],
    ["Outdoor work", false, (s, h, r, T) => s < 9 && r < 0.5 && T >= 5 && T <= 32 ? 2 : s < 13 && r < 2 && T >= -5 && T <= 36 ? 1 : 0],
  ];
  const ACT_TXT = ["Poor", "OK", "Good"];
  const acts = (g, w) => ACTS.filter(([, sea]) => !sea || w).map(([n, , f]) => [n, f(Math.hypot(g.u, g.v), w ? w.h : 0, g.P, g.T)]);

  // ---------- saved places (kept in this browser only) ----------
  let places = []; try { places = JSON.parse(localStorage.getItem("lm-places") || "[]"); } catch (e) {}
  const savePlaces = () => localStorage.setItem("lm-places", JSON.stringify(places));
  const placeIdx = p => places.findIndex(x => Math.abs(x.la - p.la) < 0.02 && Math.abs((((x.lng - p.lng) % 360) + 540) % 360 - 180) < 0.02);
  function toggleSave() {
    if (!point) return; const i = placeIdx(point);
    if (i >= 0) places.splice(i, 1); else places.unshift({ n: point.name || fmtLL(point.la, point.lo), la: +point.la.toFixed(3), lng: +point.lng.toFixed(3) });
    places = places.slice(0, 20); savePlaces(); refreshPop(); listPlaces();
  }

  // ---------- shareable links: #ll=lat,lon,zoom&l=layer&t=YYYYMMDDHH&p=lat,lon ----------
  let hashOn = !!location.hash;
  function writeHash() {
    if (!hashOn || !st.times.length) return;
    const c = map.getCenter(), q = new URLSearchParams();
    q.set("ll", `${c.lat.toFixed(2)},${c.lng.toFixed(2)},${map.getZoom()}`); q.set("l", st.layer); if (st.model === "ecm") q.set("m", "ecm");
    q.set("t", new Date(st.times[st.t]).toISOString().slice(0, 13).replace(/[-T]/g, ""));
    if (point) q.set("p", `${point.la.toFixed(3)},${point.lng.toFixed(3)}`);
    history.replaceState(null, "", location.pathname + location.search + "#" + q.toString().replace(/%2C/g, ","));
    const br = root.querySelector(".lm__brand"); if (br) br.href = "https://terilabs.org/" + location.hash;
  }
  function readHash() {
    const q = new URLSearchParams(location.hash.slice(1)); if (!q.has("ll") && !q.has("l") && !q.has("p")) return null;
    const t = q.get("t"); if (t && /^\d{10}$/.test(t)) { const ms = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10)); const i = st.times.findIndex(x => x >= ms - 60e3); if (i >= 0) st.t = i; }
    const p = (q.get("p") || "").split(",").map(Number); return p.length === 2 && p.every(Number.isFinite) ? L.latLng(p[0], p[1]) : null;
  }
  async function shareLink() {
    hashOn = true; writeHash(); const url = location.href;
    try { if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: "TeriLabs live map", url }); else { await navigator.clipboard.writeText(url); say("Link copied. Paste it anywhere to share this view."); setTimeout(() => say(""), 2500); } }
    catch (e) { /* share sheet closed */ }
  }
  map.on("dragstart", () => { hashOn = true; });
  map.on("moveend", () => writeHash());
  map.on("popupclose", () => { if (!sheetOpen) point = null; });

  // ---------- detailed forecast table (hour by hour) ----------
  const sheet = $(".lm__sheet"); let sheetOpen = false;
  function openSheet() { if (!point) return; sheetOpen = true; root.classList.add("has-sheet"); sheet.hidden = false; buildSheet(); }
  function closeSheet() { sheetOpen = false; root.classList.remove("has-sheet"); sheet.hidden = true; }
  sheet.addEventListener("click", e => {
    if (e.target.closest(".lm__close")) return closeSheet();
    const c = e.target.closest("[data-ti]"); if (c && +c.dataset.ti >= 0) { st.t = +c.dataset.ti; show(); refreshPop(); }
  });
  const cell = (layer, v) => { const [r, g, b] = layer.lut.at(v); return `background:rgba(${r},${g},${b},.85)`; };
  function buildSheet() {
    if (!point) return;
    const name = esc(point.name) || fmtLL(point.la, point.lo);
    if (point.loading) { sheet.innerHTML = `<header><h2>${name}</h2><button type="button" class="lm__close" aria-label="Close">×</button></header><p class="lm__muted">Loading the forecast…</p>`; return; }
    const [wu, wf] = unitOf("wind"), [tu, tf] = unitOf("temp"), [hu, hf] = unitOf("height"), [ru, rf] = unitOf("rain");
    const rows = point.g.filter(r => r.t >= st.times[0] - 60e3);
    const idx = r => st.times.findIndex(x => Math.abs(x - r.t) < 60e3);
    let days = "", prev = "";
    rows.forEach((r, i) => { const key = new Date(r.t).toDateString(); if (key !== prev) { let n = 0; for (let j = i; j < rows.length && new Date(rows[j].t).toDateString() === key; j++) n++;
      days += `<th colspan="${n}" class="lm__day">${n > 2 ? new Date(r.t).toLocaleDateString(undefined, { weekday: "long", day: "numeric" }) : ""}</th>`; prev = key; } });
    const tr = (label, f) => `<tr><th scope="row">${label}</th>${rows.map(r => f(r)).join("")}</tr>`;
    const td = (r, html, style = "") => `<td data-ti="${idx(r)}" class="${idx(r) === st.t ? "is-now" : ""}" style="${style}">${html}</td>`;
    const lastW = point.w.length ? point.w[point.w.length - 1].t : 0, wave = r => (point.w.length && r.t <= lastW + 3600e3 ? nearestRow(point.w, r.t) : null);
    sheet.innerHTML = `<header><h2>${name}</h2><span class="lm__muted">${fmtLL(point.la, point.lo)} · model forecast, not measured · not for navigation</span><button type="button" class="lm__close" aria-label="Close">×</button></header>
      <div class="lm__tablewrap"><table class="lm__table"><thead><tr><th></th>${days}</tr></thead><tbody>
      ${tr("", r => td(r, new Date(r.t).toLocaleTimeString(undefined, { hour: "2-digit" })))}
      ${tr(tu, r => td(r, Math.round(tf(r.T)) + "°", cell(LAYERS.temp, r.T)))}
      ${tr(`Rain ${ru}`, r => td(r, r.P * 3 < 0.1 ? "" : rf(r.P * 3).toFixed(rf(r.P * 3) < 10 ? 1 : 0), r.P >= 0.1 ? cell(LAYERS.rain, r.P) : ""))}
      ${tr(`Wind ${wu}`, r => { const s = Math.hypot(r.u, r.v); return td(r, Math.round(wf(s)), cell(LAYERS.wind, s)); })}
      ${tr("", r => { const d = (Math.atan2(-r.u, -r.v) * DEG + 360) % 360; return td(r, `<i class="lm__arr" style="transform:rotate(${d + 180}deg)" title="from ${compass(d)}">↑</i>`); })}
      ${tr("hPa", r => td(r, Math.round(r.p)))}
      ${point.w.length ? tr(`Waves ${hu}`, r => { const w = wave(r); return td(r, w ? hf(w.h).toFixed(1) : "", w ? cell(LAYERS.waves, w.h) : ""); }) : ""}
      ${point.w.length ? tr("Period s", r => { const w = wave(r); return td(r, w ? Math.round(w.per) : ""); }) : ""}
      ${point.w.length ? tr("", r => { const w = wave(r); return td(r, w ? `<i class="lm__arr" style="transform:rotate(${w.dir + 180}deg)" title="from ${compass(w.dir)}">↑</i>` : ""); }) : ""}
      ${ACTS.filter(([, sea]) => !sea || point.w.length).map(([n, sea, f]) => tr(n, r => { const w = wave(r); if (sea && !w) return td(r, "");
        const v = f(Math.hypot(r.u, r.v), w ? w.h : 0, r.P, r.T); return td(r, `<i class="lm__act is-${v}" title="${ACT_TXT[v]}"></i>`); })).join("")}
      </tbody></table></div>
      <p class="lm__muted lm__actnote">Good / OK / Poor is a rough guide worked out from the forecast wind, waves, rain and temperature. Always check local conditions and official warnings.</p>`;
    sheetCursor(true);
  }
  function sheetCursor(scroll) {
    $$(".lm__table td.is-now", sheet).forEach(c => c.classList.remove("is-now"));
    const cells = $$(`.lm__table td[data-ti="${st.t}"]`, sheet); cells.forEach(c => c.classList.add("is-now"));
    if (scroll && cells[0]) { const wrap = $(".lm__tablewrap", sheet); wrap.scrollLeft = Math.max(0, cells[0].offsetLeft - 140); }
    refreshPop();
  }

  // ---------- place search ----------
  const form = $(".lm__search");
  form.addEventListener("submit", async e => {
    e.preventDefault(); const q = form.q.value.trim(); if (!q) return;
    const ll = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (ll) { const p = L.latLng(+ll[1], +ll[2]); map.setView(p, 7); return openPoint(p); }
    say("Searching…");
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: "jsonv2", limit: 1, q })}`, { headers: { "Accept-Language": navigator.language || "en" } });
      const [hit] = await r.json(); say("");
      if (!hit) return say("No place found with that name.");
      const p = L.latLng(+hit.lat, +hit.lon); map.setView(p, 8); openPoint(p, hit.name || hit.display_name.split(",")[0]);
    } catch (err) { say("Search is not available right now."); }
  });

  const plList = document.createElement("ul"); plList.className = "lm__places"; plList.hidden = true; form.appendChild(plList);
  function listPlaces() {
    plList.innerHTML = places.length ? `<li class="lm__plhead">Saved places</li>` + places.map((x, i) => `<li><button type="button" data-pl="${i}">★ ${esc(x.n)}</button><button type="button" class="lm__plx" data-plx="${i}" aria-label="Remove ${esc(x.n)}">×</button></li>`).join("") : "";
  }
  listPlaces();
  form.q.addEventListener("focus", () => { if (places.length && !form.q.value) plList.hidden = false; });
  form.q.addEventListener("input", () => { plList.hidden = !!form.q.value || !places.length; });
  form.q.addEventListener("blur", () => setTimeout(() => { plList.hidden = true; }, 200));
  plList.addEventListener("mousedown", e => e.preventDefault());
  plList.addEventListener("click", e => {
    const x = e.target.closest("[data-plx]"); if (x) { places.splice(+x.dataset.plx, 1); savePlaces(); listPlaces(); refreshPop(); if (!places.length) plList.hidden = true; return; }
    const b = e.target.closest("[data-pl]"); if (!b) return; const pl = places[+b.dataset.pl]; plList.hidden = true; form.q.blur();
    const ll = L.latLng(pl.la, pl.lng); map.setView(ll, Math.max(map.getZoom(), 7)); openPoint(ll, pl.n);
  });

  // ---------- fit under the sticky header; pause when off screen ----------
  const fit = () => { const h = EMBED ? 0 : document.querySelector(".site-header")?.offsetHeight || 80; root.style.setProperty("--lm-top", h + "px"); map.invalidateSize(); };
  addEventListener("resize", fit); fit();
  new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) startAnim(); else animOn = false; }), { threshold: 0.05 }).observe(root);

  // ---------- start ----------
  // start zoomed in on the visitor's area (rough guess from the time zone, or their saved exact spot), unless a shared link says otherwise
  // (only until the visitor touches the map themselves; a better fix, such as the exact spot arriving later, moves it again)
  let userMoved = false;
  ["pointerdown", "wheel", "keydown"].forEach(ev => mapEl.addEventListener(ev, () => { userMoved = true; }, { passive: true }));
  const sharedView = /(^|[#&])ll=/.test(location.hash);
  const goHome = loc => {
    if (!loc || userMoved || sharedView || EMBED) return;
    const z = loc.precise ? 6 : loc.src === "ip" ? 5 : 4;
    map.setView([loc.la, loc.lo], small ? z - 1 : z, { animate: false });
  };
  // main.js (which finds the location) loads after this file, so wait for it rather than giving up
  let homeAsked = false;
  const askHome = () => { if (homeAsked || !window.terilabsLocation) return; homeAsked = true; window.terilabsLocation().then(goHome); };
  askHome(); document.addEventListener("DOMContentLoaded", askHome); addEventListener("load", askHome);
  addEventListener("tl-location", e => goHome(e.detail));
  // "my location" button: asks the browser for the exact spot only when tapped
  const Locate = L.Control.extend({ options: { position: "topleft" }, onAdd() {
    const b = L.DomUtil.create("button", "lm__locate"); b.type = "button"; b.title = "Show my location"; b.setAttribute("aria-label", "Show my location");
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="2" x2="5" y1="12" y2="12" /><line x1="19" x2="22" y1="12" y2="12" /><line x1="12" x2="12" y1="2" y2="5" /><line x1="12" x2="12" y1="19" y2="22" /><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="3" /></svg>';
    L.DomEvent.disableClickPropagation(b);
    b.addEventListener("click", () => {
      if (!navigator.geolocation) return say("Your browser can't share its location.");
      say("Finding your location…");
      navigator.geolocation.getCurrentPosition(async p => {
        const la = p.coords.latitude, lo = p.coords.longitude; say(""); userMoved = true; hashOn = true;
        map.setView([la, lo], Math.max(map.getZoom(), 8)); openPoint(L.latLng(la, lo), "Your location");
        let name = "Your location";
        try { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${new URLSearchParams({ format: "jsonv2", lat: la.toFixed(3), lon: lo.toFixed(3), zoom: 10 })}`).then(r => r.json());
          const a = r.address || {}; name = a.city || a.town || a.village || a.county || name; } catch (e) {}
        window.terilabsSetLocation?.({ la: +la.toFixed(3), lo: +lo.toFixed(3), name, precise: true });
      }, () => say("Location not shared. You can still search for a place."), { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
    });
    return b;
  } });
  new Locate().addTo(map);
  // "clear view": one tap hides every dot, outline and icon so the weather underneath can be read; tap again to bring them back
  const Clear = L.Control.extend({ options: { position: "topleft" }, onAdd() {
    const b = L.DomUtil.create("button", "lm__locate lm__clear"); b.type = "button"; b.title = "Clear view: hide stations, warnings and icons"; b.setAttribute("aria-pressed", "false");
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" /></svg>';
    L.DomEvent.disableClickPropagation(b);
    b.addEventListener("click", () => { const on = root.classList.toggle("is-clear"); b.setAttribute("aria-pressed", on); b.title = on ? "Show stations, warnings and icons again" : "Clear view: hide stations, warnings and icons"; if (on) map.closePopup(); });
    return b;
  } });
  new Clear().addTo(map);

  (() => { // shared link: layer and view first, before any data loads
    const q = new URLSearchParams(location.hash.slice(1));
    if (LAYERS[q.get("l")]) st.layer = q.get("l");
    if (q.get("m") === "ecm") st.model = "ecm";
    const ll = (q.get("ll") || "").split(",").map(Number);
    if (ll.length === 3 && ll.every(Number.isFinite)) map.setView([ll[0], ll[1]], Math.max(2, Math.min(10, ll[2])), { animate: false });
  })();
  (async () => {
    say("Loading forecast…");
    try {
      await Promise.all([loadTimes(SRC.gfs), loadTimes(SRC.ww3).catch(() => {}),
        fetch("/assets/data/currents.json").then(r => r.json()).then(j => { SRC.cur.times = [Date.parse(j.date)];
          for (const res of ["lo", "hi"]) { const [nlat, nlon, lat0, lon0, step] = j[res]; SRC.cur[res] = { lat0, dlat: step, nlat, lon0, dlon: step, nlon }; } }).catch(() => {}),
        fetch(`${ERD}/dhw_5km.csv?${encodeURIComponent("time[(last)]")}`).then(r => r.text()).then(t => { SRC.crw.times = t.trim().split("\n").slice(2).map(Date.parse).filter(Number.isFinite); }).catch(() => {})]);
      await fetch("/assets/data/ecm/index.json").then(r => r.json()).then(j => { SRC.ecm.f = j.f; SRC.ecm.times = j.times.map(Date.parse); }).catch(() => {});
      await fetch("/assets/data/gfsx/index.json").then(r => r.json()).then(j => { SRC.gfsx.f = j.f; SRC.gfsx.times = j.times.map(Date.parse); }).catch(() => {});
      const now = Date.now(); st.times = SRC.gfs.times.filter(t => t >= now - 3 * 3600e3);
      if (!st.times.length) throw new Error("no times");
      buildTimebar(); const sharedPt = readHash(); geo = geometry(); drawLines(); show();
      if (sharedPt) openPoint(sharedPt, places[placeIdx({ la: sharedPt.lat, lng: sharedPt.lng })]?.n);
    } catch (e) { say("Live forecast data is not available right now. Please try again later."); }
  })();
})();
