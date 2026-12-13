/* TeriLabs — coastal flooding & tides tool.
   Live data straight from NOAA CO-OPS and the National Weather Service (public domain).
   Station lists are snapshots made by tools/update_coast_stations.py:
     coast-stations.json  live water-level gauges (flood levels in ft above MLLW)
     coast-tides.json     tide-forecast-only points [id, name, st, lat, lon, harmonic, utcOffset, dst] */
(() => {
  const API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";
  const LIVE_SRC = "/assets/data/coast-stations.json", TIDE_SRC = "/assets/data/coast-tides.json", USGS_SRC = "/assets/data/coast-usgs.json", STATUS_SRC = "/assets/data/coast-status.json";
  const NWPS = "https://api.water.noaa.gov/nwps/v1/gauges";
  const USGS_API = "https://api.waterdata.usgs.gov/ogcapi/v0/collections";
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const STATES = { AK: "Alaska", AL: "Alabama", AS: "American Samoa", CA: "California", CT: "Connecticut", DC: "District of Columbia", DE: "Delaware", FL: "Florida", GA: "Georgia", GU: "Guam", HI: "Hawaii", LA: "Louisiana", MA: "Massachusetts", MD: "Maryland", ME: "Maine", MS: "Mississippi", NC: "North Carolina", NH: "New Hampshire", NJ: "New Jersey", NY: "New York", OR: "Oregon", PA: "Pennsylvania", PR: "Puerto Rico", RI: "Rhode Island", SC: "South Carolina", TX: "Texas", VA: "Virginia", VI: "US Virgin Islands", WA: "Washington", Bermuda: "Bermuda", "": "Pacific islands" };
  const stateName = s => STATES[s] ?? s;
  const json = src => fetch(src).then(r => r.json());
  const usgsObj = u => ({ id: u[0], name: u[1], st: u[2], lat: u[3], lon: u[4], pc: u[5], datum: u[6], usgs: true });
  const tideObj = p => ({ id: p[0], name: p[1], st: p[2], lat: p[3], lon: p[4], harmonic: !!p[5], tz: p[6], dst: !!p[7], tideOnly: true, minor: null });
  const miles = (a, b, c, d) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 3959; };
  const nearest = (list, lat, lon) => list.map(s => [miles(lat, lon, s.lat, s.lon), s]).sort((a, b) => a[0] - b[0]);
  const fmtMi = d => `${d < 10 ? d.toFixed(1) : Math.round(d)} miles`;

  // Times: NOAA returns station local time (lst_ldt) as "YYYY-MM-DD HH:MM". Every time is kept as a
  // Date whose UTC fields equal that wall clock, and "now" is computed the same way.
  const wall = t => new Date(t.replace(" ", "T") + ":00Z");
  const usDST = d => {
    const y = d.getUTCFullYear();
    const sun = (m, n) => { const f = new Date(Date.UTC(y, m, 1)); return Date.UTC(y, m, 1 + ((7 - f.getUTCDay()) % 7) + 7 * (n - 1), 7); };
    return d >= sun(2, 2) && d < sun(10, 1);
  };
  const stationNow = s => { const u = new Date(); return new Date(u.getTime() + (s.tz + (s.dst && usDST(u) ? 1 : 0)) * 3600e3); };
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fTime = d => { let h = d.getUTCHours(); const m = d.getUTCMinutes(), ap = h < 12 ? "am" : "pm"; h = h % 12 || 12; return `${h}:${String(m).padStart(2, "0")} ${ap}`; };
  const fDay = d => `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
  const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, "");
  const ft = v => `${v.toFixed(1)} ft`;
  const get = (id, params) => fetch(`${API}?${new URLSearchParams({ station: id, units: "english", time_zone: "lst_ldt", format: "json", application: "terilabs.org", ...params })}`).then(r => r.json()).catch(() => ({}));
  const LEVELS = [["major", "Major flooding", "is-major"], ["moderate", "Moderate flooding", "is-moderate"], ["minor", "Minor flooding", "is-minor"]];
  const classify = (v, s) => {
    if (s.minor == null) return null;
    for (const [k, label, cls] of LEVELS) if (s[k] != null && v >= s[k]) return { label, cls, k };
    if (v >= s.minor - 0.5) return { label: "Near flood level", cls: "is-near", k: "near" };
    return { label: "No flooding", cls: "is-ok", k: "ok" };
  };
  const stationUrl = id => `/metocean/station.html?id=${encodeURIComponent(id)}`;
  const BUOY_SRC = "/assets/data/metocean-buoys.json", CUR_SRC = "/assets/data/coast-currents.json";
  const SLT_SRC = "/assets/data/coast-sltrends.json", GL_SRC = "/assets/data/coast-greatlakes.json", WQ_SRC = "/assets/data/metocean-wq.json";
  const glObj = g => ({ id: g[0], name: g[1], st: g[2], lat: g[3], lon: g[4], gl: true });
  const sltLine = t => t ? `Sea level here has risen <b>${t[0].toFixed(1)} inches per decade</b> since ${t[2]} (about ${(t[0] * 10 / 12).toFixed(1)} ft per century, ±${t[1].toFixed(2)} in/decade).` : "";
  const WQ_LABEL = { temp: "Water temp", sal: "Salinity", cond: "Conductivity", do: "Oxygen", dosat: "Oxygen saturation", turb: "Turbidity", ph: "pH", chl: "Chlorophyll" };
  const wqFmt = (k, v) => k === "temp" ? `<b>${Math.round(cF(v))}°F</b> (${v.toFixed(1)}°C)` : k === "sal" ? `<b>${v.toFixed(1)}</b> PSU` : k === "cond" ? `${Math.round(v).toLocaleString()} µS/cm` : k === "do" ? `<b>${v.toFixed(1)} mg/L</b>${v < 2 ? " · hypoxic" : v < 5 ? " · low for fish" : ""}` : k === "dosat" ? `${Math.round(v)}%` : k === "turb" ? `${v.toFixed(1)} FNU` : k === "ph" ? `<b>${v.toFixed(2)}</b>` : `${v.toFixed(1)} µg/L`;
  const buoyObj = b => ({ id: b[0], name: b[1], kind: b[2], lat: b[3], lon: b[4], t: b[5], wdir: b[6], wspd: b[7], gst: b[8], wvht: b[9], dpd: b[10], mwd: b[11], pres: b[12], atmp: b[13], wtmp: b[14], buoy: true });
  const curObj = c => ({ id: c[0], name: c[1], lat: c[2], lon: c[3], bin: c[4], cur: true });
  const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const compass = d => d == null ? "" : COMPASS[Math.round(d / 22.5) % 16];
  const kn = ms => ms * 1.94384, mFt = m => m * 3.28084, cF = c => c * 9 / 5 + 32;
  const agoTxt = t => { const m = Math.round((Date.now() - t) / 60e3); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
  const rng = (a, b, u) => Math.round(a) === Math.round(b) ? `${Math.round(a)}${u}` : `${Math.round(a)}–${Math.round(b)}${u}`;

  /* --- National Weather Service point forecast: weather, wind, waves, rain, plus the marine or land text forecast --- */
  const NWS_API = "https://api.weather.gov";
  const nws = u => fetch(u, { headers: { Accept: "application/geo+json" } }).then(r => r.ok ? r.json() : Promise.reject(r.status));
  const MARINE = /^(AN|AM|GM|PZ|PK|PH|PM|PS|LC|LE|LH|LM|LO|LS|SL)Z\d/;
  const dur = d => { const m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/.exec(d || "") || []; return ((+m[1] || 0) * 24 + (+m[2] || 0)) * 3600e3; };
  const series = prop => (prop?.values || []).map(v => { const [a, d] = v.validTime.split("/"); const t = Date.parse(a); return { t, e: t + dur(d), v: v.value }; });
  const valAt = (ser, t) => { const x = ser.find(z => t >= z.t && t < z.e); return x && x.v != null ? x.v : null; };
  const wxForecast = async (lat, lon, full) => {
    const pt = await nws(`${NWS_API}/points/${lat.toFixed(4)},${lon.toFixed(4)}`).catch(() => null);
    const sec = (t, h) => h ? `<div class="cz-wx__sec"><h5>${t}</h5>${h}</div>` : "";
    const hfrCard = async () => { // nearest measured HF radar current within ~4 miles
      const d = await loadHfr(); let best = null, bd = 4;
      for (const v of d.v) { if (Math.abs(v[0] - lat) > 0.08 || Math.abs(v[1] - lon) > 0.1) continue; const m = miles(lat, lon, v[0], v[1]); if (m < bd) { bd = m; best = v; } }
      if (!best) return null;
      const sp = Math.hypot(best[2], best[3]) * 0.0194384;
      return ["Surface current", `${sp.toFixed(1)} kn`, `toward ${compass(towards(best[2], best[3]))} · measured`];
    };
    if (!pt) {
      const hc = full ? await hfrCard() : null;
      const sw = full ? await swellHtml(lat, lon).catch(() => "") : "";
      return `<p class="cz-wx__none">No National Weather Service forecast for this spot. NWS forecasts cover the US, its territories and nearby coastal waters.</p>${sw ? sec("Wave &amp; swell forecast, 7 days", sw) : ""}${hc ? `<div class="cz-wx__cards"><div><span>${hc[0]}</span><b>${hc[1]}</b><small>${hc[2]}</small></div></div>` : ""}${full ? sec("Sun, moon &amp; fishing times", skyHtml(lat, lon)) : ""}`;
    }
    const p = pt.properties, zoneId = (p.forecastZone || "").split("/").pop(), marine = MARINE.test(zoneId), tz = p.timeZone;
    const [grid, text, zone, warn, [sst, depth], surf, hc, swell] = await Promise.all([
      nws(p.forecastGridData).catch(() => null),
      (marine ? nws(`${NWS_API}/zones/forecast/${zoneId}/forecast`) : p.forecast ? nws(p.forecast) : Promise.reject()).catch(() => null),
      marine ? nws(p.forecastZone).catch(() => null) : Promise.resolve(null),
      warnHtml(lat, lon).catch(() => ""),
      full && marine ? Promise.all([ncInfo("sea_surface_temperature:nasa_sport_sea_surface_temperature", lat, lon).then(f => f[0]?.properties?.Band1).catch(() => null), ncInfo("bluetopo:bathymetry", lat, lon).then(f => f[0]?.properties?.ELEVATION).catch(() => null)]) : [null, null],
      full && p.cwa ? surfZone(p.cwa, zoneId).catch(() => null) : null,
      full ? hfrCard().catch(() => null) : null,
      full ? swellHtml(lat, lon, tz).catch(() => "") : "",
    ]);
    if (!grid) return `<p class="cz-wx__none">The National Weather Service forecast isn't loading right now. Please try again in a minute.</p>`;
    const g = grid.properties, S = {
      ws: series(g.windSpeed), wg: series(g.windGust), wd: series(g.windDirection), wh: series(g.waveHeight),
      wp: series(g.wavePeriod), tt: series(g.temperature), pp: series(g.probabilityOfPrecipitation),
    };
    const h0 = Math.floor(Date.now() / 3600e3) * 3600e3;
    const hour = t => ({ t, ws: valAt(S.ws, t), wg: valAt(S.wg, t), wd: valAt(S.wd, t), wh: valAt(S.wh, t), wp: valAt(S.wp, t), tt: valAt(S.tt, t), pp: valAt(S.pp, t) });
    const H = Array.from({ length: 72 }, (_, i) => hour(h0 + i * 3600e3));
    const day = H.slice(0, 24), pick = (arr, k) => arr.map(h => h[k]).filter(v => v != null);
    const W = pick(day, "ws").map(v => v * 0.539957), G = pick(day, "wg").map(v => v * 0.539957), WH = pick(day, "wh").map(mFt), T = pick(day, "tt").map(cF), PP = pick(day, "pp");
    const fmt = (t, o) => new Date(t).toLocaleString([], { timeZone: tz, ...o });
    const cards = [];
    if (W.length) cards.push(["Wind", `${rng(Math.min(...W), Math.max(...W), " kn")}`, `from ${compass(day[0].wd)} now`]);
    if (G.length) cards.push(["Gusts", `${Math.round(Math.max(...G))} kn`, "highest"]);
    if (WH.length) { const i = WH.indexOf(Math.max(...WH)); cards.push(["Waves", Math.max(...WH) < 0.5 ? "Under 1 ft" : `${rng(Math.min(...WH), Math.max(...WH), " ft")}`, pick(day, "wp")[i] ? `period ${pick(day, "wp")[i]} s` : "wave height"]); }
    if (T.length) cards.push(["Air", `${rng(Math.min(...T), Math.max(...T), "°F")}`, `${rng((Math.min(...T) - 32) * 5 / 9, (Math.max(...T) - 32) * 5 / 9, "°C")}`]);
    if (PP.length) cards.push(["Rain chance", `${Math.round(Math.max(...PP))}%`, "highest"]);
    if (sst > 26 && sst < 100) cards.push(["Water temp", `${Math.round(sst)}°F`, `${Math.round((sst - 32) * 5 / 9)}°C · satellite`]);
    if (depth != null && depth < 0) cards.push(["Depth", `${Math.round(-depth * 3.28084)} ft`, `${Math.round(-depth)} m · NOAA BlueTopo`]);
    if (hc) cards.push(hc);
    const src = `<p class="cz-wx__src">National Weather Service forecast for ${lat.toFixed(2)}, ${lon.toFixed(2)} · updated ${esc(fmt(Date.parse(g.updateTime), { weekday: "short", hour: "numeric", minute: "2-digit" }))}</p>`;
    if (!full) return `${warn}<p class="cz-pop__wx"><b>Next 24 h:</b> ${cards.map(c => `${c[0].toLowerCase()} ${c[1]}`).join(" · ")}</p>`;
    const now = `<div class="cz-wx__cards">${cards.map(([a, b, c]) => `<div><span>${a}</span><b>${b}</b><small>${c}</small></div>`).join("")}</div>`;
    const blocks = [];
    for (let i = 0; i < 72; i += 6) {
      const seg = H.slice(i, i + 6), w = pick(seg, "ws").map(v => v * 0.539957), gg = pick(seg, "wg").map(v => v * 0.539957), wh = pick(seg, "wh").map(mFt), tt = pick(seg, "tt").map(cF), pp = pick(seg, "pp");
      if (!w.length && !tt.length) continue;
      blocks.push(`<tr><td>${esc(fmt(seg[0].t, { weekday: "short", hour: "numeric" }))}</td><td>${w.length ? `${rng(Math.min(...w), Math.max(...w), "")} <small>${compass(seg[0].wd)}</small>` : "–"}</td><td>${gg.length ? Math.round(Math.max(...gg)) : "–"}</td>${WH.length ? `<td>${wh.length ? (Math.max(...wh) < 0.5 ? "<1" : rng(Math.min(...wh), Math.max(...wh), "")) : "–"}</td>` : ""}<td>${tt.length ? Math.round(tt.reduce((a, b) => a + b) / tt.length) + "°" : "–"}</td><td>${pp.length ? Math.round(Math.max(...pp)) + "%" : "–"}</td></tr>`);
    }
    const table = `<table class="cz-wx__tbl"><thead><tr><th>From</th><th>Wind kn</th><th>Gust</th>${WH.length ? "<th>Waves ft</th>" : ""}<th>Air °F</th><th>Rain</th></tr></thead><tbody>${blocks.join("")}</tbody></table>`;
    const periods = (text?.properties?.periods || []).slice(0, 4);
    const txt = periods.length ? `<details class="cz-wx__text" open><summary>${marine ? `Marine forecast: ${esc(zone?.properties?.name || zoneId)}` : "Forecast in words"}</summary>${periods.map(x => `<p><b>${esc(x.name)}:</b> ${esc(x.detailedForecast)}</p>`).join("")}</details>` : "";
    const rst = p.relativeLocation?.properties?.state, rules = rst ? rulesHtml(await loadRules(), rst) : "";
    return `<div class="cz-wx">${warn}${now}${table}${txt}${src}</div>${sec("Wave &amp; swell forecast, 7 days", swell)}${sec("Surf &amp; rip currents", surfHtml(surf, zoneId))}${sec("Fishing &amp; shellfish rules here", rules)}${sec("Sun, moon &amp; fishing times", skyHtml(lat, lon, tz))}`;
  };
  /* --- nowCOAST (NOAA): map overlays and "what's at this point" queries --- */
  const NC_WMS = "https://nowcoast.noaa.gov/geoserver/ows";
  const ncInfo = (layer, lat, lon, n = 1) => fetch(`${NC_WMS}?service=WMS&version=1.3.0&request=GetFeatureInfo&layers=${layer}&query_layers=${layer}&styles=&crs=EPSG:4326&bbox=${lat - 0.005},${lon - 0.005},${lat + 0.005},${lon + 0.005}&width=3&height=3&i=1&j=1&feature_count=${n}&info_format=application/json`).then(r => r.json()).then(j => j.features || []).catch(() => []);
  const HFR_SRC = "/assets/data/metocean-hfr.json";
  let hfrP = null, hfrData = null;
  const loadHfr = () => (hfrP ||= json(HFR_SRC).catch(() => ({ v: [], regions: {} })).then(d => (hfrData = d)));
  const towards = (u, v) => (Math.atan2(u, v) / RAD + 360) % 360;

  /* --- Sun, moon and solunar times: standard low-precision astronomy formulas, accurate to a few minutes --- */
  const RAD = Math.PI / 180, OBL = RAD * 23.4397;
  const dJ = t => (t - 946728000000) / 864e5; // days since J2000.0
  const sunEq = d => { const M = RAD * (357.5291 + 0.98560028 * d), C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)), L = M + C + RAD * 102.9372 + Math.PI; return { ra: Math.atan2(Math.sin(L) * Math.cos(OBL), Math.cos(L)), dec: Math.asin(Math.sin(OBL) * Math.sin(L)), dist: 149598000 }; };
  const moonEq = d => { const L = RAD * (218.316 + 13.176396 * d), M = RAD * (134.963 + 13.064993 * d), F = RAD * (93.272 + 13.22935 * d), l = L + RAD * 6.289 * Math.sin(M), b = RAD * 5.128 * Math.sin(F); return { ra: Math.atan2(Math.sin(l) * Math.cos(OBL) - Math.tan(b) * Math.sin(OBL), Math.cos(l)), dec: Math.asin(Math.sin(b) * Math.cos(OBL) + Math.cos(b) * Math.sin(OBL) * Math.sin(l)), dist: 385001 - 20905 * Math.cos(M) }; };
  const altOf = (eq, d, lat, lon) => { const H = RAD * (280.16 + 360.9856235 * d) + RAD * lon - eq.ra, p = RAD * lat; return Math.asin(Math.sin(p) * Math.sin(eq.dec) + Math.cos(p) * Math.cos(eq.dec) * Math.cos(H)) / RAD; };
  const skyEvents = (lat, lon, t0, hours) => {
    const ev = [], step = 5 * 60e3; let ps = null, pm = null, pp = null;
    const cross = (a, b, h, t) => (a - h) * (b - h) < 0 ? t - step + step * (h - a) / (b - a) : null;
    for (let t = t0; t <= t0 + hours * 3600e3; t += step) {
      const d = dJ(t), sa = altOf(sunEq(d), d, lat, lon), ma = altOf(moonEq(d), d, lat, lon);
      if (ps != null) {
        let x;
        if ((x = cross(ps, sa, -0.833, t)) != null) ev.push({ t: x, k: sa > ps ? "sunrise" : "sunset" });
        if ((x = cross(ps, sa, -6, t)) != null) ev.push({ t: x, k: sa > ps ? "dawn" : "dusk" });
        if ((x = cross(pm, ma, 0.125, t)) != null) ev.push({ t: x, k: ma > pm ? "moonrise" : "moonset" });
        if (pp != null && pm > pp && pm >= ma) ev.push({ t: t - step, k: "moonup" });
        if (pp != null && pm < pp && pm <= ma) ev.push({ t: t - step, k: "moondown" });
      }
      pp = pm; ps = sa; pm = ma;
    }
    return ev;
  };
  const moonPhase = t => {
    const d = dJ(t), s = sunEq(d), m = moonEq(d);
    const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
    const inc = Math.atan2(s.dist * Math.sin(phi), m.dist - s.dist * Math.cos(phi));
    const ang = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
    return { frac: (1 + Math.cos(inc)) / 2, phase: 0.5 + 0.5 * inc * (ang < 0 ? -1 : 1) / Math.PI };
  };
  const PHASES = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  const skyHtml = (lat, lon, tz) => {
    const now = Date.now(), ev = skyEvents(lat, lon, now - 2 * 3600e3, 26).filter(e => e.t > now - 3600e3 && e.t < now + 24 * 3600e3);
    const o = { timeZone: tz || undefined };
    const f = t => new Date(t).toLocaleString([], { ...o, weekday: "short", hour: "numeric", minute: "2-digit" });
    const h = t => new Date(t).toLocaleTimeString([], { ...o, hour: "numeric", minute: "2-digit" });
    const next = k => ev.find(e => e.k === k && e.t > now);
    const rows = [["Sunrise", "sunrise"], ["Sunset", "sunset"], ["First light", "dawn"], ["Last light", "dusk"], ["Moonrise", "moonrise"], ["Moonset", "moonset"]].map(([a, k]) => [a, next(k)]).filter(r => r[1]).sort((a, b) => a[1].t - b[1].t);
    const mp = moonPhase(now);
    const per = ev.filter(e => e.t > now - 3600e3).flatMap(e => e.k === "moonup" || e.k === "moondown" ? [{ a: e.t - 3600e3, b: e.t + 3600e3, major: true }] : e.k === "moonrise" || e.k === "moonset" ? [{ a: e.t - 1800e3, b: e.t + 1800e3, major: false }] : []).filter(x => x.b > now).sort((x, y) => x.a - y.a);
    return `<table class="cz-wx__tbl cz-sky">${rows.map(([a, e]) => `<tr><td>${a}</td><td><b>${f(e.t)}</b></td></tr>`).join("")}<tr><td>Moon</td><td><b>${PHASES[Math.round(mp.phase * 8) % 8]}</b> · ${Math.round(mp.frac * 100)}% lit</td></tr></table>
      ${per.length ? `<p class="cz-sky__fish"><b>Solunar fishing times:</b> ${per.slice(0, 4).map(x => `${x.major ? "major" : "minor"} ${f(x.a)}–${h(x.b)}`).join(" · ")}</p>` : ""}
      <p class="cz-wx__src">Calculated for this spot, accurate to a few minutes. Solunar times are a traditional guide based on the moon, not a fish forecast.</p>`;
  };

  /* --- NWS surf zone forecast: rip current risk and surf height by beach zone --- */
  const ugcZones = line => { const out = []; let pre = ""; line.split("-").forEach(tok => { const m = /^([A-Z]{2}[CZ])?(\d{3})(?:>(\d{3}))?$/.exec(tok.trim()); if (!m) return; if (m[1]) pre = m[1]; if (!pre) return; for (let i = +m[2]; i <= +(m[3] || m[2]); i++) out.push(pre + String(i).padStart(3, "0")); }); return out; };
  const surfCache = {};
  const surfZone = (office, zoneId) => (surfCache[office] ||= (async () => {
    const latest = (await nws(`${NWS_API}/products/types/SRF/locations/${office}`).catch(() => null))?.["@graph"]?.[0];
    if (!latest || Date.now() - Date.parse(latest.issuanceTime) > 36 * 3600e3) return null;
    const txt = (await nws(latest["@id"]).catch(() => null))?.productText; if (!txt) return null;
    const segs = txt.split("$$").map(seg => {
      const lines = seg.split("\n").map(l => l.trimEnd()), i = lines.findIndex(l => /^[A-Z]{2}Z\d{3}/.test(l)); if (i < 0) return null;
      let ugc = lines[i], j = i; while (!/\d{6}-$/.test(ugc) && j + 1 < lines.length) ugc += lines[++j];
      const days = []; let cur = null;
      lines.slice(j + 1).forEach(l => {
        const pm = /^\.([A-Z][A-Z ]+?)\.\.\./.exec(l); if (pm) { cur = { name: pm[1], rip: null, surf: null }; days.push(cur); return; }
        if (!cur) return;
        const r = /^Rip Current Risk\*?\.{2,}\s*(.+?)\.?\s*$/.exec(l); if (r && /[a-z0-9]/i.test(r[1])) cur.rip = r[1];
        const sh = /^Surf Height\.{2,}\s*(.+?)\.?\s*$/.exec(l); if (sh && /[a-z0-9]/i.test(sh[1])) cur.surf = sh[1];
      });
      return { zones: ugcZones(ugc), name: (lines[j + 1] || "").replace(/-$/, ""), days: days.filter(d => d.rip || d.surf), hl: (/\.\.\.([^.]*(?:RIP CURRENT|SURF)[^.]*)\.\.\./.exec(seg) || [])[1] };
    }).filter(x => x && x.days.length);
    return segs.length ? { segs, issued: latest.issuanceTime } : null;
  })());
  const cap = t => t.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
  const riskCls = r => /high/i.test(r || "") ? "is-moderate" : /moderate/i.test(r || "") ? "is-action" : r ? "is-none" : "is-unknown";
  const surfHtml = (sz, zoneId) => {
    if (!sz) return `<p class="cz-wx__none">No surf zone forecast from the local NWS office right now. Many offices issue them only in beach season.</p>`;
    const mine = sz.segs.find(sg => sg.zones.includes(zoneId));
    const when = `<p class="cz-wx__src">NWS surf zone forecast · issued ${esc(new Date(sz.issued).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }))}</p>`;
    if (mine) return `<p class="cz-surf__name">${esc(mine.name)}</p>${mine.hl ? `<p class="cz-pop__chip is-moderate">${esc(cap(mine.hl))}</p>` : ""}<table class="cz-wx__tbl"><thead><tr><th></th><th>Rip current risk</th><th>Surf</th></tr></thead><tbody>${mine.days.slice(0, 3).map(d => `<tr><td>${esc(cap(d.name))}</td><td><span class="cz-risk ${riskCls(d.rip)}">${esc(d.rip || "–")}</span></td><td>${esc(d.surf || "–")}</td></tr>`).join("")}</tbody></table>${when}`;
    return `<p class="cz-wx__src">Beaches covered by the local NWS office, ${esc(cap(sz.segs[0].days[0].name))}:</p><table class="cz-wx__tbl"><thead><tr><th>Beach zone</th><th>Rip risk</th><th>Surf</th></tr></thead><tbody>${sz.segs.slice(0, 10).map(sg => `<tr><td class="w">${esc(sg.name)}</td><td><span class="cz-risk ${riskCls(sg.days[0].rip)}">${esc(sg.days[0].rip || "–")}</span></td><td>${esc(sg.days[0].surf || "–")}</td></tr>`).join("")}</tbody></table>${when}`;
  };

  /* --- Active NWS watches, warnings and advisories at a point (incl. marine), from nowCOAST --- */
  const warnHtml = async (lat, lon) => {
    const fs = await ncInfo("alerts:watches_warnings_advisories", lat, lon, 10), seen = new Set();
    const items = fs.map(f => f.properties).filter(p => p && p.prod_type && !seen.has(p.prod_type) && seen.add(p.prod_type));
    const w = t => t ? new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
    return items.map(p => `<p class="cz-pop__chip ${/Warning/.test(p.prod_type) ? "is-moderate" : /Watch|Advisory/.test(p.prod_type) ? "is-action" : "is-unknown"}"><b>${esc(p.prod_type)}</b>${p.onset || p.ends ? ` · ${Date.parse(p.onset) > Date.now() ? `from ${w(p.onset)} ` : ""}until ${w(p.ends || p.expiration)}` : ""}</p>`).join("");
  };

  /* --- fishing, shellfish and shark rules: official links per state (assets/data/metocean-rules.json) --- */
  const RULES_SRC = "/assets/data/metocean-rules.json", LIVE_SHELL = ["ME", "CT", "NY", "DE", "VA", "NC", "FL", "LA", "OR", "WA"];
  let rulesP = null;
  const loadRules = () => (rulesP ||= json(RULES_SRC).catch(() => ({ states: {}, federal: [] })));
  const rulesHtml = (r, st) => {
    const x = r.states[st]; if (!x) return "";
    const a = (u, t) => u ? `<li><a href="${esc(u)}" target="_blank" rel="noopener">${t} ↗</a></li>` : "";
    return `<ul class="cz-rules">${a(x.fishing, `${esc(x.name)} fishing regulations`)}${a(x.shellfish, `${esc(x.name)} shellfish areas &amp; closures`)}${a(x.sharks, "Shark safety &amp; sightings")}${(r.federal || []).filter(f => !f.states || f.states.includes(st)).map(f => a(f.url, esc(f.name))).join("")}</ul>${x.note ? `<p class="cz-wx__src">${esc(x.note)}</p>` : ""}${LIVE_SHELL.includes(st) ? `<p class="cz-wx__src">Live shellfish open/closed areas for ${esc(x.name)} are on the map: switch on "Shellfish closures".</p>` : ""}<p class="cz-wx__src">Official sources. Fishing size and bag limits are only published as web pages, so we link to them. Rules change often; always check before you fish or harvest.</p>`;
  };

  /* --- wave & wind model forecasts (NOAA WaveWatch III and GFS, served with CORS by PacIOOS ERDDAP) --- */
  const PAC = "https://pae-paha.pacioos.hawaii.edu/erddap/griddap";
  const erd = (ds, q) => fetch(`${PAC}/${ds}.json?${q.replace(/\[/g, "%5B").replace(/\]/g, "%5D")}`).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => d.table.rows);
  const lon360 = x => ((x % 360) + 360) % 360;
  const SHOT = new URLSearchParams(location.search);
  if (SHOT.get("shot")) document.documentElement.classList.add("cz-shot", ...(SHOT.get("bare") ? ["cz-bare"] : []), ...(SHOT.get("clean") ? ["cz-clean"] : []));
  const fcIso = (k = 0) => new Date(Math.floor(Date.now() / 10800e3) * 10800e3 + k * 10800e3).toISOString().slice(0, 19) + "Z";
  // Nearest WaveWatch III sea cell (within ~60 miles) and its series from `from` to the end of the forecast.
  const ww3Series = async (lat, lon, from) => {
    if (Math.abs(lat) > 77) return null;
    const L0 = lon360(lon), box = await erd("ww3_global", `Thgt[(last)][0][(${(lat - 1).toFixed(2)}):(${(lat + 1).toFixed(2)})][(${(L0 - 1).toFixed(2)}):(${(L0 + 1).toFixed(2)})]`);
    let best = null, bd = 1e9;
    for (const r of box) { if (r[4] == null) continue; const d = miles(lat, lon, r[2], r[3] > 180 ? r[3] - 360 : r[3]); if (d < bd) { bd = d; best = r; } }
    if (!best || bd > 60) return null;
    const V = ["Thgt", "Tper", "Tdir", "shgt", "sper", "sdir", "whgt", "wper", "wdir"];
    const rows = await erd("ww3_global", V.map(v => `${v}[(${from}):3:(last)][0][(${best[2]})][(${best[3]})]`).join(","));
    const R = rows.map(r => ({ t: new Date(r[0]), h: r[4], p: r[5], d: r[6], sh: r[7], sp: r[8], sd: r[9], wh: r[10], wp: r[11], wd: r[12] })).filter(r => r.h != null);
    return R.length > 3 ? { R, bd } : null;
  };
  let buoysP = null;
  const loadBuoys = () => (buoysP ||= json(BUOY_SRC).then(d => d.b.map(buoyObj)).catch(() => []));
  const buoyHist = id => json(`/assets/data/buoy/${encodeURIComponent(id)}.json`).then(d => (d.hist || []).map(r => ({ t: new Date(r[0]), h: r[1], p: r[2], d: r[3] }))).catch(() => []);
  // Buoy observations (last 48 h) and the wave model (48 h back to 7 days ahead) on the same plots, like CDIP / NDBC model-vs-buoy charts.
  const compareHtml = (R, obs, tz, who) => {
    if (!obs.length) return "";
    const M = { name: "Wave model", color: "#FCD34D", dash: true }, O = { name: who, color: "#03C0FD" };
    return compareChart([{ ...M, pts: R.map(r => ({ t: r.t, v: mFt(r.h) })) }, { ...O, pts: obs.map(o => ({ t: o.t, v: o.h == null ? null : mFt(o.h) })) }], { label: "Wave height", unit: " ft", tz })
      + compareChart([{ ...M, pts: R.map(r => ({ t: r.t, v: r.p })) }, { ...O, pts: obs.map(o => ({ t: o.t, v: o.p })) }], { label: "Peak period", unit: " s", fmt: v => v.toFixed(0), tz })
      + compareChart([{ ...M, dots: true, pts: R.map(r => ({ t: r.t, v: r.d })) }, { ...O, dots: true, pts: obs.map(o => ({ t: o.t, v: o.d })) }], { label: "Direction waves come from", dir: true, tz });
  };
  const swellHtml = async (lat, lon, tz) => {
    const w = await ww3Series(lat, lon, fcIso(-16)); if (!w) return "";
    const { R, bd } = w, fut = R.filter(r => r.t >= Date.now() - 3 * 3600e3);
    const fmt = t => t.toLocaleString([], { timeZone: tz, weekday: "short", hour: "numeric" });
    const ft = m => m == null ? "–" : mFt(m) < 0.5 ? "<1" : mFt(m).toFixed(1);
    const part = (h, p, d) => h == null || h < 0.05 ? "–" : `${ft(h)} ft <small>${p ? `${Math.round(p)} s` : ""} ${d != null ? compass(d) : ""}</small>`;
    const peak = fut.reduce((a, b) => b.h > a.h ? b : a, fut[0]);
    // nearest wave buoy within 30 miles: its observations go on the same charts (not when this IS the buoy's panel, which already shows them)
    const near = (await loadBuoys()).filter(b => b.wvht != null).map(b => [miles(lat, lon, b.lat, b.lon), b]).sort((a, b) => a[0] - b[0])[0];
    const useBuoy = near && near[0] <= 30 && near[0] > 0.5 ? near : null;
    const obs = useBuoy ? await buoyHist(useBuoy[1].id) : [];
    const charts = obs.length ? compareHtml(R, obs, tz, `Buoy ${useBuoy[1].id} (${fmtMi(useBuoy[0])} away)`)
      : compareChart([{ name: "Wave model", color: "#FCD34D", pts: R.map(r => ({ t: r.t, v: mFt(r.h) })) }], { label: "Wave height", unit: " ft", tz }) + compareChart([{ name: "Wave model", color: "#9BE7FF", pts: R.map(r => ({ t: r.t, v: r.p })) }], { label: "Peak period", unit: " s", fmt: v => v.toFixed(0), tz });
    const tbl = fut.filter((r, i) => i % 4 === 0).slice(0, 15).map(r => `<tr><td>${esc(fmt(r.t))}</td><td><b>${ft(r.h)}</b></td><td>${part(r.sh, r.sp, r.sd)}</td><td>${part(r.wh, r.wp, r.wd)}</td></tr>`).join("");
    return `<p class="cz-pop__note">Biggest ahead: <b>${ft(peak.h)} ft</b> at ${Math.round(peak.p)} s from ${compass(peak.d)}, ${esc(peak.t.toLocaleString([], { timeZone: tz, weekday: "long", hour: "numeric" }))}.</p>
      ${charts}
      <table class="cz-wx__tbl"><thead><tr><th>From</th><th>Waves ft</th><th>Swell (from)</th><th>Wind waves</th></tr></thead><tbody>${tbl}</tbody></table>
      <p class="cz-wx__src">NOAA WaveWatch III wave model (via PacIOOS), grid point ${bd < 1 ? "here" : `${fmtMi(bd)} away`}${obs.length ? `, with NOAA NDBC buoy ${esc(useBuoy[1].id)} observations` : ""}. Open-ocean model at about 30 miles resolution: waves at the beach are often smaller, and bays and sounds aren't resolved.</p>`;
  };

  /* --- small charts drawn in the page (no outbound links needed) --- */
  const miniChart = (pts, { unit = "", color = "#03C0FD", zero = false, label = "", fmt = v => v.toFixed(1), tz } = {}) => {
    pts = pts.filter(p => p.v != null && Number.isFinite(p.v)); if (pts.length < 2) return "";
    const W = 280, H = 86, m = { l: 34, r: 6, t: 14, b: 16 }, t0 = +pts[0].t, t1 = +pts[pts.length - 1].t;
    let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)); if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } if (hi - lo < 1e-6) { hi += 0.5; lo -= 0.5; }
    const x = t => m.l + (t - t0) / Math.max(1, t1 - t0) * (W - m.l - m.r), y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${x(+p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    const lab = t => new Date(t).toLocaleString([], t1 - t0 > 2.5 * 864e5 ? { timeZone: tz, month: "short", day: "numeric" } : { timeZone: tz, weekday: "short", hour: "numeric" });
    return `<figure class="cz-mini"><figcaption>${label} <b>${fmt(pts[pts.length - 1].v)}${unit}</b> now</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} chart">
      <line class="g" x1="${m.l}" x2="${W - m.r}" y1="${y(hi)}" y2="${y(hi)}"/><line class="g" x1="${m.l}" x2="${W - m.r}" y1="${y(lo)}" y2="${y(lo)}"/>${zero ? `<line class="z" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>` : ""}
      <text x="${m.l - 4}" y="${y(hi) + 4}" text-anchor="end">${fmt(hi)}</text><text x="${m.l - 4}" y="${y(lo) + 4}" text-anchor="end">${fmt(lo)}</text>
      <text x="${m.l}" y="${H - 3}">${lab(t0)}</text><text x="${W - m.r}" y="${H - 3}" text-anchor="end">${lab(t1)}</text>
      <path d="${d}" style="stroke:${color}"/></svg></figure>`;
  };
  const compareChart = (series, { unit = "", label = "", fmt = v => v.toFixed(1), tz, dir = false } = {}) => {
    series = series.map(x => ({ ...x, pts: x.pts.filter(p => p.v != null && Number.isFinite(p.v)) })).filter(x => x.pts.length > 1);
    if (!series.length) return "";
    const W = 300, H = 120, m = { l: 34, r: 8, t: 8, b: 16 }, all = series.flatMap(x => x.pts);
    const t0 = Math.min(...all.map(p => +p.t)), t1 = Math.max(...all.map(p => +p.t));
    let lo = dir ? 0 : Math.min(0, ...all.map(p => p.v)), hi = dir ? 360 : Math.max(...all.map(p => p.v)) * 1.08; if (hi - lo < 1e-6) hi = lo + 1;
    const x = t => m.l + (t - t0) / Math.max(1, t1 - t0) * (W - m.l - m.r), y = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
    const now = Date.now(), days = [];
    for (let d = new Date(t0); d <= t1; d = new Date(+d + 864e5)) { const md = new Date(new Date(d).toLocaleString("en-US", { timeZone: tz })); const shift = d - md; const mid = new Date(md.getFullYear(), md.getMonth(), md.getDate()); const tt = +mid + shift; if (tt > t0 && tt < t1) days.push(tt); }
    const grid = days.map(t => `<line class="g" x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${m.t}" y2="${H - m.b}"/><text x="${(x(t) + 2).toFixed(1)}" y="${H - 4}">${new Date(t).toLocaleDateString([], { timeZone: tz, weekday: "short" })}</text>`).join("");
    const yt = dir ? [[0, "N"], [90, "E"], [180, "S"], [270, "W"], [360, "N"]] : [[hi / 1.08, fmt(hi / 1.08)], [(hi / 1.08 + lo) / 2, fmt((hi / 1.08 + lo) / 2)], [lo, fmt(lo)]];
    const ylab = yt.map(([v, t]) => `<line class="g" x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${m.l - 4}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${t}</text>`).join("");
    const draw = sr => sr.dots ? sr.pts.map(p => `<circle cx="${x(+p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="1.6" fill="${sr.color}"/>`).join("")
      : `<path d="${sr.pts.map((p, i) => `${i && +p.t - +sr.pts[i - 1].t < 7 * 3600e3 ? "L" : "M"}${x(+p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("")}" style="stroke:${sr.color}${sr.dash ? ";stroke-dasharray:4 3" : ""}"/>`;
    const nowL = now > t0 && now < t1 ? `<line class="now" x1="${x(now).toFixed(1)}" x2="${x(now).toFixed(1)}" y1="${m.t}" y2="${H - m.b}"/><text class="now" x="${(x(now) + 2).toFixed(1)}" y="${m.t + 8}">now</text>` : "";
    const key = series.map(sr => `<i style="background:${sr.color}"></i>${esc(sr.name)}`).join(" ");
    return `<figure class="cz-mini cz-cmp"><figcaption>${label}${unit ? ` (${unit.trim()})` : ""} <span class="cz-cmp__key">${key}</span></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}: ${series.map(sr => sr.name).join(" and ")}">${ylab}${grid}${nowL}${series.map(draw).join("")}</svg></figure>`;
  };
  // Directional wave spectrum from NDBC Fourier coefficients: D(f,θ) = S(f)/π · (½ + r1·cos(θ−α1) + r2·cos(2(θ−α2)))
  const specPlot = sp => {
    const N = sp.f.length, fmax = 0.35, fmin = 0.04, R = 112, C = 130, rows = [];
    let peak = 0;
    for (let i = 0; i < N; i++) {
      const f = sp.f[i], S = sp.s[i]; if (f < fmin || f > fmax || S == null || sp.a1[i] == null) continue;
      const row = [];
      for (let k = 0; k < 72; k++) {
        const th = k * 5 * RAD, v = Math.max(0, S / Math.PI * (0.5 + (sp.r1[i] || 0) * Math.cos(th - sp.a1[i] * RAD) + (sp.r2[i] || 0) * Math.cos(2 * (th - (sp.a2[i] ?? 0) * RAD))));
        row.push(v); peak = Math.max(peak, v);
      }
      rows.push({ f, df: i + 1 < N ? sp.f[i + 1] - f : f - sp.f[i - 1], row });
    }
    if (!rows.length || !peak) return "";
    const col = v => { const q = Math.sqrt(v / peak); if (q < 0.18) return null; const h = 220 - q * 220; return `hsl(${h.toFixed(0)},85%,${(35 + q * 25).toFixed(0)}%)`; };
    const rad = f => (f - fmin) / (fmax - fmin) * R; // long-period swell near the centre
    let cells = "";
    rows.forEach(({ f, df, row }) => row.forEach((v, k) => {
      const c = col(v); if (!c) return;
      const r0 = rad(f - df / 2), r1 = rad(f + df / 2), a0 = (k * 5 - 2.5) * RAD, a1 = (k * 5 + 2.5) * RAD;
      const P = (r, a) => `${(C + r * Math.sin(a)).toFixed(1)},${(C - r * Math.cos(a)).toFixed(1)}`;
      cells += `<path d="M${P(Math.max(0, r0), a0)}L${P(r1, a0)}A${r1.toFixed(1)},${r1.toFixed(1)} 0 0 1 ${P(r1, a1)}L${P(Math.max(0, r0), a1)}Z" fill="${c}"/>`;
    }));
    const ring = per => { const r = rad(1 / per); return r > 0 && r <= R ? `<circle cx="${C}" cy="${C}" r="${r.toFixed(1)}"/><text x="${C + 3}" y="${(C - r + 11).toFixed(1)}">${per}s</text>` : ""; };
    return `<figure class="cz-spec"><figcaption>Directional wave spectrum: which way waves come from (N is up) and how long their period is. Long swell sits near the centre.</figcaption>
      <svg viewBox="0 0 260 260" role="img" aria-label="Directional wave spectrum">${cells}<g class="cz-spec__grid">${[20, 12, 8, 5, 3].map(ring).join("")}<line x1="${C}" y1="${C - R}" x2="${C}" y2="${C + R}"/><line x1="${C - R}" y1="${C}" x2="${C + R}" y2="${C}"/></g>
      <g class="cz-spec__lab"><text x="${C}" y="8" text-anchor="middle">N</text><text x="${C + R + 6}" y="${C + 4}">E</text><text x="${C}" y="258" text-anchor="middle">S</text><text x="${C - R - 6}" y="${C + 4}" text-anchor="end">W</text></g></svg></figure>`;
  };
  const spec1d = sp => {
    const pts = sp.f.map((f, i) => ({ f, s: sp.s[i] })).filter(p => p.s != null && p.f >= 0.04 && p.f <= 0.4);
    if (pts.length < 3) return "";
    const W = 280, H = 90, m = { l: 8, r: 6, t: 10, b: 16 }, smax = Math.max(...pts.map(p => p.s)) || 1;
    const x = f => m.l + (Math.log(1 / f) - Math.log(2.5)) / (Math.log(25) - Math.log(2.5)) * (W - m.l - m.r); // period axis, log
    const y = v => m.t + (1 - v / smax) * (H - m.t - m.b);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${(W - x(p.f)).toFixed(1)},${y(p.s).toFixed(1)}`).join("");
    const tick = per => `<text x="${(W - x(1 / per)).toFixed(1)}" y="${H - 3}" text-anchor="middle">${per}s</text>`;
    return `<figure class="cz-mini"><figcaption>Wave energy by period (swell on the right)</figcaption><svg viewBox="0 0 ${W} ${H}"><path d="${d}" style="stroke:#FCD34D"/>${[3, 5, 8, 12, 20].map(tick).join("")}</svg></figure>`;
  };
  const buoyDetail = async b => {
    const d = await json(`/assets/data/buoy/${encodeURIComponent(b.id)}.json`).catch(() => null);
    if (!d) return "";
    const H = (d.hist || []).map(r => ({ t: new Date(r[0]), wvht: r[1], dpd: r[2], mwd: r[3], wspd: r[4], gst: r[5], wtmp: r[7], atmp: r[8], pres: r[9] }));
    const ser = (k, f) => H.map(h => ({ t: h.t, v: h[k] == null ? null : f(h[k]) }));
    let out = "";
    if (d.split) {
      const sp = d.split, row = (a, h, p, dir) => h != null ? `<tr><td>${a}</td><td><b>${mFt(h).toFixed(1)} ft</b> (${h.toFixed(1)} m)${p ? ` · ${p.toFixed(0)} s` : ""}${dir && dir !== "MM" ? ` from ${esc(dir)}` : ""}</td></tr>` : "";
      out += `<table>${row("Swell", sp.swh, sp.swp, sp.swd)}${row("Wind waves", sp.wwh, sp.wwp, sp.wwd)}${sp.steep && sp.steep !== "mm" ? `<tr><td>Steepness</td><td>${esc(sp.steep.replace(/_/g, " "))}</td></tr>` : ""}</table>`;
    }
    if (d.spec) out += specPlot(d.spec) + spec1d(d.spec);
    const w = H.some(h => h.wvht != null) ? await ww3Series(b.lat, b.lon, fcIso(-16)).catch(() => null) : null;
    const obs = H.map(h => ({ t: h.t, h: h.wvht, p: h.dpd, d: h.mwd }));
    out += w ? `<p class="cz-pop__note">Buoy observations (solid) against the NOAA WaveWatch III wave model (dashed), 2 days back and 7 days ahead.</p>${compareHtml(w.R, obs, undefined, `Buoy ${b.id}`)}`
      : miniChart(ser("wvht", mFt), { label: "Wave height, 48 h", unit: " ft" }) + miniChart(ser("dpd", v => v), { label: "Dominant period", unit: " s", fmt: v => v.toFixed(0), color: "#9BE7FF" });
    out += miniChart(ser("wspd", kn), { label: "Wind", unit: " kn", fmt: v => v.toFixed(0), color: "#FFFFFF" }) + miniChart(ser("gst", kn), { label: "Gusts", unit: " kn", fmt: v => v.toFixed(0), color: "#F08A24" })
      + miniChart(ser("wtmp", cF), { label: "Water temperature", unit: "°F", fmt: v => v.toFixed(0), color: "#2E9E5B" }) + miniChart(ser("pres", v => v), { label: "Pressure", unit: " hPa", fmt: v => v.toFixed(0), color: "#C084FC" });
    return out;
  };

  const buoyRows = b => {
    const r = [];
    if (b.wvht != null) r.push(["Waves", `<b>${mFt(b.wvht).toFixed(1)} ft</b> (${b.wvht.toFixed(1)} m)${b.dpd ? ` · ${Math.round(b.dpd)} s` : ""}${b.mwd != null ? ` from ${compass(b.mwd)}` : ""}`]);
    if (b.wspd != null) r.push(["Wind", `<b>${Math.round(kn(b.wspd))} kn</b>${b.wdir != null ? ` from ${compass(b.wdir)}` : ""}${b.gst != null ? ` · gusts ${Math.round(kn(b.gst))} kn` : ""}`]);
    if (b.wtmp != null) r.push(["Water", `<b>${Math.round(cF(b.wtmp))}°F</b> (${b.wtmp.toFixed(1)}°C)`]);
    if (b.atmp != null) r.push(["Air", `<b>${Math.round(cF(b.atmp))}°F</b> (${b.atmp.toFixed(1)}°C)`]);
    if (b.pres != null) r.push(["Pressure", `${b.pres.toFixed(0)} hPa`]);
    return r;
  };

  /* ================= Finder + map ================= */
  const finder = $("#coast-finder");
  if (finder) {
    const q = $("#cz-q"), list = $("#cz-results"), msg = $("#cz-msg"), near = $("#cz-near");
    let whaleCount = 0, live = [], tides = [], usgs = [], buoys = [], curs = [], storms = [], glk = [], slt = {}, wq = {}, map, wxPin, overlay = () => {}, layers = {}, status = { s: {}, lids: {} }, markers = {};
    const item = (s, extra = "") => s.usgs
      ? `<li><a href="#cz-map" data-key="${esc(keyOf(s))}"><b>${esc(s.name)}</b><span>${esc(stateName(s.st))}${extra}</span><em class="u">USGS live gauge${wq[s.id] ? " · water quality" : ""}</em></a></li>`
      : s.buoy || s.cur || s.gl
      ? `<li><a href="#cz-map" data-key="${esc(keyOf(s))}"><b>${esc(s.name)}</b><span>${s.gl ? esc(stateName(s.st)) : s.buoy ? `Buoy ${esc(s.id)}` : "Tidal current"}${extra}</span><em class="${s.buoy ? "b" : "c"}">${s.gl ? "Great Lakes water level" : s.buoy ? "Waves, wind, water temperature" : "Current prediction"}</em></a></li>`
      : `<li><a href="${stationUrl(s.id)}"><b>${esc(s.name)}</b><span>${esc(stateName(s.st))}${extra}</span><em class="${s.tideOnly ? "t" : s.minor == null ? "l" : "f"}">${s.tideOnly ? "Tide forecast" : s.minor == null ? "NOAA live gauge" : "NOAA live gauge · flood forecast"}</em></a></li>`;
    const renderAll = () => {
      const by = {};
      live.forEach(s => (by[stateName(s.st)] ||= []).push(s));
      list.className = "cz-results cz-results--all";
      list.innerHTML = Object.keys(by).sort().map(st => `<li class="cz-group"><h3>${esc(st)}</h3><ul>${by[st].map(s => `<li><a href="${stationUrl(s.id)}">${esc(s.name)}</a></li>`).join("")}</ul></li>`).join("");
      msg.textContent = `All ${live.length} NOAA live gauges, by state. Search to include ${usgs.length} USGS gauges and ${tides.length.toLocaleString()} tide forecast points too.`;
    };
    const search = () => {
      const t = q.value.trim().toLowerCase();
      if (!t) return renderAll();
      const hits = [...live, ...glk, ...usgs, ...buoys, ...curs, ...tides].filter(s => `${s.name} ${s.st} ${stateName(s.st)} ${s.id}`.toLowerCase().includes(t));
      list.className = "cz-results";
      list.innerHTML = hits.slice(0, 60).map(s => item(s)).join("");
      msg.textContent = hits.length ? `${hits.length} place${hits.length === 1 ? "" : "s"} match “${q.value.trim()}”${hits.length > 60 ? ", showing the first 60" : ""}.` : "Nothing by that name. Try your state, or use your location.";
      if (map && hits.length && hits.length <= 60) map.fitBounds(hits.map(s => [s.lat, s.lon]), { maxZoom: 11, padding: [30, 30] });
    };
    near.addEventListener("click", () => {
      if (!navigator.geolocation) { msg.textContent = "Your browser can't share its location. Search by name instead."; return; }
      msg.textContent = "Finding your location…";
      navigator.geolocation.getCurrentPosition(p => {
        const { latitude: la, longitude: lo } = p.coords;
        const nl = nearest(live, la, lo).slice(0, 3), nu = nearest(usgs, la, lo).slice(0, 3), nt = nearest(tides, la, lo).slice(0, 4), nb = nearest(buoys, la, lo).slice(0, 3), nc = nearest(curs, la, lo).slice(0, 3);
        const all = [...nl, ...nu, ...nb, ...nc, ...nt].sort((a, b) => a[0] - b[0]);
        list.className = "cz-results";
        list.innerHTML = all.map(([d, s]) => item(s, ` · ${fmtMi(d)} away`)).join("");
        msg.textContent = nl[0][0] > 150 ? "The nearest NOAA stations are far from you, so they may not match your local water." : "Closest places to you:";
        q.value = "";
        if (map) { map.setView([la, lo], 10); L.circleMarker([la, lo], { radius: 8, color: "#041E42", weight: 3, fillColor: "#FCD34D", fillOpacity: 1 }).addTo(map).bindTooltip("You are here"); }
      }, () => { msg.textContent = "Location not shared. Search by town or state instead."; }, { timeout: 10000 });
    });
    q.addEventListener("input", search);
    list.addEventListener("click", e => { // buoys and currents open on the map
      const a = e.target.closest("a[data-key]"); if (!a || !map) return;
      e.preventDefault(); const m = markers[a.dataset.key]; if (!m) return;
      $("#cz-map").scrollIntoView({ behavior: "smooth", block: "center" });
      map.setView(m.getLatLng(), Math.max(map.getZoom(), 10)); openPopup(m, m._cz);
    });

    /* --- flood status (snapshot from tools/update_coast_status.py, refreshed live when zoomed in) --- */
    const CAT = { none: "No flooding expected", action: "Near flood level", minor: "Minor flooding", moderate: "Moderate flooding", major: "Major flooding", unknown: "No flood levels" };
    const RANK = { unknown: 0, none: 1, action: 2, minor: 3, moderate: 4, major: 5 };
    const NWPS_CAT = { no_flooding: "none", action: "action", minor: "minor", moderate: "moderate", major: "major" };
    const keyOf = s => s.gl ? `gl:${s.id}` : s.usgs ? `usgs:${s.id}` : s.buoy ? `buoy:${s.id}` : s.cur ? `cur:${s.id}` : s.tideOnly ? `tide:${s.id}` : s.id;
    const stOf = s => status.s[keyOf(s)];
    const when = iso => iso ? new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
    const statusLine = s => {
      const st = stOf(s);
      if (!st) return s.usgs ? `<p class="cz-pop__chip is-unknown">No NWS flood levels for this gauge</p>` : "";
      const nowTxt = RANK[st.now] >= 3 ? `<b>${CAT[st.now]} now.</b> ` : "";
      const fc = st.c === "none" ? "No flooding expected in the next days" : `${CAT[st.c]}${st.t ? ` possible around ${when(st.t)}` : ""}`;
      return `<p class="cz-pop__chip is-${RANK[st.now] > RANK[st.c] ? st.now : st.c}">${nowTxt}${fc}</p><p class="cz-pop__src">${st.src === "nws" ? "National Weather Service forecast" : "TeriLabs estimate: tide forecast + current surge"}</p>`;
    };
    // buoy colour = magnitude on the RdBu scale: wave height 0–20 ft (or wind 0–40 kn where a buoy has no wave sensor); gauges are coloured by flood category
    const RB = [[5, 48, 97], [33, 102, 172], [67, 147, 195], [146, 197, 222], [209, 229, 240], [247, 247, 247], [253, 219, 199], [244, 165, 130], [214, 96, 77], [178, 24, 43], [103, 0, 31]];
    const rbAt = t => { t = Math.max(0, Math.min(1, t)) * 10; const i = Math.min(9, Math.floor(t)), f = t - i; return `rgb(${[0, 1, 2].map(j => Math.round(RB[i][j] + (RB[i + 1][j] - RB[i][j]) * f))})`; };
    const magColor = s => {
      if (!s.t || Date.now() - Date.parse(s.t) > 6 * 36e5) return null; // stale readings keep the plain style
      if (s.wvht != null) return rbAt(mFt(s.wvht) / 20);
      if (s.wspd != null) return rbAt(kn(s.wspd) / 40);
      return null;
    };
    const iconFor = s => {
      const HIT = matchMedia("(pointer: coarse)").matches ? 28 : 20; // click/tap target; the visible dot stays small
      if (s.buoy) { const c = magColor(s); return L.divIcon({ className: "cz-m cz-m--hit", iconSize: [HIT, HIT], html: `<i class="cz-m__d dm${s.wvht != null ? " has-waves" : ""}" style="width:9px;height:9px${c ? `;background:${c};border-color:#fff` : ""}"></i>` }); }
      const st = stOf(s), c = st ? (RANK[st.now] > RANK[st.c] ? st.now : st.c) : "unknown", hot = st && RANK[st.now] >= 3;
      const size = s.usgs ? 8 : 9;
      return L.divIcon({ className: "cz-m cz-m--hit", iconSize: [HIT, HIT], html: `<i class="cz-m__d ${s.usgs ? "sq" : "ci"} is-${c}${hot ? " is-now" : ""}" style="width:${size}px;height:${size}px"></i>` });
    };
    const recolor = key => { const m = markers[key]; if (m) { m.setIcon(iconFor(m._cz)); clearTimeout(recolor.t); recolor.t = setTimeout(() => { fillInView(); if ($("#cz-avail")) fillHome(); }, 300); } };
    const fetched = new Set();
    let liveTimer;
    const refreshLive = () => { // live NWS categories for the area on screen, only when zoomed in
      clearTimeout(liveTimer);
      liveTimer = setTimeout(async () => {
        if (!map || map.getZoom() < 8) return;
        const b = map.getBounds().pad(0.1), k = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(1)).join(",");
        if (fetched.has(k)) return; fetched.add(k);
        const lidKey = {}; Object.entries(status.lids || {}).forEach(([key, lid]) => (lidKey[lid] = key));
        try {
          const r = await fetch(`${NWPS}?bbox.xmin=${b.getWest()}&bbox.ymin=${b.getSouth()}&bbox.xmax=${b.getEast()}&bbox.ymax=${b.getNorth()}&srid=EPSG_4326`).then(r => r.ok ? r.json() : null);
          (r?.gauges || []).forEach(g => {
            let key = lidKey[g.lid];
            if (!key) { // match by location: an NWS gauge within ~300 m of one of our markers
              const hit = Object.entries(markers).find(([, m]) => miles(g.latitude, g.longitude, m._cz.lat, m._cz.lon) < 0.19);
              if (!hit) return; key = hit[0];
            }
            const o = NWPS_CAT[g.status.observed.floodCategory], f = NWPS_CAT[g.status.forecast.floodCategory];
            if (!o && !f) return;
            const cur = status.s[key] || (status.s[key] = { c: "none", now: "none", src: "nws" });
            if (key.startsWith("usgs:")) { cur.c = f || o; cur.t = f ? g.status.forecast.validTime : null; cur.now = o || "none"; cur.src = "nws"; }
            else { if (f && RANK[f] > RANK[cur.c]) { cur.c = f; cur.t = g.status.forecast.validTime; cur.src = "nws"; } if (o && RANK[o] > RANK[cur.now]) cur.now = o; }
            recolor(key);
          });
          const up = $("#cz-updated"); if (up) up.textContent = `Status updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} (live for this area)`;
        } catch {}
      }, 700);
    };

    /* --- popups: fetched only when a dot is clicked --- */
    const popupLive = async s => {
      const now = stationNow(s);
      const [hilo, wl] = await Promise.all([
        get(s.id, { product: "predictions", datum: "MLLW", interval: "hilo", begin_date: ymd(now), range: "168" }),
        get(s.id, { product: "water_level", datum: "MLLW", date: "latest" }),
      ]);
      const H = (hilo.predictions || []).map(p => ({ t: wall(p.t), v: +p.v, type: p.type })).filter(h => h.t > now);
      const highs = H.filter(h => h.type === "H");
      const nextH = highs[0], top = highs.reduce((a, b) => (!a || b.v > a.v ? b : a), null);
      const o = wl.data?.[0], ago = o ? Math.round((now - wall(o.t)) / 60e3) : null;
      let rows = "";
      if (o && ago < 180) rows += `<tr><td>Water now</td><td><b>${ft(+o.v)}</b> · ${ago < 60 ? `${ago} min ago` : `${Math.round(ago / 60)} h ago`}</td></tr>`;
      if (nextH) rows += `<tr><td>Next high</td><td><b>${fTime(nextH.t)}</b> ${fDay(nextH.t)} · ${ft(nextH.v)}</td></tr>`;
      let chip = statusLine(s);
      if (!chip && top && s.minor != null) {
        const c = classify(top.v, s);
        chip = `<p class="cz-pop__chip ${c.cls}">${c.k === "ok" ? `Tides stay ${ft(s.minor - top.v)} below flood level this week` : `Tide reaches ${c.label.toLowerCase()} ${fDay(top.t)}`}</p>`;
      }
      if (!chip && s.minor == null) chip = `<p class="cz-pop__chip is-unknown">No official flood levels at this gauge</p>`;
      return `<table>${rows}</table>${chip}${slt[s.id] ? `<p class="cz-pop__note">${sltLine(slt[s.id])}</p>` : ""}`;
    };
    const popupTide = async s => {
      const now = stationNow(s);
      const hilo = await get(s.id, { product: "predictions", datum: "MLLW", interval: "hilo", begin_date: ymd(now), range: "48" });
      const H = (hilo.predictions || []).map(p => ({ t: wall(p.t), v: +p.v, type: p.type })).filter(h => h.t > now);
      const nh = H.find(h => h.type === "H"), nl = H.find(h => h.type === "L");
      const [d, g] = nearest(live, s.lat, s.lon)[0];
      return `<table>${nh ? `<tr><td>Next high</td><td><b>${fTime(nh.t)}</b> ${fDay(nh.t)} · ${ft(nh.v)}</td></tr>` : ""}${nl ? `<tr><td>Next low</td><td><b>${fTime(nl.t)}</b> ${fDay(nl.t)} · ${ft(nl.v)}</td></tr>` : ""}</table>
        <p class="cz-pop__note">Forecast point, no live gauge. Nearest live gauge: <a href="${stationUrl(g.id)}">${esc(g.name)}</a> (${fmtMi(d)}).</p>`;
    };
    const popupUsgs = async s => {
      const r = await fetch(`${USGS_API}/continuous/items?f=json&monitoring_location_id=USGS-${encodeURIComponent(s.id)}&parameter_code=${s.pc}&time=P7D&limit=5000&properties=time,value`).then(r => r.json()).catch(() => ({}));
      const pts = (r.features || []).map(f => ({ t: new Date(f.properties.time), v: parseFloat(f.properties.value) })).filter(p => Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
      if (!pts.length) return `<p class="cz-pop__note">No reading in the last 24 hours.</p>`;
      const last = pts[pts.length - 1], hourAgo = pts.find(p => p.t >= new Date(last.t - 3600e3)) || pts[0];
      const ago = Math.round((Date.now() - last.t) / 60e3), d = last.v - hourAgo.v;
      const trend = Math.abs(d) < 0.05 ? "steady" : d > 0 ? `rising ${d.toFixed(1)} ft/h` : `falling ${Math.abs(d).toFixed(1)} ft/h`;
      const day = pts.filter(p => p.t >= new Date(last.t - 864e5)), lo = Math.min(...day.map(p => p.v)), hi = Math.max(...day.map(p => p.v)), t0 = pts[0].t, t1 = last.t, W = 250, H = 44;
      const path = pts.map((p, i) => `${i ? "L" : "M"}${((p.t - t0) / Math.max(1, t1 - t0) * W).toFixed(1)},${(H - 3 - (p.v - lo) / Math.max(0.01, hi - lo) * (H - 6)).toFixed(1)}`).join("");
      const q = wq[s.id] || {}, wqRows = Object.keys(WQ_LABEL).filter(k => q[k]).map(k => `<tr><td>${WQ_LABEL[k]}</td><td>${wqFmt(k, q[k][0])}</td></tr>`).join("");
      return `${statusLine(s)}<table><tr><td>Water now</td><td><b>${ft(last.v)}</b> · ${ago < 60 ? `${ago} min ago` : `${Math.round(ago / 60)} h ago`}</td></tr><tr><td>Trend</td><td>${trend}</td></tr><tr><td>Last 24 h</td><td>${ft(lo)} to ${ft(hi)}</td></tr>${wqRows}</table>
        ${miniChart(pts.filter((p, i) => i % 3 === 0 || i === pts.length - 1), { label: "Water level, 7 days", unit: " ft" })}
        <p class="cz-pop__note">Height is ${s.datum === "gauge datum" ? "above this gauge's own zero, so it can't be compared with tide tables" : `in feet above ${esc(s.datum)}`}. Data: USGS, provisional.</p>`;
    };
    /* --- side panel (desktop): overview of what's available, gauges in view, details of the clicked dot --- */
    const side = $("#cz-side"), wide = () => window.matchMedia("(min-width: 900px)").matches;
    const sideHome = side ? side.innerHTML : "";
    const markFor = s => { if (s.buoy) return `<i class="cz-m__d dm"></i>`; if (s.cur) return `<i class="cz-key__cur"></i>`; const st = stOf(s), c = st ? (RANK[st.now] > RANK[st.c] ? st.now : st.c) : "unknown"; return `<i class="cz-m__d ${s.usgs ? "sq" : "ci"} is-${c}"></i>`; };
    const fillHome = () => {
      const av = $("#cz-avail"); if (!av) return;
      const withLv = live.filter(s => s.minor != null).length, counts = {};
      [...live, ...usgs].forEach(s => { const st = stOf(s); if (st) { const c = RANK[st.now] > RANK[st.c] ? st.now : st.c; counts[c] = (counts[c] || 0) + 1; } });
      const flagged = ["action", "minor", "moderate", "major"].reduce((n, c) => n + (counts[c] || 0), 0);
      av.innerHTML = `
        <li><i class="cz-m__d ci is-none"></i><div><b>${withLv} NOAA tide gauges with flood forecasts</b><span>Live water level, 7-day high tides and surge, checked against official flood levels.</span></div></li>
        <li><i class="cz-m__d ci is-unknown"></i><div><b>${live.length - withLv} more NOAA tide gauges</b><span>Live water level and tides. No official flood levels set yet.</span></div></li>
        <li><i class="cz-m__d sq is-none"></i><div><b>${usgs.length} USGS gauges</b><span>Bays, harbours and tidal rivers, every 5–15 minutes. ${Object.keys(wq).length} also measure water quality: temperature, salinity, oxygen, turbidity, pH or chlorophyll.</span></div></li>
        <li><i class="cz-m__d ci is-unknown"></i><div><b>${glk.length} Great Lakes water level gauges</b><span>Lake level and 24-hour change. Buoys, forecasts and warnings cover the lakes too.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--whale"></i><div><b>Right whale speed zones</b><span>Seasonal and live "Slow Zones" from NOAA Fisheries, Maine to Georgia. Switch on "Whale speed zones" below the map.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--fc"></i><div><b>Wind &amp; wave forecast maps, 7 days</b><span>NOAA's GFS and WaveWatch III models, with a time slider. Click any sea spot for its swell forecast: height, period and direction, day by day.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--depth"></i><div><b>Water depth &amp; lightning</b><span>NOAA's BlueTopo seabed depth for US waters (click a sea spot for the depth there) and live lightning strikes, updated every 15 minutes.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--slr"></i><div><b>Sea level rise &amp; ice</b><span>NOAA maps of what floods at high tide with 1 to 10 ft more sea level, down to street level, and daily satellite ice cover for the Great Lakes and Alaska.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--fish"></i><div><b>Fishing charts</b><span>Temperature breaks (where water temperature changes fastest) and satellite chlorophyll, the two things offshore anglers look for. Switch them on below the map.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--shell"></i><div><b>Shellfish closures</b><span>Live open/closed status of harvest areas from 10 states: ME, CT, NY, DE, VA, NC, FL, LA, OR and WA. Switch on "Shellfish closures" below the map.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--hab"></i><div><b>Red tide (Florida)</b><span>Latest FWC water samples and NOAA's breathing-irritation forecast for beaches. Switch on "Red tide" below the map.</span></div></li>
        <li><i class="cz-side__ov cz-side__ov--ship"></i><div><b>Ship traffic</b><span>Where vessels went in 2025, from AIS transponders: shipping lanes, ferry routes, fishing grounds. Live ship positions need a paid feed, so they're not shown.</span></div></li>
        <li><i class="cz-side__alert cz-side__alert--ok">i</i><div><b>Beach water quality</b><span>There's no national live feed yet. Check your state's beach program via <a href="https://www.epa.gov/beaches/find-information-about-your-beach" target="_blank" rel="noopener">EPA's beach finder</a>.</span></div></li>
        <li><i class="cz-side__alert cz-side__alert--ok">↑</i><div><b>Sea level rise at ${Object.keys(slt).length} stations</b><span>NOAA's long-term trend, shown on each tide gauge.</span></div></li>
        <li><i class="cz-m__d dm"></i><div><b>${buoys.length} buoys and weather stations</b><span>${buoys.filter(b => b.wvht != null).length} measure waves; most also report wind, gusts, water and air temperature. Worldwide.</span></div></li>
        <li><i class="cz-key__cur"></i><div><b>${curs.length.toLocaleString()} tidal current predictions</b><span>Next slack water and the strongest flood and ebb in channels and harbours. Zoom in to see them.</span></div></li>
        <li><i class="cz-side__alert cz-side__alert--wx">+</i><div><b>Weather &amp; sea forecast anywhere</b><span>Click any spot: wind, gusts, waves, rain, warnings, satellite water temperature, surf and rip current risk, sun and moon times and fishing times.</span></div></li>
        <li><i class="cz-side__ov"></i><div><b>Map overlays</b><span>NWS warnings, rain radar, clouds, sea surface temperature, measured and forecast surface currents, hurricanes. Switch them on below the map.</span></div></li>
        <li><i class="cz-side__alert ${storms.length ? "" : "cz-side__alert--ok"}">⌁</i><div><b>Hurricanes</b><span>${storms.length ? `Active now: ${storms.map(t => esc(`${t.type === "HU" ? "Hurricane" : t.type === "TS" ? "Tropical Storm" : "Storm"} ${t.name}`)).join(", ")}. Cone and warnings are on the map.` : "No active tropical storms right now. When there are, the forecast cone, track and storm surge map appear here."}</span></div></li>
        <li><i class="cz-key__tp"></i><div><b>${tides.length.toLocaleString()} tide forecast points</b><span>High and low tides for harbours, bays and beaches. Zoom in to see them.</span></div></li>
        <li><i class="cz-side__alert">!</i><div><b>NWS coastal flood alerts</b><span>Shown on every station page when they are in effect.</span></div></li>
        <li class="cz-avail__now"><div><b>Right now:</b> ${flagged ? `${flagged} gauge${flagged === 1 ? "" : "s"} at or near flood level` : "no gauge is near flood level"}, ${(counts.none || 0)} clear.</div></li>`;
    };
    const fillInView = () => {
      const ul = $("#cz-inview"); if (!ul || !map || !$("#cz-inview").isConnected) return;
      const b = map.getBounds();
      const vis = [...(map.hasLayer(layers.noaa) ? [...live, ...glk] : []), ...(map.hasLayer(layers.usgs) ? usgs : []), ...(map.hasLayer(layers.buoy) ? buoys : [])].filter(s => b.contains([s.lat, s.lon]));
      const rank = s => { const st = stOf(s); return st ? Math.max(RANK[st.now], RANK[st.c]) : 0; };
      vis.sort((a, c) => rank(c) - rank(a) || a.name.localeCompare(c.name));
      $("#cz-inview-h").textContent = vis.length ? `${vis.length} station${vis.length === 1 ? "" : "s"} in view${vis.length > 40 ? ", most urgent first" : ""}` : "No stations in view. Zoom out or move the map.";
      ul.innerHTML = vis.slice(0, 40).map(s => `<li><button type="button" data-key="${esc(keyOf(s))}">${markFor(s)}<span>${esc(s.name)}</span><small>${s.buoy ? (s.wvht != null ? `${mFt(s.wvht).toFixed(1)} ft` : s.wspd != null ? `${Math.round(kn(s.wspd))} kn` : "") : esc(s.st)}</small></button></li>`).join("");
    };
    const showHome = () => {
      if (!side) return;
      side.innerHTML = sideHome; side.scrollTop = 0; fillHome(); fillInView();
      document.querySelectorAll(".cz-pin-sel").forEach(e => e.classList.remove("cz-pin-sel"));
    };
    // Open anything by key: a station/buoy/current marker, "wx:lat,lon" (forecast point) or "over:layer:lat,lon,zoom" (overlay demo).
    const go = (key, demo = true) => {
      if (!map || !key) return;
      if (key.startsWith("over:")) { const [, k, a, c, z] = key.split(":").join(",").split(","); if (["shell", "whale", "hab", "ship", "chl", "depth", "slr", "ice", "surge", "boat"].includes(k)) overlay("sst", false); overlay(k, true); map.setView([+a, +c], +z); return; }
      if (key.startsWith("wx:")) { const [a, c] = key.slice(3).split(",").map(Number); map.setView([a, c], 10); return openWx(L.latLng(a, c)); }
      const m = markers[key]; if (!m) return;
      if (demo) map.setView(m.getLatLng(), 10); else if (!map.getBounds().pad(-0.1).contains(m.getLatLng())) map.panTo(m.getLatLng());
      openPopup(m, m._cz);
    };
    if (side) side.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.back != null) { if (wxPin) { wxPin.remove(); wxPin = null; } return showHome(); }
      go(b.dataset.key || b.dataset.demo, !!b.dataset.demo);
    });
    const openSide = (marker, s, head, foot) => {
      document.querySelectorAll(".cz-pin-sel").forEach(e => e.classList.remove("cz-pin-sel"));
      marker.getElement?.()?.classList.add("cz-pin-sel");
      const tok = (openSide.n = (openSide.n || 0) + 1);
      side.innerHTML = `<button type="button" class="cz-side__back" data-back>← What's on this map</button>${head}<p class="cz-pop__load">Loading…</p>${foot}<div class="cz-side__wx"><span class="cz-side__kicker">Weather &amp; sea forecast here</span><div class="cz-wx-slot"><p class="cz-pop__load">Loading the National Weather Service forecast…</p></div></div>`;
      side.scrollTop = 0;
      bodyFor(s).then(body => { if (tok === openSide.n && side.querySelector(".cz-pop > .cz-pop__load")) side.querySelector(".cz-pop > .cz-pop__load").outerHTML = body; }).catch(() => {});
      wxForecast(s.lat, s.lon, true).then(h => { if (tok === openSide.n && side.querySelector(".cz-wx-slot")) side.querySelector(".cz-wx-slot").innerHTML = h; }).catch(() => {});
    };
    const popupGl = async s => {
      const r = await get(s.id, { product: "water_level", datum: "IGLD", range: "24" });
      const O = (r.data || []).filter(o => o.v !== "").map(o => ({ t: wall(o.t), v: +o.v }));
      if (!O.length) return `<p class="cz-pop__note">No reading in the last 24 hours.</p>`;
      const last = O[O.length - 1], d = last.v - O[0].v;
      return `${miniChart(O, { label: "Lake level, 24 h", unit: " ft", fmt: v => v.toFixed(2), tz: "UTC" })}<table><tr><td>Lake level</td><td><b>${last.v.toFixed(2)} ft</b> IGLD 1985</td></tr><tr><td>Last 24 h</td><td>${Math.abs(d) < 0.03 ? "steady" : `${d > 0 ? "up" : "down"} ${Math.abs(d * 12).toFixed(1)} in`}</td></tr></table><p class="cz-pop__note">Great Lakes have no real tides; wind can push the water up or down several feet (a seiche).</p>`;
    };
    const popupBuoy = async s => {
      const rows = buoyRows(s), t = Date.parse(s.t);
      return `<table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table><p class="cz-pop__src">Reading ${agoTxt(t)}${Date.now() - t > 3 * 3600e3 ? " (older reading)" : ""} · Data: NOAA National Data Buoy Center</p>${await buoyDetail(s)}`;
    };
    const popupCur = async s => {
      const b = new Date(Date.now() - 864e5);
      const r = await fetch(`${API}?${new URLSearchParams({ station: s.id, bin: s.bin, product: "currents_predictions", interval: "MAX_SLACK", units: "english", time_zone: "gmt", format: "json", application: "terilabs.org", begin_date: ymd(b), range: "72" })}`).then(r => r.json()).catch(() => ({}));
      const E = (r.current_predictions?.cp || []).map(c => ({ t: new Date(c.Time.replace(" ", "T") + ":00Z"), type: c.Type, v: +c.Velocity_Major, dir: c.Type === "ebb" ? c.meanEbbDir : c.meanFloodDir }));
      const now = new Date(), prev = E.filter(e => e.t <= now).pop(), next = E.filter(e => e.t > now).slice(0, 4);
      if (!next.length) return `<p class="cz-pop__note">NOAA isn't returning a current prediction for this spot right now.</p>`;
      const w = t => t.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
      const label = e => e.type === "slack" ? "Slack water" : e.type === "flood" ? "Strongest flood" : "Strongest ebb";
      const val = e => e.type === "slack" ? "" : ` · <b>${Math.abs(e.v).toFixed(1)} kn</b>${e.dir != null ? ` toward ${compass(e.dir)}` : ""}`;
      const nowTxt = prev && next[0] ? (next[0].type === "slack" ? (prev.type === "flood" ? "Flooding (coming in), easing" : "Ebbing (going out), easing") : next[0].type === "flood" ? "Building to flood (coming in)" : "Building to ebb (going out)") : "";
      const curve = await fetch(`${API}?${new URLSearchParams({ station: s.id, bin: s.bin, product: "currents_predictions", interval: "30", units: "english", time_zone: "gmt", format: "json", application: "terilabs.org", begin_date: ymd(new Date()), range: "36" })}`).then(r => r.json()).catch(() => ({}));
      const cp = (curve.current_predictions?.cp || []).map(c => ({ t: new Date(c.Time.replace(" ", "T") + ":00Z"), v: +c.Velocity_Major })).filter(p => p.t >= new Date(Date.now() - 2 * 3600e3)).slice(0, 52);
      const chart = miniChart(cp, { label: "Current speed (flood +, ebb −)", unit: " kn", zero: true, color: "#03C0FD" });
      return `${nowTxt ? `<p class="cz-pop__chip is-unknown">Now: ${nowTxt}</p>` : ""}${chart}<table>${next.map(e => `<tr><td>${label(e)}</td><td><b>${w(e.t)}</b>${val(e)}</td></tr>`).join("")}</table><p class="cz-pop__src">NOAA tidal current prediction${s.bin > 1 ? `, depth bin ${s.bin}` : ""}. Wind and river flow can change it. Times in your time zone.</p>`;
    };
    const openWx = ll => {
      const { lat, lng } = ll, lon = ((lng + 540) % 360) - 180;
      if (wxPin) wxPin.remove();
      wxPin = L.marker([lat, lng], { icon: L.divIcon({ className: "cz-m", iconSize: [18, 18], html: '<i class="cz-wxpin"></i>' }), keyboard: false, interactive: false }).addTo(map);
      document.querySelectorAll(".cz-pin-sel").forEach(e => e.classList.remove("cz-pin-sel"));
      const near = [[buoys.filter(b => b.wvht != null || b.wtmp != null), "Nearest buoy"], [live, "Nearest tide gauge"], [curs, "Nearest current"]]
        .map(([arr, lab]) => { const n = arr.length ? nearest(arr, lat, lon)[0] : null; return n && n[0] < 60 ? `<li><button type="button" data-key="${esc(keyOf(n[1]))}">${markFor(n[1])}<span>${esc(n[1].name)}</span><small>${lab} · ${fmtMi(n[0])}</small></button></li>` : ""; }).join("");
      const head = `<div class="cz-pop"><span>Forecast point</span><h4>${lat.toFixed(3)}, ${lon.toFixed(3)}</h4><small>Click anywhere else on the map to move it</small></div>`;
      if (side && wide()) {
        const tok = (openSide.n = (openSide.n || 0) + 1);
        side.innerHTML = `<button type="button" class="cz-side__back" data-back>← What's on this map</button>${head}<div class="cz-side__wx"><span class="cz-side__kicker">Weather &amp; sea forecast</span><div class="cz-wx-slot"><p class="cz-pop__load">Loading the National Weather Service forecast…</p></div></div>${near ? `<div class="cz-side__view"><span class="cz-side__kicker">Live readings nearby</span><ul class="cz-inview">${near}</ul></div>` : ""}`;
        side.scrollTop = 0;
        wxForecast(lat, lon, true).then(h => { if (tok === openSide.n && side.querySelector(".cz-wx-slot")) side.querySelector(".cz-wx-slot").innerHTML = h; });
      } else {
        const pop = L.popup({ maxWidth: 300 }).setLatLng(ll).setContent(`${head}<p class="cz-pop__load">Loading forecast…</p>`).openOn(map);
        wxForecast(lat, lon, false).then(h => pop.setContent(`${head}${h}`));
      }
    };
    const bodyFor = s => s.gl ? popupGl(s) : s.buoy ? popupBuoy(s) : s.cur ? popupCur(s) : s.usgs ? popupUsgs(s) : s.tideOnly ? popupTide(s) : popupLive(s);
    const openPopup = (marker, s) => {
      const kind = s.gl ? "Great Lakes water level" : s.buoy ? (s.kind === "buoy" ? "Buoy" : "Weather station") : s.cur ? "Tidal current" : s.usgs ? "USGS live gauge" : s.tideOnly ? "Tide forecast point" : s.minor == null ? "NOAA live gauge" : "NOAA live gauge · flood forecast";
      const head = `<div class="cz-pop"><span class="${s.usgs ? "u" : ""}">${kind}</span><h4>${esc(s.name)}</h4><small>${s.buoy ? `NDBC ${esc(s.id)}` : s.cur ? `NOAA ${esc(s.id)}` : `${esc(stateName(s.st))} · ${s.usgs ? "USGS" : "NOAA"} ${esc(s.id)}`}</small>`;
      let foot;
      if (s.gl) foot = `<p class="cz-pop__src">Data: NOAA CO-OPS</p></div>`;
      else if (s.buoy) foot = `</div>`;
      else if (s.cur) foot = `<p class="cz-pop__src">Data: NOAA CO-OPS current predictions</p></div>`;
      else if (s.usgs) {
        const [d, t] = nearest(tides.concat(live), s.lat, s.lon)[0];
        foot = `<p class="cz-pop__note">Nearest tide forecast: <a href="${stationUrl(t.id)}">${esc(t.name)}</a> (${fmtMi(d)}).</p><p class="cz-pop__src">Data: US Geological Survey</p></div>`;
      } else foot = `<a class="cz-pop__go" href="${stationUrl(s.id)}">${s.tideOnly ? "7-day tide forecast" : "Full 7-day flood forecast"} →</a></div>`;
      if (side && wide()) return openSide(marker, s, head, foot);
      marker.bindPopup(`${head}<p class="cz-pop__load">Loading…</p>${foot}`, { maxWidth: 300 }).openPopup();
      Promise.all([bodyFor(s), wxForecast(s.lat, s.lon, false).catch(() => "")]).then(([body, wx]) => marker.setPopupContent(`${head}${body}${wx}${foot}`)).catch(() => {});
    };

    const buildMap = () => {
      const el = $("#cz-map");
      if (!el || !window.L) return;
      map = L.map(el, { preferCanvas: true, renderer: L.canvas({ tolerance: matchMedia("(pointer: coarse)").matches ? 10 : 6 }), scrollWheelZoom: false, worldCopyJump: true }).fitBounds([[24, -125], [49.5, -66]]);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Data: NOAA, NWS, NDBC, USGS, IOOS HFRNet' }).addTo(map);

      /* --- overlays (own pane, so the dark map filter doesn't recolour them) --- */
      const pane = map.createPane("cz-over"); pane.style.zIndex = 350; pane.style.pointerEvents = "none";
      const wms = (layers, op) => L.tileLayer.wms(NC_WMS, { layers, format: "image/png", transparent: true, version: "1.3.0", pane: "cz-over", opacity: op, maxZoom: 18, attribution: "NOAA nowCOAST" });
      const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
      /* RdBu recolouring: tiles are fetched (CORS), each pixel colour is matched to the source palette's value, then repainted
         on a diverging blue (low) → white → red (high) ramp. Replaces rainbow palettes on chlorophyll, SST and surge. */
      const RDBU = [[5, 48, 97], [33, 102, 172], [67, 147, 195], [146, 197, 222], [209, 229, 240], [247, 247, 247], [253, 219, 199], [244, 165, 130], [214, 96, 77], [178, 24, 43], [103, 0, 31]];
      const ramp = t => { t = Math.max(0, Math.min(1, t)) * 10; const i = Math.min(9, Math.floor(t)), f = t - i, a = RDBU[i], b = RDBU[i + 1]; return [0, 1, 2].map(j => Math.round(a[j] + (b[j] - a[j]) * f)); };
      const RB_CSS = `linear-gradient(90deg,${RDBU.map(c => `rgb(${c})`).join(",")})`;
      const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
      const mkPal = list => ({ list: list.map(e => ({ ...e, out: e.a ? [...ramp(e.t), Math.round(e.a * 255)] : null })), memo: new Map() });
      const pMatch = (pal, r, g, b) => { let best = null, bd = 2200; for (const e of pal.list) { const d = (e.c[0] - r) ** 2 + (e.c[1] - g) ** 2 + (e.c[2] - b) ** 2; if (d < bd) { bd = d; best = e; } } return best ? best.out : null; };
      const legJson = layer => fetch(`${NC_WMS}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=application/json&layer=${layer}`).then(r => r.json());
      const PAL = {};
      const palette = (k, fn) => PAL[k] || (PAL[k] = fn().then(mkPal));
      const palChl = () => palette("chl", async () => { // NASA GIBS VIIRS chlorophyll colormap (log scale)
        const x = await fetch("https://gibs.earthdata.nasa.gov/colormaps/v1.3/VIIRS_Chlorophyll.xml").then(r => r.text());
        const lo = Math.log10(0.03), hi = Math.log10(10), out = [];
        x.replace(/rgb="(\d+),(\d+),(\d+)" transparent="(\w+)"[^>]*? value="[\[(]([^,]+),([^)\]]+)[)\]]"/g, (m, r, g, b, tr, a, z) => {
          if (tr === "true") return; const v = a === "-INF" ? +z : z === "+INF" ? +a : Math.sqrt(+a * +z);
          out.push({ c: [+r, +g, +b], t: (Math.log10(v) - lo) / (hi - lo), a: 0.92 });
        });
        return out;
      });
      const palSst = () => palette("sst", async () => { // nowCOAST SPoRT SST: 2 °F intervals
        const d = await legJson("sea_surface_temperature:nasa_sport_sea_surface_temperature");
        return d.Legend[0].rules[0].symbolizers[0].Raster.colormap.entries.filter(e => e.opacity !== "0.0").map(e => ({ c: hexRgb(e.color), t: (+e.quantity - 1 - 32) / (86 - 32), a: 0.85 }));
      });
      const palSurge = () => palette("surge", async () => { // STOFS-3D water level: 0.1 m classes, diverging around 0
        const d = await legJson("stofs3d:stofs3d_atlc_water_disturbance");
        return d.Legend[0].rules.map(r => { const v = /^Below/.test(r.name) ? -5 : /^\+/.test(r.name) ? 99 : parseFloat(r.name), c = hexRgb(r.symbolizers[0].Polygon.fill);
          return { c, t: 0.5 + v / 1.5, a: v > 20 ? 0 : Math.min(0.85, 0.55 + Math.abs(v) * 0.6) }; }); // >2 m classes are upstream river reaches, left out
      });
      const Recolor = L.GridLayer.extend({
        createTile(co, done) {
          const sz = this.getTileSize(), c = document.createElement("canvas"); c.width = sz.x; c.height = sz.y;
          this.options.pal().then(pal => {
            const img = new Image(); img.crossOrigin = "anonymous";
            img.onload = () => {
              try {
                const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, sz.x, sz.y);
                const d = x.getImageData(0, 0, sz.x, sz.y), p = d.data, memo = pal.memo;
                for (let i = 0; i < p.length; i += 4) {
                  if (p[i + 3] < 24) { p[i + 3] = 0; continue; }
                  const k = p[i] << 16 | p[i + 1] << 8 | p[i + 2]; let o = memo.get(k);
                  if (o === undefined) { o = pMatch(pal, p[i], p[i + 1], p[i + 2]); memo.set(k, o); }
                  if (!o) { p[i + 3] = 0; continue; }
                  p[i] = o[0]; p[i + 1] = o[1]; p[i + 2] = o[2]; p[i + 3] = o[3];
                }
                x.putImageData(d, 0, 0);
              } catch (e) { /* tainted or unreadable tile: leave blank */ }
              done(null, c);
            };
            img.onerror = () => done(null, c);
            img.src = this.options.url(co, this);
          }).catch(() => done(null, c));
          return c;
        },
      });
      const wmsUrl = (layers, extra) => (co, lay) => {
        const ts = lay.getTileSize(), P = L.CRS.EPSG3857, nw = P.project(map.unproject(co.scaleBy(ts), co.z)), se = P.project(map.unproject(co.scaleBy(ts).add(ts), co.z));
        return `${NC_WMS}?${new URLSearchParams({ service: "WMS", version: "1.3.0", request: "GetMap", layers, styles: "", format: "image/png", transparent: "true", crs: "EPSG:3857", width: ts.x, height: ts.y, bbox: [nw.x, se.y, se.x, nw.y].join(","), ...(extra ? extra() : {}) })}`;
      };
      const rbKey = (cap, lo, mid, hi) => `<figure><figcaption>${cap}</figcaption><span class="cz-rbkey"><b style="background:${RB_CSS}"></b><span><i>${lo}</i><i>${mid}</i><i>${hi}</i></span></span></figure>`;
      /* boating: aids to navigation, hazards and marinas from NOAA electronic charts (ENC Direct, harbour scale), queried for the view */
      const ENC = "https://encdirect.noaa.gov/arcgis/rest/services/encdirect/enc_harbour/MapServer";
      const BOAT = [
        { re: /^Buoy_/, k: "buoy" }, { re: /^Beacon_|^Daymark/, k: "beacon" }, { re: /^Light_point/, k: "light" },
        { re: /^Wreck_point/, k: "wreck" }, { re: /^Obstruction_point/, k: "obstr" }, { re: /^Underwater_Awash_Rock_point/, k: "rock" },
        { re: /^Small_Craft_Facility_point/, k: "marina" }, { re: /^Anchorage_Area_point|^Anchor_Berth_point/, k: "anchor" },
      ];
      const S57C = { 1: ["white", "#F8FAFC"], 2: ["black", "#111827"], 3: ["red", "#DC2626"], 4: ["green", "#16A34A"], 5: ["blue", "#2563EB"], 6: ["yellow", "#FACC15"], 7: ["grey", "#9CA3AF"], 11: ["orange", "#F97316"] };
      const LITCHR = { 1: "F", 2: "Fl", 3: "LFl", 4: "Q", 5: "VQ", 6: "UQ", 7: "Iso", 8: "Oc", 9: "IQ", 10: "IVQ", 12: "Mo", 13: "FFl", 28: "Al" };
      let encIds = null, boatTok = 0;
      const drawBoat = async () => {
        const o = OVER.boat, g = o.lay;
        if (!map.hasLayer(g)) return;
        if (map.getZoom() < 11) { g.clearLayers(); o.zoom = true; legends(); return; }
        o.zoom = false;
        const tok = ++boatTok, b = map.getBounds();
        try {
          if (!encIds) encIds = fetch(`${ENC}?f=json`).then(r => r.json()).then(d => d.layers.map(l => ({ id: l.id, n: l.name.split(".").pop() })).map(l => ({ ...l, k: (BOAT.find(x => x.re.test(l.n)) || {}).k })).filter(l => l.k));
          const ids = await encIds;
          const res = await Promise.all(ids.map(l => fetch(`${ENC}/${l.id}/query?${new URLSearchParams({ where: "1=1", geometry: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(4)).join(","), geometryType: "esriGeometryEnvelope", inSR: "4326", outSR: "4326", outFields: "*", returnGeometry: "true", resultRecordCount: "800", f: "json" })}`).then(r => r.json()).then(d => ({ l, fs: d.features || [] })).catch(() => ({ l, fs: [] }))));
          if (tok !== boatTok) return;
          g.clearLayers();
          const ft = m => m == null ? "" : `${Math.round(m * 3.28084)} ft (${(+m).toFixed(1)} m)`;
          res.sort((a, b2) => (a.l.k === "light") - (b2.l.k === "light")).forEach(({ l, fs }) => fs.forEach(f => {
            const p = f.attributes, ll = [f.geometry.y, f.geometry.x], col = String(p.COLOUR || "").split(",").map(Number), c0 = S57C[col[0]]?.[1] || "#F8FAFC";
            const kind = l.n.replace(/_point$/, "").replace(/_/g, " ").replace("Underwater Awash Rock", "Rock").replace("Small Craft Facility", "Marina / small-craft facility");
            let st, rows = [];
            if (l.k === "buoy" || l.k === "beacon") { st = { radius: l.k === "buoy" ? 4.5 : 4, color: col[1] ? S57C[col[1]]?.[1] || "#fff" : "#0B1F33", weight: 1.5, fillColor: c0, fillOpacity: 1 }; rows.push(["Colour", col.map(n => S57C[n]?.[0]).filter(Boolean).join(" / ")]); }
            else if (l.k === "light") { st = { radius: 2.5, color: "#0B1F33", weight: 1, fillColor: "#FDE047", fillOpacity: 1 };
              rows.push(["Light", [LITCHR[p.LITCHR] && `${LITCHR[p.LITCHR]}${p.SIGGRP && p.SIGGRP !== "()" ? p.SIGGRP : ""}`, col.map(n => (S57C[n]?.[0] || "")[0]?.toUpperCase()).join(""), p.SIGPER && `${p.SIGPER}s`, p.HEIGHT && `${Math.round(p.HEIGHT * 3.28084)}ft`, p.VALNMR && `${p.VALNMR}M`].filter(Boolean).join(" ")]); }
            else if (l.k === "wreck" || l.k === "obstr" || l.k === "rock") { st = l.k === "wreck" ? { radius: 4, color: "#fff", weight: 1.2, fillColor: "#111827", fillOpacity: 1 } : { radius: 2.2, color: "#0B1F33", weight: 0.6, fillColor: l.k === "rock" ? "#B45309" : "#6B7280", fillOpacity: 0.9 }; rows.push(["Depth over it", p.VALSOU != null ? ft(p.VALSOU) : "unknown"]); }
            else if (l.k === "marina") st = { radius: 5, color: "#fff", weight: 1.5, fillColor: "#2563EB", fillOpacity: 1 };
            else st = { radius: 4, color: "#fff", weight: 1.2, fillColor: "#9333EA", fillOpacity: 1 };
            if (p.INFORM) rows.push(["Note", p.INFORM]);
            L.circleMarker(ll, { ...st, pane: "markerPane", bubblingMouseEvents: false }).bindPopup(`<div class="cz-pop"><span>${esc(kind)}</span><h4>${esc(p.OBJNAM || kind)}</h4><table>${rows.filter(r => r[1]).map(([a, v]) => `<tr><td>${esc(a)}</td><td>${esc(v)}</td></tr>`).join("")}</table><p class="cz-pop__src">NOAA electronic navigational chart (ENC), cell ${esc(p.DSNM || "")}. Not for navigation; use an official chart.</p></div>`, { maxWidth: 280 }).addTo(g);
          }));
          o.n = res.reduce((s, r) => s + r.fs.length, 0);
        } catch (e) { if (tok === boatTok) g.clearLayers(); }
        legends();
      };
      let slrFt = Math.min(10, Math.max(1, +(SHOT.get("slr") || 3)));
      const drawSlr = () => {
        const g = OVER.slr.lay; g.clearLayers();
        L.tileLayer(`https://coast.noaa.gov/arcgis/rest/services/dc_slr/slr_${slrFt}ft/MapServer/tile/{z}/{y}/{x}`, { pane: "cz-over", maxNativeZoom: 16, maxZoom: 18, minZoom: 5, opacity: 0.75, errorTileUrl: BLANK, attribution: "Sea level rise: NOAA Office for Coastal Management" }).addTo(g);
        legends();
      };
      const OVER = {
        warn: { lay: wms("alerts:watches_warnings_advisories", 0.45), live: true },
        radar: { lay: wms("weather_radar:base_reflectivity_mosaic", 0.75), live: true, legend: "weather_radar:base_reflectivity_mosaic", lt: "Rain radar (dBZ)" },
        clouds: { lay: wms("satellite:goes_longwave_imagery", 0.55), live: true },
        sst: { lay: new Recolor({ pane: "cz-over", maxZoom: 18, maxNativeZoom: 7, pal: palSst, url: wmsUrl("sea_surface_temperature:nasa_sport_sea_surface_temperature"), attribution: "SST: NASA SPoRT via NOAA nowCOAST" }) },
        surge: { lay: null, fcs: true }, // STOFS-3D storm surge / water level forecast, follows the forecast slider
        boat: { lay: L.layerGroup(), boat: true },
        chart: { lay: L.tileLayer.wms("https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/WMSServer", { layers: "0,1,2,3,4,5,6,7,8,9,10,11,12", format: "image/png", transparent: true, version: "1.3.0", pane: "cz-over", opacity: 0.95, maxZoom: 18, attribution: "NOAA nautical charts (not for navigation)" }) },
        curfc: { lay: wms("grtofs:rtofs_east_sfc_currents,grtofs:rtofs_west_sfc_currents,cbofs:cbofs_sfc_currents,dbofs:dbofs_sfc_currents,gomofs:gomofs_sfc_currents,ngofs:ngofs_sfc_currents,nyofs:nyofs_sfc_currents,sfbofs:sfbofs_sfc_currents,tbofs:tbofs_sfc_currents,wcofs:wcofs_sfc_currents,leofs:leofs_sfc_currents,lmhofs:lmhofs_sfc_currents,loofs:loofs_sfc_currents,lsofs:lsofs_sfc_currents", 0.7), legend: "grtofs:rtofs_east_sfc_currents", lt: "Modelled surface current speed" },
        tc: { lay: wms("tropical_cyclones:tropical_cyclone_cone_of_uncertainty_forecast,tropical_cyclones:tropical_cyclone_track_forecast,tropical_cyclones:tropical_cyclone_intensity_forecast,tropical_cyclones:tropical_cyclone_watches_warnings", 0.85) },
        hfr: { lay: L.layerGroup(), hfr: true },
        ship: { lay: L.tileLayer("https://coast.noaa.gov/arcgis/rest/services/MarineCadastre/AISVesselTransitCounts2025/MapServer/tile/{z}/{y}/{x}", { pane: "cz-over", opacity: 0.85, maxNativeZoom: 15, maxZoom: 18, attribution: "AIS vessel transits 2025: BOEM/NOAA MarineCadastre" }), shipLegend: true },
        whale: { lay: L.layerGroup(), load: async g => { // North Atlantic right whale speed zones, NOAA Fisheries (live)
          const AG = "https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services";
          const q = n => fetch(`${AG}/${n}/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson`).then(r => r.json()).catch(() => null);
          const [sma, dma] = await Promise.all([q("NEFSC_Seasonal_Management_Areas"), q("NEFSC_Dynamic_Management_Areas")]);
          const opt = { bubblingMouseEvents: false };
          if (sma) L.geoJSON({ ...sma, features: sma.features.filter(f => +f.properties.INEFFECT === 1) }, { ...opt, style: { color: "#C084FC", weight: 1.5, fillColor: "#C084FC", fillOpacity: 0.15 } })
            .bindPopup(l => `<div class="cz-pop"><span>Right whale Seasonal Management Area</span><h4>${esc(l.feature.properties.NAME || l.feature.properties.zone_name)}</h4><p class="cz-pop__chip is-action">In effect now: vessels 65 ft and longer must go 10 knots or slower.</p><p class="cz-pop__src">NOAA Fisheries. Check the official notice before you sail.</p></div>`).addTo(g);
          if (dma) L.geoJSON(dma, { ...opt, style: { color: "#FCD34D", weight: 2, dashArray: "6 4", fillColor: "#FCD34D", fillOpacity: 0.12 } })
            .bindPopup(l => { const p = l.feature.properties; return `<div class="cz-pop"><span>Right Whale Slow Zone</span><h4>${esc(p.NAME)}</h4><p class="cz-pop__chip is-action">Right whales ${p.TRIGGERTYPE === "a" ? "heard" : "seen"} here. All vessels are asked to go 10 knots or slower, or avoid the area${p.EXPDATE ? `, until ${esc(p.EXPDATE.replace(/ 00:00:01$/, ""))}` : ""}.</p><p class="cz-pop__src">Voluntary. NOAA Fisheries.</p></div>`; }).addTo(g);
          whaleCount = (sma?.features.filter(f => +f.properties.INEFFECT === 1).length || 0) + (dma?.features.length || 0);
        } },
        hab: { lay: L.layerGroup(), load: async g => { // Florida red tide: FWC samples (last 8 days) + NOAA respiratory risk forecast
          const [fwc, nccos] = await Promise.all([
            fetch("https://services2.arcgis.com/z6TmTIyYXEYhuNM0/arcgis/rest/services/HAB_Current_Web_Layer/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson").then(r => r.json()).catch(() => null),
            fetch("https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/nccos_habs_stations/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson").then(r => r.json()).catch(() => null),
          ]);
          const col = a => /high/i.test(a) ? "#7A1FA2" : /medium/i.test(a) ? "#D7301F" : /low/i.test(a) && !/very/i.test(a) ? "#F08A24" : /very low/i.test(a) ? "#F2C230" : "#2E9E5B";
          if (fwc) L.geoJSON(fwc, { bubblingMouseEvents: false, pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 4, weight: 1, color: "#fff", fillColor: col(f.properties.Abundance || ""), fillOpacity: 1, bubblingMouseEvents: false }) })
            .bindPopup(l => { const p = l.feature.properties; return `<div class="cz-pop"><span>Red tide sample (Karenia brevis)</span><h4>${esc(p.LOCATION)}</h4><small>${esc(p.County || "")} County, Florida</small><table><tr><td>Result</td><td><b>${esc(p.Abundance || "")}</b> cells/L</td></tr><tr><td>Sampled</td><td>${esc(p.SampleDate_t || (p.SAMPLE_DATE ? new Date(p.SAMPLE_DATE).toLocaleDateString() : ""))}</td></tr></table><p class="cz-pop__src">Florida Fish and Wildlife Conservation Commission (FWC-FWRI).</p></div>`; }).addTo(g);
          if (nccos) L.geoJSON(nccos, { bubblingMouseEvents: false, pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 6, weight: 2, color: "#03C0FD", fillOpacity: 0, bubblingMouseEvents: false }) })
            .bindPopup(l => { const p = l.feature.properties; return `<div class="cz-pop"><span>Red tide breathing-irritation forecast</span><h4>${esc(p.LocationName)}</h4><table><tr><td>Risk now</td><td><b>${esc(p.Forecast_A || "–")}</b></td></tr><tr><td>Later</td><td>${esc([p.Forecast_B, p.Forecast_C].filter(Boolean).join(", ") || "–")}</td></tr><tr><td>Last sample</td><td>${esc(p.CellCountCategory || "")}</td></tr></table><p class="cz-pop__src">NOAA NCCOS red tide respiratory forecast.</p></div>`; }).addTo(g);
        } },
        shell: { lay: L.layerGroup(), load: async g => { // live state shellfish harvest status (state ArcGIS feeds, all CORS-enabled)
          const C = { closed: "#D7301F", part: "#F08A24", open: "#2E9E5B" };
          const SRC = [
            ...[0, 1, 7, 9, 10, 11, 12].map(n => ({ st: "ME", ag: "Maine DMR", u: `https://gis.maine.gov/mapservices/rest/services/dmr/DMR_Public_Health_Current_Shellfish_Closures/MapServer/${n}`, ms: 1,
              f: p => ({ c: "closed", s: "Closed", n: p.AreaName || [p.GA, p.GA_SECTION].filter(Boolean).join(" ") || "Closed area", d: [p.Town, p.CA_TYPE, p.CA_DETAIL, p.ClosureDetails, p.COMMENT_PUBLIC, n === 7 ? "Pollution closure" : n >= 9 ? "Biotoxin (red tide) closure" : n === 0 ? "Emergency closure" : "Municipal / conservation closure"] }) })),
            { st: "CT", ag: "Connecticut Dept. of Agriculture", u: "https://services7.arcgis.com/9fAJJI91yoj2y4Yi/ArcGIS/rest/services/CT_CShellfish_Current_Closures/FeatureServer/0",
              f: p => ({ c: /clos/i.test(p.Conditions) ? "closed" : "open", s: p.Conditions, n: p.Areaname || p.Area_Name_, d: [p.Town, p.Class] }) },
            { st: "NY", ag: "New York DEC", u: "https://services6.arcgis.com/DZHaqZm9cxOD4CWM/arcgis/rest/services/Shellfish/FeatureServer/3",
              f: p => ({ c: /^clos/i.test(p.STATUS) && /1\/1 - 12\/31/.test(p.CLOSED || "") ? "closed" : /clos/i.test(p.STATUS) ? "part" : "open", s: `${p.STATUS}${p.CLOSED ? ` (${p.CLOSED})` : ""}`, n: p.NAME, d: [p.SGAREA] }) },
            ...[0, 1].map(n => ({ st: "NY", ag: "New York DEC", u: `https://services6.arcgis.com/DZHaqZm9cxOD4CWM/arcgis/rest/services/Shellfish/FeatureServer/${n}`, f: p => ({ c: "closed", s: n ? "Biotoxin closure" : "Temporary closure", n: p.NAME || p.Name || "Closed area", d: [p.SGAREA] }) })),
            { st: "DE", ag: "Delaware DNREC", u: "https://enterprise.firstmap.delaware.gov/arcgis/rest/services/Biota/DE_Shellfish_Advisory/MapServer/0", ms: 1,
              f: p => ({ c: /prohib|clos/i.test(p.ACTIVEAREA) ? "closed" : /season|condit|restrict/i.test(p.ACTIVEAREA) ? "part" : "open", s: p.ACTIVEAREA, n: "Delaware shellfish area", d: [] }) },
            { st: "VA", ag: "Virginia Dept. of Health", u: "https://services5.arcgis.com/8CMfd3uYk8d4J22E/arcgis/rest/services/VDH_DSSWH_Shellfish_Web_Map_WFL1/FeatureServer/1",
              f: p => ({ c: /^open/i.test(p.CA_Status) ? "open" : /season|condit/i.test(p.CA_Status) ? "part" : "closed", s: p.CA_Status, n: p.TRIB_NAME || p.GA_NAME, d: [p.GA_NAME, p.LOCALITY, p.COND_TYPE, p.CLOSED_PARAMETER !== "NA" && p.CLOSED_PARAMETER] }) },
            { st: "NC", ag: "NC Division of Marine Fisheries", u: "https://services2.arcgis.com/kCu40SDxsCGcuUWO/arcgis/rest/services/SGACloseTrackingAppView1/FeatureServer/1",
              f: p => { const st = p.Status || p.HA_STATUS || ""; return { c: /clos/i.test(st) ? "closed" : "open", s: st, n: p.HA_NAME || p.DSHA_NAME, d: [p.DSHA_NAME, p.COUNTY && `${p.COUNTY} County`, p.HA_CLASS] }; } },
            { st: "FL", ag: "Florida Dept. of Agriculture (FDACS)", u: "https://services1.arcgis.com/T0NPfOCJr9tmBN93/arcgis/rest/services/Temporary_Closures_View/FeatureServer/0",
              f: p => ({ c: /clos/i.test(p.Status) ? "closed" : "open", s: p.Status, n: p.Name, d: [] }) },
            { st: "LA", ag: "Louisiana Dept. of Health", u: "https://services5.arcgis.com/O5K6bb5dZVZcTo5M/arcgis/rest/services/Status/FeatureServer/0",
              f: p => ({ c: /clos/i.test(p.TEXT_) ? "closed" : "open", s: p.TEXT_, n: "Louisiana harvest area", d: [] }) },
            { st: "OR", ag: "Oregon Dept. of Agriculture", u: "https://services.arcgis.com/uUvqNMGPm7axC2dD/arcgis/rest/services/ODA_FoodSafety_RecreationalShellfishBiotoxinClosureStatus2017_ViewLayer/FeatureServer/0",
              f: p => ({ c: /^open/i.test(p.Status) ? "open" : /clos.*_/i.test(p.Status) ? "part" : "closed", s: String(p.Status || "").replace(/_/g, " ").replace(/\bRazor\b/, "to razor clams").replace(/\bMussel\b/, "to mussels").replace(/\bBay\b/, "to bay clams"), n: p.ClosureName, d: ["Biotoxin (shellfish poisoning) status"] }) },
            { st: "WA", ag: "Washington Dept. of Health", u: "https://services8.arcgis.com/rGGrs6HCnw87OFOT/arcgis/rest/services/Biotoxin_Closure_Zones/FeatureServer/0",
              f: p => { const sp = p.SPECIEDESCRIPTION; const none = !sp || /^none$/i.test(sp); return { c: none ? "open" : /all/i.test(sp) ? "closed" : "part", s: none ? "No biotoxin closure" : `Closed: ${sp}`, n: p.C_ZNAME, d: ["Biotoxin (shellfish poisoning) status"] }; } },
          ];
          const q = (src, off) => fetch(`${src.u}/query?${new URLSearchParams({ where: "1=1", outFields: "*", outSR: "4326", geometryPrecision: "5", maxAllowableOffset: "0.0002", f: "geojson", ...(src.ms ? {} : { resultOffset: off, resultRecordCount: 1000 }) })}`).then(r => r.json());
          const pull = async src => { let all = []; for (let off = 0; off < 6000; off += 1000) { const d = await q(src, off); all = all.concat(d.features || []); if (src.ms || (d.features || []).length < 1000) break; } return all; };
          const done = await Promise.all(SRC.map(src => pull(src).then(fs => ({ src, fs })).catch(() => ({ src, fs: [] }))));
          OVER.shell.count = {};
          done.forEach(({ src, fs }) => {
            if (!fs.length) return;
            OVER.shell.count[src.st] = (OVER.shell.count[src.st] || 0) + fs.length;
            L.geoJSON({ type: "FeatureCollection", features: fs }, {
              bubblingMouseEvents: false,
              style: f => { const c = C[src.f(f.properties).c]; return { color: c, weight: 1, fillColor: c, fillOpacity: .45, bubblingMouseEvents: false }; },
              pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 4, weight: 1, color: "#fff", fillColor: C[src.f(f.properties).c], fillOpacity: 1, bubblingMouseEvents: false }),
            }).bindPopup(l => { const x = src.f(l.feature.properties); return `<div class="cz-pop"><span>Shellfish harvest status · ${esc(src.st)}</span><h4>${esc(x.n || "Harvest area")}</h4><table><tr><td>Status</td><td><b style="color:${C[x.c]}">${esc(x.s || "")}</b></td></tr>${x.d.filter(Boolean).map(t => `<tr><td></td><td>${esc(t)}</td></tr>`).join("")}</table><p class="cz-pop__src">Data: ${esc(src.ag)}, live. Status can change after rain or a biotoxin test, so confirm with the state before you harvest.</p></div>`; }, { maxWidth: 300 }).addTo(g);
          });
          legends();
        } },
        depth: { lay: wms("bluetopo:bathymetry", 0.85), legend: "bluetopo:bathymetry", lt: "Water depth (m below sea level), NOAA BlueTopo" },
        lightning: { lay: wms("lightning_detection:ldn_lightning_strike_density", 0.9), live: true, legend: "lightning_detection:ldn_lightning_strike_density", lt: "Lightning strike density, last 15 minutes" },
        ice: { lay: L.layerGroup(), load: g => { // NASA GIBS: GHRSST MUR sea ice concentration (daily, gap-free; covers the Great Lakes and Alaska)
          const day = k => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10);
          [4, 3, 2].forEach(k => L.tileLayer(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GHRSST_L4_MUR_Sea_Ice_Concentration/default/${day(k)}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`, { pane: "cz-over", maxNativeZoom: 7, maxZoom: 18, opacity: 0.9, errorTileUrl: BLANK, attribution: "Sea ice: NASA JPL MUR / GIBS" }).addTo(g));
        } },
        slr: { lay: L.layerGroup(), slr: true }, // NOAA Office for Coastal Management sea level rise inundation, 1–10 ft above MHHW
        fwind: { lay: L.layerGroup(), fc: "wind" }, // GFS 10 m wind, drawn as arrows for the chosen forecast hour
        fwave: { lay: L.layerGroup(), fc: "wave" }, // WaveWatch III wave height + direction
        chl: { lay: L.layerGroup(), load: g => { // NASA GIBS daily chlorophyll: last 3 days stacked so newer passes cover older, filling cloud gaps
          const day = k => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10);
          [4, 3, 2, 1].forEach(k => ["VIIRS_NOAA20_Chlorophyll_a", "VIIRS_NOAA21_Chlorophyll_a", "OCI_PACE_Chlorophyll_a"].forEach(id =>
            new Recolor({ pane: "cz-over", maxNativeZoom: 7, maxZoom: 18, pal: palChl, url: co => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${id}/default/${day(k)}/GoogleMapsCompatible_Level7/${co.z}/${co.y}/${co.x}.png`, attribution: "Chlorophyll: NASA GIBS (NOAA VIIRS, NASA PACE)" }).addTo(g)));
        } },
        fronts: { lay: L.layerGroup(), load: async g => { // SST fronts snapshot (tools/update_metocean_fronts.py)
          const d = await json("/assets/data/metocean-fronts.json").catch(() => null); if (!d) return;
          OVER.fronts.meta = d;
          Object.entries(d.coasts).forEach(([k, c]) => L.imageOverlay(`/assets/data/fronts/${k}.png?t=${encodeURIComponent(c.t)}`, c.b, { pane: "cz-over", opacity: 0.85, className: "cz-fronts" }).addTo(g));
          legends();
        } },
      };
      OVER.surge.lay = L.layerGroup();
      const surgeAt = t => { // new frame loads under the old one, which is removed once it has drawn (no blink while the slider moves)
        const g = OVER.surge.lay, nl = new Recolor({ pane: "cz-over", maxZoom: 18, pal: palSurge, url: wmsUrl("stofs3d:stofs3d_atlc_water_disturbance,stofs3d:stofs3d_pac_water_disturbance", () => ({ time: t })), attribution: "Storm surge: NOAA STOFS-3D via nowCOAST" });
        nl.once("load", () => g.eachLayer(l => { if (l !== nl) g.removeLayer(l); }));
        g.addLayer(nl);
      };
      /* forecast maps: one time slider drives wind and wave arrows and the surge map */
      let fcStep = 0, fcCtl = null, fcTok = 0, fcInfo = {};
      const arrow = (g, la, lo, ang, len, color, tip) => { // ang: direction the arrow points, degrees clockwise from north
        const p0 = map.latLngToLayerPoint([la, lo]), dx = Math.sin(ang * RAD) * len, dy = -Math.cos(ang * RAD) * len;
        const a = p0.subtract([dx / 2, dy / 2]), b = p0.add([dx / 2, dy / 2]), th = Math.atan2(dy, dx), hl = Math.min(6, len * 0.4);
        const h1 = b.subtract([hl * Math.cos(th - 0.5), hl * Math.sin(th - 0.5)]), h2 = b.subtract([hl * Math.cos(th + 0.5), hl * Math.sin(th + 0.5)]);
        const ll = q => map.layerPointToLatLng(q);
        L.polyline([ll(a), ll(b), ll(h1), ll(b), ll(h2)], { color, weight: 1.6, opacity: 0.95, interactive: !!tip, bubblingMouseEvents: false }).bindTooltip(tip, { sticky: true }).addTo(g);
      };
      const drawFc = async () => {
        const on = ["fwind", "fwave"].filter(k => map.hasLayer(OVER[k].lay)), sg = map.hasLayer(OVER.surge.lay);
        if (fcCtl) fcCtl.getContainer().hidden = !on.length && !sg;
        const t = fcIso(fcStep);
        if (sg && OVER.surge.t !== t) { OVER.surge.t = t; surgeAt(t); legends(); }
        if (!on.length) return;
        const tok = ++fcTok, b = map.getBounds();
        const S = Math.max(-77, b.getSouth()), N = Math.min(77, b.getNorth()), W = b.getWest(), E = b.getEast();
        const px = map.getSize(), st = Math.max(1, Math.ceil(Math.max((N - S) / (px.y / 34), (E - W) / (px.x / 34)) / 0.5)); // about one arrow per 34 px
        const w0 = lon360(W), e0 = Math.min(359.5, w0 + (E - W)); // views across 0° are clipped there
        const lbl = $("#cz-fc-t"); if (lbl) lbl.textContent = new Date(t).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric" });
        await Promise.all(on.map(async k => {
          const g = OVER[k].lay;
          try {
            if (k === "fwind") { // dense GFS grid: smooth RdBu wind-speed field, with white arrows on a coarser subset
              const sd = Math.max(1, Math.ceil(Math.max(N - S, E - W) / 0.5 / 160)), m = Math.max(1, Math.round(st / sd));
              const r = await erd("ncep_global", ["ugrd10m", "vgrd10m"].map(v => `${v}[(${t})][(${N.toFixed(2)}):${sd}:(${S.toFixed(2)})][(${w0.toFixed(2)}):${sd}:(${e0.toFixed(2)})]`).join(","));
              if (tok !== fcTok) return; g.clearLayers(); fcInfo.wind = r[0]?.[0];
              const lats = [...new Set(r.map(x => x[1]))].sort((p, q) => q - p), lons = [...new Set(r.map(x => x[2]))].sort((p, q) => p - q);
              const li = new Map(lats.map((v, i) => [v, i])), lj = new Map(lons.map((v, i) => [v, i])), nr = lats.length, nc = lons.length;
              const spd = new Float32Array(nr * nc).fill(NaN), L180 = lo => (lo > 180 ? lo - 360 : lo);
              r.forEach(([, la, lo, u, v]) => { if (u == null) return; const i = li.get(la), j = lj.get(lo), sp = kn(Math.hypot(u, v)); spd[i * nc + j] = sp;
                if (i % m || j % m) return; const to = (Math.atan2(u, v) / RAD + 360) % 360;
                arrow(g, la, L180(lo), to, 8 + Math.min(14, sp * 0.5), "rgba(255,255,255,.9)", `Wind ${Math.round(sp)} kn from ${compass((to + 180) % 360)}`); });
              if (nr > 1 && nc > 1) {
                const P = L.CRS.EPSG3857, lw = L180(lons[0]), le = lw + (lons[nc - 1] - lons[0]), dla = lats[0] - lats[1], dlo = lons[1] - lons[0];
                const a0 = P.project(L.latLng(lats[0], lw)), a1 = P.project(L.latLng(lats[nr - 1], le));
                const Wp = Math.min(900, nc * 4), Hp = Math.max(2, Math.round(Wp * (a0.y - a1.y) / (a1.x - a0.x))), c = document.createElement("canvas"); c.width = Wp; c.height = Hp;
                const x = c.getContext("2d"), img = x.createImageData(Wp, Hp), px = img.data;
                for (let py = 0; py < Hp; py++) {
                  const la = P.unproject(L.point(0, a0.y - (py + 0.5) / Hp * (a0.y - a1.y))).lat, fi = Math.min(nr - 1.001, Math.max(0, (lats[0] - la) / dla)), i0 = Math.floor(fi), ti = fi - i0;
                  for (let qx = 0; qx < Wp; qx++) {
                    const fj = Math.min(nc - 1.001, (qx + 0.5) / Wp * (nc - 1)), j0 = Math.floor(fj), tj = fj - j0;
                    const s00 = spd[i0 * nc + j0], s01 = spd[i0 * nc + j0 + 1], s10 = spd[(i0 + 1) * nc + j0], s11 = spd[(i0 + 1) * nc + j0 + 1];
                    if ([s00, s01, s10, s11].some(Number.isNaN)) continue;
                    const sp = (s00 * (1 - tj) + s01 * tj) * (1 - ti) + (s10 * (1 - tj) + s11 * tj) * ti, col = ramp(sp / 40), o = (py * Wp + qx) * 4;
                    px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2]; px[o + 3] = 170;
                  }
                }
                x.putImageData(img, 0, 0);
                L.imageOverlay(c.toDataURL(), [[lats[nr - 1], lw], [lats[0], le]], { pane: "cz-over", interactive: false }).addTo(g);
                void dlo;
              }
            } else {
              const r = await erd("ww3_global", ["Thgt", "Tdir", "Tper"].map(v => `${v}[(${t})][0][(${S.toFixed(2)}):${st}:(${N.toFixed(2)})][(${w0.toFixed(2)}):${st}:(${e0.toFixed(2)})]`).join(","));
              if (tok !== fcTok) return; g.clearLayers(); fcInfo.wave = r[0]?.[0];
              r.forEach(([, , la, lo, h, d, per]) => { if (h == null || d == null) return; const f = mFt(h);
                arrow(g, la, lo > 180 ? lo - 360 : lo, (d + 180) % 360, 8 + Math.min(16, f * 1.4), f < 3 ? "#9BE7FF" : f < 6 ? "#FCD34D" : f < 10 ? "#F08A24" : "#FF4D4D", `Waves ${f.toFixed(1)} ft · ${Math.round(per)} s from ${compass(d)}`); });
            }
          } catch (e) { if (tok === fcTok) g.clearLayers(); }
        }));
        legends();
      };
      fcCtl = L.control({ position: "topright" });
      fcCtl.onAdd = () => {
        const d = L.DomUtil.create("div", "cz-fc");
        d.innerHTML = `<label for="cz-fc-r">Forecast: <b id="cz-fc-t">now</b></label><input type="range" id="cz-fc-r" min="0" max="56" step="1" value="0" aria-label="Forecast time, 3-hour steps over 7 days">`;
        L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
        const r = d.querySelector("input"); let tm;
        r.addEventListener("input", () => { fcStep = +r.value; const l = d.querySelector("b"); l.textContent = new Date(fcIso(fcStep)).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric" }); clearTimeout(tm); tm = setTimeout(drawFc, 250); });
        d.hidden = true; return d;
      };
      fcCtl.addTo(map);
      let shipKey = "";
      const loadShipKey = () => fetch("https://coast.noaa.gov/arcgis/rest/services/MarineCadastre/AISVesselTransitCounts2025/MapServer/legend?f=json").then(r => r.json()).then(d => {
        shipKey = d.layers[0].legend.map(x => `<i><img src="data:${x.contentType};base64,${x.imageData}" alt="">${esc(x.label)}</i>`).join("");
        const el = $("#cz-shipkey"); if (el) el.innerHTML = shipKey;
      }).catch(() => {});
      $("#cz-legends")?.addEventListener("change", e => { if (e.target.id === "cz-slr-ft") { slrFt = +e.target.value; drawSlr(); } });
      const legends = () => {
        const el = $("#cz-legends"); if (!el) return;
        el.innerHTML = (map.hasLayer(OVER.sst.lay) ? rbKey("Sea surface temperature (°F), satellite blend (NASA SPoRT)", "32°F", "59°F", "86°F+") : "")
          + (map.hasLayer(OVER.surge.lay) ? rbKey(`Storm surge and water level forecast${OVER.surge.t ? ` for ${esc(new Date(OVER.surge.t).toLocaleString([], { weekday: "short", hour: "numeric" }))}` : ""}: water above (red) or below (blue) normal, NOAA STOFS-3D. Runs about 4 days ahead on the Atlantic and Gulf, 2 on the Pacific; use the forecast slider.`, "−2.5 ft", "normal", "+2.5 ft") : "")
          + (map.hasLayer(OVER.boat.lay) ? `<figure><figcaption>Boating: aids to navigation, hazards and marinas from NOAA electronic charts${OVER.boat.zoom ? ". <b>Zoom in to harbour level to load them.</b>" : OVER.boat.n != null ? ` (${OVER.boat.n} in view)` : ""}. Tap a symbol for details. Not for navigation.</figcaption><span class="cz-hfrkey cz-shellkey"><i style="background:#DC2626"></i>Red buoy / beacon <i style="background:#16A34A"></i>Green <i style="background:#FDE047"></i>Light <i style="background:#111827"></i>Wreck <i style="background:#92400E"></i>Rock <i style="background:#6B7280"></i>Obstruction <i style="background:#2563EB"></i>Marina <i style="background:#9333EA"></i>Anchorage</span></figure>` : "")
          + Object.entries(OVER).filter(([k, o]) => o.legend && map.hasLayer(o.lay)).map(([, o]) => `<figure><figcaption>${o.lt}</figcaption><img src="${NC_WMS}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image/png&layer=${o.legend}" alt="${o.lt} colour scale" loading="lazy"></figure>`).join("")
          + (map.hasLayer(OVER.slr.lay) ? `<figure><figcaption>Sea level rise: land that would be under water at high tide (MHHW) with <b>${slrFt} ft</b> more sea level. Blue: flooded. Green: low-lying land that could flood but has no direct path to the sea. NOAA screening map; it ignores erosion and future defences.${map.getZoom() < 9 ? " Zoom in to street level to see it clearly." : ""}</figcaption><span class="cz-hfrkey"><label>Sea level rise: <select id="cz-slr-ft">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(f => `<option value="${f}"${f === slrFt ? " selected" : ""}>${f} ft</option>`).join("")}</select></label></span></figure>` : "")
          + (map.hasLayer(OVER.ice.lay) ? `<figure><figcaption>Sea and lake ice cover (%), satellite analysis (NASA JPL MUR), 2–4 days old. Covers the Great Lakes and Alaska.</figcaption><img src="https://gibs.earthdata.nasa.gov/legends/GHRSST_Sea_Ice_Concentration_H.svg" alt="Ice concentration colour scale" loading="lazy" style="max-width:280px;background:#fff;border-radius:4px"></figure>` : "")
          + (map.hasLayer(OVER.fwind.lay) ? rbKey(`Wind forecast, NOAA GFS model${fcInfo.wind ? ` for ${esc(new Date(fcInfo.wind).toLocaleString([], { weekday: "short", hour: "numeric" }))}` : ""}: colour is wind speed, arrows point where the wind blows. Hover an arrow for the value.`, "0 kn", "20 kn", "40+ kn") : "")
          + (map.hasLayer(OVER.fwave.lay) ? `<figure><figcaption>Wave forecast, NOAA WaveWatch III${fcInfo.wave ? ` for ${esc(new Date(fcInfo.wave).toLocaleString([], { weekday: "short", hour: "numeric" }))}` : ""} (arrows point where waves travel)</figcaption><span class="cz-hfrkey"><i style="background:#9BE7FF"></i>&lt;3 ft <i style="background:#FCD34D"></i>3–6 <i style="background:#F08A24"></i>6–10 <i style="background:#FF4D4D"></i>10+ ft</span></figure>` : "")
          + (map.hasLayer(OVER.chl.lay) ? rbKey("Chlorophyll (mg/m³), satellite, last 4 days (newest on top). Red, high-chlorophyll water holds bait; blue water is clear and low. Clouds leave gaps.", "0.03", "0.5", "10+") : "")
          + (map.hasLayer(OVER.fronts.lay) ? `<figure><figcaption>Temperature breaks: where sea surface temperature changes fastest${OVER.fronts.meta ? `, satellite analysis for ${esc(Object.values(OVER.fronts.meta.coasts).map(c => new Date(c.t).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" }))[0] || "")}` : ""}. US Atlantic, Gulf and West Coast.</figcaption><span class="cz-hfrkey cz-shellkey"><i style="background:#FFE650"></i>Break <i style="background:#FF8A30"></i>Strong <i style="background:#FF3C14"></i>Very strong (e.g. Gulf Stream wall)</span></figure>` : "")
          + (map.hasLayer(OVER.shell.lay) ? `<figure><figcaption>Shellfish harvest areas, live state status${OVER.shell.count ? ` (${Object.keys(OVER.shell.count).join(", ")})` : ""}</figcaption><span class="cz-hfrkey cz-shellkey"><i style="background:#D7301F"></i>Closed <i style="background:#F08A24"></i>Seasonal, conditional or some species <i style="background:#2E9E5B"></i>Open</span></figure>` : "")
          + (map.hasLayer(OVER.ship.lay) ? `<figure><figcaption>Ship traffic: vessel transits per grid cell in 2025 (AIS)</figcaption><span class="cz-shipkey" id="cz-shipkey">${shipKey || ""}</span></figure>` : "")
          + (map.hasLayer(OVER.hfr.lay) ? `<figure><figcaption>Measured surface current (HF radar)${hfrData?.regions ? `, ${esc(Object.entries(hfrData.regions).map(([r, t]) => `${r} ${agoTxt(Date.parse(t))}`).join(" · "))}` : ""}</figcaption><span class="cz-hfrkey"><i style="background:#9BE7FF"></i>&lt; 0.5 kn <i style="background:#03C0FD"></i>0.5–1 <i style="background:#FCD34D"></i>1–1.5 <i style="background:#F08A24"></i>&gt; 1.5 kn</span></figure>` : "");
      };
      const drawHfr = async () => {
        const g = OVER.hfr.lay; g.clearLayers();
        if (!map.hasLayer(g)) return;
        const d = await loadHfr(), b = map.getBounds().pad(0.05), z = map.getZoom();
        const vis = d.v.filter(v => b.contains([v[0], v[1]]));
        const skip = Math.max(1, Math.ceil(vis.length / 1800)), k = z >= 9 ? 0.6 : z >= 7 ? 0.45 : 0.3; // pixels per cm/s
        for (let i = 0; i < vis.length; i += skip) {
          const [la, lo, u, v] = vis[i], sp = Math.hypot(u, v) * 0.0194384;
          const p0 = map.latLngToLayerPoint([la, lo]), dx = u * k, dy = -v * k, p1 = p0.add([dx, dy]);
          const ang = Math.atan2(dy, dx), hl = Math.min(5, Math.hypot(dx, dy) * 0.4);
          const h1 = p1.subtract([hl * Math.cos(ang - 0.5), hl * Math.sin(ang - 0.5)]), h2 = p1.subtract([hl * Math.cos(ang + 0.5), hl * Math.sin(ang + 0.5)]);
          const ll = q => map.layerPointToLatLng(q);
          L.polyline([ll(p0), ll(p1), ll(h1), ll(p1), ll(h2)], { color: sp < 0.5 ? "#9BE7FF" : sp < 1 ? "#03C0FD" : sp < 1.5 ? "#FCD34D" : "#F08A24", weight: 1.4, opacity: 0.95, interactive: false }).addTo(g);
        }
        legends();
      };
      const setOver = (k, on) => {
        const o = OVER[k]; if (!o) return;
        if (on) { o.lay.addTo(map); if (o.slr && !o.lay.getLayers().length) drawSlr(); if (o.fc || o.fcs) drawFc(); if (o.boat) drawBoat(); if (o.hfr) drawHfr(); if (o.shipLegend && !shipKey) loadShipKey(); if (o.load && !o.loaded) { o.loaded = true; o.load(o.lay); } } else o.lay.remove();
        const cb = document.querySelector(`[data-over="${k}"]`); if (cb) cb.checked = on;
        if ((o.fc || o.fcs) && !on) drawFc();
        if (o.fcs && !on) { o.lay.clearLayers(); o.t = null; }
        legends();
      };
      document.querySelectorAll("[data-over]").forEach(cb => { cb.addEventListener("change", () => setOver(cb.dataset.over, cb.checked)); if (cb.checked) setOver(cb.dataset.over, true); });
      map.on("moveend", () => { if (map.hasLayer(OVER.hfr.lay)) drawHfr(); drawFc(); drawBoat(); });
      setInterval(() => Object.values(OVER).forEach(o => { if (o.live && map.hasLayer(o.lay)) o.lay.setParams({ t: Math.floor(Date.now() / 3e5) }); }), 3e5);
      overlay = setOver;
      map.on("focus click", () => map.scrollWheelZoom.enable());
      const bind = (m, s) => { m._cz = s; m.on("click", () => openPopup(m, s)); m.bindTooltip(s.name, { direction: "top", offset: [0, -4] }); return m; };
      const curDot = s => { const m = bind(L.circleMarker([s.lat, s.lon], { radius: 2, color: "#03C0FD", weight: 0, fillColor: "#03C0FD", fillOpacity: .95, bubblingMouseEvents: false }), s); markers[keyOf(s)] = m; return m; };
      const dot = s => bind(L.circleMarker([s.lat, s.lon], { bubblingMouseEvents: false, radius: 1.8, color: "#9FD8EE", weight: 0.8, fillColor: "#FFFFFF", fillOpacity: .9 }), s);
      const pin = s => { const m = bind(L.marker([s.lat, s.lon], { icon: iconFor(s), title: s.name, alt: s.name, keyboard: true, riseOnHover: true, zIndexOffset: s.buoy ? Math.round((s.wvht != null ? mFt(s.wvht) * 10 : 0)) : RANK[(stOf(s) || {}).c || "unknown"] * 100 }), s); markers[keyOf(s)] = m; return m; };
      layers.tide = L.layerGroup(tides.map(dot));
      layers.usgs = L.layerGroup(usgs.map(pin));
      layers.noaa = L.layerGroup([...live.map(pin), ...glk.map(pin)]);
      layers.cur = L.layerGroup(curs.map(curDot));
      layers.buoy = L.layerGroup(buoys.map(pin));
      const sync = () => {
        document.querySelectorAll("[data-layer]").forEach(cb => {
          const lay = layers[cb.dataset.layer], show = cb.checked && (cb.dataset.layer === "tide" ? map.getZoom() >= 7 : cb.dataset.layer === "cur" ? map.getZoom() >= 8 : true);
          show ? lay.addTo(map) : lay.remove();
        });
        const hint = $("#cz-zoomhint"); if (hint) hint.hidden = map.getZoom() >= 7;
        // live gauges always draw on top of forecast points
      };
      document.querySelectorAll("[data-layer]").forEach(cb => cb.addEventListener("change", sync));
      map.on("zoomend", sync);
      map.on("moveend", refreshLive);
      map.on("moveend", fillInView);
      map.on("click", e => openWx(e.latlng));
      const up = $("#cz-updated");
      if (up && status.updated) up.textContent = `Status updated ${new Date(status.updated).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
      sync(); showHome();
      document.querySelectorAll("[data-fly]").forEach(b => b.addEventListener("click", () => { const [a, c, z] = b.dataset.fly.split(",").map(Number); map.setView([a, c], z); }));
      const deep = decodeURIComponent(location.hash.slice(1)), dm = markers[deep]; // e.g. /metocean/#buoy:44013
      if (dm) { $("#cz-map").scrollIntoView({ block: "center" }); map.setView(dm.getLatLng(), 10); openPopup(dm, dm._cz); }
    };

    /* --- page header: what's on Metocean (counted from the data) and live highlights --- */
    const VARS = {
      "Water level & tides": ["Live water level", "Tide predictions (highs & lows)", "Flood status vs official flood levels", "Storm surge estimate", "7-day flood forecast", "Great Lakes water level", "Long-term sea level trend", "Sea level rise scenarios (1–10 ft)"],
      "Waves": ["Wave height", "Dominant wave period", "Wave direction", "Swell height, period & direction", "Wind-wave height, period & direction", "Wave steepness", "Directional wave spectrum", "Wave energy by period", "7-day wave & swell forecast", "Wave forecast map", "Surf height forecast", "Rip current risk"],
      "Wind & weather": ["Wind speed", "Wind gusts", "Wind direction", "Wind forecast map", "Air temperature", "Air pressure", "Rain chance", "Rain radar", "Satellite clouds", "Lightning", "NWS warnings & advisories", "Marine forecast", "Hurricane cone, track & watches"],
      "Water": ["Water temperature", "Satellite sea surface temperature", "Temperature breaks (fronts)", "Satellite chlorophyll", "Salinity", "Conductivity", "Dissolved oxygen", "Turbidity", "pH", "Sea & lake ice"],
      "Currents": ["Tidal current predictions", "Measured surface currents (HF radar)", "Current forecast (models)"],
      "Seafloor & navigation": ["Water depth", "Nautical charts", "Ship traffic"],
      "Life, safety & rules": ["Right whale speed zones", "Red tide", "Shellfish closures", "Fishing & shellfish rules", "Sun, moon & solunar times"],
    };
    const fillHero = updated => {
      const n = Object.values(VARS).flat().length, places = live.length + glk.length + usgs.length + buoys.length + curs.length + tides.length;
      const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
      set("#cz-n-vars", n); set("#cz-n-places", places.toLocaleString()); set("#cz-n-layers", document.querySelectorAll("[data-over], [data-layer]").length);
      const vs = $("#cz-vars"); if (vs) vs.innerHTML = Object.entries(VARS).map(([g, l]) => `<div class="cz-vars__grp"><h4>${esc(g)}</h4><ul>${l.map(v => `<li>${esc(v)}</li>`).join("")}</ul></div>`).join("");
      const ul = $("#cz-now"); if (!ul) return;
      const fresh = buoys.filter(b => Date.now() - Date.parse(b.t) < 3 * 3600e3 && b.lat > 15 && b.lat < 72 && b.lon < -60);
      const top = (arr, k) => arr.filter(b => b[k] != null).reduce((a, b) => (!a || b[k] > a[k] ? b : a), null);
      const tc = x => x === x.toUpperCase() ? x.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase()).replace(/\b(Of|The|And)\b/g, w => w.toLowerCase()).replace(/\b([A-Z][a-z])\b$/, m => m.toUpperCase()) : x;
      const nice = b => String(b.name || "").replace(/^\s*[A-Z0-9]{5,7}\s*-\s*/, "").split(/\s+-\s+/).map(x => tc(x.trim())).join(" – ") || `Buoy ${b.id}`;
      const rows = [], row = (key, what, where, val) => rows.push(`<li><button type="button" data-key="${esc(key)}"><span>${what}</span><em>${esc(where)}</em><strong>${val}</strong></button></li>`);
      const wv = top(fresh, "wvht"); if (wv) row(keyOf(wv), "Biggest waves", nice(wv), `${mFt(wv.wvht).toFixed(0)} ft`);
      const wd = top(fresh, "wspd"); if (wd) row(keyOf(wd), "Strongest wind", nice(wd), `${Math.round(kn(wd.wspd))} kn`);
      const wt = top(fresh, "wtmp"); if (wt) row(keyOf(wt), "Warmest water", nice(wt), `${Math.round(cF(wt.wtmp))}°F`);
      const fl = live.filter(st => ["action", "minor", "moderate", "major"].includes((stOf(st) || {}).c)).sort((a, b) => RANK[stOf(b).c] - RANK[stOf(a).c]);
      if (fl.length) row(keyOf(fl[0]), `${fl.length} tide gauge${fl.length > 1 ? "s" : ""} near or above flood level`, `Worst: ${fl[0].name}`, CAT[stOf(fl[0]).c].replace(" expected", ""));
      else row(keyOf(live[0]), "Coastal flooding", "No NOAA tide gauge is near flood level", "None");
      if (storms.length) row("over:tc:25,-60,3", `${storms.length} active tropical storm${storms.length > 1 ? "s" : ""}`, storms.map(x => x.name).filter(Boolean).join(", "), "Track");
      ul.innerHTML = rows.join("");
      const upd = $("#cz-live-upd"); if (upd && updated) upd.textContent = `Buoys updated ${agoTxt(Date.parse(updated))}`;
      ul.onclick = e => { const b = e.target.closest("button[data-key]"); if (!b) return; $("#cz-map").scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => go(b.dataset.key, true), 350); };
    };

    /* --- guided tour: drives the real map, step by step, with captions (autoplays; Back/Next/Pause; Esc closes) --- */
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const waitFor = async (fn, ms = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(200); } return null; };
    const panel = () => (side && wide() ? side : $(".leaflet-popup-content"));
    const inPanel = sel => panel()?.querySelector(sel);
    const reveal = async sel => { const el = await waitFor(() => inPanel(sel)); const c = panel(); if (el && c) c.scrollTo({ top: Math.max(0, el.offsetTop - 14), behavior: "smooth" }); return el; };
    const typeInto = async (input, text) => { input.value = ""; for (const ch of text) { input.value += ch; input.dispatchEvent(new Event("input")); await sleep(70); } };
    const toMap = () => $("#cz-map").scrollIntoView({ behavior: "smooth", block: wide() ? "center" : "start" });
    const TOUR = [
      { t: "Find any place", d: "Search a town, harbour, buoy number or station. Or press “Use my location” for the conditions nearest you.",
        run: async () => { $("#coast-finder").scrollIntoView({ behavior: "smooth", block: "start" }); await sleep(500); await typeInto(q, "Woods Hole"); }, hl: () => $(".cz-finder__bar") },
      { t: "Tides & water level", d: "Every NOAA tide gauge shows the live water level against the predicted tide, the next highs and lows, and whether it is near flood level.",
        run: async () => { q.value = ""; search(); toMap(); await sleep(400); go("8447930"); await waitFor(() => panel() && !inPanel(".cz-pop__load")); }, hl: () => panel() },
      { t: "Full 7-day flood forecast", d: "Open any tide station for its 7-day high tides, surge estimate and official flood levels, plus the weather and sea forecast there.",
        run: async () => { await reveal(".cz-pop__go"); }, hl: () => inPanel(".cz-pop__go") },
      { t: "Buoys: waves, wind & water", d: "Buoys report waves, wind, gusts, water and air temperature and pressure, with the swell and wind-wave parts shown separately.",
        run: async () => { go("buoy:44097"); await waitFor(() => inPanel(".cz-spec") || inPanel(".cz-cmp")); panel()?.scrollTo({ top: 0, behavior: "smooth" }); }, hl: () => panel() },
      { t: "Directional wave spectrum", d: "Where the wave energy comes from and at what period. North is up; long-period swell sits near the centre, short wind waves at the edge.",
        run: async () => { await reveal(".cz-spec"); }, hl: () => inPanel(".cz-spec") },
      { t: "Forecast vs. observations", d: "The buoy (solid) and the NOAA wave model (dashed) on the same chart: two days back to check the model, seven days ahead.",
        run: async () => { await reveal(".cz-cmp"); }, hl: () => inPanel(".cz-cmp") },
      { t: "A forecast for any spot", d: "Click anywhere on the water: wind, gusts, waves, temperature and depth, the official marine forecast and any warnings for that exact point.",
        run: async () => { if (wide()) side.innerHTML = ""; map.closePopup(); go("wx:41.45,-70.3"); await waitFor(() => inPanel(".cz-wx__cards")); panel()?.scrollTo({ top: 0, behavior: "smooth" }); }, hl: () => inPanel(".cz-wx__cards") || panel() },
      { t: "7-day swell forecast", d: "Wave height, period and direction day by day, with the nearest buoy’s observations on the same plots.",
        run: async () => { await waitFor(() => [...(panel()?.querySelectorAll(".cz-wx__sec") || [])].find(e => /swell/i.test(e.textContent)), 15000); const el = [...panel().querySelectorAll(".cz-wx__sec")].find(e => /swell/i.test(e.textContent)); if (el) panel().scrollTo({ top: el.offsetTop - 14, behavior: "smooth" }); },
        hl: () => [...(panel()?.querySelectorAll(".cz-wx__sec") || [])].find(e => /swell/i.test(e.textContent)) },
      { t: "Tidal currents", d: "2,500 current stations: slack water, strongest flood and ebb, and the speed curve for the next day and a half.",
        run: async () => { go("cur:COD0911"); await waitFor(() => inPanel(".cz-mini")); }, hl: () => inPanel(".cz-mini") || panel() },
      { t: "Storm surge & forecast maps", d: "Water above or below normal along the coast for the next four days, from NOAA’s surge model. Drag the time slider to watch it change; wind and wave forecasts work the same way.",
        run: async () => { map.closePopup(); if (wide()) showHome(); overlay("sst", false); overlay("surge", true); map.setView([40.3, -72.6], 7); await sleep(1500); const r = $("#cz-fc-r"); if (r) for (let v = 0; v <= 16; v += 1) { r.value = v; r.dispatchEvent(new Event("input")); await sleep(550); } }, hl: () => $(".cz-fc") },
      { t: "Fishing charts", d: "Satellite chlorophyll: red, plankton-rich water holds bait; blue is clear offshore water. Temperature breaks and sea temperature are one switch away.",
        run: async () => { overlay("surge", false); overlay("sst", false); overlay("chl", true); map.setView([39.4, -72], 6); await sleep(2500); }, hl: () => $("#cz-map") },
      { t: "Depth & sea level rise", d: "Seabed depth for US waters, and what would flood at high tide with 1 to 10 ft more sea level, down to street level.",
        run: async () => { overlay("fronts", false); overlay("chl", false); overlay("sst", false); overlay("slr", true); map.setView([42.355, -71.05], 13); await sleep(800); }, hl: () => $("#cz-legends") },
      { t: "Fishing & shellfish rules", d: "Live shellfish closures on the map, and the official fishing and shellfish rules for every coastal state.",
        run: async () => { overlay("slr", false); const r = $("#cz-rules-state"); $("#rules").scrollIntoView({ behavior: "smooth", block: "center" }); await sleep(600); if (r && r.options.length > 1) { r.value = "MA"; r.dispatchEvent(new Event("change")); } }, hl: () => $("#rules .split > div") },
      { t: "You’re ready", d: `${Object.values(VARS).flat().length} variables, free and updated around the clock. Click anywhere on the water to start.`,
        run: async () => { toMap(); }, hl: () => $("#cz-map") },
    ];
    let tour = null;
    const tourEnd = () => {
      if (!tour) return;
      clearTimeout(tour.timer); document.removeEventListener("keydown", tour.key);
      tour.el.remove(); document.querySelectorAll(".cz-tour-hl").forEach(e => e.classList.remove("cz-tour-hl"));
      document.querySelectorAll("[data-over]").forEach(cb => overlay(cb.dataset.over, tour.start.includes(cb.dataset.over)));
      map.closePopup(); if (side && wide()) showHome(); map.fitBounds([[24, -125], [49.5, -66]]);
      tour = null;
    };
    const tourShow = async i => {
      if (!tour) return;
      clearTimeout(tour.timer);
      i = Math.max(0, Math.min(TOUR.length - 1, i)); tour.i = i; const st = TOUR[i], my = ++tour.n;
      const el = tour.el;
      el.querySelector(".cz-tour__n").textContent = `Step ${i + 1} of ${TOUR.length}`;
      el.querySelector("h3").textContent = st.t; el.querySelector("p").textContent = st.d;
      el.querySelector("[data-t=prev]").disabled = i === 0;
      el.querySelector("[data-t=next]").textContent = i === TOUR.length - 1 ? "Finish" : "Next";
      el.querySelector(".cz-tour__dots").innerHTML = TOUR.map((_, k) => `<i class="${k < i ? "is-done" : k === i ? "is-on" : ""}"></i>`).join("");
      const bar = el.querySelector(".cz-tour__bar i"); bar.style.transition = "none"; bar.style.width = "0";
      document.querySelectorAll(".cz-tour-hl").forEach(e => e.classList.remove("cz-tour-hl"));
      el.classList.add("is-busy");
      try { await st.run(); } catch (e) { /* keep going */ }
      if (!tour || my !== tour.n) return;
      el.classList.remove("is-busy");
      const h = st.hl?.(); if (h) h.classList.add("cz-tour-hl");
      const pp = h?.closest?.(".leaflet-popup") || (h === panel() && !wide() ? $(".leaflet-popup") : null);
      if (pp) pp.scrollIntoView({ behavior: "smooth", block: "start" }); // phones: keep the popup on screen above the caption card
      const dur = 5200 + st.d.length * 28;
      if (tour.play && i < TOUR.length - 1) {
        requestAnimationFrame(() => { bar.style.transition = `width ${dur}ms linear`; bar.style.width = "100%"; });
        tour.timer = setTimeout(() => tourShow(i + 1), dur);
      }
    };
    const tourStart = () => {
      if (!map) return;
      if (tour) tourEnd();
      const el = document.createElement("div");
      el.className = "cz-tour"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Metocean guided tour");
      el.innerHTML = `<div class="cz-tour__bar"><i></i></div><div class="cz-tour__head"><span class="cz-tour__n"></span><span class="cz-tour__dots"></span><button type="button" class="cz-tour__x" data-t="close" aria-label="Close the tour">×</button></div><h3></h3><p aria-live="polite"></p>
        <div class="cz-tour__ctl"><button type="button" data-t="prev">Back</button><button type="button" data-t="play">Pause</button><button type="button" class="is-main" data-t="next">Next</button></div>`;
      document.body.appendChild(el);
      tour = { el, i: 0, n: 0, play: true, start: [...document.querySelectorAll("[data-over]:checked")].map(c => c.dataset.over) };
      el.addEventListener("click", e => {
        const b = e.target.closest("button[data-t]"); if (!b || !tour) return;
        const a = b.dataset.t;
        if (a === "close") return tourEnd();
        if (a === "next") return tour.i === TOUR.length - 1 ? tourEnd() : tourShow(tour.i + 1);
        if (a === "prev") return tourShow(tour.i - 1);
        if (a === "play") { tour.play = !tour.play; b.textContent = tour.play ? "Pause" : "Play"; if (tour.play) tourShow(tour.i + 1 < TOUR.length ? tour.i + 1 : tour.i); else { clearTimeout(tour.timer); const bar = el.querySelector(".cz-tour__bar i"); bar.style.width = getComputedStyle(bar).width; bar.style.transition = "none"; } }
      });
      tour.key = e => { if (e.key === "Escape") tourEnd(); else if (e.key === "ArrowRight") tourShow(tour.i + 1); else if (e.key === "ArrowLeft") tourShow(tour.i - 1); };
      document.addEventListener("keydown", tour.key);
      tourShow(0);
    };
    document.querySelectorAll("[data-tour]").forEach(b => b.addEventListener("click", tourStart));

    /* capture mode for the home page reel, e.g. ?shot=map&bare=1&on=chl&off=sst&view=39.4,-72,6  or  ?shot=buoy:44097&at=.cz-spec */
    const shoot = async () => {
      if (SHOT.get("nomk")) document.querySelectorAll("[data-layer]").forEach(cb => { if (cb.checked) { cb.checked = false; cb.dispatchEvent(new Event("change")); } });
      (SHOT.get("off") || "").split(",").filter(Boolean).forEach(k => overlay(k, false));
      (SHOT.get("on") || "").split(",").filter(Boolean).forEach(k => overlay(k, true));
      const v = SHOT.get("view"); if (v) { const [a, c, z] = v.split(",").map(Number); map.setView([a, c], z, { animate: false }); }
      const fc = SHOT.get("fc"); if (fc) { const r = $("#cz-fc-r"); if (r) { r.value = fc; r.dispatchEvent(new Event("input")); } }
      const k = SHOT.get("shot"); if (k !== "map") go(k, true);
      const at = SHOT.get("at"); if (at) { const el = await waitFor(() => inPanel(at), 25000); if (el) panel().scrollTo({ top: Math.max(0, el.offsetTop - 12) }); }
    };

    Promise.all([json(LIVE_SRC), json(TIDE_SRC), json(USGS_SRC).catch(() => []), json(STATUS_SRC).catch(() => null), json(BUOY_SRC).catch(() => ({ b: [] })), json(CUR_SRC).catch(() => []), json(GL_SRC).catch(() => []), json(SLT_SRC).catch(() => ({})), json(WQ_SRC).catch(() => ({ s: {} }))]).then(([l, t, u, st, bu, cu, g, sl, w]) => {
      glk = g.map(glObj); slt = sl; wq = w.s;
      live = l; tides = t.map(tideObj); usgs = u.map(usgsObj); if (st) status = st; buoys = bu.b.map(buoyObj); curs = cu.map(curObj); storms = bu.storms || [];
      renderAll(); buildMap(); fillHero(bu.updated);
      if (SHOT.get("shot")) shoot();
      if (location.hash === "#tour") setTimeout(tourStart, 600);
    }).catch(() => { msg.textContent = "Couldn't load the station list. Please refresh the page."; });
  }

  /* ================= Rules picker ================= */
  const rp = $("#cz-rules-state");
  if (rp) loadRules().then(r => {
    const keys = Object.keys(r.states).sort((a, b) => r.states[a].name.localeCompare(r.states[b].name));
    rp.innerHTML = `<option value="">Choose a state or territory</option>` + keys.map(k => `<option value="${esc(k)}">${esc(r.states[k].name)}</option>`).join("");
    const out = $("#cz-rules-out"), fed = $("#cz-rules-fed"), sh = $("#cz-rules-sharks");
    rp.addEventListener("change", () => { out.innerHTML = rp.value ? rulesHtml(r, rp.value) : ""; });
    if (fed) fed.innerHTML = (r.federal || []).map(f => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name)} ↗</a></li>`).join("");
    if (sh && r.sharks) sh.innerHTML = `${esc(r.sharks.note)} ${r.sharks.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)} ↗</a>`).join(" · ")}`;
  });

  /* ================= Station page ================= */
  const root = $("#coast-station");
  if (!root) return;
  const id = new URLSearchParams(location.search).get("id");

  json(LIVE_SRC).then(async liveList => {
    let s = liveList.find(x => x.id === id);
    if (!s) { const t = (await json(TIDE_SRC)).find(p => p[0] === id); if (t) s = tideObj(t); }
    if (!s) { $("#st-name").textContent = "Station not found"; $("#st-status").innerHTML = '<p>We couldn\'t find that station. <a href="/metocean/">Choose one from the map</a>.</p>'; return; }
    const gauge = s.tideOnly ? nearest(liveList, s.lat, s.lon)[0] : null;
    document.title = `${s.name}, ${stateName(s.st)}: ${s.tideOnly ? "tide forecast" : "tide, flood & weather"} — Metocean — TeriLabs`;
    $("#st-name").textContent = s.name;
    $("#st-kicker").textContent = `${s.tideOnly ? "Tide forecast point" : "Live tide gauge"} · ${stateName(s.st)}`;
    $("#st-meta").innerHTML = `NOAA station <a href="https://tidesandcurrents.noaa.gov/${s.tideOnly ? "noaatidepredictions.html?id=" : "stationhome.html?id="}${esc(s.id)}" rel="noopener" style="color:inherit">${esc(s.id)}</a> · ${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}`;
    $("#al-station").value = `${s.id} ${s.name}, ${s.st}`;

    const now = stationNow(s);
    const start = new Date(now.getTime() - 24 * 3600e3);
    const curveParams = s.tideOnly && !s.harmonic
      ? { product: "predictions", datum: "MLLW", interval: "hilo", begin_date: ymd(new Date(start.getTime() - 864e5)), range: String(24 * 11) }
      : { product: "predictions", datum: "MLLW", interval: "30", begin_date: ymd(start), range: String(24 * 9) };
    const none = Promise.resolve({});
    const [pred, hilo, obs, temp, wind, alerts, outlook] = await Promise.all([
      get(s.id, curveParams),
      get(s.id, { product: "predictions", datum: "MLLW", interval: "hilo", begin_date: ymd(now), range: String(24 * 7) }),
      s.tideOnly ? none : get(s.id, { product: "water_level", datum: "MLLW", range: "30" }),
      s.tideOnly ? none : get(s.id, { product: "water_temperature", date: "latest" }),
      s.tideOnly ? none : get(s.id, { product: "wind", date: "latest" }),
      fetch(`https://api.weather.gov/alerts/active?point=${s.lat},${s.lon}`, { headers: { Accept: "application/geo+json" } }).then(r => r.json()).catch(() => null),
      s.tideOnly ? Promise.resolve(null) : fetch(`https://api.tidesandcurrents.noaa.gov/dpapi/prod/webapi/htf/htf_met_year_annual_outlook.json?station=${s.id}`).then(r => r.json()).catch(() => null),
    ]);

    let P = (pred.predictions || []).map(p => ({ t: wall(p.t), v: +p.v }));
    if (s.tideOnly && !s.harmonic && P.length > 1) { // smooth curve between highs and lows
      const out = [], t0 = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()), t1 = t0 + 9 * 864e5;
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1];
        for (let t = Math.ceil(a.t / 18e5) * 18e5; t < b.t; t += 18e5) {
          if (t < t0 || t > t1) continue;
          out.push({ t: new Date(t), v: a.v + (b.v - a.v) * (1 - Math.cos(Math.PI * (t - a.t) / (b.t - a.t))) / 2 });
        }
      }
      P = out;
    }
    const O = (obs.data || []).filter(o => o.v !== "").map(o => ({ t: wall(o.t), v: +o.v }));
    const H = (hilo.predictions || []).map(p => ({ t: wall(p.t), v: +p.v, type: p.type }));
    if (!P.length) { $("#st-status").innerHTML = "<p>NOAA isn't returning tide forecasts for this station right now. Please try again later.</p>"; return; }

    const predAt = t => {
      const i = P.findIndex(p => p.t >= t); if (i <= 0) return i === 0 ? P[0].v : null;
      const a = P[i - 1], b = P[i]; return a.v + (b.v - a.v) * (t - a.t) / (b.t - a.t);
    };
    const last = O[O.length - 1];
    const fresh = last && (now - last.t) < 3 * 3600e3;
    let anom = null;
    if (fresh) {
      const recent = O.filter(o => last.t - o.t <= 3 * 3600e3).map(o => o.v - predAt(o.t)).filter(Number.isFinite);
      if (recent.length) anom = recent.reduce((a, b) => a + b, 0) / recent.length;
    }
    const fade = t => { const h = (t - now) / 3600e3; return h < 0 ? 0 : Math.max(0, 1 - h / 48); };
    const estAt = (t, v) => anom == null ? v : v + anom * fade(t);

    const highs = H.filter(h => h.type === "H" && h.t >= new Date(now.getTime() - 3600e3)).map(h => ({ ...h, est: estAt(h.t, h.v) }));
    const worst = highs.map(h => ({ h, c: classify(h.est, s) })).filter(x => x.c && x.c.k !== "ok");
    const rank = { major: 4, moderate: 3, minor: 2, near: 1 };
    worst.sort((a, b) => rank[b.c.k] - rank[a.c.k] || a.h.t - b.h.t);

    /* --- Status banner --- */
    const st = $("#st-status");
    const gaugeLink = gauge ? `<a href="${stationUrl(gauge[1].id)}">${esc(gauge[1].name)}</a> (${fmtMi(gauge[0])} away)` : "";
    if (s.tideOnly) {
      const top = highs.length ? highs.reduce((a, b) => (b.v > a.v ? b : a)) : null;
      st.className = "cz-status is-info";
      st.innerHTML = `<b>${top ? `Highest tide this week: ${ft(top.v)}, ${fDay(top.t)} at ${fTime(top.t)}` : "Tide forecast"}</b><p>This is a NOAA tide forecast point, with no live gauge. It shows the normal tide but not storm surge. For live water levels${gauge && gauge[1].minor != null ? " and flood forecasts" : ""}, see the nearest gauge: ${gaugeLink}.</p>`;
    } else if (s.minor == null) {
      st.className = "cz-status is-info";
      st.innerHTML = `<b>Tides only.</b><p>There are no official flood levels for this station, so we can't flag flooding. The tide forecast and live water level are below.</p>`;
    } else if (!worst.length) {
      const top = Math.max(...highs.map(h => h.est));
      st.className = "cz-status is-ok";
      st.innerHTML = `<b>No coastal flooding expected in the next 7 days</b><p>The highest tide this week is ${ft(top)}, ${ft(s.minor - top)} below the minor flood level (${ft(s.minor)}).</p>`;
    } else {
      const w = worst[0], flooding = w.c.k !== "near";
      const count = worst.filter(x => x.c.k !== "near").length;
      st.className = `cz-status ${w.c.cls}`;
      st.innerHTML = flooding
        ? `<b>${w.c.label} possible ${fDay(w.h.t)} around ${fTime(w.h.t)}</b><p>The high tide is forecast to reach ${ft(w.h.est)}, above the ${w.c.k} flood level. ${count > 1 ? `${count} high tides this week reach flood level.` : ""} Check the days below and plan ahead.</p>`
        : `<b>High tides near flood level ${fDay(w.h.t)}</b><p>The highest tide is forecast at ${ft(w.h.est)}, within half a foot of the minor flood level (${ft(s.minor)}). Low spots right at the shore may get wet, especially with an onshore wind.</p>`;
    }

    /* --- Official alerts --- */
    const feats = (alerts && alerts.features) || [];
    $("#st-alerts").innerHTML = feats.map(f => {
      const p = f.properties, hot = /Coastal Flood|Storm Surge|Hurricane|Tropical Storm|Tsunami|High Surf|Lakeshore/i.test(p.event);
      return `<details class="cz-alert ${hot ? "is-hot" : ""}"><summary><b>${esc(p.event)}</b> · National Weather Service${p.ends || p.expires ? ` · until ${esc(new Date(p.ends || p.expires).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }))}` : ""}</summary><p>${esc(p.headline || "")}</p><p>${esc(p.description || "").replace(/\n\n/g, "</p><p>").replace(/\n/g, " ")}</p></details>`;
    }).join("");

    /* --- Now cards --- */
    const cards = [];
    if (last) {
      const ago = Math.round((now - last.t) / 60e3);
      cards.push(`<div class="cz-card"><span>Water level now</span><b>${ft(last.v)}</b><small>${fresh ? (ago < 60 ? `${ago} min ago` : `${Math.round(ago / 60)} h ago`) : "No recent reading"}</small></div>`);
      if (anom != null) {
        const d = anom, word = Math.abs(d) < 0.15 ? "On forecast" : d > 0 ? "Running high" : "Running low";
        cards.push(`<div class="cz-card ${d >= 0.5 ? "is-warn" : ""}"><span>Compared with tide forecast</span><b>${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} ft</b><small>${word}${d >= 0.5 ? ": wind or storm is pushing water in" : ""}</small></div>`);
      }
    }
    const nextH = highs.find(h => h.t > now), nextL = H.find(h => h.type === "L" && h.t > now);
    if (nextH) cards.push(`<div class="cz-card"><span>Next high tide</span><b>${fTime(nextH.t)}</b><small>${fDay(nextH.t)} · ${ft(nextH.est)}</small></div>`);
    if (nextL) cards.push(`<div class="cz-card"><span>Next low tide</span><b>${fTime(nextL.t)}</b><small>${fDay(nextL.t)} · ${ft(nextL.v)}</small></div>`);
    const tv = temp.data?.[0]?.v, wv = wind.data?.[0];
    if (tv) cards.push(`<div class="cz-card"><span>Water temperature</span><b>${(+tv).toFixed(0)}°F</b><small>${((+tv - 32) * 5 / 9).toFixed(0)}°C</small></div>`);
    if (wv && wv.s !== "") cards.push(`<div class="cz-card"><span>Wind</span><b>${Math.round(+wv.s)} kn ${esc(wv.dr)}</b><small>Gusts ${Math.round(+wv.g)} kn</small></div>`);
    if (gauge) cards.push(`<div class="cz-card"><span>Nearest live gauge</span><b><a href="${stationUrl(gauge[1].id)}">${esc(gauge[1].name)}</a></b><small>${fmtMi(gauge[0])} away</small></div>`);
    $("#st-now").innerHTML = cards.join("");
    wxForecast(s.lat, s.lon, true).then(h => { $("#st-wx").innerHTML = h; }).catch(() => { $("#st-wx").innerHTML = "<p>The forecast isn't loading right now.</p>"; });
    json(BUOY_SRC).then(d => { // nearest buoy with waves or water temperature, within 40 miles
      const n = nearest(d.b.map(buoyObj).filter(b => b.wvht != null || b.wtmp != null), s.lat, s.lon)[0];
      if (!n || n[0] > 40) return;
      const b = n[1], main = b.wvht != null ? `${mFt(b.wvht).toFixed(1)} ft waves` : `${Math.round(cF(b.wtmp))}°F water`;
      $("#st-now").insertAdjacentHTML("beforeend", `<div class="cz-card"><span>Nearest buoy</span><b><a href="/metocean/#buoy:${encodeURIComponent(b.id)}">${main}</a></b><small>${esc(b.name)} · ${fmtMi(n[0])} · ${agoTxt(Date.parse(b.t))}</small></div>`);
    }).catch(() => {});

    /* --- Days --- */
    const byDay = {};
    highs.forEach(h => (byDay[fDay(h.t)] ||= []).push(h));
    $("#st-days").innerHTML = Object.entries(byDay).slice(0, 7).map(([day, hs]) => {
      const top = hs.reduce((a, b) => (b.est > a.est ? b : a));
      const c = classify(top.est, s);
      return `<div class="cz-day ${c ? c.cls : ""}"><h3>${day}</h3><span class="cz-chip">${c ? c.label : "Tides"}</span>${hs.map(h => `<p><b>${fTime(h.t)}</b> ${ft(h.est)}${Math.abs(h.est - h.v) >= 0.05 ? `<small>tide ${ft(h.v)}</small>` : ""}</p>`).join("")}</div>`;
    }).join("");

    /* --- Flood levels + yearly outlook --- */
    if (s.tideOnly) {
      $("#st-levels").innerHTML = `<h3>Flood levels</h3><p>Flood levels are set only at live gauges. ${gauge && gauge[1].minor != null ? `The nearest one with flood levels is ${gaugeLink}.` : `Nearest live gauge: ${gaugeLink}.`}</p><p class="small">A TeriLabs gauge can give your exact spot live readings and flood alerts. <a href="#alerts-cta">Join the waitlist</a>.</p>`;
      $("#st-outlook").innerHTML = `<h3>Forecast type</h3><p>${s.harmonic ? "Full NOAA harmonic tide prediction for this spot." : `NOAA predicts high and low tides here from a nearby reference station; the curve between them is smoothed.`}</p>`;
    } else {
      $("#st-levels").innerHTML = s.minor == null ? `<h3>Flood levels</h3><p>No official flood levels for this station.</p>` :
        `<h3>Flood levels at this station</h3><table class="cz-levels">
          <tr><td><i class="is-minor"></i>Minor</td><td>${ft(s.minor)}</td><td>Water on low roads, parking lots and docks near the shore.</td></tr>
          ${s.moderate != null ? `<tr><td><i class="is-moderate"></i>Moderate</td><td>${ft(s.moderate)}</td><td>Some homes and businesses flooded, roads closed.</td></tr>` : ""}
          ${s.major != null ? `<tr><td><i class="is-major"></i>Major</td><td>${ft(s.major)}</td><td>Widespread flooding, evacuations possible.</td></tr>` : ""}
          ${s.mhhw != null ? `<tr><td><i class="is-mhhw"></i>Normal high tide</td><td>${ft(s.mhhw)}</td><td>Average of the higher high tide each day (MHHW).</td></tr>` : ""}
        </table><p class="small">Source: ${s.fsrc === "NWS" ? "National Weather Service flood levels for this gauge" : "NOAA high-tide flooding levels"}.</p>`;
      const ol = outlook?.MetYearAnnualOutlook?.slice(-1)[0];
      json(SLT_SRC).then(t => { if (t[s.id]) $("#st-outlook").insertAdjacentHTML("beforeend", `<h3>Sea level rise</h3><p>${sltLine(t[s.id])} Source: NOAA sea level trends.</p>`); }).catch(() => {});
      $("#st-outlook").innerHTML = ol ? `<h3>This year's outlook</h3><p class="cz-big">${ol.lowConf}–${ol.highConf}</p><p>high-tide flood days NOAA expects here between May ${ol.metYear} and April ${ol.metYear + 1}. Rising seas make these days more common every year.</p>`
        : `<h3>This year's outlook</h3><p>NOAA doesn't publish a yearly high-tide flooding outlook for this station.</p>`;
    }
    if (s.tideOnly) document.querySelectorAll(".k-obs, .k-est").forEach(i => i.parentElement.hidden = true);
    if (s.tideOnly) document.querySelectorAll(".k-flood").forEach(i => i.parentElement.hidden = true);

    /* --- Chart --- */
    const chartEl = $("#st-chart");
    const EST = anom == null ? [] : P.filter(p => p.t >= now && p.t <= new Date(now.getTime() + 48 * 3600e3)).map(p => ({ t: p.t, v: estAt(p.t, p.v) }));
    const draw = () => {
      const W = chartEl.clientWidth, Hh = W < 600 ? 240 : 320, m = { l: 44, r: 12, t: 14, b: 34 };
      const t0 = P[0].t.getTime(), t1 = P[P.length - 1].t.getTime();
      const vals = [...P, ...O, ...EST].map(p => p.v);
      let lo = Math.min(...vals), hi = Math.max(...vals);
      const lines = [];
      if (s.mhhw != null) lines.push(["Normal high tide", s.mhhw, "mhhw"]);
      if (s.minor != null) lines.push(["Minor flood", s.minor, "minor"]);
      if (s.moderate != null && hi > s.minor - 1) lines.push(["Moderate", s.moderate, "moderate"]);
      if (s.major != null && hi > s.moderate - 0.5) lines.push(["Major", s.major, "major"]);
      lines.forEach(l => { hi = Math.max(hi, l[1]); });
      lo = Math.floor(lo - 0.3); hi = Math.ceil(hi + 0.3);
      const x = t => m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r), y = v => m.t + (hi - v) / (hi - lo) * (Hh - m.t - m.b);
      const path = pts => pts.map((p, i) => `${i ? "L" : "M"}${x(p.t.getTime()).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
      const step = (hi - lo) > 8 ? 2 : 1;
      let g = "";
      for (let v = lo; v <= hi; v += step) g += `<line class="g" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
      for (let d = new Date(Date.UTC(P[0].t.getUTCFullYear(), P[0].t.getUTCMonth(), P[0].t.getUTCDate() + 1)); d.getTime() < t1; d = new Date(d.getTime() + 864e5)) {
        const X = x(d.getTime()); g += `<line class="g" x1="${X}" x2="${X}" y1="${m.t}" y2="${Hh - m.b}"/>`;
        if (X + 70 < W) g += `<text class="ax" x="${X + 4}" y="${Hh - m.b + 18}">${W < 600 ? DAYS[d.getUTCDay()] : fDay(d)}</text>`;
      }
      lines.forEach(([label, v, k]) => { g += `<line class="lv lv-${k}" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="lvt lvt-${k}" x="${W - m.r - 4}" y="${y(v) - 5}" text-anchor="end">${label} ${v.toFixed(1)}</text>`; });
      const nx = x(now.getTime());
      g += `<line class="now" x1="${nx}" x2="${nx}" y1="${m.t}" y2="${Hh - m.b}"/><text class="nowt" x="${nx + 4}" y="${m.t + 10}">Now</text>`;
      g += `<path class="pred" d="${path(P)}"/>`;
      if (EST.length) g += `<path class="est" d="${path(EST)}"/>`;
      if (O.length) g += `<path class="obs" d="${path(O)}"/>`;
      chartEl.innerHTML = `<svg width="${W}" height="${Hh}" role="img" aria-label="Water level chart for ${esc(s.name)}">${g}<line class="hair" id="hair" y1="${m.t}" y2="${Hh - m.b}" visibility="hidden"/><rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${Hh}" fill="transparent" id="hit"/></svg><div class="cz-tip" id="tip" hidden></div>`;
      const hit = chartEl.querySelector("#hit"), hair = chartEl.querySelector("#hair"), tip = chartEl.querySelector("#tip");
      const near = (arr, t) => arr.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a, arr[0]);
      hit.addEventListener("pointermove", ev => {
        const r = hit.getBoundingClientRect(), px = ev.clientX - r.left + m.l;
        const t = t0 + (px - m.l) / (W - m.l - m.r) * (t1 - t0), p = near(P, t);
        const X = x(p.t.getTime());
        hair.setAttribute("x1", X); hair.setAttribute("x2", X); hair.setAttribute("visibility", "visible");
        const o = O.length && Math.abs(near(O, t).t - t) < 20 * 60e3 ? near(O, t) : null;
        const e = EST.length && p.t >= EST[0].t && p.t <= EST[EST.length - 1].t ? estAt(p.t, p.v) : null;
        tip.hidden = false;
        tip.innerHTML = `<b>${fDay(p.t)}, ${fTime(p.t)}</b><br>Tide forecast ${ft(p.v)}${o ? `<br>Measured ${ft(o.v)}` : ""}${e != null ? `<br>With surge ${ft(e)}` : ""}`;
        tip.style.left = `${Math.min(X + 10, W - 180)}px`;
      });
      hit.addEventListener("pointerleave", () => { hair.setAttribute("visibility", "hidden"); tip.hidden = true; });
    };
    draw();
    let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(draw, 150); });
  }).catch(() => { $("#st-status").innerHTML = "<p>Couldn't load the station list. Please refresh the page.</p>"; });
})();
