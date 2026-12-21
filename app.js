"use strict";

const APP = (() => {
  const TRACK_COLORS = [DATA.tokens.blue, DATA.tokens.pink, DATA.tokens.lavender, DATA.tokens.green];
  const TRAIL_COLORS = [
    DATA.tokens.blue, DATA.tokens.pink, DATA.tokens.green,
    DATA.tokens.lavender, DATA.tokens.coral, DATA.tokens.mint
  ];
  const BADGE_PALETTE = [
    { id: "0", name: "tinta", hex: DATA.tokens.ink },
    { id: "1", name: "papel", hex: DATA.tokens.paper },
    { id: "2", name: "lima", hex: DATA.tokens.sodium },
    { id: "3", name: "cobalto", hex: DATA.tokens.blue },
    { id: "4", name: "magenta", hex: DATA.tokens.pink },
    { id: "5", name: "esmeralda", hex: DATA.tokens.green },
    { id: "6", name: "violeta", hex: DATA.tokens.lavender },
    { id: "7", name: "coral", hex: DATA.tokens.coral },
    { id: "8", name: "menta", hex: DATA.tokens.mint }
  ];

  // Helpers
  function esc(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normText(str) {
    return String(str).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  }

  function fmtTime(hhmm) {
    return String(hhmm).replace(":", ".");
  }

  function timeToMin(hhmm) {
    const parts = hhmm.split(":");
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }

  function storageGet(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function storageSet(key, val) {
    try {
      window.localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      // Ignore storage errors on file:// or private mode
    }
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function cubicBezier(x1, y1, x2, y2) {
    return function (t) {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      let lo = 0, hi = 1, u = t;
      for (let i = 0; i < 12; i++) {
        u = (lo + hi) * 0.5;
        const mu = 1 - u;
        const x = 3 * mu * mu * u * x1 + 3 * mu * u * u * x2 + u * u * u;
        if (x < t) lo = u;
        else hi = u;
      }
      const mu = 1 - u;
      return 3 * mu * mu * u * y1 + 3 * mu * u * u * y2 + u * u * u;
    };
  }

  const easeMorph = cubicBezier(0.7, 0, 0.3, 1);
  const easeAssemble = cubicBezier(0.2, 0, 0, 1);

  const trackById = id => DATA.tracks.find(t => t.id === id);
  const roomById = id => DATA.rooms.find(r => r.id === id);
  const dayById = id => DATA.days.find(d => d.id === id);
  const speakerById = id => DATA.speakers.find(s => s.id === id);
  const sessionById = id => DATA.sessions.find(s => s.id === id);
  const sessionsByTrack = id => DATA.sessions.filter(s => s.track === id);
  const sessionsByDay = id => DATA.sessions.filter(s => s.day === id);
  const sessionsBySpeaker = id => DATA.sessions.filter(s => s.speakers.includes(id));

  // Default badge grid (craft heart at rows 4..12, cols 3..11 in coral '7')
  function defaultBadgeGrid() {
    const g = new Array(256).fill("1");
    const heart = DATA.tracks[2].bitmap.slice(5, 14);
    for (let r = 0; r < heart.length; r++) {
      for (let c = 0; c < 9; c++) {
        if (heart[r][c] === "1") {
          g[(r + 4) * 16 + (c + 3)] = "7";
        }
      }
    }
    return g.join("");
  }

  // Procedural fallback portrait if rows empty
  function fallbackPortraitRows(speakerId) {
    const rng = makeRng(hashStr(speakerId));
    const hairSide = rng() > 0.5 ? 1 : 0;
    const rows = [];
    for (let y = 0; y < 32; y++) {
      let row = "";
      for (let x = 0; x < 32; x++) {
        if (x === 0 || x === 31 || y === 0 || y === 31) {
          row += "0";
          continue;
        }
        let ch = "0";
        const sh = ((x - 16) / 14) ** 2 + ((y - 34) / 9) ** 2;
        if (sh <= 1) ch = "1";
        const hd = (x - 16) ** 2 + (y - 14) ** 2;
        if (hd <= 49) {
          ch = "1";
          if (y <= 10 || (hairSide && (x <= 10 || x >= 22) && y <= 14)) {
            ch = "2";
          }
        }
        if ((x === 13 && y === 14) || (x === 19 && y === 14)) ch = "2";
        if ((x === 13 && y === 13) || (x === 19 && y === 13)) ch = "3";
        if (y === 18 && x >= 14 && x <= 18) ch = "2";
        row += ch;
      }
      rows.push(row);
    }
    return rows;
  }

  // Application state
  const prefersReduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const savedMotion = storageGet("ai27.motion", null);
  const initialMotion = savedMotion === null ? !prefersReduce : Boolean(savedMotion);

  const state = {
    motionOn: initialMotion,
    agenda: storageGet("ai27.agenda", []),
    filters: Object.assign(
      { day: "d1", tracks: [], agendaOnly: false, view: "timeline" },
      storageGet("ai27.filters", {})
    ),
    speakersFilter: { tracks: [], sort: "az" },
    talksFilter: { query: "", types: [], tracks: [], sortCol: "id", sortDir: "asc", openId: null },
    selectedRoom: "hall-a",
    ticketQty: { "three-day": 0, day: 0, community: 0 },
    ticketDay: "",
    ticketError: false,
    badge: Object.assign(
      { grid: defaultBadgeGrid(), name: "Tu nombre" },
      storageGet("ai27.badge", {})
    ),
    contactForm: storageGet("ai27.contactForm", null),
    routeCleanup: []
  };

  if (!Array.isArray(state.agenda)) state.agenda = [];
  if (!Array.isArray(state.filters.tracks)) state.filters.tracks = [];
  if (!["d1", "d2", "d3"].includes(state.filters.day)) state.filters.day = "d1";
  if (!["timeline", "table"].includes(state.filters.view)) state.filters.view = "timeline";
  if (typeof state.badge.grid !== "string" || state.badge.grid.length !== 256) {
    state.badge.grid = defaultBadgeGrid();
  }
  if (typeof state.badge.name !== "string") state.badge.name = "Tu nombre";

  function toggleAgenda(sessionId) {
    const idx = state.agenda.indexOf(sessionId);
    if (idx === -1) state.agenda.push(sessionId);
    else state.agenda.splice(idx, 1);
    storageSet("ai27.agenda", state.agenda);
  }

  function hasClash(session) {
    if (!state.agenda.includes(session.id)) return false;
    const sStart = timeToMin(session.start);
    const sEnd = timeToMin(session.end);
    return state.agenda.some(otherId => {
      if (otherId === session.id) return false;
      const o = sessionById(otherId);
      if (!o || o.day !== session.day) return false;
      const oStart = timeToMin(o.start);
      const oEnd = timeToMin(o.end);
      return sStart < oEnd && oStart < sEnd;
    });
  }

  // Shared rAF scheduler
  const motion = (() => {
    const subs = new Set();
    let rafId = 0;

    function tick(now) {
      rafId = 0;
      if (document.visibilityState === "hidden" || subs.size === 0) return;
      for (const fn of Array.from(subs)) {
        try {
          fn(now);
        } catch (e) {
          subs.delete(fn);
        }
      }
      if (subs.size > 0 && document.visibilityState !== "hidden") {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    function ensure() {
      if (!rafId && subs.size > 0 && document.visibilityState !== "hidden") {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        ensure();
      }
    });

    return {
      add(fn) {
        subs.add(fn);
        ensure();
      },
      remove(fn) {
        subs.delete(fn);
        if (subs.size === 0 && rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      }
    };
  })();

  function setMotionState(on) {
    state.motionOn = Boolean(on);
    storageSet("ai27.motion", state.motionOn);
    document.documentElement.classList.toggle("motion-on", state.motionOn);
    const label = state.motionOn ? "(Movimiento: sí)" : "(Movimiento: no)";
    const dBtn = document.getElementById("motion-toggle-desktop");
    const mBtn = document.getElementById("motion-toggle-mobile");
    [dBtn, mBtn].forEach(btn => {
      if (btn) {
        btn.textContent = label;
        btn.setAttribute("aria-pressed", state.motionOn ? "true" : "false");
      }
    });
    window.dispatchEvent(new CustomEvent("ai27:motionchange", { detail: { on: state.motionOn } }));
  }

  // Bitmap glyph helpers
  function layoutGlyphLines(lines, gapRows, useBold) {
    const gap = gapRows || 2;
    const set = useBold ? DATA.glyphsBold : DATA.glyphs;
    let maxCols = 0;
    const cells = [];
    let rowOffset = 0;
    for (let l = 0; l < lines.length; l++) {
      const str = lines[l];
      let colOffset = 0;
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        const g = set[ch] || set[" "];
        const w = g[0].length;
        for (let r = 0; r < 9; r++) {
          for (let c = 0; c < w; c++) {
            if (g[r][c] === "#") {
              cells.push({ x: colOffset + c, y: rowOffset + r });
            }
          }
        }
        colOffset += w + (i < str.length - 1 ? 1 : 0);
      }
      if (colOffset > maxCols) maxCols = colOffset;
      rowOffset += 9 + (l < lines.length - 1 ? gap : 0);
    }
    return { cols: maxCols, rows: rowOffset, cells };
  }

  function svgBitmapText(str, cellH, fill, opts) {
    const o = opts || {};
    const layout = layoutGlyphLines(Array.isArray(str) ? str : [str], 2, Boolean(o.bold));
    const vbW = layout.cols * 5;
    const vbH = layout.rows * 4;
    const color = fill || "currentColor";
    let rects = "";
    if (o.perCell) {
      for (let i = 0; i < layout.cells.length; i++) {
        const cell = layout.cells[i];
        rects += `<rect x="${cell.x * 5}" y="${cell.y * 4}" width="5" height="4" data-gx="${cell.x}" data-gy="${cell.y}"/>`;
      }
    } else {
      // Merge horizontal runs per row
      const rowMap = new Map();
      for (let i = 0; i < layout.cells.length; i++) {
        const cell = layout.cells[i];
        if (!rowMap.has(cell.y)) rowMap.set(cell.y, []);
        rowMap.get(cell.y).push(cell.x);
      }
      rowMap.forEach((xs, y) => {
        xs.sort((a, b) => a - b);
        let start = xs[0], prev = xs[0];
        for (let k = 1; k <= xs.length; k++) {
          if (k < xs.length && xs[k] === prev + 1) {
            prev = xs[k];
          } else {
            const span = prev - start + 1;
            rects += `<rect x="${start * 5}" y="${y * 4}" width="${span * 5}" height="4.04"/>`;
            if (k < xs.length) {
              start = xs[k];
              prev = xs[k];
            }
          }
        }
      });
    }
    const wAttr = o.fluid ? `width="100%"` : `width="${layout.cols * cellH * 1.25}" height="${layout.rows * cellH}"`;
    const cls = o.className ? ` class="${esc(o.className)}"` : "";
    const aria = o.ariaHidden ? ` aria-hidden="true"` : "";
    return `<svg${cls} viewBox="0 0 ${vbW} ${vbH}" ${wAttr} shape-rendering="crispEdges" fill="${color}"${aria}>${rects}</svg>`;
  }

  function svgPixelIcon(name, size) {
    const s = size || 15;
    const grids = {
      plus: ["..#..","..#..","#####","..#..","..#.."],
      minus: [".....",".....","#####",".....","....."],
      check: ["....#","...#.","#.#..",".#...","....."],
      "arrow-right": ["..#..","...#.","#####","...#.","..#.."],
      "tri-up": ["..#..",".###.","#####",".....","....."],
      "tri-down": [".....",".....","#####",".###.","..#.."]
    };
    const g = grids[name] || grids.plus;
    let rects = "";
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        if (g[y][x] === "#") {
          rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
        }
      }
    }
    return `<svg width="${s}" height="${s}" viewBox="0 0 5 5" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true">${rects}</svg>`;
  }

  function svgStrike() {
    return `<svg class="btn-strike" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="100" x2="100" y2="0" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>`;
  }

  // Tooltip controller
  const tipEl = document.getElementById("tip");
  let tipTimer = 0;

  function positionTip(rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    tipEl.classList.add("is-visible");
    const tw = tipEl.offsetWidth;
    const th = tipEl.offsetHeight;
    let left = rect.right + 8;
    let top = rect.top - th - 8;
    if (left + tw > vw - 8) left = Math.max(8, rect.left - tw - 8);
    if (top < 8) top = Math.min(vh - th - 8, rect.bottom + 8);
    tipEl.style.left = `${Math.round(left)}px`;
    tipEl.style.top = `${Math.round(top)}px`;
  }

  function showTip(rect, text, immediate) {
    window.clearTimeout(tipTimer);
    if (!text) return;
    const run = () => {
      tipEl.textContent = text;
      positionTip(rect);
    };
    if (immediate) run();
    else tipTimer = window.setTimeout(run, 120);
  }

  function hideTip() {
    window.clearTimeout(tipTimer);
    tipEl.classList.remove("is-visible");
  }

  // Pixel wipe overlay
  const wipeCanvas = document.getElementById("wipe-canvas");
  let wipeActive = false;

  function playWipe(onFull) {
    if (!state.motionOn || wipeActive) {
      if (onFull) onFull();
      return;
    }
    const ctx = wipeCanvas.getContext("2d");
    if (!ctx) {
      if (onFull) onFull();
      return;
    }
    wipeActive = true;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    wipeCanvas.width = Math.round(w * dpr);
    wipeCanvas.height = Math.round(h * dpr);
    wipeCanvas.classList.add("is-active");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cell = w >= 768 ? 48 : 32;
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);
    const maxDiag = cols + rows - 2 || 1;
    const start = performance.now();
    let swapped = false;

    function step(now) {
      const elapsed = now - start;
      ctx.clearRect(0, 0, w, h);
      if (elapsed < 260) {
        const prog = elapsed / 260;
        const limit = prog * (maxDiag + 1);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (c + r <= limit) {
              ctx.fillStyle = TRACK_COLORS[(c + r) % 4];
              ctx.fillRect(c * cell, r * cell, cell, cell);
            }
          }
        }
      } else {
        if (!swapped) {
          swapped = true;
          if (onFull) onFull();
        }
        const prog = Math.min(1, (elapsed - 260) / 260);
        const limit = prog * (maxDiag + 1);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (c + r > limit) {
              ctx.fillStyle = TRACK_COLORS[(c + r) % 4];
              ctx.fillRect(c * cell, r * cell, cell, cell);
            }
          }
        }
        if (prog >= 1) {
          wipeCanvas.classList.remove("is-active");
          wipeActive = false;
          motion.remove(step);
          return;
        }
      }
    }
    motion.add(step);
  }

  // Pixel trail (pointer: fine, sodium & paper surfaces)
  const trailCanvas = document.getElementById("trail-canvas");
  let trailCells = [];
  let trailRunning = false;
  let trailColorIdx = 0;
  let lastTrailCellKey = "";

  function sizeTrailCanvas() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    trailCanvas.width = Math.round(w * dpr);
    trailCanvas.height = Math.round(h * dpr);
    const ctx = trailCanvas.getContext("2d");
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function tickTrail(now) {
    const ctx = trailCanvas.getContext("2d");
    if (!ctx) {
      trailRunning = false;
      motion.remove(tickTrail);
      return;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    if (!state.motionOn) {
      trailCells = [];
      trailRunning = false;
      motion.remove(tickTrail);
      return;
    }
    const alive = [];
    for (let i = 0; i < trailCells.length; i++) {
      const c = trailCells[i];
      const age = now - c.born;
      if (age >= 420) continue;
      alive.push(c);
      ctx.fillStyle = c.color;
      if (age < 140) {
        ctx.fillRect(c.gx * 16, c.gy * 16, 16, 16);
      } else if (age < 280) {
        ctx.fillRect(c.gx * 16 + 4, c.gy * 16 + 4, 8, 8);
      } else {
        ctx.fillRect(c.gx * 16 + 6, c.gy * 16 + 6, 4, 4);
      }
    }
    trailCells = alive;
    if (trailCells.length === 0) {
      trailRunning = false;
      motion.remove(tickTrail);
    }
  }

  function initTrail() {
    if (!window.matchMedia || !window.matchMedia("(pointer: fine)").matches) return;
    sizeTrailCanvas();
    window.addEventListener("resize", sizeTrailCanvas, { passive: true });
    window.addEventListener("pointermove", e => {
      if (!state.motionOn || document.documentElement.classList.contains("menu-open")) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const surfEl = el && el.closest ? el.closest("[data-surface]") : null;
      const surf = surfEl ? surfEl.getAttribute("data-surface") : "sodium";
      if (surf === "ink") return;
      const gx = Math.floor(e.clientX / 16);
      const gy = Math.floor(e.clientY / 16);
      const key = `${gx},${gy}`;
      if (key === lastTrailCellKey) return;
      lastTrailCellKey = key;
      const color = TRAIL_COLORS[trailColorIdx % TRAIL_COLORS.length];
      trailColorIdx++;
      trailCells.push({ gx, gy, born: performance.now(), color });
      if (trailCells.length > 14) trailCells.shift();
      if (!trailRunning) {
        trailRunning = true;
        motion.add(tickTrail);
      }
    }, { passive: true });
  }

  // Header, Footer & Menu setup
  function initChrome() {
    const logoLink = document.getElementById("header-logo-link");
    logoLink.innerHTML = svgBitmapText(DATA.meta.name, 3, "currentColor", {
      perCell: true,
      className: "logo-svg",
      ariaHidden: true
    });

    // Logo jitter on hover (pointer: fine, motion on)
    if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
      let jitterTimer = 0;
      logoLink.addEventListener("mouseenter", () => {
        if (!state.motionOn) return;
        const rects = Array.from(logoLink.querySelectorAll("rect"));
        const dirs = [[5, 0], [-5, 0], [0, 4], [0, -4], [5, 4], [-5, -4]];
        const rng = makeRng(Date.now());
        let step = 0;
        window.clearInterval(jitterTimer);
        const apply = () => {
          step++;
          if (step > 3) {
            rects.forEach(r => {
              r.setAttribute("x", String(Number(r.dataset.gx) * 5));
              r.setAttribute("y", String(Number(r.dataset.gy) * 4));
            });
            window.clearInterval(jitterTimer);
            return;
          }
          rects.forEach(r => {
            const bx = Number(r.dataset.gx) * 5;
            const by = Number(r.dataset.gy) * 4;
            if (step === 3) {
              r.setAttribute("x", String(bx));
              r.setAttribute("y", String(by));
            } else {
              const d = dirs[Math.floor(rng() * dirs.length)];
              r.setAttribute("x", String(bx + d[0]));
              r.setAttribute("y", String(by + d[1]));
            }
          });
        };
        apply();
        jitterTimer = window.setInterval(apply, 60);
      });
    }

    const headerNav = document.getElementById("header-nav");
    headerNav.innerHTML = DATA.nav.map(n =>
      `<a class="nav-link t-micro u-anim" href="${esc(n.href)}">(${esc(n.label)})</a>`
    ).join("");

    const menuNav = document.getElementById("menu-nav");
    menuNav.innerHTML = DATA.nav.map(n =>
      `<a class="t-h1" href="${esc(n.href)}">${esc(n.label)}</a>`
    ).join("");

    const footer = document.getElementById("site-footer");
    const stairCells = 96;
    let stairRects = "";
    for (let i = 0; i < stairCells; i++) {
      const col = TRACK_COLORS[Math.floor(i / 4) % 4];
      stairRects += `<rect x="${i}" y="0" width="1" height="1" fill="${col}"/>`;
    }
    footer.innerHTML = `
      <div class="grid">
        <div class="col-full">
          ${svgBitmapText(DATA.meta.name, 10, DATA.tokens.sodium, { fluid: true, className: "footer-logo-svg", ariaHidden: true })}
        </div>
      </div>
      <div class="grid footer-cols">
        <div class="footer-block">
          <p class="t-micro footer-block-head">(Dónde)</p>
          <p class="t-small">${esc(DATA.meta.venue.name)}<br>${esc(DATA.meta.venue.street)}<br>${esc(DATA.meta.venue.city)}<br>${esc(DATA.meta.venue.country)}</p>
        </div>
        <div class="footer-block">
          <p class="t-micro footer-block-head">(Cuándo)</p>
          <p class="t-small">Jueves 21 – Sábado 23 de octubre de 2027<br>Charlas 10.00–16.30 CEST</p>
        </div>
        <div class="footer-block">
          <p class="t-micro footer-block-head">(Páginas)</p>
          <ul class="footer-nav-list">
            ${DATA.nav.map(n => `<li><a class="btn-text t-small u-anim" href="${esc(n.href)}">(${esc(n.label)})</a></li>`).join("")}
          </ul>
        </div>
        <div class="footer-block">
          <p class="t-micro footer-block-head">(Colofón)</p>
          <p class="t-small">${esc(DATA.copy.colophon)}</p>
        </div>
      </div>
      <div class="grid footer-bottom">
        <p class="footer-honesty t-small">${esc(DATA.copy.honesty)}</p>
        <p class="footer-ver t-micro">${esc(DATA.copy.version)}</p>
      </div>
      <svg class="footer-staircase" viewBox="0 0 ${stairCells} 1" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true">${stairRects}</svg>
    `;

    // Motion buttons
    document.getElementById("motion-toggle-desktop").addEventListener("click", () => setMotionState(!state.motionOn));
    document.getElementById("motion-toggle-mobile").addEventListener("click", () => setMotionState(!state.motionOn));
    setMotionState(state.motionOn);

    // Mobile menu
    const menuEl = document.getElementById("menu");
    const openBtn = document.getElementById("menu-open-btn");
    const closeBtn = document.getElementById("menu-close-btn");

    function closeMenu(returnFocus) {
      menuEl.classList.remove("is-open");
      document.documentElement.classList.remove("menu-open");
      openBtn.setAttribute("aria-expanded", "false");
      if (returnFocus) openBtn.focus();
    }

    function openMenu() {
      const reveal = () => {
        menuEl.classList.add("is-open");
        document.documentElement.classList.add("menu-open");
        openBtn.setAttribute("aria-expanded", "true");
        closeBtn.focus();
      };
      playWipe(reveal);
    }

    openBtn.addEventListener("click", openMenu);
    closeBtn.addEventListener("click", () => closeMenu(true));
    menuEl.addEventListener("click", e => {
      if (e.target.closest("a")) closeMenu(false);
    });
    menuEl.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu(true);
        return;
      }
      if (e.key === "Tab") {
        const focusables = Array.from(menuEl.querySelectorAll("a, button")).filter(el => !el.hidden);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    // Top button
    const topBtn = document.getElementById("top-btn");
    topBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: state.motionOn ? "smooth" : "auto" });
    });

    document.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        hideTip();
      }
    });
  }

  // Surface + reveal observers per route
  let surfaceHeaderIO = null;
  let surfaceBottomIO = null;
  let revealIO = null;

  function setupObservers() {
    if (surfaceHeaderIO) surfaceHeaderIO.disconnect();
    if (surfaceBottomIO) surfaceBottomIO.disconnect();
    if (revealIO) revealIO.disconnect();

    const header = document.getElementById("site-header");
    const topBtn = document.getElementById("top-btn");

    const surfaceEls = Array.from(document.querySelectorAll("[data-surface]")).filter(
      el => el.id !== "site-header" && el.id !== "menu" && el.id !== "top-btn"
    );

    const setHeaderSurface = surf => {
      if (surf) header.setAttribute("data-surface", surf);
    };
    const setBottomSurface = surf => {
      if (surf) {
        topBtn.setAttribute("data-surface", surf);
      }
    };

    const syncSurfacesAtScroll = () => {
      const hh = header.getBoundingClientRect().height || 64;
      const topY = hh + 4;
      const botY = window.innerHeight - 20;
      for (const el of surfaceEls) {
        const r = el.getBoundingClientRect();
        if (r.top <= topY && r.bottom >= topY) setHeaderSurface(el.getAttribute("data-surface"));
        if (r.top <= botY && r.bottom >= botY) setBottomSurface(el.getAttribute("data-surface"));
      }
      topBtn.classList.toggle("is-visible", window.scrollY >= window.innerHeight);
    };

    surfaceHeaderIO = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          setHeaderSurface(entry.target.getAttribute("data-surface"));
        }
      }
    }, { rootMargin: "-65px 0px -88% 0px" });

    surfaceBottomIO = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          setBottomSurface(entry.target.getAttribute("data-surface"));
        }
      }
    }, { rootMargin: "-95% 0px -1px 0px" });

    surfaceEls.forEach(el => {
      surfaceHeaderIO.observe(el);
      surfaceBottomIO.observe(el);
    });

    window.addEventListener("scroll", syncSurfacesAtScroll, { passive: true });
    state.routeCleanup.push(() => window.removeEventListener("scroll", syncSurfacesAtScroll));
    syncSurfacesAtScroll();

    // Stepped reveals
    const revealEls = Array.from(document.querySelectorAll(".reveal-text, .reveal-block"));
    if (!state.motionOn) {
      revealEls.forEach(el => {
        el.classList.remove("is-pending");
        el.classList.add("is-shown");
      });
    } else {
      revealEls.forEach(el => el.classList.add("is-pending"));
      revealIO = new IntersectionObserver(entries => {
        let batch = 0;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const el = entry.target;
            const delay = Math.min(batch, 7) * 40;
            batch++;
            window.setTimeout(() => {
              el.classList.remove("is-pending");
              el.classList.add("is-shown");
            }, delay);
            revealIO.unobserve(el);
          }
        }
      }, { threshold: 0.15 });
      revealEls.forEach(el => revealIO.observe(el));
    }
  }

  // Portrait Canvas Renderer (§3.R)
  function initPortraitCanvas(canvas, speaker, opts) {
    const o = opts || {};
    const rows = speaker.portrait.rows && speaker.portrait.rows.length === 32
      ? speaker.portrait.rows
      : fallbackPortraitRows(speaker.id);
    const pal = speaker.portrait.pal;

    let blockSize = o.blockSize || 1;
    let currentGrid = poolGrid(rows, blockSize);
    let assembled = !state.motionOn || Boolean(o.skipAssemble);
    let assembleStart = 0;
    let waveStart = 0;
    let waveDir = 0; // 0 = idle(0/1 normal), 1 = forward(swapping to 1/0), -1 = reversing
    let swapped = false;
    let animActive = false;
    let lastSize = 0;

    // Seeded shuffle of non-zero cells for assemble
    const rng = makeRng(hashStr(speaker.id));
    const fgIndices = [];
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        if (currentGrid[y][x] !== "0") fgIndices.push(y * 32 + x);
      }
    }
    for (let i = fgIndices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = fgIndices[i];
      fgIndices[i] = fgIndices[j];
      fgIndices[j] = tmp;
    }
    const orderRank = new Int16Array(1024).fill(-1);
    fgIndices.forEach((pos, idx) => {
      orderRank[pos] = idx;
    });

    function poolGrid(srcRows, bSize) {
      if (bSize <= 1) return srcRows;
      const out = [];
      for (let y = 0; y < 32; y += bSize) {
        const blockRows = [];
        for (let dy = 0; dy < bSize; dy++) blockRows.push("");
        for (let x = 0; x < 32; x += bSize) {
          const counts = [0, 0, 0, 0];
          for (let dy = 0; dy < bSize; dy++) {
            const r = srcRows[y + dy];
            for (let dx = 0; dx < bSize; dx++) {
              counts[Number(r[x + dx]) || 0]++;
            }
          }
          let bestIdx = 0;
          let bestCount = -1;
          for (let c = 0; c < 4; c++) {
            if (counts[c] > bestCount) {
              bestCount = counts[c];
              bestIdx = c;
            }
          }
          const ch = String(bestIdx);
          for (let dy = 0; dy < bSize; dy++) {
            blockRows[dy] += ch.repeat(bSize);
          }
        }
        for (let dy = 0; dy < bSize; dy++) out.push(blockRows[dy]);
      }
      return out;
    }

    function sizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const cssSize = Math.round(rect.width);
      if (cssSize <= 0 || cssSize === lastSize) return cssSize > 0;
      lastSize = cssSize;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssSize * dpr);
      canvas.height = Math.round(cssSize * dpr);
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return true;
    }

    function drawFrame(now) {
      const ctx = canvas.getContext("2d");
      if (!ctx || lastSize <= 0) return;
      const size = lastSize;
      const cell = Math.floor(size / 32);
      const gridPx = cell * 32;
      const ox = Math.floor((size - gridPx) / 2);
      const oy = Math.floor((size - gridPx) / 2);

      // Paint background including leftover margin
      ctx.fillStyle = pal[0];
      ctx.fillRect(0, 0, size, size);

      let assembleLimit = fgIndices.length;
      if (!assembled) {
        const elapsed = now - assembleStart;
        const p = Math.min(1, Math.max(0, elapsed / 640));
        assembleLimit = Math.floor(p * fgIndices.length);
        if (p >= 1) assembled = true;
      }

      let waveElapsed = -1;
      let waveDone = true;
      if (waveDir !== 0) {
        waveElapsed = now - waveStart;
        if (waveElapsed < 360) waveDone = false;
        else {
          swapped = waveDir === 1;
          waveDir = 0;
        }
      }

      let sweepElapsed = -1;
      let sweepDone = true;
      if (sweepActive) {
        sweepElapsed = now - sweepStart;
        if (sweepElapsed < 200) sweepDone = false;
        else sweepActive = false;
      }

      // Draw merged horizontal runs per row
      for (let y = 0; y < 32; y++) {
        let runStart = 0;
        let runIdx = -1;
        for (let x = 0; x <= 32; x++) {
          let idx = 0;
          if (x < 32) {
            const useOld = sweepActive && !sweepDone && ((x + y) / 62) * 200 > sweepElapsed;
            const srcGrid = useOld ? prevGrid : currentGrid;
            const raw = Number(srcGrid[y][x]) || 0;
            if (!assembled && raw !== 0) {
              const rank = orderRank[y * 32 + x];
              idx = rank < assembleLimit ? raw : 0;
            } else {
              idx = raw;
            }
            // Apply palette swap wave (0 <-> 1)
            let isSwapped = swapped;
            if (waveDir !== 0) {
              const threshold = ((x + y) / 62) * 360;
              if (waveDir === 1) isSwapped = waveElapsed >= threshold;
              else isSwapped = waveElapsed < threshold;
            }
            if (isSwapped && (idx === 0 || idx === 1)) {
              idx = idx === 0 ? 1 : 0;
            }
          }
          if (x === 0) {
            runIdx = idx;
            runStart = 0;
          } else if (x === 32 || idx !== runIdx) {
            if (runIdx !== 0 || swapped || waveDir !== 0) {
              ctx.fillStyle = pal[runIdx];
              ctx.fillRect(ox + runStart * cell, oy + y * cell, (x - runStart) * cell, cell);
            }
            runStart = x;
            runIdx = idx;
          }
        }
      }

      if (assembled && waveDone && sweepDone) {
        animActive = false;
        motion.remove(drawFrame);
      }
    }

    let prevGrid = currentGrid;
    let sweepActive = false;
    let sweepStart = 0;

    function startAnim() {
      if (!animActive) {
        animActive = true;
        motion.add(drawFrame);
      }
    }

    function renderImmediate() {
      if (sizeCanvas()) drawFrame(performance.now());
    }

    // Observe first view assemble
    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          io.disconnect();
          sizeCanvas();
          if (!state.motionOn || o.skipAssemble) {
            assembled = true;
            drawFrame(performance.now());
          } else {
            assembled = false;
            assembleStart = performance.now();
            startAnim();
          }
        }
      }
    }, { threshold: 0.3 });
    io.observe(canvas);

    // ResizeObserver (debounced 150ms)
    let rTimer = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(rTimer);
      rTimer = window.setTimeout(() => {
        const prev = lastSize;
        sizeCanvas();
        if (lastSize !== prev) drawFrame(performance.now());
      }, 150);
    });
    ro.observe(canvas);

    // Hover / focus swap on (hover: hover)
    const hoverTarget = canvas.closest("a") || canvas;
    if (window.matchMedia && window.matchMedia("(hover: hover)").matches) {
      const triggerSwap = toSwapped => {
        if (!state.motionOn) {
          swapped = toSwapped;
          waveDir = 0;
          drawFrame(performance.now());
          return;
        }
        waveDir = toSwapped ? 1 : -1;
        waveStart = performance.now();
        startAnim();
      };
      hoverTarget.addEventListener("mouseenter", () => triggerSwap(true));
      hoverTarget.addEventListener("mouseleave", () => triggerSwap(false));
      hoverTarget.addEventListener("focusin", () => triggerSwap(true));
      hoverTarget.addEventListener("focusout", () => triggerSwap(false));
    }

    const onMotionChange = () => {
      if (!state.motionOn) {
        assembled = true;
        sweepActive = false;
        waveDir = 0;
        swapped = false;
        renderImmediate();
      }
    };
    window.addEventListener("ai27:motionchange", onMotionChange);

    state.routeCleanup.push(() => {
      io.disconnect();
      ro.disconnect();
      window.clearTimeout(rTimer);
      motion.remove(drawFrame);
      window.removeEventListener("ai27:motionchange", onMotionChange);
    });

    // Initial paint
    window.requestAnimationFrame(renderImmediate);

    return {
      setBlockSize(newSize) {
        if (newSize === blockSize) return;
        prevGrid = currentGrid;
        blockSize = newSize;
        currentGrid = poolGrid(rows, blockSize);
        if (!state.motionOn) {
          sweepActive = false;
          drawFrame(performance.now());
        } else {
          sweepActive = true;
          sweepStart = performance.now();
          startAnim();
        }
      }
    };
  }

  // Capacity Grid Component (L8 & Passes)
  function buildCapacityGrid(container, opts) {
    const o = opts || {};
    const three = DATA.tickets[0];
    const day = DATA.tickets[1];
    const comm = DATA.tickets[2];
    const total = DATA.meta.capacity;
    const isMobile = window.innerWidth < 768;
    const cols = isMobile ? 20 : 40;
    const rows = Math.ceil(total / cols);
    const gap = window.innerWidth >= 1024 ? 2 : 1;
    const cell = 10;
    const step = cell + gap;
    const vbW = cols * step - gap;
    const vbH = rows * step - gap;

    const cellsMeta = [];
    for (let i = 0; i < total; i++) {
      let tier = "open";
      let color = DATA.tokens.sodium;
      let label = `Plaza ${i + 1} de ${total} · libre`;
      if (i < three.sold) {
        tier = "three-day";
        color = three.color;
        label = `Plaza ${i + 1} de ${total} · pase 3 días, vendida`;
      } else if (i < three.sold + day.sold) {
        tier = "day";
        color = day.color;
        label = `Plaza ${i + 1} de ${total} · pase de día, vendida`;
      } else if (i < three.sold + day.sold + comm.sold) {
        tier = "community";
        color = comm.color;
        label = `Plaza ${i + 1} de ${total} · pase comunidad, vendida`;
      }
      cellsMeta.push({ idx: i, tier, color, label });
    }

    const soldTotal = three.sold + day.sold + comm.sold;
    const openTotal = total - soldTotal;

    let rects = "";
    for (let i = 0; i < total; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = c * step;
      const y = r * step;
      const m = cellsMeta[i];
      if (m.tier === "open") {
        rects += `<rect data-ci="${i}" x="${x + 0.5}" y="${y + 0.5}" width="${cell - 1}" height="${cell - 1}" fill="${DATA.tokens.sodium}" stroke="${DATA.tokens.ink}" stroke-width="1"/>`;
      } else {
        rects += `<rect data-ci="${i}" x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${DATA.tokens.sodium}" stroke="${DATA.tokens.ink}" stroke-width="1"/>`;
      }
    }

    container.innerHTML = `
      <figure class="capacity-fig">
        <div class="capacity-svg-wrap" tabindex="0" role="img" aria-label="Mapa de aforo: ${soldTotal} de ${total} entradas vendidas, ${openTotal} libres. Usa las flechas para explorar las plazas.">
          <svg class="capacity-svg" viewBox="0 0 ${vbW} ${vbH}" shape-rendering="crispEdges" aria-hidden="true">${rects}<rect id="cap-focus-ring" x="0" y="0" width="${cell}" height="${cell}" fill="none" stroke="${DATA.tokens.ink}" stroke-width="2" visibility="hidden"/></svg>
        </div>
        <figcaption class="t-micro" style="margin-top:8px;">(Fig. 1 — Aforo: ${total} celdas, una por entrada.)</figcaption>
        <ul class="capacity-legend t-micro">
          <li class="legend-item"><span class="legend-swatch" style="background:${three.color}"></span>Pase 3 días, ${three.sold} vendidas</li>
          <li class="legend-item"><span class="legend-swatch" style="background:${day.color}"></span>Pase de día, ${day.sold} vendidas</li>
          <li class="legend-item"><span class="legend-swatch" style="background:${comm.color}"></span>Pase Comunidad, ${comm.sold} vendidas</li>
          <li class="legend-item"><span class="legend-swatch" style="background:${DATA.tokens.sodium}"></span>Libres, ${openTotal}</li>
          ${o.withSelection ? `<li class="legend-item"><span class="legend-swatch" style="background:${DATA.tokens.ink}"></span>Seleccionadas</li>` : ""}
        </ul>
      </figure>
    `;

    const svg = container.querySelector(".capacity-svg");
    const wrap = container.querySelector(".capacity-svg-wrap");
    const focusRing = svg.querySelector("#cap-focus-ring");
    const rectEls = Array.from(svg.querySelectorAll("rect[data-ci]"));
    let filledCount = 0;
    let selectedOverlay = 0;

    function paintCell(i, isSeleccionadas) {
      const m = cellsMeta[i];
      const el = rectEls[i];
      if (!el) return;
      if (isSeleccionadas) {
        el.setAttribute("fill", DATA.tokens.ink);
        el.removeAttribute("stroke");
      } else if (m.tier === "open" || i >= filledCount) {
        el.setAttribute("fill", DATA.tokens.sodium);
        el.setAttribute("stroke", DATA.tokens.ink);
        el.setAttribute("stroke-width", "1");
      } else {
        el.setAttribute("fill", m.color);
        el.removeAttribute("stroke");
      }
    }

    function fillImmediate() {
      filledCount = soldTotal;
      for (let i = 0; i < soldTotal; i++) paintCell(i, false);
      for (let i = soldTotal; i < total; i++) {
        paintCell(i, i - soldTotal < selectedOverlay);
      }
    }

    // Fill animation when 30% visible
    let fillAnimRunning = false;
    function tickFill() {
      const nextEnd = Math.min(soldTotal, filledCount + 6);
      for (let i = filledCount; i < nextEnd; i++) {
        filledCount = i + 1;
        paintCell(i, false);
      }
      if (filledCount >= soldTotal) {
        fillAnimRunning = false;
        motion.remove(tickFill);
      }
    }

    if (!state.motionOn || o.instant) {
      fillImmediate();
    } else {
      const io = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            io.disconnect();
            if (!state.motionOn) {
              fillImmediate();
            } else if (!fillAnimRunning) {
              fillAnimRunning = true;
              motion.add(tickFill);
            }
          }
        }
      }, { threshold: 0.3 });
      io.observe(svg);
      state.routeCleanup.push(() => {
        io.disconnect();
        motion.remove(tickFill);
      });
    }

    // Mouse tooltip
    svg.addEventListener("pointermove", e => {
      const rectEl = e.target.closest("rect[data-ci]");
      if (!rectEl) {
        hideTip();
        return;
      }
      const idx = Number(rectEl.dataset.ci);
      const isSel = idx >= soldTotal && (idx - soldTotal) < selectedOverlay;
      const msg = isSel ? `Plaza ${idx + 1} de ${total} · seleccionada` : cellsMeta[idx].label;
      showTip(rectEl.getBoundingClientRect(), msg, false);
    });
    svg.addEventListener("pointerleave", hideTip);

    // Keyboard arrow cell focus
    let keyIdx = 0;
    const showKeyCell = () => {
      const c = keyIdx % cols;
      const r = Math.floor(keyIdx / cols);
      focusRing.setAttribute("x", String(c * step - 1));
      focusRing.setAttribute("y", String(r * step - 1));
      focusRing.setAttribute("width", String(cell + 2));
      focusRing.setAttribute("height", String(cell + 2));
      focusRing.setAttribute("visibility", "visible");
      const isSel = keyIdx >= soldTotal && (keyIdx - soldTotal) < selectedOverlay;
      const msg = isSel ? `Plaza ${keyIdx + 1} de ${total} · seleccionada` : cellsMeta[keyIdx].label;
      showTip(rectEls[keyIdx].getBoundingClientRect(), msg, true);
    };

    wrap.addEventListener("focus", showKeyCell);
    wrap.addEventListener("blur", () => {
      focusRing.setAttribute("visibility", "hidden");
      hideTip();
    });
    wrap.addEventListener("keydown", e => {
      if (e.key === "ArrowRight") keyIdx = Math.min(total - 1, keyIdx + 1);
      else if (e.key === "ArrowLeft") keyIdx = Math.max(0, keyIdx - 1);
      else if (e.key === "ArrowDown") keyIdx = Math.min(total - 1, keyIdx + cols);
      else if (e.key === "ArrowUp") keyIdx = Math.max(0, keyIdx - cols);
      else return;
      e.preventDefault();
      showKeyCell();
    });

    let selTimer = 0;
    return {
      setSeleccionadas(count) {
        window.clearInterval(selTimer);
        if (!state.motionOn) {
          selectedOverlay = count;
          for (let i = soldTotal; i < total; i++) {
            paintCell(i, i - soldTotal < selectedOverlay);
          }
          return;
        }
        if (count === selectedOverlay) return;
        selTimer = window.setInterval(() => {
          if (selectedOverlay < count) {
            selectedOverlay++;
            paintCell(soldTotal + selectedOverlay - 1, true);
          } else if (selectedOverlay > count) {
            paintCell(soldTotal + selectedOverlay - 1, false);
            selectedOverlay--;
          }
          if (selectedOverlay === count) window.clearInterval(selTimer);
        }, 30);
      }
    };
  }

  // Landing Page (#/) — 8 Sections
  function renderHome(main) {
    document.title = DATA.copy.homeTitle;
    const c = DATA.copy;
    const totalSold = DATA.tickets.reduce((a, t) => a + t.sold, 0);
    const totalLeft = DATA.tickets.reduce((a, t) => a + t.left, 0);

    main.innerHTML = `
      <section class="hero-sec" id="hero" data-surface="sodium" data-pager="Inicio">
        <h1 class="visually-hidden">${esc(c.heroH1)}</h1>
        <div class="grid" style="padding-inline:0;">
          <div class="hero-top-address t-lead reveal-text">
            ${c.heroAddress.map(l => `<div>${esc(l)}</div>`).join("")}
          </div>
          <div class="hero-top-date t-micro tnum">${esc(c.heroDate)}</div>
        </div>

        <figure class="hero-display-wrap">
          <canvas class="hero-canvas" id="hero-canvas" aria-hidden="true"></canvas>
          <div class="grid hero-sub-row" style="padding-inline:0;">
            <figcaption class="hero-caption t-micro" id="hero-cycle-caption">${esc(c.heroCycle[0].caption)}</figcaption>
          </div>
        </figure>

        <div class="grid hero-bottom-row" style="padding-inline:0;">
          <div class="hero-split-wrap t-lead reveal-text">
            ${c.heroSplit.map(line => {
              const onlyR = !line.left && line.right ? " only-right" : "";
              return `<div class="split-line${onlyR}"><span>${esc(line.left)}</span><span class="frag-right">${esc(line.right)}</span></div>`;
            }).join("")}
          </div>
          <p class="hero-final-wrap t-lead">${esc(c.heroFinal)}</p>
        </div>
      </section>

      <section class="sec" id="about" data-surface="sodium" data-pager="Acerca de">
        <div class="grid">
          <p class="col-1-3 t-micro">(Acerca de)</p>
          <h2 class="col-5-12 t-h2 reveal-text">${esc(c.aboutLead)}</h2>
        </div>
        <div class="grid about-paras">
          <p class="about-para-1 t-body reveal-text">${esc(c.aboutP1)}</p>
          <p class="about-para-2 t-body reveal-text">${esc(c.aboutP2)}</p>
        </div>
      </section>

      <section class="sec" id="numbers" data-surface="ink" data-pager="En cifras">
        <h2 class="visually-hidden">Cifras del evento y cuenta atrás</h2>
        <div class="grid">
          <p class="col-1-3 t-micro">(En cifras)</p>
        </div>
        <div class="grid stats-grid-row">
          <div class="stats-items" id="stats-items"></div>
          <p class="visually-hidden">${DATA.days.length} días, ${DATA.meta.rooms} salas, ${DATA.tracks.length} líneas, ${DATA.speakers.length} ponentes, ${DATA.sessions.length} sesiones</p>
        </div>
        <div class="grid countdown-block">
          <div class="col-full">
            <p class="t-micro">(Apertura de puertas en)</p>
            <div id="countdown-wrap"></div>
            <p class="visually-hidden" id="countdown-sr" aria-live="off"></p>
          </div>
        </div>
      </section>

      <section class="sec" id="tracks" data-surface="ink" data-pager="Líneas">
        <div class="grid">
          <p class="col-1-3 t-micro">(Líneas)</p>
          <h2 class="col-5-12 t-h2 t-paper reveal-text">${esc(c.tracksLead)}</h2>
        </div>
        <div class="grid tracks-grid" id="tracks-grid"></div>
      </section>

      <section class="sec" id="days" data-surface="paper" data-pager="Programa">
        <div class="grid">
          <p class="col-1-3 t-micro">(Programa)</p>
          <h2 class="col-5-12 t-h2 reveal-text">${esc(c.daysLead)}</h2>
        </div>
        <div class="grid days-cols" id="days-cols"></div>
      </section>

      <section class="sec" id="speakers-preview" data-surface="sodium" data-pager="Ponentes">
        <div class="grid">
          <p class="col-1-3 t-micro">(Ponentes)</p>
          <h2 class="col-5-12 t-h2 reveal-text">${esc(c.speakersLead)}</h2>
          <div class="col-full speakers-preview-grid" id="speakers-preview-grid"></div>
          <div class="col-full speakers-footer-link">
            <a class="btn-text t-micro u-anim" href="#/speakers">(Todos los ponentes y sus charlas)</a>
          </div>
        </div>
      </section>

      <section class="sec" id="poster" data-surface="paper" data-pager="Carteles">
        <div class="grid">
          <div class="poster-head-left t-small">
            ${c.posterLeftHead.map(l => `<div>${esc(l)}</div>`).join("")}
          </div>
          <h2 class="poster-head-right t-h2">
            ${c.posterRightHead.map(l => `<div>${esc(l)}</div>`).join("")}
          </h2>
        </div>
        <div class="grid">
          <figure class="col-full">
            <div class="poster-wall-wrap" id="poster-wall"></div>
            <figcaption class="poster-caption t-micro">(Pulsa cualquier patrón para cambiar su paleta. Nicolás explica las reglas generativas detrás de estos carteles en la sesión <a class="u-anim" href="#/talks/s13">s13</a>, sábado 10.00.)</figcaption>
          </figure>
        </div>
      </section>

      <section class="sec" id="passes" data-surface="sodium" data-pager="Entradas">
        <div class="grid">
          <p class="col-1-3 t-micro">(Entradas)</p>
          <h2 class="col-5-12 t-h2 reveal-text">${totalSold} de ${DATA.meta.capacity} entradas ya están reservadas.</h2>
          <div class="col-full" id="home-capacity-wrap"></div>
          <p class="visually-hidden">${totalSold} de ${DATA.meta.capacity} entradas vendidas. Quedan ${totalLeft}: ${DATA.tickets.map(t => `${t.left} ${t.name.toLowerCase()}`).join(", ")}.</p>
          <div class="col-full passes-cta-row">
            <a class="btn-primary t-small" href="#/tickets"><span>Conseguir entrada</span></a>
            <button type="button" class="btn-text t-small u-anim" id="home-read-faq">(Leer preguntas frecuentes)</button>
            <button type="button" class="btn-text t-small u-anim" data-scrollto="contact-home">(Ir a Contacto)</button>
          </div>
        </div>
      </section>

      <section class="sec" id="contact-home" data-surface="paper" data-pager="Contacto">
        <div class="grid">
          <p class="col-1-3 t-micro">(Contacto)</p>
          <div class="col-5-12">
            <h2 class="t-h2 reveal-text">${esc(DATA.copy.contactTitle)}</h2>
            <p class="t-body" style="margin-top:16px;">${esc(DATA.copy.contactLead)}</p>
          </div>
        </div>
        <div class="grid contact-grid">
          <div class="col-1-8" id="home-contact-panel"></div>
          <aside class="col-9-12 contact-aside">
            <div class="contact-aside-card">
              <p class="t-micro">(Información del evento)</p>
              <ul class="contact-alt-list t-small">
                <li><strong>${esc(DATA.meta.fullName)}</strong><br>${esc(DATA.meta.venue.name)} · ${esc(DATA.meta.venue.city)}</li>
                <li><strong>Fechas</strong><br>21–23 de octubre de 2027<br>Charlas 10.00–16.30 CEST</li>
                <li><strong>Organiza</strong><br>${esc(DATA.meta.organiser)}</li>
                <li><strong>Privacidad</strong><br>Las respuestas de tu Google Form van directo a tu cuenta; si usas el formulario local, no salen de tu navegador hasta que las copies o descargues.</li>
              </ul>
              <div style="margin-top:20px;">
                <a class="btn-text t-small u-anim" href="#/contact">(Abrir en página completa)</a>
              </div>
            </div>
          </aside>
        </div>
      </section>
    `;

    // Wire (About) scroll button and (Leer preguntas frecuentes)
    main.querySelectorAll("[data-scrollto]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.scrollto);
        if (target) target.scrollIntoView({ behavior: state.motionOn ? "smooth" : "auto" });
      });
    });
    document.getElementById("home-read-faq").addEventListener("click", () => {
      state.scrollAfterRoute = "faq";
      window.location.hash = "#/tickets";
    });

    initHeroCanvas();
    initStatsAndCountdown();
    initTrackPanels();
    initDaysSection();
    initSpeakersPreview();
    initPosterWall();
    buildCapacityGrid(document.getElementById("home-capacity-wrap"), {});
    const homeContactPanel = document.getElementById("home-contact-panel");
    if (homeContactPanel) mountContactPanel(homeContactPanel, "home-contact");

    const splitWrap = main.querySelector(".hero-split-wrap");
    let lastSplitW = -1;
    let splitRaf = 0;
    const fitHeroSplitLines = (force = false) => {
      if (!splitWrap) return;
      const wrapW = splitWrap.clientWidth;
      if (!force && wrapW === lastSplitW) return;
      lastSplitW = wrapW;
      const lines = Array.from(splitWrap.querySelectorAll(".split-line"));
      if (window.innerWidth < 768) {
        lines.forEach(ln => ln.classList.remove("is-stacked"));
        return;
      }
      lines.forEach(ln => {
        ln.classList.remove("is-stacked");
        const spans = ln.querySelectorAll("span");
        if (spans.length < 2) return;
        const lw = spans[0].textContent ? spans[0].getBoundingClientRect().width : 0;
        const rw = spans[1].textContent ? spans[1].getBoundingClientRect().width : 0;
        if (lw > 0 && rw > 0 && lw + rw + 32 > wrapW) {
          ln.classList.add("is-stacked");
        }
      });
    };
    fitHeroSplitLines(true);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => fitHeroSplitLines(true));
    }
    const splitRo = new ResizeObserver(() => {
      if (splitRaf) window.cancelAnimationFrame(splitRaf);
      splitRaf = window.requestAnimationFrame(() => {
        splitRaf = 0;
        fitHeroSplitLines(false);
      });
    });
    if (splitWrap) splitRo.observe(splitWrap);
    state.routeCleanup.push(() => {
      if (splitRaf) window.cancelAnimationFrame(splitRaf);
      splitRo.disconnect();
    });
  }

  // L1 Hero Particle Canvas
  function initHeroCanvas() {
    const canvas = document.getElementById("hero-canvas");
    const captionEl = document.getElementById("hero-cycle-caption");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cssW = 0, cssH = 0, dpr = 1;
    let isMobile = window.innerWidth < 768;
    let cycleIdx = 0;
    let particles = [];
    let morphStart = 0;
    let morphDuration = 1200;
    let isAssembling = true;
    let holdTimer = 0;
    let inView = true;
    let running = false;
    let pointerX = -9999, pointerY = -9999;

    function getTargetLayout(idx) {
      const item = DATA.copy.heroCycle[idx];
      const lines = isMobile ? item.mobile : [item.desktop];
      const layout = layoutGlyphLines(lines, 2, true);
      const totalCols = isMobile ? 31 : 39;
      const totalRows = isMobile ? 20 : 9;
      const ox = Math.floor((totalCols - layout.cols) / 2);
      const oy = Math.floor((totalRows - layout.rows) / 2);
      return {
        totalCols,
        totalRows,
        cells: layout.cells.map(c => ({ x: c.x + ox, y: c.y + oy }))
      };
    }

    function sizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      isMobile = window.innerWidth < 768;
      cssW = rect.width;
      cssH = rect.height;
      if (cssW <= 0 || cssH <= 0) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function buildParticlesForTarget(idx, assembleFromRandom) {
      const t = getTargetLayout(idx);
      const rng = makeRng(hashStr("hero-" + idx + "-" + Date.now()));
      const newParticles = [];
      const targetCells = t.cells;
      const oldParticles = particles;

      if (assembleFromRandom || oldParticles.length === 0) {
        for (let i = 0; i < targetCells.length; i++) {
          const tc = targetCells[i];
          newParticles.push({
            sx: assembleFromRandom ? rng() * t.totalCols : tc.x,
            sy: assembleFromRandom ? rng() * t.totalRows : tc.y,
            tx: tc.x,
            ty: tc.y,
            x: tc.x,
            y: tc.y,
            vx: 0,
            vy: 0,
            delay: assembleFromRandom ? rng() * 400 : 0,
            color: DATA.tokens.ink,
            sparkle: false
          });
        }
        isAssembling = assembleFromRandom;
        morphDuration = 1200;
      } else {
        const count = Math.max(oldParticles.length, targetCells.length);
        for (let i = 0; i < count; i++) {
          const src = oldParticles[i % oldParticles.length];
          const dst = targetCells[i % targetCells.length];
          const isSparkle = rng() < 0.12;
          newParticles.push({
            sx: src.x,
            sy: src.y,
            tx: dst.x,
            ty: dst.y,
            x: src.x,
            y: src.y,
            vx: 0,
            vy: 0,
            delay: (dst.x / t.totalCols) * 300,
            color: isSparkle ? TRACK_COLORS[Math.floor(rng() * 4)] : DATA.tokens.ink,
            sparkle: isSparkle
          });
        }
        isAssembling = false;
        morphDuration = 900;
      }
      particles = newParticles;
      morphStart = performance.now();
      captionEl.textContent = DATA.copy.heroCycle[idx].caption;
    }

    function drawStatic() {
      sizeCanvas();
      if (cssW <= 0) return;
      const t = getTargetLayout(0);
      const cellW = cssW / t.totalCols;
      const cellH = cellW / 1.25;
      ctx.fillStyle = DATA.tokens.sodium;
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.fillStyle = DATA.tokens.ink;
      for (let i = 0; i < t.cells.length; i++) {
        const c = t.cells[i];
        const x0 = Math.round(c.x * cellW * dpr) / dpr;
        const y0 = Math.round(c.y * cellH * dpr) / dpr;
        const x1 = Math.round((c.x + 1) * cellW * dpr) / dpr;
        const y1 = Math.round((c.y + 1) * cellH * dpr) / dpr;
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      captionEl.textContent = DATA.copy.heroCycle[0].caption;
    }

    function step(now) {
      if (!state.motionOn) {
        running = false;
        motion.remove(step);
        drawStatic();
        return;
      }
      if (cssW <= 0) sizeCanvas();
      if (cssW <= 0) return;

      const t = getTargetLayout(cycleIdx);
      const cellW = cssW / t.totalCols;
      const cellH = cellW / 1.25;
      const elapsed = now - morphStart;
      const easeFn = isAssembling ? easeAssemble : easeMorph;
      const repelRadius = cellW * 3;
      const maxDisp = 1.5;

      ctx.fillStyle = DATA.tokens.sodium;
      ctx.fillRect(0, 0, cssW, cssH);

      // Group draws by colour (ink vs sparkles)
      const buckets = new Map();
      buckets.set(DATA.tokens.ink, []);
      let allSettled = pointerX < -5000;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const localT = Math.min(1, Math.max(0, (elapsed - p.delay) / morphDuration));
        const e = easeFn(localT);
        const baseX = p.sx + (p.tx - p.sx) * e;
        const baseY = p.sy + (p.ty - p.sy) * e;

        // Cursor repel spring
        let targetDx = 0, targetDy = 0;
        if (pointerX > -5000) {
          const px = (baseX + 0.5) * cellW;
          const py = (baseY + 0.5) * cellH;
          const dx = px - pointerX;
          const dy = py - pointerY;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.001 && dist < repelRadius) {
            const push = (1 - dist / repelRadius) * maxDisp;
            targetDx = (dx / dist) * push;
            targetDy = (dy / dist) * push;
          }
        }
        if (localT >= 1 && pointerX < -5000) {
          p.vx = 0;
          p.vy = 0;
          p.x = p.tx;
          p.y = p.ty;
        } else {
          allSettled = false;
          p.vx = (p.vx + (targetDx - (p.x - baseX)) * 0.12) * 0.8;
          p.vy = (p.vy + (targetDy - (p.y - baseY)) * 0.12) * 0.8;
          p.x = baseX + (p.x - baseX) + p.vx;
          p.y = baseY + (p.y - baseY) + p.vy;
        }

        const col = (p.sparkle && elapsed < 400) ? p.color : DATA.tokens.ink;
        if (!buckets.has(col)) buckets.set(col, []);
        buckets.get(col).push(p);
      }

      if (allSettled && elapsed >= 400) {
        // Draw merged horizontal runs per row for zero-seam rendering at any DPR
        ctx.fillStyle = DATA.tokens.ink;
        const rowMap = new Map();
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          if (!rowMap.has(p.ty)) rowMap.set(p.ty, []);
          rowMap.get(p.ty).push(p.tx);
        }
        rowMap.forEach((xs, y) => {
          xs.sort((a, b) => a - b);
          let start = xs[0], prev = xs[0];
          const y0 = Math.round(y * cellH * dpr) / dpr;
          const y1 = Math.round((y + 1) * cellH * dpr) / dpr;
          for (let k = 1; k <= xs.length; k++) {
            if (k < xs.length && (xs[k] === prev + 1 || xs[k] === prev)) {
              prev = xs[k];
            } else {
              const x0 = Math.round(start * cellW * dpr) / dpr;
              const x1 = Math.round((prev + 1) * cellW * dpr) / dpr;
              ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
              if (k < xs.length) {
                start = xs[k];
                prev = xs[k];
              }
            }
          }
        });
      } else {
        buckets.forEach((list, col) => {
          ctx.fillStyle = col;
          for (let i = 0; i < list.length; i++) {
            const p = list[i];
            const x0 = Math.round(p.x * cellW * dpr) / dpr;
            const y0 = Math.round(p.y * cellH * dpr) / dpr;
            const x1 = Math.round((p.x + 1) * cellW * dpr) / dpr;
            const y1 = Math.round((p.y + 1) * cellH * dpr) / dpr;
            ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
          }
        });
      }
    }

    function scheduleNext() {
      window.clearTimeout(holdTimer);
      if (!state.motionOn || !inView) return;
      holdTimer = window.setTimeout(() => {
        if (!state.motionOn || !inView || document.hidden) return;
        cycleIdx = (cycleIdx + 1) % DATA.copy.heroCycle.length;
        buildParticlesForTarget(cycleIdx, false);
        scheduleNext();
      }, 3200 + morphDuration);
    }

    function startLoop() {
      if (!state.motionOn) {
        drawStatic();
        return;
      }
      if (!running) {
        running = true;
        motion.add(step);
      }
      scheduleNext();
    }

    function stopLoop() {
      window.clearTimeout(holdTimer);
      if (running) {
        running = false;
        motion.remove(step);
      }
    }

    sizeCanvas();
    if (state.motionOn) {
      buildParticlesForTarget(0, true);
      startLoop();
    } else {
      drawStatic();
    }

    canvas.addEventListener("click", () => {
      if (!state.motionOn) return;
      cycleIdx = (cycleIdx + 1) % DATA.copy.heroCycle.length;
      buildParticlesForTarget(cycleIdx, false);
      scheduleNext();
    });

    if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
      canvas.addEventListener("pointermove", e => {
        const r = canvas.getBoundingClientRect();
        pointerX = e.clientX - r.left;
        pointerY = e.clientY - r.top;
      }, { passive: true });
      canvas.addEventListener("pointerleave", () => {
        pointerX = -9999;
        pointerY = -9999;
      });
    }

    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        inView = entry.intersectionRatio >= 0.1;
        if (inView && state.motionOn) startLoop();
        else stopLoop();
      }
    }, { threshold: [0, 0.1] });
    io.observe(canvas);

    let rTimer = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(rTimer);
      rTimer = window.setTimeout(() => {
        const wasMob = isMobile;
        sizeCanvas();
        if (!state.motionOn) drawStatic();
        else if (wasMob !== isMobile) buildParticlesForTarget(cycleIdx, false);
      }, 150);
    });
    ro.observe(canvas);

    const onMotionChange = () => {
      if (state.motionOn) {
        cycleIdx = 0;
        buildParticlesForTarget(0, true);
        startLoop();
      } else {
        stopLoop();
        drawStatic();
      }
    };
    window.addEventListener("ai27:motionchange", onMotionChange);

    state.routeCleanup.push(() => {
      stopLoop();
      io.disconnect();
      ro.disconnect();
      window.clearTimeout(rTimer);
      window.removeEventListener("ai27:motionchange", onMotionChange);
    });
  }

  // L3a Stats + Countdown
  function initStatsAndCountdown() {
    const statsWrap = document.getElementById("stats-items");
    const statsData = [
      { val: DATA.days.length, label: "días" },
      { val: DATA.meta.rooms, label: "salas" },
      { val: DATA.tracks.length, label: "líneas" },
      { val: DATA.speakers.length, label: "ponentes" },
      { val: DATA.sessions.length, label: "sesiones" }
    ];

    statsWrap.innerHTML = statsData.map((s, idx) => `
      <div class="stat-item" data-sidx="${idx}">
        <div class="stat-glyph">${svgBitmapText(String(s.val).padStart(2, "0"), 10, DATA.tokens.sodium, { className: "stat-svg", ariaHidden: true, bold: true })}</div>
        <p class="t-small t-sodium stat-label">${esc(s.label)}</p>
      </div>
    `).join("");

    // Count up once when 50% visible
    if (state.motionOn) {
      const io = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            io.disconnect();
            statsData.forEach((s, idx) => {
              const box = statsWrap.querySelector(`[data-sidx="${idx}"] .stat-glyph`);
              if (!box) return;
              window.setTimeout(() => {
                let step = 0;
                const timer = window.setInterval(() => {
                  step++;
                  const cur = step >= 12 ? s.val : Math.round((s.val * step) / 12);
                  box.innerHTML = svgBitmapText(String(cur).padStart(2, "0"), 10, DATA.tokens.sodium, { className: "stat-svg", ariaHidden: true, bold: true });
                  if (step >= 12) window.clearInterval(timer);
                }, 100);
              }, idx * 80);
            });
          }
        }
      }, { threshold: 0.5 });
      io.observe(statsWrap);
      state.routeCleanup.push(() => io.disconnect());
    }

    // Countdown
    const cdWrap = document.getElementById("countdown-wrap");
    const srEl = document.getElementById("countdown-sr");
    const targetMs = Date.parse(DATA.meta.firstTalkUTC);
    let cdTimer = 0;
    let lastMinuteText = "";

    function cdCellH() {
      const w = window.innerWidth;
      const avail = cdWrap.clientWidth || (w - 48);
      let target = 5;
      if (w >= 1440) target = 12;
      else if (w >= 1024) target = 10;
      else if (w >= 768) target = 8;
      else if (w >= 390) target = 6;
      if (w >= 768) {
        const maxFit = Math.floor((avail / (81 * 1.25)) * 2) / 2;
        return Math.max(4, Math.min(target, maxFit));
      }
      return target;
    }

    function renderCountdown() {
      const diff = Math.max(0, targetMs - Date.now());
      const totalSec = Math.floor(diff / 1000);
      const d = Math.floor(totalSec / 86400);
      const h = Math.floor((totalSec % 86400) / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      const ch = cdCellH();
      const parts = [
        { val: String(d).padStart(3, "0"), label: "días", sep: ":" },
        { val: String(h).padStart(2, "0"), label: "horas", sep: window.innerWidth < 768 ? "" : ":" },
        { val: String(m).padStart(2, "0"), label: "minutos", sep: ":" },
        { val: String(s).padStart(2, "0"), label: "segundos", sep: "" }
      ];

      if (window.innerWidth < 768) {
        cdWrap.innerHTML = `
          <div class="countdown-row">
            <div class="cd-pair">
              <div class="cd-group">${svgBitmapText(parts[0].val, ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}<span class="t-micro cd-group-label">${parts[0].label}</span></div>
              <div style="margin:0 4px;">${svgBitmapText(":", ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}</div>
              <div class="cd-group">${svgBitmapText(parts[1].val, ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}<span class="t-micro cd-group-label">${parts[1].label}</span></div>
            </div>
            <div class="cd-pair" style="width:100%;">
              <div class="cd-group">${svgBitmapText(parts[2].val, ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}<span class="t-micro cd-group-label">${parts[2].label}</span></div>
              <div style="margin:0 4px;">${svgBitmapText(":", ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}</div>
              <div class="cd-group">${svgBitmapText(parts[3].val, ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}<span class="t-micro cd-group-label">${parts[3].label}</span></div>
            </div>
          </div>
          ${diff === 0 ? `<p class="t-small t-sodium" style="margin-top:16px;">${esc(DATA.copy.countdownOver)}</p>` : ""}
        `;
      } else {
        cdWrap.innerHTML = `
          <div class="countdown-row">
            ${parts.map((pt, i) => `
              <div class="cd-pair">
                <div class="cd-group">
                  ${svgBitmapText(pt.val, ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}
                  <span class="t-micro cd-group-label">${pt.label}</span>
                </div>
                ${i < 3 ? `<div style="margin:0 ${Math.floor(ch * 0.8)}px;">${svgBitmapText(":", ch, DATA.tokens.sodium, { ariaHidden: true, bold: true })}</div>` : ""}
              </div>
            `).join("")}
          </div>
          ${diff === 0 ? `<p class="t-small t-sodium" style="margin-top:16px;">${esc(DATA.copy.countdownOver)}</p>` : ""}
        `;
      }

      const minText = `${d} días, ${h} horas y ${m} minutos para la apertura`;
      if (minText !== lastMinuteText) {
        lastMinuteText = minText;
        srEl.textContent = minText;
      }

      const msToNext = 1000 - (Date.now() % 1000) + 10;
      cdTimer = window.setTimeout(renderCountdown, msToNext);
    }

    renderCountdown();
    const onResize = () => {
      window.clearTimeout(cdTimer);
      renderCountdown();
    };
    window.addEventListener("resize", onResize, { passive: true });
    state.routeCleanup.push(() => {
      window.clearTimeout(cdTimer);
      window.removeEventListener("resize", onResize);
    });
  }

  // L4 Track Panels (Ref B)
  function initTrackPanels() {
    const grid = document.getElementById("tracks-grid");

    const weavePlus = (x, y, phase) => {
      const px = (x + phase) % 6;
      const py = (y + phase) % 6;
      const inA = (px === 1 && py <= 2) || (py === 1 && px <= 2);
      const inB = (px === 4 && py >= 3) || (py === 4 && px >= 3);
      return (inA || inB) ? 1 : 0;
    };

    const weaveCross = (x, y, phase) => {
      const px = (x + phase) % 4;
      const py = (y + phase) % 4;
      return (px === 1 || py === 1) ? 1 : 0;
    };

    const weaveTartan = (x, y, phase) => {
      const px = (x + phase) % 4;
      const py = (y + phase) % 4;
      return ((px < 2) !== (py < 2) || (px === 1 && py === 1)) ? 1 : 0;
    };

    const weaveBasket = (x, y, phase) => {
      const px = (x + phase) % 4;
      const py = (y + phase) % 4;
      const block = ((Math.floor((x + phase) / 4) + Math.floor((y + phase) / 4)) % 2) === 0;
      return block ? (py % 2 === 0 ? 1 : 0) : (px % 2 === 0 ? 1 : 0);
    };

    const PANEL_STYLES = {
      ventures: {
        colA: "#FF6BD6",
        colB: "#1D5BFF",
        band: "#FF6BD6",
        weave: weavePlus
      },
      producto: {
        colA: "#14C285",
        colB: "#1D5BFF",
        band: "#14C285",
        weave: weaveCross
      },
      imaginacion: {
        colA: "#E8F05C",
        colB: "#FF5C5C",
        band: "#E8F05C",
        weave: weaveBasket
      },
      sistemas: {
        colA: "#9D7CFF",
        colB: "#1D5BFF",
        band: "#9D7CFF",
        weave: weaveTartan
      }
    };

    grid.innerHTML = DATA.tracks.map(t => {
      const count = sessionsByTrack(t.id).length;
      const aria = `Línea ${t.label}: ${count} sesiones. Abrir agenda filtrada por ${t.label}.`;
      const style = PANEL_STYLES[t.id];
      return `
        <div class="track-fig">
          <button type="button" class="track-panel-btn" data-track="${esc(t.id)}" style="--track-band:${style.band}" aria-label="${esc(aria)}">
            <svg class="track-panel-svg" viewBox="0 0 80 72" shape-rendering="crispEdges" aria-hidden="true"></svg>
            <div class="track-card-body">
              <div>
                <p class="track-card-title">${esc(t.label)}</p>
                <p class="t-small track-card-desc">${esc(t.desc)}</p>
              </div>
              <div class="track-card-foot">
                <span class="t-micro">${count} sesiones</span>
                <svg class="track-card-arrow" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M2 12L12 2M12 2H4M12 2V10" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>
                </svg>
              </div>
            </div>
          </button>
        </div>
      `;
    }).join("");

    const controllers = [];
    DATA.tracks.forEach(t => {
      const btn = grid.querySelector(`.track-panel-btn[data-track="${t.id}"]`);
      const svg = btn.querySelector(".track-panel-svg");
      const panel = PANEL_STYLES[t.id];
      const cell = 4;
      const cols = 20;
      const rows = 18;
      let busy = false;
      let animTimer = 0;

      function drawGrid(phase) {
        let out = `<rect x="0" y="0" width="${cols * cell}" height="${rows * cell}" fill="${panel.colA}"/>`;
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            if (panel.weave(x, y, phase) === 1) {
              out += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="${panel.colB}"/>`;
            }
          }
        }
        svg.innerHTML = out;
      }

      drawGrid(0);

      function play() {
        if (!state.motionOn || busy) return;
        busy = true;
        let step = 0;
        animTimer = window.setInterval(() => {
          step++;
          drawGrid(step % 6);
          if (step >= 6) {
            window.clearInterval(animTimer);
            drawGrid(0);
            busy = false;
          }
        }, 90);
      }

      btn.addEventListener("mouseenter", play);
      btn.addEventListener("focus", play);
      btn.addEventListener("click", () => {
        state.filters.tracks = [t.id];
        state.filters.agendaOnly = false;
        storageSet("ai27.filters", state.filters);
        window.location.hash = "#/schedule";
      });

      const io = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            io.disconnect();
            play();
          }
        }
      }, { threshold: 0.4 });
      io.observe(btn);

      state.routeCleanup.push(() => {
        io.disconnect();
        window.clearInterval(animTimer);
        window.clearTimeout(animTimer);
      });

      controllers.push(play);
    });

    const idleTimer = window.setInterval(() => {
      if (!state.motionOn || document.hidden) return;
      const fn = controllers[Math.floor(Math.random() * controllers.length)];
      if (fn) fn();
    }, 6000);
    state.routeCleanup.push(() => window.clearInterval(idleTimer));
  }

  // L5 Three days
  function initDaysSection() {
    const wrap = document.getElementById("days-cols");
    wrap.innerHTML = DATA.days.map(day => {
      const daySessions = sessionsByDay(day.id).sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
      return `
        <div class="day-col">
          ${svgBitmapText(day.num, 8, DATA.tokens.ink, { className: "day-num-svg", ariaHidden: true, bold: true })}
          <h3 class="t-lead">${esc(day.label.split(" ")[0])} — ${esc(day.theme)}</h3>
          <p class="t-micro day-doors">Apertura ${esc(day.doors)}</p>
          <div class="day-session-list">
            ${daySessions.map(s => {
              const tr = trackById(s.track);
              const spkNames = s.speakers.map(id => speakerById(id).name).join(", ");
              return `
                <a class="day-session-row" href="#/talks/${esc(s.id)}" data-track="${esc(s.track)}">
                  <div class="t-micro tnum">${fmtTime(s.start)}–${fmtTime(s.end)}</div>
                  <div class="t-small day-session-title">${esc(s.title)}</div>
                  <div class="t-micro day-session-meta">
                    <span>${esc(spkNames)}</span>
                    <span class="track-chip track-chip-${esc(s.track)}">${esc(tr.label)}</span>
                  </div>
                </a>
              `;
            }).join("")}
          </div>
          <div class="day-col-footer">
            <button type="button" class="btn-text t-micro u-anim" data-fullday="${esc(day.id)}">(Ver día completo)</button>
          </div>
        </div>
      `;
    }).join("");

    wrap.querySelectorAll("[data-fullday]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.filters.day = btn.dataset.fullday;
        state.filters.tracks = [];
        storageSet("ai27.filters", state.filters);
        window.location.hash = "#/schedule";
      });
    });
  }

  // L6 Speakers Preview
  function initSpeakersPreview() {
    const grid = document.getElementById("speakers-preview-grid");
    grid.innerHTML = DATA.speakers.map(sp => {
      const firstSess = sessionsBySpeaker(sp.id)[0];
      return `
        <figure class="speaker-card">
          <a class="speaker-card-link" href="#/speakers/${esc(sp.id)}">
            <canvas class="portrait-canvas" data-spid="${esc(sp.id)}" role="img" aria-label="Retrato en píxel de ${esc(sp.name)}"></canvas>
            <figcaption class="speaker-card-figcap">
              <h3 class="t-lead speaker-card-name">${esc(sp.name)}</h3>
              <p class="t-micro speaker-card-role">${esc(sp.role)}</p>
              <p class="t-micro speaker-card-talk">(${esc(firstSess ? firstSess.title : "")})</p>
            </figcaption>
          </a>
        </figure>
      `;
    }).join("");

    DATA.speakers.forEach(sp => {
      const canvas = grid.querySelector(`canvas[data-spid="${sp.id}"]`);
      if (canvas) initPortraitCanvas(canvas, sp, {});
    });
  }

  // L7 Poster Wall (Ref C)
  function initPosterWall() {
    const wall = document.getElementById("poster-wall");
    const CHIPS_LEFT = {
      tl: [
        { text: "AI/27 · MADRID", indent: 0 },
        { text: "Tres días · 18 sesiones", indent: 1 },
        { text: "Keynotes, charlas y talleres", indent: 0 },
        { text: "prácticos de 120 plazas", indent: 2 },
        { text: "Subtítulos en directo en Nave A", indent: 1 }
      ],
      mr: [
        { text: "JUE 21 – SÁB 23 OCT 2027", indent: 1 },
        { text: "Puertas 09.00 · Charlas 10.00–16.30", indent: 0 },
        { text: "Noche de Demos en la Azotea", indent: 2 },
        { text: "Jueves 18.00–21.00 CEST", indent: 1 }
      ],
      bl: [
        { text: "Nave Meridiano · Foro y Estudio", indent: 1 },
        { text: "C/ de la Fundición 48, 28045", indent: 0 },
        { text: "Sin escalones · Bucle auditivo", indent: 2 },
        { text: "Sala Silencio en Planta 1", indent: 1 }
      ]
    };

    const CHIPS_RIGHT = {
      tl: [
        { text: "4 LÍNEAS · 10 PONENTES", indent: 0 },
        { text: "Ventures: negocio y validación", indent: 1 },
        { text: "Producto: flujos y confianza", indent: 0 },
        { text: "Imaginación: futuros y arte", indent: 2 },
        { text: "Sistemas: agentes y velocidad", indent: 1 }
      ],
      mr: [
        { text: "SESIÓN S13 · SÁB 10.00", indent: 1 },
        { text: "Patrones generativos de 40 líneas", indent: 0 },
        { text: "Pulsa cada bloque para cambiar color", indent: 2 },
        { text: "Insignias Vie 17.00 · Vestíbulo", indent: 1 }
      ],
      bl: [
        { text: "640 PLAZAS · 152 LIBRES", indent: 1 },
        { text: "Pase 3 días, pase de día y", indent: 0 },
        { text: "comunidad · Almuerzo incluido", indent: 2 },
        { text: "Vídeos publicados en 14 días", indent: 1 }
      ]
    };

    const chipsHTML = data => `
      <div class="poster-chips-layer" aria-hidden="true">
        <div class="chip-group chip-group-tl">
          ${data.tl.map(c => `<span class="poster-chip-line t-small chip-indent-${c.indent}">${esc(c.text)}</span>`).join("")}
        </div>
        <div class="chip-group chip-group-mr">
          ${data.mr.map(c => `<span class="poster-chip-line t-small chip-rindent-${c.indent}">${esc(c.text)}</span>`).join("")}
        </div>
        <div class="chip-group chip-group-bl">
          ${data.bl.map(c => `<span class="poster-chip-line t-small chip-indent-${c.indent}">${esc(c.text)}</span>`).join("")}
        </div>
      </div>
    `;

    wall.innerHTML = `
      <div class="poster-stack poster-stack-left" id="poster-left">
        <button type="button" class="poster-mod" id="mod-m1" aria-label="Shuffle pattern: Plus weave"></button>
        <button type="button" class="poster-mod" id="mod-m3" aria-label="Shuffle pattern: Basket weave"></button>
        <button type="button" class="poster-mod" id="mod-m4" aria-label="Shuffle pattern: Tartan weave"></button>
        ${chipsHTML(CHIPS_LEFT)}
      </div>
      <div class="poster-stack poster-stack-right" id="poster-right">
        <button type="button" class="poster-mod" id="mod-m6" aria-label="Shuffle pattern: Tartan weave top"></button>
        <button type="button" class="poster-mod" id="mod-m2" aria-label="Shuffle pattern: Cross weave"></button>
        <button type="button" class="poster-mod" id="mod-m5" aria-label="Shuffle pattern: Basket weave side"></button>
        ${chipsHTML(CHIPS_RIGHT)}
      </div>
    `;

    const syncU = () => {
      const left = document.getElementById("poster-left");
      if (left) {
        const w = left.getBoundingClientRect().width;
        wall.style.setProperty("--poster-u", `${Math.round(w / 8)}px`);
      }
    };
    syncU();
    window.addEventListener("resize", syncU, { passive: true });
    state.routeCleanup.push(() => window.removeEventListener("resize", syncU));

    const PALETTES = [
      ["#F3ACF0", "#FF5A36"],
      ["#2370E8", "#18B47E"],
      ["#F5B700", "#FF5A36"],
      ["#F3ACF0", "#2370E8"],
      ["#18B47E", "#F5B700"],
      ["#A98BF7", "#FF5A36"]
    ];

    // Orthogonal pixel weave tiles (pure crisp pixels, zero black overlays)
    const weaveCross = (x, y, phase) => {
      const px = (x + phase) % 4;
      const py = (y + phase) % 4;
      return (px === 1 || py === 1) ? 1 : 0;
    };

    const weavePlus = (x, y, phase) => {
      const px = (x + phase) % 6;
      const py = (y + phase) % 6;
      const inPlusA = (px === 1 && py <= 2) || (py === 1 && px <= 2);
      const inPlusB = (px === 4 && py >= 3) || (py === 4 && px >= 3);
      return (inPlusA || inPlusB) ? 1 : 0;
    };

    const weaveTartan = (x, y, phase) => {
      const px = (x + phase) % 4;
      const py = (y + phase) % 4;
      return ((px < 2) !== (py < 2) || (px === 1 && py === 1)) ? 1 : 0;
    };

    const weaveBasket = (x, y, phase) => {
      const px = (x + phase) % 4;
      const py = (y + phase) % 4;
      const block = ((Math.floor((x + phase) / 4) + Math.floor((y + phase) / 4)) % 2) === 0;
      return block ? (py % 2 === 0 ? 1 : 0) : (px % 2 === 0 ? 1 : 0);
    };

    const MODULES = [
      { id: "mod-m1", cols: 20, rows: 25, paletteIdx: 0, weave: weavePlus, solidMask: (x, y) => (y < 7 ? 0 : -1) },
      { id: "mod-m2", cols: 20, rows: 25, paletteIdx: 1, weave: weaveCross, solidMask: (x, y) => (x >= 13 ? 1 : -1) },
      { id: "mod-m3", cols: 20, rows: 20, paletteIdx: 2, weave: weaveBasket, solidMask: (x, y) => (y >= 13 ? 0 : -1) },
      { id: "mod-m4", cols: 20, rows: 20, paletteIdx: 3, weave: weaveTartan, solidMask: (x, y) => (y >= 16 ? 1 : -1) },
      { id: "mod-m5", cols: 20, rows: 20, paletteIdx: 4, weave: weaveBasket, solidMask: (x, y) => (x < 4 ? 0 : -1) },
      { id: "mod-m6", cols: 20, rows: 20, paletteIdx: 5, weave: weaveTartan, solidMask: (x, y) => (y < 4 ? 0 : -1) }
    ];

    MODULES.forEach(mod => {
      const btn = document.getElementById(mod.id);
      if (!btn) return;
      const cell = 4;
      const w = mod.cols * cell;
      const h = mod.rows * cell;
      let palIdx = mod.paletteIdx;
      let phase = 0;
      let timer = 0;

      const draw = () => {
        const [colA, colB] = PALETTES[palIdx];
        let rects = `<rect x="0" y="0" width="${w}" height="${h}" fill="${colA}"/>`;
        for (let y = 0; y < mod.rows; y++) {
          for (let x = 0; x < mod.cols; x++) {
            const mask = mod.solidMask(x, y);
            const tone = mask !== -1 ? mask : mod.weave(x, y, phase);
            if (tone === 1) {
              rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="${colB}"/>`;
            }
          }
        }
        btn.innerHTML = `<svg viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
      };

      draw();

      btn.addEventListener("click", () => {
        palIdx = (palIdx + 1) % PALETTES.length;
        if (!state.motionOn) {
          phase = (phase + 1) % 6;
          draw();
          return;
        }
        window.clearInterval(timer);
        let steps = 0;
        draw();
        timer = window.setInterval(() => {
          phase = (phase + 1) % 6;
          draw();
          steps++;
          if (steps >= 4) window.clearInterval(timer);
        }, 70);
      });

      btn.addEventListener("mouseenter", () => {
        if (!state.motionOn) return;
        window.clearInterval(timer);
        let steps = 0;
        timer = window.setInterval(() => {
          phase = (phase + 1) % 6;
          draw();
          steps++;
          if (steps >= 3) window.clearInterval(timer);
        }, 85);
      });

      state.routeCleanup.push(() => window.clearInterval(timer));
    });
  }

  // Route 2: Schedule (#/schedule)
  function renderSchedule(main) {
    document.title = "Agenda" + DATA.copy.siteTitleSuffix;
    main.innerHTML = `
      <section class="sub-sec" data-surface="paper" data-pager="Agenda">
        <div class="grid">
          <p class="col-1-3 t-micro">(Agenda)</p>
          <div class="col-5-12">
            <h1 class="t-h1" tabindex="-1">${esc(DATA.copy.scheduleTitle)}</h1>
            <p class="t-body" style="margin-top:16px;">${esc(DATA.copy.scheduleLead)}</p>
          </div>
        </div>
        <div class="schedule-controls" id="sched-controls">
          <div class="grid">
            <div class="col-full schedule-controls-inner">
              <div class="day-tabs" role="tablist" aria-label="Días del evento" id="sched-day-tabs">
                ${DATA.days.map(d => `
                  <button type="button" class="day-tab t-small" role="tab" id="tab-${esc(d.id)}" aria-selected="${state.filters.day === d.id ? "true" : "false"}" tabindex="${state.filters.day === d.id ? "0" : "-1"}" data-day="${esc(d.id)}">${esc(d.shortLabel)}</button>
                `).join("")}
              </div>
              <div class="track-toggles-wrap" id="sched-track-toggles">
                ${DATA.tracks.map(t => {
                  const pressed = state.filters.tracks.includes(t.id);
                  return `<button type="button" class="chip-toggle t-small" data-track="${esc(t.id)}" aria-pressed="${pressed ? "true" : "false"}">
                    <svg width="10" height="10" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><rect x="0" y="0" width="10" height="10" fill="${DATA.tokens.ink}"/><rect x="1" y="1" width="8" height="8" fill="${t.chipBg}"/></svg>
                    (${esc(t.label)})
                  </button>`;
                }).join("")}
              </div>
              <button type="button" class="chip-toggle t-small" id="sched-agenda-btn" aria-pressed="${state.filters.agendaOnly ? "true" : "false"}">(Solo mi agenda)</button>
              <div class="seg-group" role="group" aria-label="Vista de agenda">
                <button type="button" class="chip-toggle t-small" id="view-timeline-btn" aria-pressed="${state.filters.view === "timeline" ? "true" : "false"}">(Línea de tiempo)</button>
                <button type="button" class="chip-toggle t-small" id="view-table-btn" aria-pressed="${state.filters.view === "table" ? "true" : "false"}">(Tabla)</button>
              </div>
              <button type="button" class="btn-text t-micro u-anim" id="sched-ics-btn">(Descargar .ics)</button>
            </div>
          </div>
        </div>
        <div class="grid">
          <p class="col-full t-micro schedule-live-count" id="sched-count" aria-live="polite"></p>
          <div class="col-full" id="sched-body"></div>
        </div>
      </section>
    `;

    // Update scroll-padding-top for sticky controls
    const updateScrollPad = () => {
      const hh = window.innerWidth >= 768 ? 64 : 56;
      const ctrl = document.getElementById("sched-controls");
      const ch = ctrl ? ctrl.getBoundingClientRect().height : 60;
      document.documentElement.style.scrollPaddingTop = `${Math.round(hh + ch + 16)}px`;
    };
    updateScrollPad();
    window.addEventListener("resize", updateScrollPad, { passive: true });
    state.routeCleanup.push(() => {
      window.removeEventListener("resize", updateScrollPad);
      document.documentElement.style.scrollPaddingTop = "80px";
    });

    const dayTabs = Array.from(document.querySelectorAll("#sched-day-tabs .day-tab"));
    const trackBtns = Array.from(document.querySelectorAll("#sched-track-toggles .chip-toggle"));
    const agendaBtn = document.getElementById("sched-agenda-btn");
    const tlBtn = document.getElementById("view-timeline-btn");
    const tblBtn = document.getElementById("view-table-btn");
    const icsBtn = document.getElementById("sched-ics-btn");
    const countEl = document.getElementById("sched-count");
    const bodyEl = document.getElementById("sched-body");

    function getFilteredSessions() {
      const dayAll = sessionsByDay(state.filters.day);
      const filtered = dayAll.filter(s => {
        if (state.filters.tracks.length > 0 && !state.filters.tracks.includes(s.track)) return false;
        if (state.filters.agendaOnly && !state.agenda.includes(s.id)) return false;
        return true;
      });
      return { dayAll, filtered: filtered.sort((a, b) => timeToMin(a.start) - timeToMin(b.start)) };
    }

    function renderScheduleBody(animateEntrance) {
      const dayObj = dayById(state.filters.day);
      const { dayAll, filtered } = getFilteredSessions();
      const breaks = DATA.breaks.filter(b => b.day === state.filters.day);
      countEl.textContent = `${filtered.length} de ${dayAll.length} sesiones mostradas`;

      if (filtered.length === 0) {
        const emptyIcon = (() => {
          let r = `<rect x="0" y="0" width="9" height="9" fill="none" stroke="${DATA.tokens.ink}" stroke-width="1"/>`;
          r += `<line x1="3" y1="0" x2="3" y2="9" stroke="${DATA.tokens.ink}" stroke-width="0.5"/>`;
          r += `<line x1="6" y1="0" x2="6" y2="9" stroke="${DATA.tokens.ink}" stroke-width="0.5"/>`;
          r += `<line x1="0" y1="3" x2="9" y2="3" stroke="${DATA.tokens.ink}" stroke-width="0.5"/>`;
          r += `<line x1="0" y1="6" x2="9" y2="6" stroke="${DATA.tokens.ink}" stroke-width="0.5"/>`;
          return `<svg width="45" height="45" viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
        })();
        const msg = state.filters.agendaOnly && state.agenda.length === 0
          ? "Tu agenda está vacía. Pulsa + en cualquier sesión para guardarla."
          : "No hay sesiones ese día con estos filtros.";
        bodyEl.innerHTML = `
          <div class="schedule-empty">
            ${emptyIcon}
            <p class="t-lead">${esc(msg)}</p>
            <button type="button" class="btn-text t-small u-anim" id="sched-clear-btn">(Limpiar filtros)</button>
          </div>
        `;
        document.getElementById("sched-clear-btn").addEventListener("click", () => {
          state.filters.tracks = [];
          state.filters.agendaOnly = false;
          storageSet("ai27.filters", state.filters);
          trackBtns.forEach(b => b.setAttribute("aria-pressed", "false"));
          agendaBtn.setAttribute("aria-pressed", "false");
          renderScheduleBody(false);
        });
        return;
      }

      if (state.filters.view === "table") {
        const items = [];
        filtered.forEach(s => items.push({ kind: "session", start: s.start, end: s.end, rec: s }));
        breaks.forEach(b => items.push({ kind: "break", start: b.start, end: b.end, rec: b }));
        items.sort((a, b) => timeToMin(a.start) - timeToMin(b.start));

        bodyEl.innerHTML = `
          <table class="data-table responsive-table">
            <caption class="t-micro">${esc(dayObj.fullLabel)}, ${items.length} elementos</caption>
            <thead>
              <tr>
                <th class="t-micro">Hora</th>
                <th class="t-micro">Sala</th>
                <th class="t-micro">Tipo</th>
                <th class="t-micro">Título</th>
                <th class="t-micro">Ponentes</th>
                <th class="t-micro">Línea</th>
                <th class="t-micro">Agenda</th>
              </tr>
            </thead>
            <tbody>
              ${items.map(it => {
                if (it.kind === "break") {
                  const b = it.rec;
                  const r = roomById(b.room);
                  return `<tr>
                    <td data-label="Hora" class="t-small tnum">${fmtTime(b.start)}–${fmtTime(b.end)}</td>
                    <td data-label="Sala" class="t-small">${esc(r.name)}</td>
                    <td data-label="Tipo" class="t-small">Pausa</td>
                    <td data-label="Título" class="t-small">${esc(b.title)}</td>
                    <td data-label="Ponentes" class="t-small">—</td>
                    <td data-label="Línea" class="t-small">—</td>
                    <td data-label="Agenda" class="t-small">—</td>
                  </tr>`;
                }
                const s = it.rec;
                const r = roomById(s.room);
                const tr = trackById(s.track);
                const added = state.agenda.includes(s.id);
                const clash = hasClash(s);
                const spks = s.speakers.map(id => `<a class="u-anim" href="#/speakers/${esc(id)}">${esc(speakerById(id).name)}</a>`).join(", ");
                return `<tr>
                  <td data-label="Hora" class="t-small tnum">${fmtTime(s.start)}–${fmtTime(s.end)}</td>
                  <td data-label="Sala" class="t-small">${esc(r.name)}</td>
                  <td data-label="Tipo" class="t-small">${esc(s.type)}</td>
                  <td data-label="Título" class="t-small fw-600"><a class="u-anim" href="#/talks/${esc(s.id)}">${esc(s.title)}</a>${clash ? ` <span class="clash-chip t-micro">Solape</span>` : ""}</td>
                  <td data-label="Ponentes" class="t-small">${spks}</td>
                  <td data-label="Línea" class="t-small"><span class="track-chip track-chip-${esc(s.track)}">${esc(tr.label)}</span></td>
                  <td data-label="Agenda" class="t-small">
                    <button type="button" class="tl-agenda-btn" data-ag="${esc(s.id)}" aria-pressed="${added ? "true" : "false"}" aria-label="${added ? "Quitar" : "Añadir"} ${esc(s.title)} ${added ? "de" : "a"} mi agenda">${svgPixelIcon(added ? "check" : "plus", 14)}</button>
                  </td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        `;
      } else if (window.innerWidth < 768) {
        // Mobile chronological list
        const items = [];
        filtered.forEach(s => items.push({ kind: "session", start: s.start, rec: s }));
        breaks.forEach(b => items.push({ kind: "break", start: b.start, rec: b }));
        items.sort((a, b) => timeToMin(a.start) - timeToMin(b.start));

        bodyEl.innerHTML = `<div class="schedule-mobile-list">
          ${items.map((it, idx) => {
            if (it.kind === "break") {
              const b = it.rec;
              const r = roomById(b.room);
              return `<div class="tl-break t-micro"><span>${fmtTime(b.start)}–${fmtTime(b.end)} · ${esc(b.title)}</span><span>${esc(r.name)}</span></div>`;
            }
            const s = it.rec;
            const r = roomById(s.room);
            const added = state.agenda.includes(s.id);
            const clash = hasClash(s);
            const spks = s.speakers.map(id => speakerById(id).name).join(", ");
            const stagger = animateEntrance && state.motionOn ? ` style="transition-delay:${Math.min(idx, 7) * 40}ms"` : "";
            return `<article class="tl-session${added ? " is-added" : ""}${clash ? " is-clash" : ""}" data-track="${esc(s.track)}" data-sid="${esc(s.id)}"${stagger}>
              <div class="tl-session-top">
                <div>
                  <div class="t-micro tnum">${fmtTime(s.start)}–${fmtTime(s.end)} · ${esc(s.type)} · ${esc(r.name)}</div>
                  <h2 class="t-small fw-600" style="margin-top:4px;">${esc(s.title)}</h2>
                  <div class="t-micro" style="margin-top:4px;">${esc(spks)}</div>
                  ${clash ? `<div style="margin-top:6px;"><span class="clash-chip t-micro">Solape</span></div>` : ""}
                </div>
                <button type="button" class="tl-agenda-btn" data-ag="${esc(s.id)}" aria-pressed="${added ? "true" : "false"}" aria-label="${added ? "Quitar" : "Añadir"} ${esc(s.title)} ${added ? "de" : "a"} mi agenda">${svgPixelIcon(added ? "check" : "plus", 14)}</button>
              </div>
            </article>`;
          }).join("")}
        </div>`;
      } else {
        // Desktop / Tablet 15-min CSS grid timeline (09:00 to 21:00 = 48 rows)
        let hourMarks = "";
        for (let h = 9; h <= 21; h++) {
          const row = (h - 9) * 4 + 2;
          hourMarks += `<div class="tl-hour-line" style="grid-row:${row};"></div>`;
          hourMarks += `<div class="tl-hour-label t-micro tnum" style="grid-row:${row} / ${row + 2};">${String(h).padStart(2, "0")}.00</div>`;
        }
        const breakBlocks = breaks.map(b => {
          const rStart = Math.round((timeToMin(b.start) - 540) / 15) + 2;
          const rEnd = Math.round((timeToMin(b.end) - 540) / 15) + 2;
          const rm = roomById(b.room);
          return `<div class="tl-break t-micro" style="grid-row:${rStart} / ${rEnd};">
            <span>${fmtTime(b.start)}–${fmtTime(b.end)} · ${esc(b.title)}</span>
            <span>${esc(rm.name)}</span>
          </div>`;
        }).join("");

        const sessBlocks = filtered.map((s, idx) => {
          const rStart = Math.round((timeToMin(s.start) - 540) / 15) + 2;
          const rEnd = Math.round((timeToMin(s.end) - 540) / 15) + 2;
          const col = s.room === "hall-a" ? 2 : 3;
          const added = state.agenda.includes(s.id);
          const clash = hasClash(s);
          const spks = s.speakers.map(id => speakerById(id).name).join(", ");
          return `<article class="tl-session${added ? " is-added" : ""}${clash ? " is-clash" : ""}" data-track="${esc(s.track)}" data-sid="${esc(s.id)}" style="grid-column:${col};grid-row:${rStart} / ${rEnd};">
            <div class="tl-session-top">
              <div>
                <div class="t-micro tnum">${fmtTime(s.start)}–${fmtTime(s.end)} · ${esc(s.type)}</div>
                <h2 class="t-small fw-600" style="margin-top:2px;">${esc(s.title)}</h2>
                <div class="t-micro" style="margin-top:2px;">${esc(spks)}</div>
              </div>
              <button type="button" class="tl-agenda-btn" data-ag="${esc(s.id)}" aria-pressed="${added ? "true" : "false"}" aria-label="${added ? "Quitar" : "Añadir"} ${esc(s.title)} ${added ? "de" : "a"} mi agenda">${svgPixelIcon(added ? "check" : "plus", 14)}</button>
            </div>
            ${clash ? `<div><span class="clash-chip t-micro">Solape</span></div>` : ""}
          </article>`;
        }).join("");

        bodyEl.innerHTML = `
          <div class="timeline-grid">
            <div class="tl-room-head t-micro" style="grid-column:1;">Hora</div>
            <div class="tl-room-head t-micro" style="grid-column:2;">Nave A — Foro Principal</div>
            <div class="tl-room-head t-micro" style="grid-column:3;">Estudio B — Laboratorio</div>
            ${hourMarks}
            ${breakBlocks}
            ${sessBlocks}
          </div>
        `;
      }

      // Wire agenda toggles and block navigation
      bodyEl.querySelectorAll("[data-ag]").forEach(btn => {
        btn.addEventListener("click", e => {
          e.stopPropagation();
          toggleAgenda(btn.dataset.ag);
          renderScheduleBody(false);
        });
      });
      bodyEl.querySelectorAll(".tl-session[data-sid]").forEach(card => {
        card.addEventListener("click", e => {
          if (e.target.closest("[data-ag]")) return;
          window.location.hash = `#/talks/${card.dataset.sid}`;
        });
        card.addEventListener("pointerenter", () => {
          if (card.scrollHeight > card.clientHeight + 2) {
            const s = sessionById(card.dataset.sid);
            if (s) showTip(card.getBoundingClientRect(), `${fmtTime(s.start)}–${fmtTime(s.end)} · ${s.title}`, false);
          }
        });
        card.addEventListener("pointerleave", hideTip);
      });
    }

    // Tab switching (click + keyboard roving tabindex)
    function selectDay(dayId, moveFocus) {
      state.filters.day = dayId;
      storageSet("ai27.filters", state.filters);
      dayTabs.forEach(t => {
        const active = t.dataset.day === dayId;
        t.setAttribute("aria-selected", active ? "true" : "false");
        t.setAttribute("tabindex", active ? "0" : "-1");
        if (active && moveFocus) t.focus();
      });
      renderScheduleBody(true);
    }

    dayTabs.forEach((tab, idx) => {
      tab.addEventListener("click", () => selectDay(tab.dataset.day, false));
      tab.addEventListener("keydown", e => {
        let nextIdx = -1;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % dayTabs.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + dayTabs.length) % dayTabs.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = dayTabs.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          selectDay(dayTabs[nextIdx].dataset.day, true);
        }
      });
    });

    trackBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.track;
        const i = state.filters.tracks.indexOf(tid);
        if (i === -1) state.filters.tracks.push(tid);
        else state.filters.tracks.splice(i, 1);
        btn.setAttribute("aria-pressed", i === -1 ? "true" : "false");
        storageSet("ai27.filters", state.filters);
        renderScheduleBody(false);
      });
    });

    agendaBtn.addEventListener("click", () => {
      state.filters.agendaOnly = !state.filters.agendaOnly;
      agendaBtn.setAttribute("aria-pressed", state.filters.agendaOnly ? "true" : "false");
      storageSet("ai27.filters", state.filters);
      renderScheduleBody(false);
    });

    const setView = v => {
      state.filters.view = v;
      tlBtn.setAttribute("aria-pressed", v === "timeline" ? "true" : "false");
      tblBtn.setAttribute("aria-pressed", v === "table" ? "true" : "false");
      storageSet("ai27.filters", state.filters);
      renderScheduleBody(false);
    };
    tlBtn.addEventListener("click", () => setView("timeline"));
    tblBtn.addEventListener("click", () => setView("table"));

    icsBtn.addEventListener("click", () => {
      const exportSessions = state.agenda.length > 0
        ? state.agenda.map(id => sessionById(id)).filter(Boolean)
        : getFilteredSessions().filtered;
      const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Colectivo Horizonte//AI27//ES"
      ];
      exportSessions.forEach(s => {
        const d = dayById(s.day);
        const rm = roomById(s.room);
        const ymd = d.date.replace(/-/g, "");
        const toUtc = hhmm => {
          const [hh, mm] = hhmm.split(":").map(Number);
          return String(hh - 2).padStart(2, "0") + String(mm).padStart(2, "0") + "00Z";
        };
        lines.push("BEGIN:VEVENT");
        lines.push(`UID:${s.id}@ai27.example`);
        lines.push(`DTSTAMP:20270101T000000Z`);
        lines.push(`DTSTART:${ymd}T${toUtc(s.start)}`);
        lines.push(`DTEND:${ymd}T${toUtc(s.end)}`);
        lines.push(`SUMMARY:${s.title}`);
        lines.push(`LOCATION:${rm.name}, ${DATA.meta.venue.name}, ${DATA.meta.venue.city}`);
        lines.push(`DESCRIPTION:${s.abstract}`);
        lines.push("END:VEVENT");
      });
      lines.push("END:VCALENDAR");
      const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "ai27.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    });

    const onResize = () => renderScheduleBody(false);
    window.addEventListener("resize", onResize, { passive: true });
    state.routeCleanup.push(() => window.removeEventListener("resize", onResize));

    renderScheduleBody(true);
  }

  // Route 3: Speakers Index (#/speakers)
  function renderSpeakers(main) {
    document.title = "Ponentes" + DATA.copy.siteTitleSuffix;
    main.innerHTML = `
      <section class="sub-sec" data-surface="sodium" data-pager="Ponentes">
        <div class="grid">
          <p class="col-1-3 t-micro">(Ponentes)</p>
          <div class="col-5-12">
            <h1 class="t-h1" tabindex="-1">${esc(DATA.copy.speakersTitle)}</h1>
            <p class="t-body" style="margin-top:16px;">${esc(DATA.copy.speakersLeadPage)}</p>
            <div style="margin-top:24px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;">
              <div class="track-toggles-wrap" id="spk-track-toggles">
                ${DATA.tracks.map(t => {
                  const pressed = state.speakersFilter.tracks.includes(t.id);
                  return `<button type="button" class="chip-toggle t-small" data-track="${esc(t.id)}" aria-pressed="${pressed ? "true" : "false"}">
                    <svg width="10" height="10" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><rect x="0" y="0" width="10" height="10" fill="${DATA.tokens.ink}"/><rect x="1" y="1" width="8" height="8" fill="${t.chipBg}"/></svg>
                    (${esc(t.label)})
                  </button>`;
                }).join("")}
              </div>
              <div class="seg-group" role="group" aria-label="Ordenar ponentes">
                <button type="button" class="chip-toggle t-small" id="spk-sort-az" aria-pressed="${state.speakersFilter.sort === "az" ? "true" : "false"}">(A–Z)</button>
                <button type="button" class="chip-toggle t-small" id="spk-sort-day" aria-pressed="${state.speakersFilter.sort === "day" ? "true" : "false"}">(Por día)</button>
              </div>
            </div>
          </div>
          <div class="col-full" id="spk-grid-wrap"></div>
        </div>
      </section>
    `;

    const gridWrap = document.getElementById("spk-grid-wrap");
    const trackBtns = Array.from(document.querySelectorAll("#spk-track-toggles .chip-toggle"));
    const azBtn = document.getElementById("spk-sort-az");
    const dayBtn = document.getElementById("spk-sort-day");

    function firstSessionOrder(sp) {
      const list = sessionsBySpeaker(sp.id).slice().sort((a, b) => {
        if (a.day !== b.day) return a.day.localeCompare(b.day);
        return timeToMin(a.start) - timeToMin(b.start);
      });
      const first = list[0];
      if (!first) return 999999;
      return Number(first.day[1]) * 10000 + timeToMin(first.start);
    }

    function drawList(skipFade) {
      let list = DATA.speakers.filter(sp =>
        state.speakersFilter.tracks.length === 0 || state.speakersFilter.tracks.includes(sp.track)
      );
      if (state.speakersFilter.sort === "az") {
        list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
      } else {
        list = list.slice().sort((a, b) => firstSessionOrder(a) - firstSessionOrder(b));
      }

      if (list.length === 0) {
        gridWrap.innerHTML = `<p class="t-lead" style="margin-top:48px;">No hay ponentes en esta línea.</p>`;
        return;
      }

      const doRender = () => {
        gridWrap.innerHTML = `<div class="speakers-index-grid">
          ${list.map(sp => {
            const tr = trackById(sp.track);
            const sess = sessionsBySpeaker(sp.id);
            return `<figure class="speaker-card" data-spcard="${esc(sp.id)}">
              <a class="speaker-card-link" href="#/speakers/${esc(sp.id)}">
                <canvas class="portrait-canvas" data-spid="${esc(sp.id)}" role="img" aria-label="Retrato en píxel de ${esc(sp.name)}"></canvas>
              </a>
              <figcaption class="speaker-card-figcap">
                <h2 class="t-lead speaker-card-name"><a class="u-anim" href="#/speakers/${esc(sp.id)}">${esc(sp.name)}</a></h2>
                <p class="t-small speaker-card-role">${esc(sp.role)}, ${esc(sp.org)}</p>
                <p class="t-micro" style="margin-top:4px;">${esc(sp.city)} · <span class="track-chip track-chip-${esc(sp.track)}">${esc(tr.label)}</span></p>
                <ul style="margin-top:8px;display:flex;flex-direction:column;gap:4px;">
                  ${sess.map(s => `<li class="t-micro"><a class="u-anim" href="#/talks/${esc(s.id)}">${esc(s.title)}</a></li>`).join("")}
                </ul>
              </figcaption>
            </figure>`;
          }).join("")}
        </div>`;

        list.forEach(sp => {
          const canvas = gridWrap.querySelector(`canvas[data-spid="${sp.id}"]`);
          if (canvas) initPortraitCanvas(canvas, sp, { skipAssemble: !skipFade });
        });
      };

      const existing = Array.from(gridWrap.querySelectorAll(".speaker-card"));
      if (!skipFade && state.motionOn && existing.length > 0) {
        const keepIds = new Set(list.map(s => s.id));
        const leaving = existing.filter(el => !keepIds.has(el.dataset.spcard));
        if (leaving.length > 0) {
          leaving.forEach(el => el.classList.add("is-leaving"));
          window.setTimeout(doRender, 160);
          return;
        }
      }
      doRender();
    }

    trackBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.track;
        const i = state.speakersFilter.tracks.indexOf(tid);
        if (i === -1) state.speakersFilter.tracks.push(tid);
        else state.speakersFilter.tracks.splice(i, 1);
        btn.setAttribute("aria-pressed", i === -1 ? "true" : "false");
        drawList(false);
      });
    });

    azBtn.addEventListener("click", () => {
      state.speakersFilter.sort = "az";
      azBtn.setAttribute("aria-pressed", "true");
      dayBtn.setAttribute("aria-pressed", "false");
      drawList(false);
    });
    dayBtn.addEventListener("click", () => {
      state.speakersFilter.sort = "day";
      azBtn.setAttribute("aria-pressed", "false");
      dayBtn.setAttribute("aria-pressed", "true");
      drawList(false);
    });

    drawList(true);
  }

  // Route 4: Speaker Detail (#/speakers/<id>)
  function renderSpeakerDetail(main, id) {
    const idx = DATA.speakers.findIndex(s => s.id === id);
    if (idx === -1) {
      renderNotFound(main);
      return;
    }
    const sp = DATA.speakers[idx];
    const prevSp = DATA.speakers[(idx - 1 + DATA.speakers.length) % DATA.speakers.length];
    const nextSp = DATA.speakers[(idx + 1) % DATA.speakers.length];
    const tr = trackById(sp.track);
    const spSessions = sessionsBySpeaker(sp.id);
    const resLabels = ["4 × 4", "8 × 8", "16 × 16", "32 × 32"];
    const resSizes = [8, 4, 2, 1];

    document.title = sp.name + DATA.copy.siteTitleSuffix;
    main.innerHTML = `
      <section class="sub-sec" data-surface="paper" data-pager="${esc(sp.name)}">
        <div class="grid">
          <div class="col-1-5">
            <figure>
              <canvas class="portrait-canvas" id="detail-portrait" role="img" aria-label="Retrato en píxel de ${esc(sp.name)}"></canvas>
              <div class="scrubber-wrap">
                <div class="scrubber-head">
                  <label class="t-micro" for="res-scrubber">Resolución</label>
                  <output class="t-micro tnum" id="res-output" for="res-scrubber">32 × 32</output>
                </div>
                <input class="scrubber-input" type="range" id="res-scrubber" min="0" max="3" step="1" value="3" aria-valuetext="32 × 32">
              </div>
              <figcaption class="t-micro" style="margin-top:8px;">(Retrato: composición de 32 × 32 píxeles en cuatro colores.)</figcaption>
            </figure>
          </div>
          <div class="col-7-12">
            <p class="t-micro">(Ponente ${String(idx + 1).padStart(2, "0")}/${String(DATA.speakers.length).padStart(2, "0")})</p>
            <h1 class="t-h1" tabindex="-1" style="margin-top:8px;">${esc(sp.name)}</h1>
            <p class="t-lead" style="margin-top:16px;">${esc(sp.role)}</p>
            <p class="t-small" style="margin-top:8px;">${esc(sp.org)}, ${esc(sp.city)} · <span class="track-chip track-chip-${esc(sp.track)}">${esc(tr.label)}</span></p>
            <p class="t-body" style="margin-top:24px;">${esc(sp.bio)}</p>

            <h2 class="t-micro" style="margin-top:48px;">Sesiones</h2>
            <div class="speaker-sessions-list" id="sp-sessions-list">
              ${spSessions.map(s => {
                const d = dayById(s.day);
                const r = roomById(s.room);
                const added = state.agenda.includes(s.id);
                return `<div class="speaker-session-item">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
                    <div>
                      <p class="t-micro tnum">${esc(d.label)} · ${fmtTime(s.start)}–${fmtTime(s.end)} · ${esc(r.name)} · ${esc(s.type)}</p>
                      <h3 class="t-small fw-600" style="margin-top:4px;"><a class="u-anim" href="#/talks/${esc(s.id)}">${esc(s.title)}</a></h3>
                    </div>
                    <button type="button" class="chip-toggle t-micro" data-ag="${esc(s.id)}" aria-pressed="${added ? "true" : "false"}">${added ? "(En agenda)" : "(Añadir)"}</button>
                  </div>
                  <p class="t-body">${esc(s.abstract)}</p>
                </div>`;
              }).join("")}
            </div>

            <div class="speaker-prev-next">
              <a class="btn-text t-small u-anim" href="#/speakers/${esc(prevSp.id)}">(Anterior: ${esc(prevSp.name)})</a>
              <a class="btn-text t-small u-anim" href="#/speakers/${esc(nextSp.id)}">(Siguiente: ${esc(nextSp.name)})</a>
            </div>
          </div>
        </div>
      </section>
    `;

    const ctrl = initPortraitCanvas(document.getElementById("detail-portrait"), sp, {});
    const scrubber = document.getElementById("res-scrubber");
    const out = document.getElementById("res-output");
    scrubber.addEventListener("input", () => {
      const v = Number(scrubber.value);
      const label = resLabels[v] || "32 × 32";
      out.textContent = label;
      scrubber.setAttribute("aria-valuetext", label);
      ctrl.setBlockSize(resSizes[v] || 1);
    });

    document.getElementById("sp-sessions-list").addEventListener("click", e => {
      const btn = e.target.closest("[data-ag]");
      if (!btn) return;
      toggleAgenda(btn.dataset.ag);
      const added = state.agenda.includes(btn.dataset.ag);
      btn.setAttribute("aria-pressed", added ? "true" : "false");
      btn.textContent = added ? "(En agenda)" : "(Añadir)";
    });
  }

  // Route 5: Talks Index (#/talks and #/talks/<id>)
  function renderTalks(main, sessionId) {
    document.title = "Charlas" + DATA.copy.siteTitleSuffix;
    if (sessionId && sessionById(sessionId)) {
      state.talksFilter.openId = sessionId;
    }

    main.innerHTML = `
      <section class="sub-sec" data-surface="paper" data-pager="Charlas">
        <div class="grid">
          <p class="col-1-3 t-micro">(Charlas)</p>
          <div class="col-5-12">
            <h1 class="t-h1" tabindex="-1">${esc(DATA.copy.talksTitle)}</h1>
            <p class="t-body" style="margin-top:16px;">${esc(DATA.copy.talksLead)}</p>
          </div>
          <div class="col-full talks-controls">
            <div class="talks-search-row">
              <div class="field-group">
                <label class="t-micro" for="talks-search">Buscar sesiones</label>
                <input class="text-input" type="search" id="talks-search" placeholder="Ej.: agentes, precios, diseño" value="${esc(state.talksFilter.query)}">
              </div>
              <div class="track-toggles-wrap" id="talks-type-toggles">
                ${["Charla", "Keynote", "Taller", "Panel"].map(tp => {
                  const pressed = state.talksFilter.types.includes(tp);
                  return `<button type="button" class="chip-toggle t-small" data-type="${tp}" aria-pressed="${pressed ? "true" : "false"}">(${tp})</button>`;
                }).join("")}
              </div>
              <div class="track-toggles-wrap" id="talks-track-toggles">
                ${DATA.tracks.map(t => {
                  const pressed = state.talksFilter.tracks.includes(t.id);
                  return `<button type="button" class="chip-toggle t-small" data-track="${esc(t.id)}" aria-pressed="${pressed ? "true" : "false"}">
                    <svg width="10" height="10" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><rect x="0" y="0" width="10" height="10" fill="${DATA.tokens.ink}"/><rect x="1" y="1" width="8" height="8" fill="${t.chipBg}"/></svg>
                    (${esc(t.label)})
                  </button>`;
                }).join("")}
              </div>
            </div>
            <p class="t-micro" id="talks-count" aria-live="polite"></p>
          </div>
          <div class="col-full" id="talks-table-wrap"></div>
        </div>
      </section>
    `;

    const searchInput = document.getElementById("talks-search");
    const typeBtns = Array.from(document.querySelectorAll("#talks-type-toggles .chip-toggle"));
    const trackBtns = Array.from(document.querySelectorAll("#talks-track-toggles .chip-toggle"));
    const countEl = document.getElementById("talks-count");
    const wrapEl = document.getElementById("talks-table-wrap");

    function highlightText(text, query) {
      if (!query) return esc(text);
      const normQ = normText(query.trim());
      if (!normQ) return esc(text);
      const normStr = normText(text);
      // Match indices on normalized string (note: length matches for standard latin diacritics)
      let out = "";
      let pos = 0;
      const rawChars = Array.from(text);
      const normChars = rawChars.map(c => normText(c));
      const flatNorm = normChars.join("");
      let idx = flatNorm.indexOf(normQ);
      if (idx === -1) return esc(text);
      // Map char offsets back safely
      const mapStart = [];
      let acc = 0;
      for (let i = 0; i < rawChars.length; i++) {
        for (let k = 0; k < normChars[i].length; k++) mapStart.push(i);
        acc += normChars[i].length;
      }
      mapStart.push(rawChars.length);
      while (idx !== -1) {
        const rawS = mapStart[idx];
        const rawE = mapStart[idx + normQ.length];
        out += esc(rawChars.slice(pos, rawS).join(""));
        out += `<mark>${esc(rawChars.slice(rawS, rawE).join(""))}</mark>`;
        pos = rawE;
        idx = flatNorm.indexOf(normQ, idx + normQ.length);
      }
      out += esc(rawChars.slice(pos).join(""));
      return out;
    }

    function renderTable() {
      const q = normText(state.talksFilter.query.trim());
      let list = DATA.sessions.filter(s => {
        if (state.talksFilter.types.length > 0 && !state.talksFilter.types.includes(s.type)) return false;
        if (state.talksFilter.tracks.length > 0 && !state.talksFilter.tracks.includes(s.track)) return false;
        if (q) {
          const spkNames = s.speakers.map(id => speakerById(id).name).join(" ");
          const hay = normText(`${s.title} ${s.abstract} ${spkNames}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const dir = state.talksFilter.sortDir === "asc" ? 1 : -1;
      const col = state.talksFilter.sortCol;
      list.sort((a, b) => {
        if (col === "id") return a.id.localeCompare(b.id) * dir;
        if (col === "title") return a.title.localeCompare(b.title) * dir;
        const da = Number(a.day[1]) * 10000 + timeToMin(a.start);
        const db = Number(b.day[1]) * 10000 + timeToMin(b.start);
        return (da - db) * dir;
      });

      countEl.textContent = `${list.length} de ${DATA.sessions.length} sesiones`;

      if (list.length === 0) {
        wrapEl.innerHTML = `
          <div class="schedule-empty">
            <p class="t-lead">Ninguna sesión coincide con «${esc(state.talksFilter.query)}».</p>
            <button type="button" class="btn-text t-small u-anim" id="talks-clear-btn">(Limpiar búsqueda)</button>
          </div>
        `;
        document.getElementById("talks-clear-btn").addEventListener("click", () => {
          state.talksFilter.query = "";
          state.talksFilter.types = [];
          state.talksFilter.tracks = [];
          searchInput.value = "";
          typeBtns.forEach(b => b.setAttribute("aria-pressed", "false"));
          trackBtns.forEach(b => b.setAttribute("aria-pressed", "false"));
          renderTable();
        });
        return;
      }

      const sortCap = col === "id" ? "número" : col === "title" ? "título" : "día y hora";
      const triSvg = activeCol => {
        if (state.talksFilter.sortCol !== activeCol) return "";
        const icon = state.talksFilter.sortDir === "asc" ? "tri-up" : "tri-down";
        return `<svg width="10" height="6" viewBox="0 0 5 3" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true">${
          icon === "tri-up"
            ? `<rect x="2" y="0" width="1" height="1"/><rect x="1" y="1" width="3" height="1"/><rect x="0" y="2" width="5" height="1"/>`
            : `<rect x="0" y="0" width="5" height="1"/><rect x="1" y="1" width="3" height="1"/><rect x="2" y="2" width="1" height="1"/>`
        }</svg>`;
      };
      const ariaSort = activeCol => state.talksFilter.sortCol !== activeCol ? "none" : (state.talksFilter.sortDir === "asc" ? "ascending" : "descending");

      wrapEl.innerHTML = `
        <table class="data-table responsive-table talks-table">
          <caption class="t-micro">Sesiones ordenadas por ${sortCap}</caption>
          <thead>
            <tr>
              <th class="t-micro" aria-sort="${ariaSort("id")}"><button type="button" class="sort-btn t-micro" data-sort="id">№ ${triSvg("id")}</button></th>
              <th class="t-micro" aria-sort="${ariaSort("title")}"><button type="button" class="sort-btn t-micro" data-sort="title">Título ${triSvg("title")}</button></th>
              <th class="t-micro col-speakers">Speakers</th>
              <th class="t-micro">Línea</th>
              <th class="t-micro">Tipo</th>
              <th class="t-micro" aria-sort="${ariaSort("day")}"><button type="button" class="sort-btn t-micro" data-sort="day">Día / Hora ${triSvg("day")}</button></th>
              <th class="t-micro">Sala</th>
            </tr>
          </thead>
          <tbody>
            ${list.map(s => {
              const d = dayById(s.day);
              const r = roomById(s.room);
              const tr = trackById(s.track);
              const isOpen = state.talksFilter.openId === s.id;
              const spks = s.speakers.map(id => `<a class="u-anim" href="#/speakers/${esc(id)}">${highlightText(speakerById(id).name, state.talksFilter.query)}</a>`).join(", ");
              const added = state.agenda.includes(s.id);
              return `
                <tr class="talk-row" id="talk-row-${esc(s.id)}" data-track="${esc(s.track)}">
                  <td data-label="№" class="t-small tnum">${esc(s.id)}</td>
                  <td data-label="Título" class="t-small fw-600">
                    <button type="button" class="btn-text t-small fw-600 u-anim" data-disc="${esc(s.id)}" aria-expanded="${isOpen ? "true" : "false"}" aria-controls="expand-${esc(s.id)}">${highlightText(s.title, state.talksFilter.query)}</button>
                  </td>
                  <td data-label="Ponentes" class="t-small col-speakers">${spks}</td>
                  <td data-label="Línea" class="t-small"><span class="track-chip track-chip-${esc(s.track)}">${esc(tr.label)}</span></td>
                  <td data-label="Tipo" class="t-small">${esc(s.type)}</td>
                  <td data-label="Día / Hora" class="t-small tnum">${esc(d.shortLabel)} · ${fmtTime(s.start)}–${fmtTime(s.end)}</td>
                  <td data-label="Sala" class="t-small">${esc(r.name)}</td>
                </tr>
                ${isOpen ? `
                  <tr class="talk-expand-row" id="expand-${esc(s.id)}">
                    <td colspan="7">
                      <p class="t-body">${highlightText(s.abstract, state.talksFilter.query)}</p>
                      <div style="margin-top:16px;display:flex;flex-wrap:wrap;gap:16px;align-items:center;">
                        <span class="t-micro">Ponentes: ${spks}</span>
                        <button type="button" class="chip-toggle t-micro" data-ag="${esc(s.id)}" aria-pressed="${added ? "true" : "false"}">${added ? "(En agenda)" : "(Añadir)"}</button>
                      </div>
                    </td>
                  </tr>
                ` : ""}
              `;
            }).join("")}
          </tbody>
        </table>
      `;

      wrapEl.querySelectorAll("[data-sort]").forEach(btn => {
        btn.addEventListener("click", () => {
          const c = btn.dataset.sort;
          if (state.talksFilter.sortCol === c) {
            state.talksFilter.sortDir = state.talksFilter.sortDir === "asc" ? "desc" : "asc";
          } else {
            state.talksFilter.sortCol = c;
            state.talksFilter.sortDir = "asc";
          }
          renderTable();
        });
      });

      wrapEl.querySelectorAll("[data-disc]").forEach(btn => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.disc;
          state.talksFilter.openId = state.talksFilter.openId === id ? null : id;
          renderTable();
          const newBtn = wrapEl.querySelector(`[data-disc="${id}"]`);
          if (newBtn) newBtn.focus();
        });
      });

      wrapEl.querySelectorAll("[data-ag]").forEach(btn => {
        btn.addEventListener("click", () => {
          toggleAgenda(btn.dataset.ag);
          renderTable();
        });
      });
    }

    searchInput.addEventListener("input", () => {
      state.talksFilter.query = searchInput.value;
      renderTable();
    });

    typeBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        const tp = btn.dataset.type;
        const i = state.talksFilter.types.indexOf(tp);
        if (i === -1) state.talksFilter.types.push(tp);
        else state.talksFilter.types.splice(i, 1);
        btn.setAttribute("aria-pressed", i === -1 ? "true" : "false");
        renderTable();
      });
    });

    trackBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        const tid = btn.dataset.track;
        const i = state.talksFilter.tracks.indexOf(tid);
        if (i === -1) state.talksFilter.tracks.push(tid);
        else state.talksFilter.tracks.splice(i, 1);
        btn.setAttribute("aria-pressed", i === -1 ? "true" : "false");
        renderTable();
      });
    });

    renderTable();

    if (sessionId) {
      const targetRow = document.getElementById(`talk-row-${sessionId}`);
      if (targetRow) {
        window.requestAnimationFrame(() => {
          const top = targetRow.getBoundingClientRect().top + window.scrollY - 120;
          window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
        });
      }
    }
  }

  // Route 6: Venue (#/venue)
  function renderVenue(main) {
    document.title = "Sede" + DATA.copy.siteTitleSuffix;
    main.innerHTML = `
      <section class="sub-sec" data-surface="sodium" data-pager="Sede">
        <div class="grid">
          <p class="col-1-3 t-micro">(Sede)</p>
          <div class="col-5-12">
            <h1 class="t-h1" tabindex="-1">${esc(DATA.copy.venueTitle)}</h1>
            <p class="t-lead" style="margin-top:16px;">${esc(DATA.copy.venueLead)}</p>
          </div>
        </div>

        <div class="grid venue-grid">
          <figure class="col-1-8">
            <svg class="venue-svg" id="venue-plan-svg" viewBox="0 0 40 24" shape-rendering="crispEdges" role="img" aria-label="Plano de Nave Meridiano" aria-describedby="venue-plan-alt"></svg>
            <figcaption class="t-micro" style="margin-top:8px;">(Fig. 2 — Plano esquemático de Nave Meridiano. Selecciona una sala para ver aforo y accesibilidad.)</figcaption>
            <ul class="visually-hidden" id="venue-plan-alt">
              ${DATA.rooms.map(r => `<li>${esc(r.name)}: planta ${r.level}, ${esc(r.seats)} plazas. ${esc(r.features.join(", "))}.</li>`).join("")}
            </ul>
          </figure>
          <div class="col-9-12">
            <div class="venue-room-list" id="venue-room-list">
              ${DATA.rooms.map(r => {
                const sub = r.nickname !== "—" ? ` — ${r.nickname}` : "";
                const seatsTxt = r.seats !== "—" ? `, ${r.seats} plazas` : "";
                return `<button type="button" class="venue-room-btn t-small" data-room="${esc(r.id)}" aria-pressed="${state.selectedRoom === r.id ? "true" : "false"}">
                  <span>${esc(r.name)}${esc(sub)}${esc(seatsTxt)}</span>
                  <span class="t-micro tnum">P${r.level}</span>
                </button>`;
              }).join("")}
            </div>
            <div class="venue-details" id="venue-details" aria-live="polite"></div>
          </div>
        </div>

        <div class="grid venue-info-cols">
          <div class="col-1-5">
            <h2 class="t-lead">Cómo llegar</h2>
            <p class="t-body" style="margin-top:16px;">${esc(DATA.copy.venueGettingThere)}</p>
          </div>
          <div class="col-7-12">
            <h2 class="t-lead">Accesibilidad</h2>
            <ul class="access-list t-body">
              ${DATA.copy.venueAccess.map(item => `<li>${esc(item)}</li>`).join("")}
            </ul>
          </div>
        </div>
      </section>
    `;

    const svgEl = document.getElementById("venue-plan-svg");
    const listBtns = Array.from(document.querySelectorAll("#venue-room-list .venue-room-btn"));
    const detailsEl = document.getElementById("venue-details");

    function updatePlan(activeId) {
      state.selectedRoom = activeId;
      const roomShapes = DATA.venuePlan.map(rp => {
        const isSel = rp.id === activeId;
        const fill = isSel ? rp.fill : DATA.tokens.sodium;
        const textCol = isSel ? rp.text : DATA.tokens.ink;
        const rm = roomById(rp.id);
        const aria = `${rm.name}, planta ${rm.level}, ${rm.seats} plazas`;
        const chipMarkup = rp.chip
          ? `<rect x="${rp.x + rp.w - 3.2}" y="${rp.y + 0.5}" width="2.7" height="1.6" fill="${DATA.tokens.paper}" stroke="${DATA.tokens.ink}" stroke-width="0.2"/><text x="${rp.x + rp.w - 1.85}" y="${rp.y + 1.6}" text-anchor="middle" font-size="0.9" font-weight="600" fill="${DATA.tokens.ink}">${rp.chip}</text>`
          : "";
        return `<g class="venue-room-shape" data-room="${esc(rp.id)}" tabindex="0" role="button" aria-label="${esc(aria)}">
          <rect x="${rp.x}" y="${rp.y}" width="${rp.w}" height="${rp.h}" fill="${fill}" stroke="${DATA.tokens.ink}" stroke-width="0.35"/>
          <text x="${rp.x + 1}" y="${rp.y + 1.9}" font-size="0.9" font-weight="600" fill="${textCol}">${esc(rp.label)}</text>
          ${chipMarkup}
        </g>`;
      }).join("");

      // Outer shed border with 2-cell entrance gap at bottom x=18..19 + 3-cell bitmap arrow
      const arrow = `
        <rect x="18.7" y="23.4" width="0.6" height="0.6" fill="${DATA.tokens.ink}"/>
        <rect x="18.2" y="22.8" width="1.6" height="0.5" fill="${DATA.tokens.ink}"/>
        <rect x="18.7" y="22.2" width="0.6" height="0.6" fill="${DATA.tokens.ink}"/>
      `;

      svgEl.innerHTML = `
        <rect x="0" y="0" width="40" height="24" fill="${DATA.tokens.sodium}"/>
        ${roomShapes}
        <line x1="0.5" y1="0.5" x2="39.5" y2="0.5" stroke="${DATA.tokens.ink}" stroke-width="0.4"/>
        <line x1="0.5" y1="0.5" x2="0.5" y2="23.5" stroke="${DATA.tokens.ink}" stroke-width="0.4"/>
        <line x1="39.5" y1="0.5" x2="39.5" y2="23.5" stroke="${DATA.tokens.ink}" stroke-width="0.4"/>
        <line x1="0.5" y1="23.5" x2="18" y2="23.5" stroke="${DATA.tokens.ink}" stroke-width="0.4"/>
        <line x1="20" y1="23.5" x2="39.5" y2="23.5" stroke="${DATA.tokens.ink}" stroke-width="0.4"/>
        ${arrow}
      `;

      svgEl.querySelectorAll(".venue-room-shape").forEach(g => {
        const rid = g.dataset.room;
        g.addEventListener("mouseenter", () => updatePlan(rid));
        g.addEventListener("focus", () => updatePlan(rid));
        g.addEventListener("click", () => updatePlan(rid));
        g.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            updatePlan(rid);
          }
        });
      });

      listBtns.forEach(b => b.setAttribute("aria-pressed", b.dataset.room === activeId ? "true" : "false"));

      const rm = roomById(activeId);
      detailsEl.innerHTML = `
        <h2 class="t-lead">${esc(rm.name)}${rm.nickname !== "—" ? ` — ${esc(rm.nickname)}` : ""}</h2>
        <p class="t-micro tnum" style="margin-top:8px;">Planta ${rm.level} · Plazas: ${esc(rm.seats)}</p>
        <ul class="access-list t-small" style="margin-top:12px;">
          ${rm.features.map(f => `<li>${esc(f)}</li>`).join("")}
        </ul>
      `;
    }

    listBtns.forEach(btn => {
      const rid = btn.dataset.room;
      btn.addEventListener("mouseenter", () => updatePlan(rid));
      btn.addEventListener("focus", () => updatePlan(rid));
      btn.addEventListener("click", () => updatePlan(rid));
    });

    updatePlan(state.selectedRoom || "hall-a");
  }

  // Route 7: Passes + FAQ (#/tickets)
  function renderTickets(main) {
    document.title = "Entradas" + DATA.copy.siteTitleSuffix;
    const totalLeft = DATA.tickets.reduce((a, t) => a + t.left, 0);

    main.innerHTML = `
      <section class="sub-sec" data-surface="sodium" data-pager="Entradas">
        <div class="grid">
          <p class="col-1-3 t-micro">(Entradas)</p>
          <div class="col-5-12">
            <h1 class="t-h1" tabindex="-1">Entradas</h1>
            <p class="t-lead tnum" style="margin-top:16px;">Quedan ${totalLeft} entradas de ${DATA.meta.capacity}.</p>
          </div>
          <div class="col-full" id="tickets-capacity-wrap"></div>
          <div class="col-full tier-list" id="tickets-tier-list">
            ${DATA.tickets.map(t => {
              const qty = state.ticketQty[t.id] || 0;
              const maxQ = Math.min(4, t.left);
              const atMin = qty <= 0;
              const atMax = qty >= maxQ;
              return `<div class="grid tier-row" style="padding-inline:0;" data-tier="${esc(t.id)}">
                <div class="tier-name-col">
                  <h2 class="t-lead">${esc(t.name)}</h2>
                  <p class="t-micro tnum" style="margin-top:4px;">${t.left} disponibles</p>
                  ${t.id === "day" ? `
                    <div class="day-select-wrap">
                      <label class="t-micro" for="day-pass-select">Día</label>
                      <select class="select-input t-small" id="day-pass-select">
                        <option value="">Elige un día</option>
                        ${DATA.days.map(d => `<option value="${esc(d.id)}"${state.ticketDay === d.id ? " selected" : ""}>${esc(d.label)}</option>`).join("")}
                      </select>
                      <span class="error-chip t-micro" id="day-pass-error" ${state.ticketError ? "" : "hidden"}>Elige un día para tu pase de día</span>
                    </div>
                  ` : ""}
                </div>
                <div class="tier-inc-col t-small">${esc(t.includes)}</div>
                <div class="tier-price-col t-lead tnum">€${t.price}</div>
                <div class="tier-step-col">
                  <div class="stepper">
                    <button type="button" class="btn-stepper" data-step="-1" data-tid="${esc(t.id)}" aria-label="Reducir cantidad de ${esc(t.name)}" ${atMin ? 'aria-disabled="true"' : ""}>
                      ${atMin ? svgStrike() : ""}
                      ${svgPixelIcon("minus", 14)}
                    </button>
                    <output class="stepper-val t-lead tnum" aria-label="Cantidad de ${esc(t.name)}">${qty}</output>
                    <button type="button" class="btn-stepper" data-step="1" data-tid="${esc(t.id)}" aria-label="Aumentar cantidad de ${esc(t.name)}" ${atMax ? 'aria-disabled="true"' : ""}>
                      ${atMax ? svgStrike() : ""}
                      ${svgPixelIcon("plus", 14)}
                    </button>
                  </div>
                </div>
              </div>`;
            }).join("")}
          </div>
          <div class="col-full passes-total-row">
            <div>
              <p class="t-micro">(Total)</p>
              <p class="t-h2 tnum" id="tickets-total" aria-live="polite">€0</p>
            </div>
            <button type="button" class="btn-primary t-small" id="reserve-btn" aria-disabled="true">
              ${svgStrike()}
              <span>Reservar (demo)</span>
            </button>
          </div>
        </div>

        <div class="grid faq-sec" id="faq">
          <p class="col-1-3 t-micro">(Preguntas)</p>
          <div class="col-5-12">
            <h2 class="t-h2">Preguntas frecuentes</h2>
            <div class="faq-list">
              ${DATA.faq.map(item => `
                <details class="faq-item">
                  <summary class="faq-summary t-lead">
                    <span>${esc(item.q)}</span>
                    <span class="faq-icon-plus">${svgPixelIcon("plus", 16)}</span>
                    <span class="faq-icon-minus">${svgPixelIcon("minus", 16)}</span>
                  </summary>
                  <p class="faq-answer t-body">${esc(item.a)}</p>
                </details>
              `).join("")}
            </div>
          </div>
        </div>

        <dialog class="raster-dialog" id="reserve-dialog" aria-labelledby="dlg-title">
          <h2 class="t-h2" id="dlg-title">Confirmación de ejemplo</h2>
          <p class="t-body" id="dlg-body" style="margin-top:16px;"></p>
          <div style="margin-top:24px;">
            <button type="button" class="btn-text t-small u-anim" id="dlg-close">(Cerrar)</button>
          </div>
        </dialog>
      </section>
    `;

    const capCtrl = buildCapacityGrid(document.getElementById("tickets-capacity-wrap"), { withSelection: true, instant: true });
    const totalEl = document.getElementById("tickets-total");
    const reserveBtn = document.getElementById("reserve-btn");
    const daySelect = document.getElementById("day-pass-select");
    const dayErr = document.getElementById("day-pass-error");
    const dialog = document.getElementById("reserve-dialog");
    const dlgBody = document.getElementById("dlg-body");
    const dlgClose = document.getElementById("dlg-close");

    function refreshTotals() {
      let totalCost = 0;
      let totalQty = 0;
      DATA.tickets.forEach(t => {
        const q = state.ticketQty[t.id] || 0;
        totalQty += q;
        totalCost += q * t.price;
        const row = document.querySelector(`.tier-row[data-tier="${t.id}"]`);
        if (row) {
          const out = row.querySelector(".stepper-val");
          if (out) out.textContent = String(q);
          const dec = row.querySelector('[data-step="-1"]');
          const inc = row.querySelector('[data-step="1"]');
          const maxQ = Math.min(4, t.left);
          const setDis = (btn, dis) => {
            if (!btn) return;
            btn.setAttribute("aria-disabled", dis ? "true" : "false");
            const existing = btn.querySelector(".btn-strike");
            if (dis && !existing) btn.insertAdjacentHTML("afterbegin", svgStrike());
            if (!dis && existing) existing.remove();
          };
          setDis(dec, q <= 0);
          setDis(inc, q >= maxQ);
        }
      });

      totalEl.textContent = `€${totalCost}`;
      capCtrl.setSeleccionadas(totalQty);
      const isDisabled = totalQty === 0;
      reserveBtn.setAttribute("aria-disabled", isDisabled ? "true" : "false");
      const rStrike = reserveBtn.querySelector(".btn-strike");
      if (isDisabled && !rStrike) reserveBtn.insertAdjacentHTML("afterbegin", svgStrike());
      if (!isDisabled && rStrike) rStrike.remove();
    }

    document.getElementById("tickets-tier-list").addEventListener("click", e => {
      const btn = e.target.closest(".btn-stepper");
      if (!btn || btn.getAttribute("aria-disabled") === "true") return;
      const tid = btn.dataset.tid;
      const delta = Number(btn.dataset.step);
      const tier = DATA.tickets.find(t => t.id === tid);
      const maxQ = Math.min(4, tier.left);
      const cur = state.ticketQty[tid] || 0;
      const next = Math.max(0, Math.min(maxQ, cur + delta));
      state.ticketQty[tid] = next;
      if (tid === "day" && next === 0) {
        state.ticketError = false;
        dayErr.hidden = true;
        daySelect.removeAttribute("aria-invalid");
        daySelect.removeAttribute("aria-describedby");
      }
      refreshTotals();
    });

    daySelect.addEventListener("change", () => {
      state.ticketDay = daySelect.value;
      if (state.ticketDay) {
        state.ticketError = false;
        dayErr.hidden = true;
        daySelect.removeAttribute("aria-invalid");
        daySelect.removeAttribute("aria-describedby");
      }
    });

    reserveBtn.addEventListener("click", () => {
      if (reserveBtn.getAttribute("aria-disabled") === "true") return;
      if ((state.ticketQty.day || 0) > 0 && !state.ticketDay) {
        state.ticketError = true;
        dayErr.hidden = false;
        daySelect.setAttribute("aria-invalid", "true");
        daySelect.setAttribute("aria-describedby", "day-pass-error");
        daySelect.focus();
        return;
      }
      const parts = [];
      DATA.tickets.forEach(t => {
        const q = state.ticketQty[t.id] || 0;
        if (q > 0) {
          let s = `${q} × ${t.name}`;
          if (t.id === "day" && state.ticketDay) {
            s += ` (${dayById(state.ticketDay).label})`;
          }
          parts.push(s);
        }
      });
      dlgBody.textContent = `AI for Entrepreneurs and Dreamers es un evento ficticio de demostración, así que no se realizó ningún cargo. Tu selección: ${parts.join(", ")}.`;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      dlgClose.focus();
    });

    dlgClose.addEventListener("click", () => {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
      reserveBtn.focus();
    });
    dialog.addEventListener("close", () => {
      reserveBtn.focus();
    });

    refreshTotals();
  }

  // Route 8: Badge maker (#/badge)
  function renderBadge(main) {
    document.title = "Creador de insignia" + DATA.copy.siteTitleSuffix;
    main.innerHTML = `
      <section class="sub-sec" data-surface="ink" data-pager="Insignia">
        <div class="grid">
          <p class="col-1-3 t-micro">(Insignia)</p>
          <div class="col-5-12">
            <h1 class="t-h1" tabindex="-1">${esc(DATA.copy.badgeTitle)}</h1>
            <p class="t-body" style="margin-top:16px;">${esc(DATA.copy.badgeLead)}</p>
          </div>
        </div>
        <div class="grid badge-layout">
          <div class="col-1-6">
            <canvas class="badge-editor-canvas" id="badge-canvas" tabindex="0" role="img" aria-label="Lienzo de insignia de 16 por 16. Usa las flechas para moverte y Espacio para pintar."></canvas>
            <p class="t-micro badge-status" id="badge-status" aria-live="polite">Fila 1, columna 1, papel.</p>
            <div class="palette-group" role="radiogroup" aria-label="Paleta de colores" id="badge-palette">
              ${BADGE_PALETTE.map((c, idx) => `
                <button type="button" class="palette-swatch" role="radio" aria-checked="${idx === 3 ? "true" : "false"}" aria-label="${idx + 1}: ${esc(c.name)}" data-col="${esc(c.id)}" style="background-color:${c.hex};"></button>
              `).join("")}
            </div>
            <div class="badge-tools" id="badge-tools">
              <button type="button" class="chip-toggle t-small" data-tool="pen" aria-pressed="true">(Pincel)</button>
              <button type="button" class="chip-toggle t-small" data-tool="erase" aria-pressed="false">(Borrar)</button>
              <button type="button" class="chip-toggle t-small" data-tool="fill" aria-pressed="false">(Rellenar)</button>
              <button type="button" class="chip-toggle t-small" data-tool="mirror" aria-pressed="false">(Espejo)</button>
              <button type="button" class="chip-toggle t-small" id="badge-random">(Aleatorio)</button>
              <button type="button" class="chip-toggle t-small" id="badge-clear">(Limpiar)</button>
              <button type="button" class="chip-toggle t-small" id="badge-undo">(Deshacer)</button>
            </div>
          </div>
          <div class="col-8-12">
            <figure>
              <svg class="badge-preview-svg" id="badge-preview" viewBox="0 0 320 480" shape-rendering="crispEdges" role="img" aria-label="Insignia de ${esc(state.badge.name)}"></svg>
              <figcaption class="t-micro" style="margin-top:8px;">(Vista previa: insignia SVG imprimible de 320 × 480.)</figcaption>
            </figure>
            <div class="field-group badge-name-field">
              <label class="t-micro" for="badge-name-input">Tu nombre en la insignia</label>
              <input class="text-input" type="text" id="badge-name-input" maxlength="18" value="${esc(state.badge.name)}">
            </div>
            <div class="badge-dl-wrap">
              <button type="button" class="btn-primary t-small" id="badge-dl-btn"><span>(Descargar SVG)</span></button>
            </div>
          </div>
        </div>
      </section>
    `;

    const canvas = document.getElementById("badge-canvas");
    const statusEl = document.getElementById("badge-status");
    const previewSvg = document.getElementById("badge-preview");
    const nameInput = document.getElementById("badge-name-input");
    const paletteBtns = Array.from(document.querySelectorAll("#badge-palette .palette-swatch"));
    const toolBtns = Array.from(document.querySelectorAll("#badge-tools [data-tool]"));

    let grid = state.badge.grid.split("");
    const history = [];
    let currentColor = "3"; // blue
    let mode = "pen"; // pen | erase | fill
    let mirror = false;
    let keyR = 0, keyC = 0;
    let canvasFocused = false;
    let painting = false;
    let paintModeOverride = null;

    function pushHistory() {
      history.push(grid.join(""));
      if (history.length > 20) history.shift();
    }

    function saveGrid() {
      state.badge.grid = grid.join("");
      storageSet("ai27.badge", state.badge);
    }

    function drawEditor() {
      const rect = canvas.getBoundingClientRect();
      const maxPx = Math.min(rect.width || 320, 640);
      const cell = Math.max(12, Math.floor(maxPx / 16));
      const size = cell * 16;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(size * dpr)) {
        canvas.width = Math.round(size * dpr);
        canvas.height = Math.round(size * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = DATA.tokens.ink;
      ctx.fillRect(0, 0, size, size);

      for (let r = 0; r < 16; r++) {
        for (let c = 0; c < 16; c++) {
          const palId = grid[r * 16 + c];
          const palObj = BADGE_PALETTE[Number(palId)] || BADGE_PALETTE[1];
          ctx.fillStyle = palObj.hex;
          ctx.fillRect(c * cell + 1, r * cell + 1, cell - 1, cell - 1);
        }
      }

      if (canvasFocused) {
        ctx.strokeStyle = DATA.tokens.sodium;
        ctx.lineWidth = 2;
        ctx.strokeRect(keyC * cell + 2, keyR * cell + 2, cell - 4, cell - 4);
      }
    }

    function updateStatus() {
      const palId = grid[keyR * 16 + keyC];
      const palObj = BADGE_PALETTE[Number(palId)] || BADGE_PALETTE[1];
      statusEl.textContent = `Fila ${keyR + 1}, columna ${keyC + 1}, ${palObj.name}.`;
    }

    function drawPreview() {
      const logoLayout = layoutGlyphLines([DATA.meta.name], 2);
      let logoRects = "";
      const lCellH = 2.4;
      const lCellW = lCellH * 1.25;
      const lx0 = 16;
      const ly0 = Math.round((48 - 9 * lCellH) / 2);
      for (let i = 0; i < logoLayout.cells.length; i++) {
        const cell = logoLayout.cells[i];
        logoRects += `<rect x="${(lx0 + cell.x * lCellW).toFixed(2)}" y="${(ly0 + cell.y * lCellH).toFixed(2)}" width="${lCellW}" height="${lCellH}" fill="${DATA.tokens.sodium}"/>`;
      }

      const spriteSize = 16 * 15;
      const sx0 = (320 - spriteSize) / 2;
      const sy0 = 68;
      let spriteRects = "";
      for (let r = 0; r < 16; r++) {
        for (let c = 0; c < 16; c++) {
          const palId = grid[r * 16 + c];
          const palObj = BADGE_PALETTE[Number(palId)] || BADGE_PALETTE[1];
          spriteRects += `<rect x="${sx0 + c * 15}" y="${sy0 + r * 15}" width="15" height="15" fill="${palObj.hex}"/>`;
        }
      }

      let stripRects = "";
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < 16; i++) {
          stripRects += `<rect x="${i * 20}" y="${432 + row * 24}" width="20" height="24" fill="${TRAIL_COLORS[(i + row * 3) % TRAIL_COLORS.length]}"/>`;
        }
      }

      const badgeName = state.badge.name || "Tu nombre";
      previewSvg.setAttribute("aria-label", `Insignia de ${badgeName}`);
      previewSvg.innerHTML = `
        <rect x="0" y="0" width="320" height="480" fill="${DATA.tokens.sodium}"/>
        <rect x="0" y="0" width="320" height="48" fill="${DATA.tokens.ink}"/>
        ${logoRects}
        ${spriteRects}
        <text x="16" y="356" font-family="Inter Tight, Helvetica Neue, Helvetica, Arial, sans-serif" font-size="26" font-weight="600" fill="${DATA.tokens.ink}">${esc(badgeName)}</text>
        <text x="16" y="388" font-family="Inter Tight, Helvetica Neue, Helvetica, Arial, sans-serif" font-size="14" font-weight="500" fill="${DATA.tokens.ink}">21–23.10.2027 · Nave Meridiano</text>
        ${stripRects}
      `;
    }

    function paintAt(r, c, colorId) {
      if (r < 0 || r >= 16 || c < 0 || c >= 16) return;
      grid[r * 16 + c] = colorId;
      if (mirror) {
        grid[r * 16 + (15 - c)] = colorId;
      }
    }

    function floodFill(r, c, newCol) {
      const target = grid[r * 16 + c];
      if (target === newCol) return;
      const queue = [[r, c]];
      const seen = new Set();
      while (queue.length > 0) {
        const [cr, cc] = queue.shift();
        const k = cr * 16 + cc;
        if (cr < 0 || cr >= 16 || cc < 0 || cc >= 16 || seen.has(k) || grid[k] !== target) continue;
        seen.add(k);
        grid[k] = newCol;
        queue.push([cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]);
      }
    }

    function coordsFromEvent(e) {
      const rect = canvas.getBoundingClientRect();
      const c = Math.min(15, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * 16)));
      const r = Math.min(15, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * 16)));
      return { r, c };
    }

    canvas.addEventListener("contextmenu", e => e.preventDefault());
    canvas.addEventListener("pointerdown", e => {
      e.preventDefault();
      canvas.focus();
      const { r, c } = coordsFromEvent(e);
      keyR = r; keyC = c;
      pushHistory();
      if (e.button === 2) {
        painting = true;
        paintModeOverride = "1";
        paintAt(r, c, "1");
      } else if (mode === "fill") {
        floodFill(r, c, currentColor);
      } else {
        painting = true;
        paintModeOverride = mode === "erase" ? "1" : currentColor;
        paintAt(r, c, paintModeOverride);
      }
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      }
      saveGrid();
      drawEditor();
      drawPreview();
      updateStatus();
    });

    canvas.addEventListener("pointermove", e => {
      if (!painting) return;
      const { r, c } = coordsFromEvent(e);
      keyR = r; keyC = c;
      paintAt(r, c, paintModeOverride);
      saveGrid();
      drawEditor();
      drawPreview();
      updateStatus();
    });

    const stopPaint = () => {
      painting = false;
      paintModeOverride = null;
    };
    canvas.addEventListener("pointerup", stopPaint);
    canvas.addEventListener("pointercancel", stopPaint);

    canvas.addEventListener("focus", () => {
      canvasFocused = true;
      drawEditor();
      updateStatus();
    });
    canvas.addEventListener("blur", () => {
      canvasFocused = false;
      drawEditor();
    });

    canvas.addEventListener("keydown", e => {
      if (e.key === "ArrowRight") { keyC = Math.min(15, keyC + 1); }
      else if (e.key === "ArrowLeft") { keyC = Math.max(0, keyC - 1); }
      else if (e.key === "ArrowDown") { keyR = Math.min(15, keyR + 1); }
      else if (e.key === "ArrowUp") { keyR = Math.max(0, keyR - 1); }
      else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        pushHistory();
        if (mode === "fill") floodFill(keyR, keyC, currentColor);
        else paintAt(keyR, keyC, mode === "erase" ? "1" : currentColor);
        saveGrid();
        drawPreview();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        pushHistory();
        paintAt(keyR, keyC, "1");
        saveGrid();
        drawPreview();
      } else if (e.key >= "1" && e.key <= "9") {
        selectColor(String(Number(e.key) - 1));
      } else {
        return;
      }
      e.preventDefault();
      drawEditor();
      updateStatus();
    });

    function selectColor(colId) {
      currentColor = colId;
      paletteBtns.forEach(b => b.setAttribute("aria-checked", b.dataset.col === colId ? "true" : "false"));
    }

    paletteBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => selectColor(btn.dataset.col));
      btn.addEventListener("keydown", e => {
        let next = -1;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % paletteBtns.length;
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + paletteBtns.length) % paletteBtns.length;
        if (next >= 0) {
          e.preventDefault();
          selectColor(paletteBtns[next].dataset.col);
          paletteBtns[next].focus();
        }
      });
    });

    toolBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        const t = btn.dataset.tool;
        if (t === "mirror") {
          mirror = !mirror;
          btn.setAttribute("aria-pressed", mirror ? "true" : "false");
          return;
        }
        mode = t;
        toolBtns.forEach(b => {
          if (b.dataset.tool !== "mirror") {
            b.setAttribute("aria-pressed", b.dataset.tool === mode ? "true" : "false");
          }
        });
      });
    });

    document.getElementById("badge-random").addEventListener("click", () => {
      pushHistory();
      const rng = makeRng(Date.now());
      const accent = String(3 + Math.floor(rng() * 6));
      const g = new Array(256).fill("1");
      for (let r = 2; r <= 13; r++) {
        for (let c = 0; c < 8; c++) {
          if (rng() < 0.42) {
            g[r * 16 + c] = accent;
            g[r * 16 + (15 - c)] = accent;
          }
        }
      }
      const eyeC = 3 + Math.floor(rng() * 4);
      g[6 * 16 + eyeC] = "0";
      g[6 * 16 + (15 - eyeC)] = "0";
      grid = g;
      saveGrid();
      drawEditor();
      drawPreview();
      updateStatus();
    });

    document.getElementById("badge-clear").addEventListener("click", () => {
      pushHistory();
      grid = new Array(256).fill("1");
      saveGrid();
      drawEditor();
      drawPreview();
      updateStatus();
    });

    const doUndo = () => {
      if (history.length === 0) return;
      grid = history.pop().split("");
      saveGrid();
      drawEditor();
      drawPreview();
      updateStatus();
    };
    document.getElementById("badge-undo").addEventListener("click", doUndo);

    const onKeyUndo = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        doUndo();
      }
    };
    document.addEventListener("keydown", onKeyUndo);

    nameInput.addEventListener("input", () => {
      state.badge.name = nameInput.value.slice(0, 18);
      storageSet("ai27.badge", state.badge);
      drawPreview();
    });

    document.getElementById("badge-dl-btn").addEventListener("click", () => {
      const ser = new XMLSerializer();
      const clone = previewSvg.cloneNode(true);
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clone.setAttribute("width", "320");
      clone.setAttribute("height", "480");
      const svgText = `<?xml version="1.0" encoding="UTF-8"?>\n` + ser.serializeToString(clone);
      const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "ai27-insignia.svg";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    });

    let drawRaf = 0;
    const ro = new ResizeObserver(() => {
      if (drawRaf) window.cancelAnimationFrame(drawRaf);
      drawRaf = window.requestAnimationFrame(() => {
        drawRaf = 0;
        drawEditor();
      });
    });
    ro.observe(canvas);
    state.routeCleanup.push(() => {
      if (drawRaf) window.cancelAnimationFrame(drawRaf);
      ro.disconnect();
      document.removeEventListener("keydown", onKeyUndo);
    });

    drawEditor();
    drawPreview();
    updateStatus();
  }

  // Helpers for Google Forms integration
  let oauthConfigCache = null;

  async function loadOAuthConfig() {
    if (oauthConfigCache) return oauthConfigCache;
    const res = await fetch("./firebase-applet-config.json", { cache: "no-store" });
    if (!res.ok) throw new Error("No se encontró firebase-applet-config.json.");
    const cfg = await res.json();
    if (!cfg || !cfg.oAuthClientId) {
      throw new Error("Falta el identificador OAuth en la configuración del proyecto.");
    }
    oauthConfigCache = cfg;
    return cfg;
  }

  function waitForGsi(timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      if (window.google && window.google.accounts && window.google.accounts.oauth2) {
        resolve(window.google.accounts.oauth2);
        return;
      }
      const start = Date.now();
      const timer = window.setInterval(() => {
        if (window.google && window.google.accounts && window.google.accounts.oauth2) {
          window.clearInterval(timer);
          resolve(window.google.accounts.oauth2);
        } else if (Date.now() - start > timeoutMs) {
          window.clearInterval(timer);
          reject(new Error("No se pudo cargar Google Identity Services. Revisa tu conexión o bloqueador de scripts."));
        }
      }, 100);
    });
  }

  function isValidGoogleFormUrl(raw) {
    try {
      const u = new URL(String(raw).trim());
      if (u.protocol !== "https:") return false;
      if (u.hostname === "docs.google.com" && u.pathname.startsWith("/forms/")) return true;
      if (u.hostname === "forms.gle" && u.pathname.length > 1) return true;
      return false;
    } catch (e) {
      return false;
    }
  }

  function toEmbeddedFormUrl(raw) {
    try {
      const u = new URL(raw);
      if (u.hostname === "docs.google.com" && u.pathname.startsWith("/forms/")) {
        if (u.pathname.includes("/viewform")) {
          u.searchParams.set("embedded", "true");
          return u.toString();
        }
        if (/\/forms\/d\/(e\/)?[^/]+\/?$/.test(u.pathname)) {
          u.pathname = u.pathname.replace(/\/?$/, "/viewform");
          u.searchParams.set("embedded", "true");
          return u.toString();
        }
      }
    } catch (e) {}
    return raw;
  }

  function requestFormsAccessToken(oauth2, clientId) {
    return new Promise((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/forms.body",
        callback: resp => {
          if (resp && resp.access_token) {
            resolve(resp.access_token);
          } else {
            const msg = (resp && (resp.error_description || resp.error)) || "Autorización cancelada.";
            reject(new Error(msg));
          }
        },
        error_callback: err => {
          reject(new Error((err && (err.message || err.type)) || "Ventana de Google bloqueada o cerrada."));
        }
      });
      client.requestAccessToken({ prompt: "consent" });
    });
  }

  async function createGoogleContactForm(accessToken) {
    const title = DATA.copy.contactFormTitle || "Contacto — AI for Entrepreneurs and Dreamers";
    const desc = DATA.copy.contactFormDesc || "Formulario de contacto del evento AI for Entrepreneurs and Dreamers.";
    const headers = {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    };

    const createRes = await fetch("https://forms.googleapis.com/v1/forms", {
      method: "POST",
      headers,
      body: JSON.stringify({
        info: {
          title,
          documentTitle: title
        }
      })
    });

    if (!createRes.ok) {
      const errBody = await createRes.json().catch(() => ({}));
      const apiMsg = errBody?.error?.message || `HTTP ${createRes.status}`;
      const err = new Error(apiMsg);
      err.status = createRes.status;
      throw err;
    }

    const created = await createRes.json();
    const formId = created.formId;

    const batchRes = await fetch(`https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}:batchUpdate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        requests: [
          {
            updateFormInfo: {
              info: { description: desc },
              updateMask: "description"
            }
          },
          {
            createItem: {
              item: {
                title: "Nombre completo",
                questionItem: {
                  question: {
                    required: true,
                    textQuestion: { paragraph: false }
                  }
                }
              },
              location: { index: 0 }
            }
          },
          {
            createItem: {
              item: {
                title: "Correo electrónico",
                questionItem: {
                  question: {
                    required: true,
                    textQuestion: { paragraph: false }
                  }
                }
              },
              location: { index: 1 }
            }
          },
          {
            createItem: {
              item: {
                title: "¿Sobre qué nos escribes?",
                questionItem: {
                  question: {
                    required: true,
                    choiceQuestion: {
                      type: "RADIO",
                      options: [
                        { value: "Entradas y pases" },
                        { value: "Ponencias y programa" },
                        { value: "Patrocinios y alianzas" },
                        { value: "Prensa y comunidad" },
                        { value: "Accesibilidad" },
                        { value: "Otro" }
                      ]
                    }
                  }
                }
              },
              location: { index: 2 }
            }
          },
          {
            createItem: {
              item: {
                title: "Organización o proyecto (opcional)",
                questionItem: {
                  question: {
                    required: false,
                    textQuestion: { paragraph: false }
                  }
                }
              },
              location: { index: 3 }
            }
          },
          {
            createItem: {
              item: {
                title: "Mensaje",
                description: "Cuéntanos cómo podemos ayudarte o qué idea tienes en mente.",
                questionItem: {
                  question: {
                    required: true,
                    textQuestion: { paragraph: true }
                  }
                }
              },
              location: { index: 4 }
            }
          }
        ]
      })
    });

    if (!batchRes.ok) {
      const errBody = await batchRes.json().catch(() => ({}));
      const apiMsg = errBody?.error?.message || `HTTP ${batchRes.status}`;
      const err = new Error(`El formulario se creó pero no se pudieron añadir las preguntas: ${apiMsg}`);
      err.status = batchRes.status;
      throw err;
    }

    const responderUri = created.responderUri || `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/viewform`;
    const editUrl = `https://docs.google.com/forms/d/${encodeURIComponent(formId)}/edit`;

    return {
      formId,
      title,
      responderUri,
      editUrl,
      createdAt: new Date().toISOString(),
      source: "oauth"
    };
  }

  // Shared Contact Panel (Home + #/contact): built-in form + optional Google Forms integration
  function mountContactPanel(container, prefix = "contact") {
    const saved = state.contactForm && isValidGoogleFormUrl(state.contactForm.responderUri)
      ? state.contactForm
      : null;

    const topicOptions = [
      "Entradas y pases",
      "Ponencias y programa",
      "Patrocinios y alianzas",
      "Prensa y comunidad",
      "Accesibilidad",
      "Otro"
    ];

    const previewFields = [
      { label: "Nombre completo", type: "Respuesta corta · Obligatoria" },
      { label: "Correo electrónico", type: "Respuesta corta · Obligatoria" },
      { label: "¿Sobre qué nos escribes?", type: "Opción múltiple · 6 motivos" },
      { label: "Organización o proyecto", type: "Respuesta corta · Opcional" },
      { label: "Mensaje", type: "Párrafo · Obligatoria" }
    ];

    container.innerHTML = saved ? `
      <div class="contact-embed-wrap">
        <div class="contact-embed-bar">
          <div class="contact-embed-title">
            <p class="t-micro">${saved.source === "oauth" ? "(Google Form conectado con tu cuenta)" : "(Google Form vinculado)"}</p>
            <p class="t-lead" style="margin-top:4px;">${esc(saved.title || DATA.copy.contactFormTitle)}</p>
          </div>
          <div class="contact-meta-links">
            <a class="btn-primary btn-sm t-micro" href="${esc(saved.responderUri)}" target="_blank" rel="noopener noreferrer"><span>Abrir fuera ↗</span></a>
            <button type="button" class="chip-toggle t-micro" id="${prefix}-copy-btn">Copiar enlace</button>
            ${saved.editUrl ? `<a class="chip-toggle t-micro" href="${esc(saved.editUrl)}" target="_blank" rel="noopener noreferrer">Editar</a>` : ""}
            <button type="button" class="btn-text t-micro u-anim" id="${prefix}-reset-btn" style="color:var(--sodium); padding:0 4px;">(Desvincular)</button>
          </div>
        </div>
        <div id="${prefix}-status-wrap" class="contact-embed-status" aria-live="polite"></div>
        <div class="contact-embed-viewport" id="${prefix}-viewport">
          <div class="contact-embed-loading t-small" id="${prefix}-loading">Cargando formulario de Google…</div>
          <iframe
            class="contact-embed-frame"
            id="${prefix}-iframe"
            src="${esc(toEmbeddedFormUrl(saved.responderUri))}"
            title="${esc(saved.title || "Formulario de contacto")}"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
            loading="lazy"
            referrerpolicy="no-referrer-when-downgrade"
          >Cargando formulario de Google…</iframe>
        </div>
        <div class="contact-embed-foot">
          <span class="t-micro">Si algún campo largo necesita más espacio, ajusta la altura del recuadro.</span>
          <div class="contact-meta-links">
            <button type="button" class="chip-toggle t-micro" id="${prefix}-expand-btn" aria-pressed="false">Expandir alto</button>
            <a class="btn-text t-micro u-anim" href="${esc(saved.responderUri)}" target="_blank" rel="noopener noreferrer">Abrir en nueva pestaña ↗</a>
          </div>
        </div>
      </div>
    ` : `
      <div class="contact-card">
        <p class="t-micro">(Formulario de contacto · Listo para usar)</p>
        <h3 class="t-h2" style="margin-top:8px;">Escríbenos directamente</h3>
        <p class="t-body" style="margin-top:12px;">Completa los 5 campos para preparar tu consulta para <strong>AI for Entrepreneurs and Dreamers</strong>.</p>
        <p class="contact-note t-micro">Aviso honesto: mientras no vincules un Google Form abajo, este formulario no envía correos automáticamente; valida tus datos en tu navegador para que puedas copiar o descargar el mensaje listo.</p>

        <form class="contact-form" id="${prefix}-local-form" novalidate>
          <div class="contact-form-grid">
            <div class="field-group">
              <label class="t-micro" for="${prefix}-name">Nombre completo *</label>
              <input class="text-input" type="text" id="${prefix}-name" name="name" autocomplete="name" placeholder="Tu nombre y apellido" required>
            </div>
            <div class="field-group">
              <label class="t-micro" for="${prefix}-email">Correo electrónico *</label>
              <input class="text-input" type="email" id="${prefix}-email" name="email" autocomplete="email" placeholder="nombre@dominio.com" required>
            </div>
          </div>

          <div class="contact-form-grid">
            <div class="field-group">
              <label class="t-micro" for="${prefix}-topic">¿Sobre qué nos escribes? *</label>
              <select class="select-input" id="${prefix}-topic" name="topic" required>
                <option value="">Selecciona un motivo…</option>
                ${topicOptions.map(opt => `<option value="${esc(opt)}">${esc(opt)}</option>`).join("")}
              </select>
            </div>
            <div class="field-group">
              <label class="t-micro" for="${prefix}-org">Organización o proyecto (opcional)</label>
              <input class="text-input" type="text" id="${prefix}-org" name="org" autocomplete="organization" placeholder="Startup, estudio, comunidad…">
            </div>
          </div>

          <div class="field-group">
            <label class="t-micro" for="${prefix}-message">Mensaje *</label>
            <textarea class="contact-textarea" id="${prefix}-message" name="message" placeholder="Cuéntanos cómo podemos ayudarte o qué idea tienes en mente." required></textarea>
          </div>

          <div class="contact-actions" style="margin-top:8px;">
            <button type="submit" class="btn-primary t-small"><span>Preparar mensaje</span></button>
            <span class="t-micro">* Campos obligatorios</span>
          </div>
        </form>

        <div id="${prefix}-local-feedback" aria-live="polite"></div>

        <details class="contact-manual">
          <summary class="contact-manual-summary t-small fw-600 u-anim">(Organizador: crear o vincular Google Form)</summary>
          <div class="contact-organizer-box">
            <p class="t-small">Para recibir respuestas directamente en tu Google Drive sin copiar mensajes, puedes crear el formulario oficial con tu cuenta de Google o pegar el enlace de un Google Form que ya tengas.</p>
            <ul class="contact-fields-list" aria-label="Campos que se crearán en Google Forms">
              ${previewFields.map(f => `
                <li>
                  <span class="t-small fw-600">${esc(f.label)}</span>
                  <span class="t-micro">${esc(f.type)}</span>
                </li>
              `).join("")}
            </ul>
            <div class="contact-actions" style="margin-top:var(--s4);">
              <button type="button" class="btn-primary btn-sm t-small" id="${prefix}-create-btn"><span>Conectar Google y crear formulario</span></button>
              <span class="t-micro">Permiso solicitado: <code>forms.body</code></span>
            </div>
            <p class="t-micro" style="margin-top:10px;">Nota: al estar en modo de prueba de Google Cloud, Google pedirá confirmar «Continue» una sola vez en tu propia cuenta antes de crear el archivo en Drive.</p>
            <div id="${prefix}-status-wrap" aria-live="polite"></div>

            <form class="contact-manual-form" id="${prefix}-manual-form" novalidate style="margin-top:var(--s4); padding-top:var(--s3); border-top:var(--rule);">
              <div class="field-group">
                <label class="t-micro" for="${prefix}-manual-url">¿Ya tienes un Google Form? Pega su URL pública</label>
                <input class="text-input" type="url" id="${prefix}-manual-url" placeholder="https://docs.google.com/forms/d/e/.../viewform" required>
              </div>
              <button type="submit" class="chip-toggle t-small"><span>Vincular</span></button>
            </form>
          </div>
        </details>
      </div>
    `;

    const statusWrap = document.getElementById(`${prefix}-status-wrap`);
    const showStatus = (html, kind = "") => {
      if (!statusWrap) return;
      const cls = kind ? `contact-status is-${kind}` : "contact-status";
      statusWrap.innerHTML = `<div class="${cls} t-small">${html}</div>`;
    };

    if (saved) {
      const iframe = document.getElementById(`${prefix}-iframe`);
      const loadingEl = document.getElementById(`${prefix}-loading`);
      const hideLoading = () => {
        if (loadingEl) loadingEl.classList.add("is-hidden");
      };
      if (iframe && loadingEl) {
        iframe.addEventListener("load", hideLoading, { once: true });
        window.setTimeout(hideLoading, 4500);
      }

      const expandBtn = document.getElementById(`${prefix}-expand-btn`);
      const viewportEl = document.getElementById(`${prefix}-viewport`);
      if (expandBtn && viewportEl) {
        expandBtn.addEventListener("click", () => {
          const expanded = viewportEl.classList.toggle("is-expanded");
          expandBtn.setAttribute("aria-pressed", String(expanded));
          expandBtn.textContent = expanded ? "Altura estándar" : "Expandir alto";
        });
      }

      const copyBtn = document.getElementById(`${prefix}-copy-btn`);
      if (copyBtn) {
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(saved.responderUri);
            showStatus("Enlace copiado al portapapeles.", "success");
          } catch (e) {
            showStatus(`Copia este enlace manualmente: ${esc(saved.responderUri)}`);
          }
        });
      }
      const resetBtn = document.getElementById(`${prefix}-reset-btn`);
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          state.contactForm = null;
          storageSet("ai27.contactForm", null);
          mountContactPanel(container, prefix);
        });
      }
      return;
    }

    const localForm = document.getElementById(`${prefix}-local-form`);
    const localFeedback = document.getElementById(`${prefix}-local-feedback`);
    if (localForm && localFeedback) {
      localForm.addEventListener("submit", e => {
        e.preventDefault();
        const nameEl = document.getElementById(`${prefix}-name`);
        const emailEl = document.getElementById(`${prefix}-email`);
        const topicEl = document.getElementById(`${prefix}-topic`);
        const orgEl = document.getElementById(`${prefix}-org`);
        const msgEl = document.getElementById(`${prefix}-message`);

        const name = nameEl ? nameEl.value.trim() : "";
        const email = emailEl ? emailEl.value.trim() : "";
        const topic = topicEl ? topicEl.value.trim() : "";
        const org = orgEl ? orgEl.value.trim() : "";
        const message = msgEl ? msgEl.value.trim() : "";

        const showLocalErr = (text, el) => {
          localFeedback.innerHTML = `<div class="contact-status is-error t-small">${esc(text)}</div>`;
          if (el) el.focus();
        };

        if (!name) return showLocalErr("Escribe tu nombre completo para continuar.", nameEl);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return showLocalErr("Introduce un correo electrónico válido.", emailEl);
        }
        if (!topic) return showLocalErr("Selecciona el motivo de tu consulta.", topicEl);
        if (message.length < 10) {
          return showLocalErr("Escribe un mensaje de al menos 10 caracteres.", msgEl);
        }

        const formattedText = [
          `Consulta — ${DATA.meta.fullName} (${DATA.meta.shortName})`,
          `Fecha: ${new Date().toLocaleString("es-ES")}`,
          `Nombre: ${name}`,
          `Correo: ${email}`,
          `Motivo: ${topic}`,
          ...(org ? [`Organización: ${org}`] : []),
          "",
          "Mensaje:",
          message
        ].join("\n");

        localFeedback.innerHTML = `
          <div class="contact-receipt">
            <p class="t-micro">(Mensaje validado y listo)</p>
            <p class="t-small" style="margin-top:6px;">No se ha enviado por internet porque aún no hay un Google Form conectado. Copia el texto o descárgalo como archivo <code>.txt</code>.</p>
            <pre class="contact-receipt-body">${esc(formattedText)}</pre>
            <div class="contact-actions" style="margin-top:var(--s3);">
              <button type="button" class="btn-primary btn-sm t-small" id="${prefix}-copy-msg-btn"><span>Copiar mensaje</span></button>
              <button type="button" class="chip-toggle t-small" id="${prefix}-download-msg-btn">Descargar .txt</button>
              <button type="button" class="btn-text t-micro u-anim" id="${prefix}-clear-msg-btn">(Nuevo mensaje)</button>
            </div>
            <div id="${prefix}-copy-msg-status" aria-live="polite"></div>
          </div>
        `;

        const copyMsgBtn = document.getElementById(`${prefix}-copy-msg-btn`);
        const copyMsgStatus = document.getElementById(`${prefix}-copy-msg-status`);
        if (copyMsgBtn && copyMsgStatus) {
          copyMsgBtn.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(formattedText);
              copyMsgStatus.innerHTML = `<div class="contact-status is-success t-micro">Mensaje copiado al portapapeles.</div>`;
            } catch (err) {
              copyMsgStatus.innerHTML = `<div class="contact-status t-micro">No se pudo acceder al portapapeles automáticamente. Selecciona el texto y cópialo manualmente.</div>`;
            }
          });
        }

        const downloadBtn = document.getElementById(`${prefix}-download-msg-btn`);
        if (downloadBtn) {
          downloadBtn.addEventListener("click", () => {
            const blob = new Blob([formattedText], { type: "text/plain;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "mensaje-ai27.txt";
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          });
        }

        const clearBtn = document.getElementById(`${prefix}-clear-msg-btn`);
        if (clearBtn) {
          clearBtn.addEventListener("click", () => {
            localForm.reset();
            localFeedback.innerHTML = "";
            if (nameEl) nameEl.focus();
          });
        }
      });
    }

    const createBtn = document.getElementById(`${prefix}-create-btn`);
    if (createBtn) {
      createBtn.addEventListener("click", async () => {
        createBtn.setAttribute("aria-disabled", "true");
        createBtn.disabled = true;
        showStatus("Preparando autorización segura con Google…");
        try {
          const cfg = await loadOAuthConfig();
          const oauth2 = await waitForGsi();
          showStatus("Confirma el permiso en la ventana emergente de Google para crear el formulario…");
          const token = await requestFormsAccessToken(oauth2, cfg.oAuthClientId);
          showStatus("Creando el formulario de contacto en Google Forms…");
          const formInfo = await createGoogleContactForm(token);
          state.contactForm = formInfo;
          storageSet("ai27.contactForm", formInfo);
          mountContactPanel(container, prefix);
        } catch (err) {
          createBtn.removeAttribute("aria-disabled");
          createBtn.disabled = false;
          const msg = (err && err.message) ? err.message : "Error desconocido al conectar con Google.";
          if (err && (err.status === 403 || /Google Forms API has not been used|SERVICE_DISABLED/i.test(msg))) {
            const enableUrl = oauthConfigCache && oauthConfigCache.projectId
              ? `https://console.cloud.google.com/apis/library/forms.googleapis.com?project=${encodeURIComponent(oauthConfigCache.projectId)}`
              : "https://console.cloud.google.com/apis/library/forms.googleapis.com";
            showStatus(
              `Google Forms API no está habilitada todavía en tu proyecto de Cloud (${esc(msg)}). ` +
              `<a href="${esc(enableUrl)}" target="_blank" rel="noopener noreferrer">Actívala aquí</a> y vuelve a pulsar el botón.`,
              "error"
            );
          } else {
            showStatus(`No se pudo crear el formulario: ${esc(msg)}`, "error");
          }
        }
      });
    }

    const manualForm = document.getElementById(`${prefix}-manual-form`);
    if (manualForm) {
      manualForm.addEventListener("submit", e => {
        e.preventDefault();
        const input = document.getElementById(`${prefix}-manual-url`);
        const url = input ? input.value.trim() : "";
        if (!isValidGoogleFormUrl(url)) {
          showStatus("Introduce una URL válida de Google Forms (https://docs.google.com/forms/… o https://forms.gle/…).", "error");
          if (input) input.focus();
          return;
        }
        const manualInfo = {
          formId: "",
          title: DATA.copy.contactFormTitle,
          responderUri: url,
          editUrl: "",
          createdAt: new Date().toISOString(),
          source: "manual"
        };
        state.contactForm = manualInfo;
        storageSet("ai27.contactForm", manualInfo);
        mountContactPanel(container, prefix);
      });
    }
  }

  // Route 9: Contact & Google Forms (#/contact)
  function renderContact(main) {
    document.title = "Contacto" + DATA.copy.siteTitleSuffix;
    main.innerHTML = `
      <section class="sub-sec" data-surface="sodium" data-pager="Contacto">
        <div class="grid">
          <p class="col-1-3 t-micro">(Contacto)</p>
          <div class="col-5-12">
            <h1 class="t-h1" tabindex="-1">${esc(DATA.copy.contactTitle)}</h1>
            <p class="t-lead" style="margin-top:16px;">${esc(DATA.copy.contactLead)}</p>
          </div>
        </div>
        <div class="grid contact-grid">
          <div class="col-1-8" id="route-contact-panel"></div>
          <aside class="col-9-12 contact-aside">
            <div class="contact-aside-card">
              <p class="t-micro">(Información del evento)</p>
              <ul class="contact-alt-list t-small">
                <li><strong>${esc(DATA.meta.fullName)}</strong><br>${esc(DATA.meta.venue.name)} · ${esc(DATA.meta.venue.city)}</li>
                <li><strong>Fechas</strong><br>21–23 de octubre de 2027<br>Charlas 10.00–16.30 CEST</li>
                <li><strong>Organiza</strong><br>${esc(DATA.meta.organiser)}</li>
                <li><strong>Privacidad</strong><br>Las respuestas de tu Google Form van directo a tu cuenta; si usas el formulario local, no salen de tu navegador hasta que las copies o descargues.</li>
              </ul>
              <div style="margin-top:20px;">
                <a class="btn-text t-small u-anim" href="#/tickets">(Ver entradas y preguntas frecuentes)</a>
              </div>
            </div>
          </aside>
        </div>
      </section>
    `;
    const panel = document.getElementById("route-contact-panel");
    if (panel) mountContactPanel(panel, "route-contact");
  }

  // Route 10: 404
  function renderNotFound(main) {
    document.title = "Página no encontrada" + DATA.copy.siteTitleSuffix;
    const ch = window.innerWidth >= 768 ? 16 : 8;
    main.innerHTML = `
      <section class="sub-sec" data-surface="sodium" data-pager="No encontrada">
        <div class="grid">
          <div class="col-full">
            ${svgBitmapText("404", ch, DATA.tokens.ink, { className: "notfound-bitmap", ariaHidden: true, bold: true })}
            <h1 class="t-h1" tabindex="-1">No hay nada en esta dirección.</h1>
            <div style="margin-top:32px;">
              <a class="btn-text t-lead u-anim" href="#/">(Volver al inicio)</a>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  // Hash Router
  let currentRouteKey = null;

  function parseRoute(hash) {
    const clean = (hash || "#/").replace(/^#/, "");
    if (clean === "" || clean === "/") return { view: "home", key: "home" };
    const parts = clean.split("/").filter(Boolean);
    if (parts[0] === "schedule" && parts.length === 1) return { view: "schedule", key: "schedule" };
    if (parts[0] === "speakers" && parts.length === 1) return { view: "speakers", key: "speakers" };
    if (parts[0] === "speakers" && parts.length === 2) return { view: "speaker", param: parts[1], key: "speaker:" + parts[1] };
    if (parts[0] === "talks" && parts.length === 1) return { view: "talks", key: "talks" };
    if (parts[0] === "talks" && parts.length === 2) return { view: "talks", param: parts[1], key: "talks:" + parts[1] };
    if (parts[0] === "venue" && parts.length === 1) return { view: "venue", key: "venue" };
    if (parts[0] === "tickets" && parts.length === 1) return { view: "tickets", key: "tickets" };
    if (parts[0] === "badge" && parts.length === 1) return { view: "badge", key: "badge" };
    if (parts[0] === "contact" && parts.length === 1) return { view: "contact", key: "contact" };
    return { view: "404", key: "404" };
  }

  function updateActiveNav(route) {
    const mapHref = {
      schedule: "#/schedule",
      speakers: "#/speakers",
      speaker: "#/speakers",
      talks: "#/talks",
      venue: "#/venue",
      tickets: "#/tickets",
      badge: "#/badge",
      contact: "#/contact"
    }[route.view] || "";
    document.querySelectorAll("#header-nav a, #menu-nav a").forEach(a => {
      if (a.getAttribute("href") === mapHref) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  function mountRoute(route, skipWipe) {
    const main = document.getElementById("main");
    const doSwap = () => {
      while (state.routeCleanup.length > 0) {
        const fn = state.routeCleanup.pop();
        try { fn(); } catch (e) {}
      }
      hideTip();

      if (route.view === "home") renderHome(main);
      else if (route.view === "schedule") renderSchedule(main);
      else if (route.view === "speakers") renderSpeakers(main);
      else if (route.view === "speaker") renderSpeakerDetail(main, route.param);
      else if (route.view === "talks") renderTalks(main, route.param);
      else if (route.view === "venue") renderVenue(main);
      else if (route.view === "tickets") renderTickets(main);
      else if (route.view === "badge") renderBadge(main);
      else if (route.view === "contact") renderContact(main);
      else renderNotFound(main);

      updateActiveNav(route);
      setupObservers();

      if (state.scrollAfterRoute) {
        const target = document.getElementById(state.scrollAfterRoute);
        state.scrollAfterRoute = null;
        if (target) target.scrollIntoView({ behavior: state.motionOn ? "smooth" : "auto" });
      } else if (!(route.view === "talks" && route.param)) {
        window.scrollTo(0, 0);
      }

      if (!skipWipe) {
        const h1 = main.querySelector("h1");
        if (h1) h1.focus({ preventScroll: true });
      }
    };

    if (skipWipe) doSwap();
    else playWipe(doSwap);
  }

  function init() {
    initChrome();
    initTrail();
    const initial = parseRoute(window.location.hash);
    currentRouteKey = initial.key;
    mountRoute(initial, true);

    window.addEventListener("hashchange", () => {
      const next = parseRoute(window.location.hash);
      if (next.key === currentRouteKey) return;
      currentRouteKey = next.key;
      mountRoute(next, false);
    });
  }

  return { init };
})();

document.addEventListener("DOMContentLoaded", () => APP.init());
