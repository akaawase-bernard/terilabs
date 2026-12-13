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
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", open);
      document.body.style.overflow = open ? "hidden" : "";
    });
    $$("a", nav).forEach(a => a.addEventListener("click", () => {
      nav.classList.remove("is-open");
      document.body.style.overflow = "";
    }));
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
      for (const [k, v] of data.entries()) if (v && k !== "_form") lines.push(`${k}: ${v}`);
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
