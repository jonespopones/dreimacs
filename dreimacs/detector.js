// Läuft im unsichtbaren iframe. Findet nur die Position von Gesichtern im Bild (MediaPipe, komplett lokal).

// MediaPipe schreibt beim Start interne Debug-/Status-Meldungen in die Konsole.
// Chrome zeigt die im Extension-Manager als "Fehler" an, obwohl alles funktioniert -> hier stumm schalten.
// Echte Fehler gehen weiterhin per Nachricht an die Extension.
for (const k of ["log", "info", "debug", "warn", "error", "trace"]) console[k] = () => {};
const post = (m) => parent.postMessage(m, "*");
let detector = null;
let lastTs = 0;

(async () => {
  try {
    const { FaceDetector } = await import("./lib/vision_bundle.mjs");
    // Dateien direkt angeben (statt FilesetResolver), sonst sucht MediaPipe evtl. eine "nosimd"-Variante
    const files = {
      wasmLoaderPath: new URL("lib/wasm/vision_wasm_internal.js", location.href).href,
      wasmBinaryPath: new URL("lib/wasm/vision_wasm_internal.wasm", location.href).href,
    };
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: new URL("lib/blaze_face_short_range.tflite", location.href).href, delegate },
      runningMode: "IMAGE", // jedes Bild einzeln (wir schicken abwechselnd Ganzbild und Ausschnitte)
      minDetectionConfidence: 0.3,
    });
    // Prozessor statt Grafikchip: bei den kleinen Ausschnitten genauso schnell, ohne GPU-Warnungen
    try { detector = await FaceDetector.createFromOptions(files, opts("CPU")); }
    catch { detector = await FaceDetector.createFromOptions(files, opts("GPU")); }
    post({ dm: "ready" });
  } catch (e) {
    post({ dm: "error", msg: e && e.message ? e.message : (e && e.type ? "Ladefehler (" + e.type + ")" : String(e)) });
  }
})();

addEventListener("message", (ev) => {
  const m = ev.data;
  if (!m || m.dm !== "frame" || !m.bitmap) return;
  const bmp = m.bitmap;
  if (!detector) { bmp.close(); return; }
  let faces = [];
  try {
    let ts = performance.now();
    if (ts <= lastTs) ts = lastTs + 1;
    lastTs = ts;
    const t0 = performance.now();
    const res = detector.detect(bmp);
    var ms = performance.now() - t0;
    const W = bmp.width, H = bmp.height;
    faces = res.detections.map((d) => {
      const b = d.boundingBox;
      return { x: b.originX / W, y: b.originY / H, w: b.width / W, h: b.height / H, s: (d.categories && d.categories[0] && d.categories[0].score) || 0.5 };
    });
  } catch (e) { /* Frame überspringen */ }
  bmp.close();
  post({ dm: "faces", id: m.id, faces, ms: typeof ms === "number" ? ms : 0 });
});
