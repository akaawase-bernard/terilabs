/* TeriLabs — site interactions. No frameworks, no trackers. */

/* ---- Settings: edit these two lines when your accounts are ready ---- */
const SETTINGS = {
  // Buy Me a Coffee (or Ko-fi) page. Every "coffee" button points here.
  coffeeUrl: "https://buymeacoffee.com/terilabs",
  // Form backend (e.g. https://formspree.io/f/abcd1234). Leave empty and
  // forms fall back to opening an email to the address below.
  formEndpoint: "",
  email: "info@terilabs.org",
};

(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  /* Current page in nav */
  const page = document.body.dataset.page;
  if (page) $$(`.nav [data-nav="${page}"]`).forEach(a => a.setAttribute("aria-current", "page"));

  /* Mobile menu */
  const toggle = $(".nav-toggle"), nav = $("#nav");
  if (toggle && nav) {
    const close = () => { nav.classList.remove("is-open"); toggle.setAttribute("aria-expanded", false); document.body.style.overflow = ""; };
    toggle.addEventListener("click", e => {
      e.stopPropagation();
      const open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", open);
      // full-screen menu on small screens: stop the page scrolling behind it
      document.body.style.overflow = open && innerWidth <= 1240 ? "hidden" : "";
    });
    $$("a", nav).forEach(a => a.addEventListener("click", close));
    document.addEventListener("click", e => { if (nav.classList.contains("is-open") && !nav.contains(e.target)) close(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && nav.classList.contains("is-open")) { close(); toggle.focus(); } });
  }

  /* Coffee links + amount picker */
  $$("[data-coffee]").forEach(a => { a.href = SETTINGS.coffeeUrl; a.target = "_blank"; a.rel = "noopener"; });
  $$(".amounts").forEach(group => {
    const label = $("[data-coffee-label]");
    $$("button", group).forEach(b => b.addEventListener("click", () => {
      $$("button", group).forEach(x => x.classList.remove("is-active"));
      b.classList.add("is-active");
      if (label) label.textContent = `Buy ${b.dataset.amount} coffee${b.dataset.amount === "1" ? "" : "s"}`;
    }));
  });

  /* Hero slideshow: crossfade slides, captions follow. With data-hero-video each slide is a short
     data video (tools/hero/), with its real frame time, instrument rings and boats drawn over it. */
  $$("[data-slides]").forEach(hero => {
    const slides = $$(".hero__slide", hero), dots = $$(".hero__dots button", hero), cap = $("[data-caption]", hero), when = $("[data-frame-time]", hero);
    if (slides.length < 2) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches, isVideo = hero.hasAttribute("data-hero-video");
    let i = 0, timer;
    const show = n => {
      const old = slides[i], ov = $("video", old);
      old.classList.remove("is-on"); dots[i]?.classList.remove("is-on");
      if (ov) setTimeout(() => { if (!old.classList.contains("is-on")) ov.pause(); }, 1700);
      i = (n + slides.length) % slides.length;
      const cur = slides[i]; cur.classList.add("is-on"); dots[i]?.classList.add("is-on");
      if (cap) cap.textContent = cur.dataset.label || "";
      if (isVideo) startVideo(cur);
    };
    const play = () => { clearInterval(timer); if (!isVideo) timer = setInterval(() => show(i + 1), 6500); };
    dots.forEach((d, n) => d.addEventListener("click", () => { show(n); play(); }));
    if (!isVideo) { if (!still) play(); return; }

    /* ---- data videos ---- */
    const meta = {}, getMeta = k => meta[k] ||= fetch(`/assets/video/hero/${k}.json`, { cache: "no-cache" }).then(r => r.json()).catch(() => null);
    let liveP = null;
    const live = () => liveP ||= Promise.all(["/assets/data/metocean-buoys.json", "/assets/data/coast-stations.json", "/assets/data/coast-status.json"]
      .map(u => fetch(u, { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null)));
    const fmtT = (iso, step) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString([], step >= 24 ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); };
    const NS = "http://www.w3.org/2000/svg";
    const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent?.appendChild(e); return e; };
    // part of the 1600 x 666 video frame that is on screen (object-fit: cover), and the part not under the headline
    const visible = slide => {
      const r = slide.getBoundingClientRect(), s = Math.max(r.width / 1600, r.height / 666), vw = r.width / s, vh = r.height / s;
      const x0 = (1600 - vw) / 2, y0 = (666 - vh) / 2, copy = $(".hero__copy", hero)?.getBoundingClientRect();
      const free0 = copy && r.width > 760 ? x0 + (copy.right - r.left + 24) / s : x0;
      return { x0, x1: x0 + vw, y0, y1: y0 + vh, free0, narrow: r.width <= 760 };
    };
    const proj = (m, la, lo) => {
      if (m.proj === "merc") { const z = 256 * 2 ** m.zoom, X = l => (l + 180) / 360 * z, Y = l => (1 - Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)) / Math.PI) / 2 * z;
        return [800 + X(lo) - X(m.center[1]), 333 + Y(la) - Y(m.center[0])]; }
      const [W0, E0, S0, N0] = m.box; return [(lo - W0) / (E0 - W0) * 1600, (N0 - la) / (N0 - S0) * 666];
    };
    // instruments to ring for each scene: [label, value text] from the live data the map uses
    const FIELD = { sst: [14, v => `${Math.round(v * 9 / 5 + 32)}°F`, "Water temperature"], wind: [7, v => `${Math.round(v * 1.944)} kn`, "Wind"],
      waves: [9, v => `${(v * 3.281).toFixed(1)} ft`, "Wave height"], cur: [9, v => `${(v * 3.281).toFixed(1)} ft`, "Wave height"] };
    const OUTLOOK = { none: "No flooding forecast", action: "Near flood level", minor: "Minor flooding forecast", moderate: "Moderate flooding forecast", major: "Major flooding forecast" };
    const pickSpread = (cands, n, minD) => { const out = []; for (const c of cands.sort(() => Math.random() - 0.5)) { if (out.every(o => Math.hypot(o.x - c.x, o.y - c.y) > minD)) out.push(c); if (out.length >= n) break; } return out; };
    const drawRings = (svg, m, items, max = 3) => {
      const g = el("g", { class: "fx-rings" }, svg), taken = []; let n = 0;
      items.forEach(it => {
        if (n >= max) return;
        // label corner: first of up-right, up-left, down-right, down-left that stays on screen and clear of other labels
        const opts = [[1, -1], [-1, -1], [1, 1], [-1, 1]].map(([dx, dy]) => { const lx = dx * 46, ly = dy * 34, cx = dx > 0 ? lx + 26 : lx - 246, cy = ly - 30;
          return { dx, dy, lx, ly, cx, cy, r: [it.x + cx, it.y + cy, it.x + cx + 220, it.y + cy + 60] }; });
        const ok = o => o.r[0] > Math.max(it.vis.x0, it.vis.free0) + 8 && o.r[2] < it.vis.x1 - 8 && o.r[1] > it.vis.y0 + 8 && o.r[3] < it.vis.y1 - 8 &&
          taken.every(t => o.r[2] < t[0] - 6 || o.r[0] > t[2] + 6 || o.r[3] < t[1] - 6 || o.r[1] > t[3] + 6);
        const o = opts.find(ok); if (!o) return; taken.push(o.r, [it.x - 30, it.y - 30, it.x + 30, it.y + 30]);
        const r = el("g", { class: "fx-ring", style: `--d:${0.6 + n++ * 0.9}s`, transform: `translate(${it.x.toFixed(1)} ${it.y.toFixed(1)})` }, g);
        el("circle", { r: 7, class: "fx-core" }, r);
        el("circle", { r: 18, class: "fx-halo" }, r); el("circle", { r: 18, class: "fx-halo fx-halo--2" }, r);
        [[0, -28, 0, -22], [0, 22, 0, 28], [-28, 0, -22, 0], [22, 0, 28, 0]].forEach(([a, b, c, d]) => el("line", { x1: a, y1: b, x2: c, y2: d, class: "fx-tick" }, r));
        const { dx, dy, lx, ly } = o;
        el("path", { d: `M${dx * 12},${dy * 10} L${lx},${ly} L${lx + dx * 26},${ly}`, class: "fx-lead" }, r);
        const card = el("g", { class: "fx-card", transform: `translate(${o.cx} ${o.cy})` }, r);
        el("rect", { width: 220, height: 60, rx: 6 }, card);
        const t1 = el("text", { x: 14, y: 22, class: "fx-name" }, card); t1.textContent = it.name.length > 30 ? it.name.slice(0, 29) + "…" : it.name;
        const t2 = el("text", { x: 14, y: 47, class: it.val.length > 11 ? "fx-val fx-val--long" : "fx-val" }, card); t2.textContent = it.val; if (it.series) { t2._series = it.series; t2._fmt = it.fmt; }
        if (it.val.length <= 11) { const t3 = el("text", { x: 206, y: 47, class: "fx-what", "text-anchor": "end" }, card); t3.textContent = it.what; }
      });
    };
    const drawBoats = (svg, m) => {
      const g = el("g", { class: "fx-boats" }, svg);
      (m.routes || []).forEach((rt, k) => {
        const d = "M" + rt.map(p => p.join(",")).join(" L");
        el("path", { d, class: "fx-route" }, g);
        const back = "M" + rt.slice().reverse().map(p => p.join(",")).join(" L");
        [[d, 0], [back, 0.5]].forEach(([path, off], j) => {
          if (k === 2 && j) return;
          const dur = 26 + k * 7 + j * 5, b = el("g", { class: "fx-boat" }, g), sc = el("g", { transform: "scale(1.8)" }, b);
          el("path", { d: "M-34,-5 L-8,0 L-34,5", class: "fx-wake" }, sc);
          el("path", { d: "M-8,-3.4 L7,-3.4 L12,0 L7,3.4 L-8,3.4 Z", class: "fx-hull" }, sc);
          el("animateMotion", { path, dur: `${dur}s`, begin: `${-dur * (off + k * 0.27)}s`, repeatCount: "indefinite", rotate: "auto" }, b);
        });
      });
    };
    const decorate = async slide => {
      const svg = $(".hero__fx", slide); if (!svg || svg.dataset.done) return; svg.dataset.done = "1";
      const k = slide.dataset.scene, m = await getMeta(k); if (!m) return;
      const vis = visible(slide);
      if (k === "slr") drawBoats(svg, m);
      if (vis.narrow) return; // on phones the headline covers the picture: no labels
      const [bj, st, ss] = k === "tides" ? [] : await live();
      const inside = (x, y) => x > Math.max(vis.free0, vis.x0 + 40) && x < vis.x1 - 60 && y > vis.y0 + 70 && y < vis.y1 - 90;
      let cands = [];
      if (FIELD[k] && bj) {
        const [col, fmt, what] = FIELD[k], ref = Date.parse(bj.updated) || Date.now();
        cands = bj.b.filter(r => r[col] != null && ref - Date.parse(r[5]) < 3 * 3600e3).map(r => { const [x, y] = proj(m, r[3], r[4]); return { x, y, name: r[1] || `Buoy ${r[0]}`, val: fmt(r[col]), what, vis }; });
      } else if ((k === "surge" || k === "slr") && st && ss) {
        cands = st.map(s => { const [x, y] = proj(m, s.lat, s.lon), o = ss.s?.[s.id]; return { x, y, name: s.name, val: o ? (OUTLOOK[o.c] || "Outlook unavailable") : "Outlook unavailable", what: "", vis, c: o?.c }; });
      }
      if (k === "tides" && m.gauges) {
        // well-known ports first; height follows the video (hourly heights spread over the half-hour frames)
        const PRI = ["8443970", "8665530", "8518750", "8720218", "8638610", "8410140", "8724580", "8534720", "8594900"];
        const n = (m.times || []).length || 100;
        cands = PRI.map(id => m.gauges.find(g => g.id === id)).filter(Boolean).map(g => {
          const series = Array.from({ length: n }, (_, j) => { const f = j / 2, a = Math.floor(f), b = Math.min(g.h.length - 1, a + 1); return g.h[Math.min(a, g.h.length - 1)] + (g.h[b] - g.h[Math.min(a, g.h.length - 1)]) * (f - a); });
          const fmt = (v, j = 0, s = series) => `${v.toFixed(1)} ft ${(s[Math.min(s.length - 1, j + 1)] ?? v) >= v ? "▲" : "▼"}`;
          return { x: g.x, y: g.y, name: `${g.name}${g.st ? ", " + g.st : ""}`, val: fmt(series[0]), what: "Tide height", vis, series, fmt };
        });
      }
      cands = cands.filter(c => inside(c.x, c.y));
      const want = k === "slr" ? 1 : 3, picked = k === "tides" ? cands : pickSpread(cands, want + 3, 170);
      // open water with no buoy reporting: ring points on the field itself, the value follows the video
      const pr = m.probes;
      if (pr) {
        const fmt = v => `${v.toFixed(pr.dec)} ${pr.unit}`, ll = (a, b) => `${Math.abs(a).toFixed(1)}°${a >= 0 ? "N" : "S"}  ${Math.abs(b).toFixed(1)}°${b >= 0 ? "E" : "W"}`;
        for (const p of pr.pts) {
          if (!inside(p.x, p.y) || !picked.every(o => Math.hypot(o.x - p.x, o.y - p.y) > 170)) continue;
          picked.push({ x: p.x, y: p.y, name: ll(p.lat, p.lon), val: fmt(p.v[0]), what: pr.what, vis, series: p.v, fmt });
        }
      }
      if (k === "surge" || k === "slr") picked.forEach(p => { p.what = "7-day"; p.name = `${p.name} · next 7 days`; });
      drawRings(svg, m, picked, want);
    };
    const startVideo = async slide => {
      const v = $("video", slide); decorate(slide);
      if (!v || still) return;
      try { v.currentTime = 0; } catch (e) {}
      v.play().catch(() => {});
      const nx = slides[(i + 1) % slides.length], nv = $("video", nx); if (nv && nv.preload !== "auto") { nv.preload = "auto"; nv.load(); }
    };
    slides.forEach((s, n) => {
      const v = $("video", s); if (!v) return;
      v.addEventListener("ended", () => { if (n === i) show(i + 1); });
      v.addEventListener("timeupdate", async () => {
        if (n !== i || !when) return; const m = await getMeta(s.dataset.scene); if (!m) return;
        const list = m.times || m.steps || [], idx = Math.min(list.length - 1, Math.floor(v.currentTime / (v.duration || 1) * list.length));
        when.textContent = m.times ? `· ${fmtT(list[idx], m.step_h || 24)}` : list[idx] ? `· ${list[idx]}` : "";
        s.querySelectorAll(".fx-val").forEach(t => { if (t._series) { const v = t._series[Math.min(t._series.length - 1, idx)]; if (v != null) t.textContent = t._fmt(v, Math.min(t._series.length - 1, idx), t._series); } });
      });
    });
    if (still) { slides.forEach(decorate); play(); return; }
    startVideo(slides[0]);
    // pause the video when the hero scrolls out of view, resume when it comes back
    new IntersectionObserver(es => es.forEach(e => { const v = $("video", slides[i]); if (!v) return; e.isIntersecting ? v.play().catch(() => {}) : v.pause(); }), { threshold: 0.15 }).observe(hero);
  });

  /* Home "Right now" strip: headline numbers from the latest Metocean snapshots.
     Keeps the static fallback text if the data can't be loaded. */
  $$("[data-live]").forEach(async strip => {
    const set = (k, val, label, href, alert) => {
      const a = $(`[data-live-k="${k}"]`, strip); if (!a) return;
      $("b", a).textContent = val; $("span", a).textContent = label;
      if (href) a.href = href; a.classList.toggle("is-alert", !!alert);
    };
    try {
      const [bj, sj, tj] = await Promise.all(["/assets/data/metocean-buoys.json", "/assets/data/coast-status.json", "/assets/video/hero/tides.json"]
        .map(u => fetch(u, { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null)));
      if (tj && Array.isArray(tj.gauges) && tj.times) {
        const h0 = Math.max(0, Math.floor((Date.now() - Date.parse(tj.times[0])) / 3600e3)), G = tj.gauges.filter(g => g.h.length > h0 + 1);
        if (G.length > 50) {
          const up = G.filter(g => g.h[h0 + 1] > g.h[h0]).length;
          set("tide", String(up), `of ${G.length} NOAA tide gauges on a rising tide right now`);
          const day = G.map(g => { const s = g.h.slice(h0, h0 + 25); return { g, r: Math.max(...s) - Math.min(...s) }; }).sort((a, b) => b.r - a.r)[0];
          if (day && day.r > 0) set("range", `${day.r.toFixed(1)} ft`, `biggest tide range in the next 24 hours, at ${day.g.name}${day.g.st ? ", " + day.g.st : ""}`, `/metocean/station.html?id=${encodeURIComponent(day.g.id)}`);
        }
      }
      if (bj && Array.isArray(bj.b)) {
        const ref = Date.parse(bj.updated) || Date.now();
        const fresh = bj.b.filter(r => ref - Date.parse(r[5]) < 3 * 3600e3);
        if (fresh.length > 50) set("n", fresh.length.toLocaleString("en"), "buoys and ships reporting in the last 3 hours");
        const top = (i, min, max) => fresh.filter(r => r[i] != null && r[i] >= min && r[i] < max).sort((a, b) => b[i] - a[i])[0];
        const nm = r => (r[1] || `station ${r[0]}`).replace(/\s*\(.*?\)\s*/g, " ").trim();
        const w = top(9, 0.1, 20);
        if (w) set("wave", `${w[9].toFixed(1)} m`, `biggest waves now (${Math.round(w[9] * 3.281)} ft), at ${nm(w)}`, `/metocean/#buoy:${encodeURIComponent(w[0])}`);
        const g = top(8, 1, 90);
        if (g) set("gust", `${Math.round(g[8] * 1.944)} kn`, `strongest gust now (${Math.round(g[8])} m/s), at ${nm(g)}`, `/metocean/#buoy:${encodeURIComponent(g[0])}`);
      }
      if (sj && sj.s) {
        const v = Object.values(sj.s);
        const flood = v.filter(x => ["minor", "moderate", "major"].includes(x.c)).length;
        const near = v.filter(x => x.c === "action").length;
        if (flood) set("flood", String(flood), `tide gauge${flood === 1 ? "" : "s"} forecast to reach flood level this week${near ? `, ${near} more close to it` : ""}`, "/metocean/", true);
        else if (near) set("flood", String(near), `tide gauge${near === 1 ? "" : "s"} forecast close to flood level this week`, "/metocean/", true);
        else set("flood", "0", "tide gauges forecast to flood this week", "/metocean/");
      }
    } catch (e) { /* keep fallback */ }
  });

  /* Home product reel: autoplaying screens with a synced step list */
  $$("[data-reel]").forEach(reel => {
    const imgs = $$(".preel__screen img", reel), items = $$("[data-reel-list] li"), bar = $(".preel__prog i", reel), D = 7000;
    if (imgs.length < 2) return;
    let i = 0, timer = null;
    const restart = el => { el.style.animation = "none"; el.offsetWidth; el.style.animation = ""; };
    const show = n => {
      imgs[i].classList.remove("is-on"); items[i]?.classList.remove("is-on");
      i = (n + imgs.length) % imgs.length;
      restart(imgs[i]); imgs[i].classList.add("is-on"); items[i]?.classList.add("is-on");
      if (bar) { bar.style.transition = "none"; bar.style.width = "0"; bar.offsetWidth; bar.style.transition = `width ${D}ms linear`; bar.style.width = "100%"; }
    };
    const play = () => { clearInterval(timer); timer = setInterval(() => show(i + 1), D); };
    items.forEach((li, n) => li.querySelector("button")?.addEventListener("click", () => { show(n); play(); }));
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { if (!timer) { show(i); play(); } } else { clearInterval(timer); timer = null; } }), { threshold: .3 }).observe(reel);
  });

  /* Background videos: pause for reduced motion, and when off screen */
  const vids = $$("video[data-bg]");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) vids.forEach(v => { v.pause(); v.removeAttribute("autoplay"); });
  else if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause()));
    vids.forEach(v => io.observe(v));
  }

  /* Carousel arrows */
  $$("[data-carousel]").forEach(nav => {
    const track = document.getElementById(nav.dataset.carousel);
    if (!track) return;
    $$("button", nav).forEach(b => b.addEventListener("click", () => {
      track.scrollBy({ left: (b.dataset.dir === "next" ? 1 : -1) * 400, behavior: "smooth" });
    }));
  });

  /* Field Notes filters */
  const filters = $$(".filter");
  filters.forEach(f => f.addEventListener("click", () => {
    filters.forEach(x => x.classList.remove("is-active"));
    f.classList.add("is-active");
    const cat = f.dataset.filter;
    $$("[data-cat]").forEach(card => {
      card.style.display = cat === "all" || card.dataset.cat.includes(cat) ? "" : "none";
    });
  }));

  /* Forms: post to a form service if configured, otherwise open an email */
  $$("form[data-form]").forEach(form => {
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      const status = form.nextElementSibling?.classList.contains("form-status")
        ? form.nextElementSibling : $(".form-status", form);
      const data = new FormData(form);
      data.append("_form", form.dataset.form);
      data.append("_subject", `[${form.dataset.form}] via terilabs.org`);
      data.append("_template", "table");
      const btn = $("button[type=submit]", form);

      if (SETTINGS.formEndpoint) {
        btn && (btn.disabled = true);
        try {
          const res = await fetch(SETTINGS.formEndpoint, { method: "POST", body: data, headers: { Accept: "application/json" } });
          if (!res.ok) throw new Error(res.status);
          form.reset();
          show(status, "is-ok", form.dataset.success || "Received — thank you. We'll be in touch.");
        } catch {
          show(status, "is-info", `Something went wrong. Please email ${SETTINGS.email} instead.`);
        } finally { btn && (btn.disabled = false); }
        return;
      }

      const lines = [];
      for (const [k, v] of data.entries()) if (v && !k.startsWith("_")) lines.push(`${k}: ${v}`);
      const subject = encodeURIComponent(`[${form.dataset.form}] via terilabs.org`);
      window.location.href = `mailto:${SETTINGS.email}?subject=${subject}&body=${encodeURIComponent(lines.join("\n"))}`;
      show(status, "is-info", "Your email app should open with everything filled in — just press send.");
    });
  });

  function show(el, cls, msg) {
    if (!el) return;
    el.className = `form-status ${cls}`;
    el.textContent = msg;
  }
})();

