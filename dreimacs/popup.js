const $ = (id) => document.getElementById(id);
const NEEDED = ["lib/vision_bundle.mjs", "lib/wasm/vision_wasm_internal.js", "lib/wasm/vision_wasm_internal.wasm", "lib/blaze_face_short_range.tflite"];

function render(on) {
  $("enabled").checked = on;
  $("left").className = "side " + (on ? "off" : "on");
  $("right").className = "side " + (on ? "on" : "off");
}

// Kurze Meldung + "Seite neu laden"-Button
function showError() {
  const w = $("warn");
  w.style.display = "none";
  void w.offsetWidth; // Wackel-Animation neu starten
  w.textContent = "⚠️ Video kann nicht geladen werden. Bitte Seite neu laden.";
  const b = document.createElement("button");
  b.textContent = "Seite neu laden";
  b.addEventListener("click", async () => {
    await chrome.storage.local.set({ mpError: "" });
    await chrome.storage.sync.set({ enabled: true });
    chrome.tabs.reload();
    window.close();
  });
  w.appendChild(b);
  w.style.display = "block";
}

async function filesOk() {
  for (const f of NEEDED) {
    try { if (!(await fetch(chrome.runtime.getURL(f))).ok) return false; } catch { return false; }
  }
  return true;
}

chrome.storage.sync.get({ enabled: true }, async (s) => {
  if (s.enabled && !(await filesOk())) { chrome.storage.sync.set({ enabled: false }); render(false); return; }
  render(s.enabled);
});

$("enabled").addEventListener("change", async () => {
  const on = $("enabled").checked;
  if (on) {
    const { mpError } = await chrome.storage.local.get({ mpError: "" });
    if (!(await filesOk()) || mpError) { render(false); showError(); return; }
  }
  $("warn").style.display = "none";
  render(on);
  chrome.storage.sync.set({ enabled: on });
});
