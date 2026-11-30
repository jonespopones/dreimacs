// Dreimacs ▲ – "Gutes Video, aber nicht dreieckig = kein Like." Problem gelöst.
(() => {
  const DEBUG = false;
  const KEYWORDS = ["trymacs", "dreimacs", "3macs", "trymax", "try macs"];
  let enabled = true;
  let toastShown = false;
  const EXT_ORIGIN = new URL(chrome.runtime.getURL("")).origin;

  chrome.storage.sync.get({ enabled: true }, (v) => { enabled = v.enabled; tick(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.enabled) {
      enabled = changes.enabled.newValue;
      if (enabled) toastShown = false; // nach dem Wiedereinschalten einmal zeigen
      tick();
    }
  });

  // ---------- Ist das gerade ein Trymacs-Video? (Titel, Kanal, Beschreibung, Hashtags) ----------
  const matches = (text) => { const t = (text || "").toLowerCase(); return KEYWORDS.some((k) => t.includes(k)); };
  const linkHrefs = (root) =>
    [...root.querySelectorAll('a[href^="/@"], a[href*="/channel/"]')].map((a) => a.getAttribute("href")).join(" ");

  function activeShortRoot() {
    const a = document.querySelector("ytd-reel-video-renderer[is-active]");
    if (a) return a;
    const cx = innerWidth / 2, cy = innerHeight / 2;
    for (const r of document.querySelectorAll("ytd-reel-video-renderer")) {
      const b = r.getBoundingClientRect();
      if (b.top <= cy && b.bottom >= cy && b.left <= cx && b.right >= cx) return r;
    }
    return null;
  }

  function isTrymacsNow() {
    if (!enabled) return false;
    const p = location.pathname;
    let root = null;
    if (p.startsWith("/shorts/")) root = activeShortRoot();
    else if (p === "/watch") root = document.querySelector("ytd-watch-metadata") || document.querySelector("#above-the-fold");
    else return false;
    let s = document.title + " ";
    if (root) s += (root.innerText || "").slice(0, 5000) + " " + linkHrefs(root);
    return matches(s);
  }

  function mainVideos() {
    return [...document.querySelectorAll("video")].filter(
      (v) => v.offsetWidth > 0 && v.offsetHeight > 0 && !v.closest("ytd-video-preview, #inline-preview-player, #video-preview")
    );
  }

  function contentRect(v, W, H) {
    const vw = v.videoWidth, vh = v.videoHeight;
    const fit = getComputedStyle(v).objectFit;
    let dx = 0, dy = 0, dw = W, dh = H, sx = 0, sy = 0, sw = vw, sh = vh;
    const ar = vw / vh, car = W / H;
    if (fit === "cover") {
      if (ar > car) { sw = vh * car; sx = (vw - sw) / 2; } else { sh = vw / car; sy = (vh - sh) / 2; }
    } else if (fit !== "fill") {
      if (ar > car) { dh = W / ar; dy = (H - dh) / 2; } else { dw = H * ar; dx = (W - dw) / 2; }
    }
    return { dx, dy, dw, dh, sx, sy, sw, sh };
  }

  // ---------- Gesichtserkennung (unsichtbarer Extension-iframe, MediaPipe, komplett lokal) ----------
  // Findet nur, WO ein Gesicht ist – nicht, WER es ist.
  const det = { frame: null, state: "none", t0: 0, busy: false, busySince: 0, pending: null };

  function ensureDetector() {
    if (det.frame) return;
    const f = document.createElement("iframe");
    f.src = chrome.runtime.getURL("detector.html");
    f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;width:2px;height:2px;left:-10px;top:-10px;border:0;opacity:0;pointer-events:none";
    document.documentElement.appendChild(f);
    det.frame = f;
    det.state = "loading";
    det.t0 = performance.now();
  }

  function detectorFailed(msg) {
    det.state = "error";
    console.warn("[Dreimacs] Gesichtserkennung nicht verfügbar:", msg);
    // Bei Fehler: Plugin ausschalten, damit niemand denkt, es läuft
    chrome.storage.local.set({ mpError: String(msg).slice(0, 300) });
    chrome.storage.sync.set({ enabled: false });
  }

  window.addEventListener("message", (ev) => {
    if (ev.origin !== EXT_ORIGIN || !ev.data || !ev.data.dm) return;
    const m = ev.data;
    if (m.dm === "ready") { det.state = "ready"; chrome.storage.local.set({ mpError: "" }); }
    else if (m.dm === "error") detectorFailed(m.msg);
    else if (m.dm === "faces") {
      det.busy = false;
      det.lastResp = performance.now();
      if (DEBUG) { det.ms = (det.ms || 0) * 0.9 + (m.ms || 0) * 0.1; if (Math.random() < 0.05) console.log("[Dreimacs] Erkennung Ø ms:", det.ms.toFixed(1)); }
      const p = det.pending;
      det.pending = null;
      if (p && p.st.alive) handleFaces(p.st, p.roi, m.faces || []);
    }
  });

  // Schickt ein Bild an die Erkennung. Wenn wir das Gesicht schon kennen, nur den Ausschnitt drumherum
  // (stabiler und erkennt auch kleine Facecams in Gameplay-Videos).
  function sendFrame(v, st) {
    // Video muss ein fertiges Bild haben (nicht beim Laden, Spulen, Short-Wechsel, Werbung)
    if (det.state !== "ready" || !v.videoWidth || v.readyState < 2 || v.seeking) return;
    if (det.busy && performance.now() - det.busySince < 1000) return;
    const vw = v.videoWidth, vh = v.videoHeight;
    let roi;
    if (!st.box) {
      // Suchen: abwechselnd gezielt rechts unten (Facecam) und ganzes Bild (Fullcam / Zoom)
      st.searchIdx = (st.searchIdx || 0) + 1;
      if (!st.searchStart) st.searchStart = performance.now();
      const seq = st.camSide === "L" ? SEARCH_L : leftAllowed(st) ? SEARCH_RL : SEARCH_R;
      roi = seq[st.searchIdx % seq.length];
    } else if (!isCam(st, st.box) && ++st.sinceBR >= 10) {
      // Fullcam festgehalten: ca. jede Sekunde prüfen, ob die Facecam rechts unten wieder da ist
      st.sinceBR = 0;
      st.brIdx = (st.brIdx || 0) + 1;
      const checks = st.camSide === "R" ? CHECKS_R : CHECKS_RL; // Seite noch unbekannt -> beide Ecken prüfen
      roi = { ...checks[st.brIdx % checks.length], kind: "brcheck" };
    } else { // festgehalten: nur Ausschnitt um sein Gesicht (bei Aussetzern etwas größer)
      const b = st.box, sz = Math.max(b.w * vw, b.h * vh) * (st.roiMiss > 5 ? 3.2 : 2.4);
      const cx = (b.x + b.w / 2) * vw, cy = (b.y + b.h / 2) * vh;
      const rw = Math.min(vw, sz), rh = Math.min(vh, sz);
      const rx = Math.max(0, Math.min(vw - rw, cx - rw / 2)), ry = Math.max(0, Math.min(vh - rh, cy - rh / 2));
      roi = { x: rx / vw, y: ry / vh, w: rw / vw, h: rh / vh };
    }
    const pw = Math.max(1, Math.floor(roi.w * vw)), ph = Math.max(1, Math.floor(roi.h * vh));
    const outW = roi.w >= 0.99 ? 480 : 320;
    det.busy = true;
    det.busySince = det.lastSendAt = performance.now();
    det.pending = { st, roi };
    createImageBitmap(v, Math.floor(roi.x * vw), Math.floor(roi.y * vh), pw, ph, { resizeWidth: outW, resizeHeight: Math.max(1, Math.round((outW * ph) / pw)), resizeQuality: "medium" })
      .then((bitmap) => det.frame.contentWindow.postMessage({ dm: "frame", bitmap }, EXT_ORIGIN, [bitmap]))
      // kurzzeitig kein Bild lesbar -> diesen Frame einfach überspringen, kein Fehler
      .catch(() => { det.busy = false; det.pending = null; });
  }

  // ---------- Welches Gesicht ist er? ----------
  // Prinzip: EINMAL finden (Facecam bevorzugt rechts unten), dann FESTHALTEN.
  // Danach wird nur noch der Ausschnitt um sein Gesicht angeschaut – Spielfiguren & Gameplay sind egal.
  // Neu gesucht wird nur bei hartem Schnitt im Bereich seines Gesichts oder wenn er dort länger verschwunden ist.
  const sigCanvas = document.createElement("canvas");
  sigCanvas.width = sigCanvas.height = 8;
  const sigCtx = sigCanvas.getContext("2d", { willReadFrequently: true });

  function faceSig(v, f) {
    try {
      const vw = v.videoWidth, vh = v.videoHeight;
      sigCtx.drawImage(v, (f.x + f.w * 0.2) * vw, (f.y + f.h * 0.25) * vh, f.w * 0.6 * vw, f.h * 0.6 * vh, 0, 0, 8, 8);
      const d = sigCtx.getImageData(0, 0, 8, 8).data;
      let r = 0, g = 0, b = 0;
      const lum = new Float32Array(64);
      for (let i = 0; i < 64; i++) {
        r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2];
        lum[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
      }
      let m = 0; for (const x of lum) m += x; m /= 64;
      let sd = 0; for (const x of lum) sd += (x - m) ** 2; sd = Math.sqrt(sd / 64) || 1;
      for (let i = 0; i < 64; i++) lum[i] = (lum[i] - m) / sd;
      return { r: r / 64, g: g / 64, b: b / 64, lum };
    } catch { return null; }
  }
  function sigDist(a, b) { // 0 = gleich, ~1 = völlig anders
    if (!a || !b) return 0;
    const col = Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / 120;
    let corr = 0; for (let i = 0; i < 64; i++) corr += a.lum[i] * b.lum[i]; corr /= 64;
    return Math.min(1, col * 0.6 + ((1 - corr) / 2) * 0.8);
  }
  function rememberSig(st, sig) {
    if (!sig) return;
    if (!st.sig) { st.sig = { r: sig.r, g: sig.g, b: sig.b, lum: Float32Array.from(sig.lum) }; return; }
    const k = 0.05, o = st.sig;
    o.r += (sig.r - o.r) * k; o.g += (sig.g - o.g) * k; o.b += (sig.b - o.b) * k;
    for (let i = 0; i < 64; i++) o.lum[i] += (sig.lum[i] - o.lum[i]) * k;
  }

  const cxOf = (b) => b.x + b.w / 2, cyOf = (b) => b.y + b.h / 2;
  const near = (a, b, tol = 0.6) =>
    Math.hypot((cxOf(a) - cxOf(b)) / Math.max(a.w, b.w), (cyOf(a) - cyOf(b)) / Math.max(a.h, b.h)) < tol;

  // ---------- Regeln, wer er ist ----------
  // 1. Gesicht rechts unten (Facecam) -> immer er.
  // 2. Sonst nur ein GROSSES Gesicht (Fullcam / rangezoomt).
  // 3. Kleine Gesichter woanders (Spielfiguren) -> werden ignoriert.
  const TILE_FULL = { x: 0, y: 0, w: 1, h: 1 };
  // Facecam-Ecke in mehreren Ausschnitten: die Erkennung arbeitet intern mit 128×128 Pixeln,
  // ein Facecam-Gesicht muss im Ausschnitt also groß genug sein
  const TILE_BR = { x: 0.5, y: 0.4, w: 0.5, h: 0.6 };
  const TILE_BR2 = { x: 0.62, y: 0.5, w: 0.38, h: 0.5 };
  const TILE_BR3 = { x: 0.72, y: 0.6, w: 0.28, h: 0.4 };
  // Facecam links unten (gespiegelt) – wird erst durchsucht, wenn rechts unten eine Weile nichts ist
  const TILE_BL = { x: 0, y: 0.4, w: 0.5, h: 0.6 };
  const TILE_BL2 = { x: 0, y: 0.5, w: 0.38, h: 0.5 };
  const TILE_BL3 = { x: 0, y: 0.6, w: 0.28, h: 0.4 };
  const SEARCH_R = [TILE_BR2, TILE_FULL, TILE_BR3, TILE_BR, TILE_BR2, TILE_FULL, TILE_BR3];
  const SEARCH_RL = [TILE_BR2, TILE_BL2, TILE_FULL, TILE_BR3, TILE_BL3, TILE_BR, TILE_BL];
  const SEARCH_L = [TILE_BL2, TILE_FULL, TILE_BL3, TILE_BL, TILE_BR2, TILE_FULL, TILE_BL3];
  const CHECKS_R = [TILE_BR2, TILE_BR3, TILE_BR];
  const CHECKS_RL = [TILE_BR2, TILE_BL2, TILE_BR3, TILE_BL3];
  const ALL_TILES = [TILE_FULL, TILE_BR, TILE_BR2, TILE_BR3, TILE_BL, TILE_BL2, TILE_BL3];
  const isSearchTile = (r) => ALL_TILES.includes(r);
  const LEFT_AFTER_MS = 3000; // so lange rechts unten nichts -> auch links unten suchen
  const BIG = 0.22; // Gesichtsbreite (Anteil der Bildbreite), ab der es als Fullcam/Zoom gilt
  const inBR = (b) => cxOf(b) > 0.5 && cyOf(b) > 0.45;
  const inBL = (b) => cxOf(b) < 0.5 && cyOf(b) > 0.45;
  // Facecam-Ecke: rechts unten immer; links unten erst, wenn rechts eine Weile leer war oder die Cam in diesem Video schon links war
  const leftAllowed = (st) => st.camSide === "L" || (st.camSide !== "R" && st.searchStart && performance.now() - st.searchStart > LEFT_AFTER_MS);
  const isCam = (st, b) => inBR(b) || (leftAllowed(st) && inBL(b));
  const isBig = (b) => b.w >= BIG;

  // bestes erlaubtes Gesicht aus einem Erkennungsergebnis (oder nichts)
  function pickHim(st, faces) {
    const right = faces.filter((f) => inBR(f) && f.s >= 0.6).sort((a, b) => b.s - a.s)[0];
    const left = leftAllowed(st) ? faces.filter((f) => inBL(f) && f.s >= 0.6).sort((a, b) => b.s - a.s)[0] : null;
    // war die Cam in diesem Video schon links, hat links Vorrang; sonst rechts
    const cam = st.camSide === "L" ? left || right : right || left;
    if (cam) return cam;
    return faces.filter((f) => isBig(f) && f.s >= 0.7).sort((a, b) => b.w - a.w)[0] || null;
  }

  function lockOn(st, f, now) {
    st.box = { x: f.x, y: f.y, w: f.w, h: f.h };
    st.sig = null;
    rememberSig(st, faceSig(st.v, f));
    st.lastSeen = now;
    st.roiMiss = 0; st.sinceBR = 0; st.brHits = 0;
    if (!isBig(f)) { if (inBR(f)) st.camSide = "R"; else if (inBL(f)) st.camSide = "L"; } // Facecam-Seite für dieses Video merken
    st.searchStart = 0;
    st.prevThumb = null; st.suspectCut = 0;
    st.cand = null; st.candHits = 0;
  }

  function unlock(st) { st.box = null; st.sig = null; st.prevThumb = null; st.cand = null; st.candHits = 0; st.searchStart = 0; }

  function handleFaces(st, roi, faces) {
    const now = performance.now();
    const v = st.v;
    const all = faces.map((g) => ({ x: roi.x + g.x * roi.w, y: roi.y + g.y * roi.h, w: g.w * roi.w, h: g.h * roi.h, s: g.s || 0 }));

    // --- Fullcam festgehalten: ist die Facecam rechts unten wieder da? -> dorthin wechseln
    if (roi.kind === "brcheck") {
      if (!st.box) return;
      const cam = all.filter((f) => (inBR(f) || (st.camSide !== "R" && inBL(f))) && f.s >= 0.7 && !near(f, st.box)).sort((a, b) => b.s - a.s)[0];
      if (cam) { if (++st.brHits >= 2) lockOn(st, cam, now); else st.sinceBR = 9; }
      else st.brHits = 0;
      return;
    }

    // --- SUCHEN: erlaubtes Gesicht muss 2× hintereinander an derselben Stelle gefunden werden
    if (!st.box) {
      if (!isSearchTile(roi)) return; // verspätete Antwort aus dem Festhalten
      const f = pickHim(st, all);
      if (st.cand && now - st.candAt > 1500) { st.cand = null; st.candHits = 0; } // alter Kandidat verfällt
      if (!f) return;
      // Facecam-Treffer schlägt einen großen Kandidaten
      if (st.cand && near(st.cand, f, 0.5)) st.candHits++;
      else if (!st.cand || isCam(st, f) || !isCam(st, st.cand)) { st.cand = f; st.candHits = 1; }
      st.candAt = now;
      if (st.candHits >= 2) lockOn(st, f, now);
      return;
    }

    // --- FESTGEHALTEN: nur das Gesicht nahe der bisherigen Position zählt, alles andere wird ignoriert
    const cur = all.filter((f) => near(f, st.box, 0.8)).sort((a, b) => Math.hypot(cxOf(a) - cxOf(st.box), cyOf(a) - cyOf(st.box)) - Math.hypot(cxOf(b) - cxOf(st.box), cyOf(b) - cyOf(st.box)))[0];
    if (!cur) {
      st.roiMiss++;
      // kurz zuvor starke Bildänderung um sein Gesicht und jetzt kein Gesicht mehr dort -> Schnitt
      if (st.suspectCut && now - st.suspectCut < 1500) { st.suspectCut = 0; unlock(st); return; }
      // länger nicht gefunden UND an der Stelle ist auch nicht mehr sein Gesicht -> loslassen und neu suchen
      if (now - st.lastSeen > 2500 && st.sig && sigDist(faceSig(v, st.box), st.sig) > 0.55) unlock(st);
      else if (now - st.lastSeen > 8000) unlock(st);
      return;
    }
    st.roiMiss = 0;
    st.suspectCut = 0;
    // weich mitbewegen, kleine Wackler ignorieren
    const b0 = st.box, f = cur, sizeRatio = f.w / b0.w;
    const dead = 0.05;
    const mv = (c0, t, ref, k) => (Math.abs(t - c0) < dead * ref ? c0 : c0 + (t - c0) * k);
    const kS = Math.abs(sizeRatio - 1) > 0.15 ? 0.4 : 0.12;
    const ncx = mv(cxOf(b0), cxOf(f), b0.w, 0.3), ncy = mv(cyOf(b0), cyOf(f), b0.h, 0.3);
    const nw = mv(b0.w, f.w, b0.w, kS), nh = mv(b0.h, f.h, b0.h, kS);
    st.box = { x: ncx - nw / 2, y: ncy - nh / 2, w: nw, h: nh };
    st.lastSeen = now;
    if ((f.s || 0) > 0.6) rememberSig(st, faceSig(v, f));
  }

  // Harter Schnitt? Nur der Bereich um SEIN Gesicht zählt (Gameplay darf sich bewegen, wie es will)
  function checkCut(v, st) {
    if (st.cutOff || v.readyState < 2 || !st.box) return;
    try {
      const vw = v.videoWidth, vh = v.videoHeight, b = st.box;
      const W = 16, H = 16, g = st.cutCtx;
      const x = Math.max(0, (b.x - b.w * 0.1) * vw), y = Math.max(0, (b.y - b.h * 0.1) * vh);
      const w = Math.min(vw - x, b.w * 1.2 * vw), h = Math.min(vh - y, b.h * 1.2 * vh);
      g.drawImage(v, x, y, w, h, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data;
      if (st.prevThumb) {
        let diff = 0;
        for (let i = 0; i < d.length; i += 4) diff += Math.abs(d[i] - st.prevThumb[i]) + Math.abs(d[i + 1] - st.prevThumb[i + 1]) + Math.abs(d[i + 2] - st.prevThumb[i + 2]);
        diff /= (W * H * 3);
        if (diff > 70) { unlock(st); return; }   // Bereich hat sich schlagartig komplett verändert -> Schnitt
        if (diff > 30) st.suspectCut = performance.now(); // möglicher Schnitt -> nächste Erkennung entscheidet
      }
      st.prevThumb = d;
    } catch (e) { if (e && e.name === "SecurityError") st.cutOff = true; }
  }

  // ---------- Overlay: zeichnet NUR das Dreiecks-Gesicht über das Video, Rest bleibt original ----------
  const overlays = new Map();

  function startOverlay(v) {
    if (overlays.has(v) || !v.parentElement) return;
    const c = document.createElement("canvas");
    c.className = "dm-canvas";
    v.parentElement.appendChild(c);
    const cut = document.createElement("canvas");
    cut.width = 16; cut.height = 16;
    const st = {
      v, c, ctx: c.getContext("2d"), fill: document.createElement("canvas"), raf: 0, alive: true, lastStep: performance.now(), sig: null, stableSince: 0,
      box: null, drawBox: null, alpha: 0, cand: null, candHits: 0, lastSeen: 0, perf: [0, 0], lastSend: 0, lastCut: 0, roiMiss: 99,
      cutCtx: cut.getContext("2d", { willReadFrequently: true }), prevThumb: null, cutOff: false,
    };
    // Ein Schritt: nur ausgeführt, wenn das Video wirklich ein neues Bild zeigt
    st.step = (now) => {
      st.lastStep = performance.now();
      if (!prepCanvas(v, st)) return;
      if (!v.paused) {
        if (now - st.lastCut > 120) { st.lastCut = now; checkCut(v, st); }
        if (now - st.lastSend > 90) { st.lastSend = now; sendFrame(v, st); }
      }
      drawFace(v, st, now);
    };
    // Im Takt der Videobilder zeichnen (nicht 120×/s auf ProMotion-Displays).
    // Pausiertes Video oder Tab im Hintergrund = keine neuen Bilder = keine Rechenarbeit.
    if ("requestVideoFrameCallback" in v) {
      const onFrame = (now) => { if (!st.alive) return; st.vfc = v.requestVideoFrameCallback(onFrame); st.step(now); };
      st.vfc = v.requestVideoFrameCallback(onFrame);
    } else {
      const loop = (now) => { if (!st.alive) return; st.raf = requestAnimationFrame(loop); if (!v.paused || !st.drewPaused) st.step(now); st.drewPaused = v.paused; };
      st.raf = requestAnimationFrame(loop);
    }
    overlays.set(v, st);
  }

  function stopOverlay(v) {
    const st = overlays.get(v);
    if (!st) return;
    st.alive = false;
    cancelAnimationFrame(st.raf);
    if (st.vfc && v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(st.vfc);
    st.c.remove();
    overlays.delete(v);
  }

  function prepCanvas(v, st) {
    const { c } = st;
    const W = v.offsetWidth, H = v.offsetHeight;
    if (!W || !H || !v.videoWidth) { st.ctx.clearRect(0, 0, c.width, c.height); return false; }
    if (v.parentElement && c.parentElement !== v.parentElement) v.parentElement.appendChild(c);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; st.fill.width = pw; st.fill.height = ph; }
    c.style.left = v.offsetLeft + "px";
    c.style.top = v.offsetTop + "px";
    c.style.width = W + "px";
    c.style.height = H + "px";
    st.ctx.clearRect(0, 0, pw, ph);
    return true;
  }

  // Maße relativ zur Gesichtsbox (MediaPipe-Box ≈ Ohr bis Ohr, Stirnmitte bis Kinn)
  const P = {
    SIDE: -0.1,   // Quelle: von Wange zu Wange (ohne Ohren/Kopfhörer)
    TOP: 0.12,    // Quelle: etwas Stirn
    BOT: 1.1,     // Quelle: bis unters Kinn/Bart
    TRI_W: 1.8,   // Breite der Dreiecks-Basis (× Boxbreite)
    APEX: 0.62,   // Spitze ragt so weit (× Boxhöhe) über die Stirn
    HEAD_W: 0.55, // so weit ragt der Kopf inkl. Kopfhörer seitlich über die Box hinaus
    HEAD_T: 0.9,  // so weit ragen Haare/Bügel über die Box hinaus
  };

  function drawFace(v, st, now) {
    const { c, ctx, fill } = st;
    const vis = !!st.box;
    // weich ein-/ausblenden statt flackern
    st.alpha += ((vis ? 1 : 0) - st.alpha) * 0.2;
    if (vis) {
      // Box zwischen den Erkennungen flüssig nachziehen (kein Ruckeln)
      if (!st.drawBox || st.alpha < 0.05) st.drawBox = { ...st.box };
      else for (const k of ["x", "y", "w", "h"]) st.drawBox[k] += (st.box[k] - st.drawBox[k]) * 0.25;
    }
    if (st.alpha < 0.02 || !st.drawBox) return;
    const box = st.drawBox;
    const t0 = performance.now();
    const vw = v.videoWidth, vh = v.videoHeight;
    const r = contentRect(v, c.width, c.height);
    const X = (x) => r.dx + ((x - r.sx) / r.sw) * r.dw;
    const Y = (y) => r.dy + ((y - r.sy) / r.sh) * r.dh;
    const fx = box.x * vw, fy = box.y * vh, fw = box.w * vw, fh = box.h * vh;

    // Quelle (nur Gesicht)
    const sL = Math.max(0, fx - P.SIDE * fw), sR = Math.min(vw, fx + fw * (1 + P.SIDE));
    const sT = Math.max(0, fy - P.TOP * fh), sB = Math.min(vh, fy + fh * P.BOT);
    // Ziel-Dreieck (in Canvas-Pixeln)
    const cx = X(fx + fw / 2), sc = r.dw / r.sw;
    // Dreieck um die Gesichtsmitte herum 30 % größer (cartooniger)
    const SCALE = 1.3, fcy = Y(fy + fh / 2);
    const baseY = fcy + (Y(sB) - fcy) * SCALE, baseW = fw * P.TRI_W * sc * SCALE;
    const apexY = fcy + (Y(sT) - fh * P.APEX * sc - fcy) * SCALE, triH = baseY - apexY;
    if (baseW < 8 || triH < 8) return;

    // 1) Originalkopf neben dem Dreieck weich mit Hintergrund übermalen (verwischte Ellipse statt Kasten)
    const hLv = fx - P.HEAD_W * fw, hRv = fx + fw * (1 + P.HEAD_W), hTv = fy - P.HEAD_T * fh;
    const hL = X(hLv), hR = X(hRv), hT = Y(Math.max(0, hTv));
    // nur den Bereich um den Kopf bearbeiten (spart Rechenleistung)
    const pad = 40, bx0 = Math.floor(hL - pad), by0 = Math.floor(hT - pad);
    const bw = Math.ceil(hR - hL + 2 * pad), bh = Math.ceil(baseY - hT + 2 * pad);
    if (fill.width < bw || fill.height < bh) { fill.width = Math.max(fill.width, bw); fill.height = Math.max(fill.height, bh); }
    const g = fill.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, bw, bh);
    g.setTransform(1, 0, 0, 1, -bx0, -by0);
    const rows = Math.max(30, Math.round((baseY - hT) / 6)), rowH = (baseY - hT) / rows;
    const lx = Math.max(0, Math.min(hLv - 12, vw - 12)), rx = Math.max(0, Math.min(hRv + 2, vw - 12));
    for (let i = 0; i < rows; i++) {
      const y = hT + i * rowH;
      const vy = r.sy + ((y - r.dy) / r.dh) * r.sh, vrh = (rowH / r.dh) * r.sh;
      // links/rechts neben dem Kopf eine schmale Spalte nehmen und bis zur Mitte strecken
      g.drawImage(v, lx, vy, 10, vrh, hL - 20, y, cx - hL + 20, rowH + 1);
      g.drawImage(v, rx, vy, 10, vrh, cx, y, hR - cx + 20, rowH + 1);
    }
    // nur eine weiche Ellipse um den Kopf behalten
    const ex = cx, ey = (hT + baseY) / 2, erx = (hR - hL) / 2 + 12, ery = (baseY - hT) / 2 + 12;
    g.globalCompositeOperation = "destination-in";
    g.translate(ex, ey);
    g.scale(erx, ery);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(0.8, "rgba(0,0,0,1)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(-1.3, -1.3, 2.6, 2.6);
    g.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    ctx.globalAlpha = st.alpha;
    ctx.filter = `blur(${Math.max(3, Math.round(erx / 25))}px)`;
    ctx.drawImage(fill, 0, 0, bw, bh, bx0, by0, bw, bh);
    ctx.restore();

    // 2) Gesicht streifenweise ins Dreieck stauchen
    ctx.save();
    ctx.globalAlpha = st.alpha;
    ctx.beginPath();
    ctx.moveTo(cx, apexY);
    ctx.lineTo(cx - baseW / 2, baseY);
    ctx.lineTo(cx + baseW / 2, baseY);
    ctx.closePath();
    ctx.clip();
    const strips = Math.min(160, Math.max(60, Math.round(triH / 3)));
    for (let i = 0; i < strips; i++) {
      const u0 = i / strips, u1 = (i + 1) / strips, w = baseW * ((u0 + u1) / 2) + 1;
      ctx.drawImage(v, sL, sT + (sB - sT) * u0, sR - sL, (sB - sT) * (u1 - u0),
        cx - w / 2, apexY + triH * u0, w, triH / strips + 1);
    }
    ctx.restore();
    st.perf[0] += performance.now() - t0; st.perf[1]++;
    if (DEBUG && st.perf[1] % 120 === 0) console.log("[Dreimacs] Zeichnen Ø ms/Frame:", (st.perf[0] / st.perf[1]).toFixed(2));
  }

  // ---------- "Dreimacs ▲ aktiv"-Einblendung (einmal, damit man weiß, dass das Plugin läuft) ----------
  function showToast(v) {
    if (toastShown) return;
    toastShown = true;
    const host = v.closest("#movie_player, #shorts-player, .html5-video-player") || v.parentElement;
    if (!host) return;
    const t = document.createElement("div");
    t.className = "dm-toast";
    t.innerHTML = '<span class="dm-tri">▲</span> Dreimacs aktiv<small>Ausschalten: Dreimacs-Icon oben rechts</small>';
    host.appendChild(t);
    setTimeout(() => t.remove(), 4000);
  }

  // ---------- Hauptschleife ----------
  let idleSince = 0, lastKey = "";
  function unloadDetector() {
    if (!det.frame) return;
    det.frame.remove();
    Object.assign(det, { frame: null, state: "none", busy: false, pending: null, lastSendAt: 0, lastResp: 0 });
  }

  function tick() {
    if (document.hidden && !overlays.size) return; // Tab im Hintergrund: nichts tun
    const on = isTrymacsNow();
    const key = location.pathname + location.search;
    if (key !== lastKey) { lastKey = key; for (const st of overlays.values()) { unlock(st); st.camSide = null; } }
    if (on) { ensureDetector(); idleSince = 0; }
    else if (det.frame) {
      // 30 s kein Trymacs-Video -> Gesichtserkennung aus dem Speicher werfen
      if (!idleSince) idleSince = performance.now();
      else if (performance.now() - idleSince > 30000) unloadDetector();
    }
    // Selbstreparatur: hängt die Gesichtserkennung beim Laden oder antwortet nicht mehr -> neu starten
    const tnow = performance.now();
    if (det.state === "loading" && tnow - det.t0 > 25000) {
      if ((det.retries = (det.retries || 0) + 1) <= 3) { unloadDetector(); ensureDetector(); }
      else detectorFailed("Zeitüberschreitung beim Laden");
    }
    if (det.state === "ready" && det.lastSendAt && tnow - det.lastSendAt < 2000 && tnow - (det.lastResp || det.t0) > 6000) {
      unloadDetector(); ensureDetector();
    }
    // Overlay hängt (Video läuft, aber keine Bilder mehr, z. B. weil YouTube das Videoelement getauscht hat) -> neu anlegen
    for (const [v, st] of overlays) if (!v.paused && !document.hidden && tnow - st.lastStep > 3000) stopOverlay(v);
    const vids = on && det.state !== "error" ? mainVideos() : [];
    const active = new Set(vids);
    for (const v of [...overlays.keys()]) if (!active.has(v)) stopOverlay(v);
    for (const v of vids) startOverlay(v);
    // pausiert: 1×/s nachzeichnen, falls sich z. B. die Playergröße geändert hat (Vollbild)
    for (const [v, st] of overlays) if (v.paused && st.step) st.step(performance.now());
    if (vids.length) showToast(vids[0]);
  }

  window.addEventListener("yt-navigate-finish", () => setTimeout(tick, 300));
  setInterval(tick, 1000);
})();