/* ---- Where the visitor is. In order: the exact spot they shared before (kept only in this browser), a city-level
   guess from their internet address (GeoJS, MaxMind GeoLite data; cached for 12 hours), then their time zone.
   On the home page the browser is also asked once for the exact location, as weather apps do. ---- */
window.terilabsLocation = (() => {
  let p = null;
  const tzGuess = async () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const t = await fetch("/assets/data/tz.json").then(r => r.json()).catch(() => ({}));
    const c = t[tz]; return c ? { la: c[0], lo: c[1], name: tz.split("/").pop().replace(/_/g, " "), precise: false, src: "tz" } : null;
  };
  const ipGuess = async () => {
    try { const c = JSON.parse(localStorage.getItem("tl-ip") || "null"); if (c && Date.now() - c.at < 12 * 3600e3) return c.loc; } catch (e) {}
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 3000);
    try {
      const d = await fetch("https://get.geojs.io/v1/ip/geo.json", { signal: ctl.signal }).then(r => r.json());
      const la = parseFloat(d.latitude), lo = parseFloat(d.longitude);
      if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
      const loc = { la, lo, name: d.city || d.region || d.country || "Your area", precise: false, src: "ip" };
      try { localStorage.setItem("tl-ip", JSON.stringify({ at: Date.now(), loc })); } catch (e) {}
      return loc;
    } catch (e) { return null; } finally { clearTimeout(timer); }
  };
  return () => p ||= (async () => {
    try { const s = JSON.parse(localStorage.getItem("tl-loc") || "null"); if (s && Number.isFinite(s.la)) return s; } catch (e) {}
    return (await ipGuess()) || (await tzGuess());
  })();
})();
window.terilabsSetLocation = loc => {
  try { localStorage.setItem("tl-loc", JSON.stringify(loc)); } catch (e) {}
  dispatchEvent(new CustomEvent("tl-location", { detail: loc }));
};
// exact location: silently if already allowed; otherwise ask once (home page only); never again after a "no"
window.terilabsAskExact = async (ask) => {
  if (!navigator.geolocation) return;
  try { const s = JSON.parse(localStorage.getItem("tl-loc") || "null"); if (s && s.precise && Date.now() - (s.at || 0) < 6 * 3600e3) return; } catch (e) {}
  let state = "prompt";
  try { state = (await navigator.permissions.query({ name: "geolocation" })).state; } catch (e) {}
  if (state === "denied" || (state === "prompt" && (!ask || localStorage.getItem("tl-asked")))) return;
  try { localStorage.setItem("tl-asked", "1"); } catch (e) {}
  navigator.geolocation.getCurrentPosition(async pos => {
    const la = +pos.coords.latitude.toFixed(3), lo = +pos.coords.longitude.toFixed(3);
    let name = "Your location";
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${new URLSearchParams({ format: "jsonv2", lat: la, lon: lo, zoom: 10 })}`).then(r => r.json());
      const a = r.address || {}; name = a.city || a.town || a.village || a.hamlet || a.county || name;
    } catch (e) {}
    window.terilabsSetLocation({ la, lo, name, precise: true, src: "gps", at: Date.now() });
  }, () => {}, { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60e3 });
};

/* ---- Header: current weather and what's coming for the visitor's place (NOAA GFS via PacIOOS) ---- */
(() => {
  const main = document.querySelector(".site-header__main");
  if (!main || document.documentElement.classList.contains("lm-embed")) return;
  const box = document.createElement("a"); box.className = "hdr-wx"; box.hidden = true;
  main.insertBefore(box, main.querySelector(".hdr-login") || main.querySelector(".nav-toggle"));
  const ERD = "https://pae-paha.pacioos.hawaii.edu/erddap/griddap";
  const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const ICON = {
    sun: '<circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />',
    moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />',
    part: '<path d="M12 2v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="M20 12h2" /><path d="m19.07 4.93-1.41 1.41" /><path d="M15.947 12.65a4 4 0 0 0-5.925-4.128" /><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6" />',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9" />',
    rain: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" /><path d="M16 14v6" /><path d="M8 14v6" /><path d="M12 16v6" />',
  };
  const units = () => { try { return (JSON.parse(localStorage.getItem("lm2") || "{}").units) || {}; } catch (e) { return {}; } };
  const WIND = [["kt", v => v * 1.943844], ["m/s", v => v], ["km/h", v => v * 3.6], ["mph", v => v * 2.236936], ["kt", v => v * 1.943844]];
  const iso = d => d.toISOString().slice(0, 19) + "Z";
  let token = 0;
  async function fill(loc) {
    if (!loc) return;
    const my = ++token, lo360 = ((loc.lo % 360) + 360) % 360, now = Date.now();
    const t0 = new Date(now - 2 * 3600e3), t1 = new Date(now + 24 * 3600e3);
    const q = ["tmp2m", "ugrd10m", "vgrd10m", "pratesfc"].map(v => `${v}[(${iso(t0)}):1:(${iso(t1)})][(${loc.la})][(${lo360})]`).join(",");
    try {
      const txt = await fetch(`${ERD}/ncep_global.csv?${encodeURIComponent(q)}`).then(r => r.ok ? r.text() : Promise.reject());
      const rows = txt.trim().split("\n").slice(2).map(l => l.split(",")).map(r => ({ t: Date.parse(r[0]), T: +r[3] - 273.15, u: +r[4], v: +r[5], P: +r[6] * 3600 })).filter(r => r.T === r.T);
      if (!rows.length || my !== token) return;
      const cur = rows.reduce((b, r) => Math.abs(r.t - now) < Math.abs(b.t - now) ? r : b);
      const ahead = rows.filter(r => r.t >= cur.t);
      const u = units(), [wu, wf] = WIND[u.wind || 0], tF = u.temp === 1;
      const temp = Math.round(tF ? cur.T * 9 / 5 + 32 : cur.T), sp = Math.hypot(cur.u, cur.v), from = (Math.atan2(-cur.u, -cur.v) * 180 / Math.PI + 360) % 360;
      const gustiest = ahead.reduce((b, r) => Math.hypot(r.u, r.v) > Math.hypot(b.u, b.v) ? r : b, cur), maxSp = Math.hypot(gustiest.u, gustiest.v);
      const wet = ahead.find(r => r.P >= 0.3), hhmm = t => new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
      // cloud cover for the icon, from the extra GFS fields the map already uses
      let cloud = null;
      try {
        const ix = await fetch("/assets/data/gfsx/index.json").then(r => r.json());
        const ts = ix.times.map(Date.parse), tt = ts.reduce((b, x) => Math.abs(x - now) < Math.abs(b - now) ? x : b);
        const b = new Uint8Array(await fetch(`/assets/data/gfsx/cloud-${new Date(tt).toISOString().slice(0, 13).replace(/[-T]/g, "")}.u8`).then(r => r.arrayBuffer()));
        const v = b[Math.round(90 - loc.la) * 360 + Math.round(lo360) % 360]; if (v !== 255) cloud = v * ix.f.cloud[0] + ix.f.cloud[1];
      } catch (e) { /* icon falls back to day or night */ }
      const hr = new Date().getHours(), day = hr >= 7 && hr < 19;
      const ic = cur.P >= 0.3 ? "rain" : cloud == null ? (day ? "sun" : "moon") : cloud > 70 ? "cloud" : cloud > 25 ? "part" : day ? "sun" : "moon";
      const note = cur.P >= 0.3 ? "Rain now" : wet ? `Rain from ${hhmm(wet.t)}` : "Dry for 24 h";
      const windy = maxSp >= 10.8 ? `<span class="hdr-wx__warn">Wind up to ${Math.round(wf(maxSp))} ${wu}</span>` : "";
      if (my !== token) return;
      box.href = `/#ll=${loc.la.toFixed(2)},${loc.lo.toFixed(2)},${loc.precise ? 8 : 6}&p=${loc.la.toFixed(3)},${loc.lo.toFixed(3)}`;
      box.title = `Forecast for ${loc.name}${loc.precise ? "" : " (rough location from your time zone; tap the location button on the map for your exact spot)"}`;
      box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[ic]}</svg><b>${temp}°</b>`
        + `<span class="hdr-wx__place">${loc.name}</span>`
        + `<span class="hdr-wx__more"><span>${DIRS[Math.round(from / 45) % 8]} ${Math.round(wf(sp))} ${wu}</span><span>${note}</span>${windy}</span>`;
      box.hidden = false;
    } catch (e) { /* no weather in the header if the forecast can't be reached */ }
  }
  window.terilabsLocation().then(fill);
  window.terilabsAskExact(!!document.querySelector("[data-livemap]"));
  addEventListener("tl-location", e => fill(e.detail));
})();

/* ---- Sign-in panel (accounts are not open yet: the panel explains what they will do and takes early-access emails) ---- */
(() => {
  const btn = document.querySelector(".hdr-login"), panel = document.getElementById("login-panel");
  if (!btn || !panel) return;
  const set = open => { panel.hidden = !open; btn.setAttribute("aria-expanded", open); if (open) panel.querySelector("input")?.focus(); };
  btn.addEventListener("click", e => { e.stopPropagation(); set(panel.hidden); });
  panel.querySelector(".login-panel__x").addEventListener("click", () => set(false));
  panel.addEventListener("click", e => e.stopPropagation());
  document.addEventListener("click", () => { if (!panel.hidden) set(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !panel.hidden) { set(false); btn.focus(); } });
})();
