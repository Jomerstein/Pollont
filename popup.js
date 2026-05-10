const detectBtn = document.getElementById("detectBtn");
const roiBtn = document.getElementById("roiBtn");
const syncBtn = document.getElementById("syncBtn");
const statusEl = document.getElementById("status");
const thresholdInput = document.getElementById("thresholdInput");

init().catch((e) => setStatus(`Error inicial: ${e.message}`));

detectBtn.addEventListener("click", async () => {
  await runAction("Detectando pestañas...", async () => {
    const res = await send({ type: "autodetectTabs" });
    setStatus(`OK\nFLOW tab: ${res.flowTabId}\nYouTube tab: ${res.youtubeTabId}`);
  });
});

roiBtn.addEventListener("click", async () => {
  await runAction(
    "Vas a pasar por FLOW y YouTube para dibujar un rectangulo del timer en cada una...",
    async () => {
      await send({ type: "startRoiSetup" });
      setStatus("ROI guardado en FLOW y YouTube.");
    }
  );
});

syncBtn.addEventListener("click", async () => {
  await runAction("Midiendo 5s de cada pestaña y sincronizando...", async () => {
    const res = await send({ type: "syncNow" });
    const r = res.result;

    const lines = [
      `Accion: ${r.action}`,
      `Delta: ${Number(r.deltaMs).toFixed(1)} ms`
    ];

    if (Number.isFinite(r.pausedMs)) {
      lines.push(`Pausa aplicada: ${Number(r.pausedMs).toFixed(1)} ms`);
    }
    if (r.message) {
      lines.push(r.message);
    }

    setStatus(lines.join("\n"));
  });
});

thresholdInput.addEventListener("change", async () => {
  const value = Number(thresholdInput.value);
  if (!Number.isFinite(value) || value < 0) {
    setStatus("Umbral invalido");
    return;
  }

  await runAction("Guardando umbral...", async () => {
    await send({ type: "setThreshold", thresholdMs: value });
    setStatus(`Umbral guardado: ${value} ms`);
  });
});

async function init() {
  const stateRes = await send({ type: "getState" });
  const state = stateRes.state;

  thresholdInput.value = String(state.thresholdMs);

  setStatus(
    [
      "Estado:",
      `FLOW tab: ${state.flowTabId ?? "-"}`,
      `YouTube tab: ${state.youtubeTabId ?? "-"}`,
      `ROI FLOW: ${state.roiFlow ? "si" : "no"}`,
      `ROI YouTube: ${state.roiYoutube ? "si" : "no"}`,
      `Umbral: ${state.thresholdMs} ms`
    ].join("\n")
  );
}

async function runAction(workingText, fn) {
  lockUi(true);
  setStatus(workingText);
  try {
    await fn();
  } catch (error) {
    setStatus(`Error: ${error.message}`);
  } finally {
    lockUi(false);
  }
}

function lockUi(locked) {
  detectBtn.disabled = locked;
  roiBtn.disabled = locked;
  syncBtn.disabled = locked;
  thresholdInput.disabled = locked;
}

function setStatus(text) {
  statusEl.textContent = text;
}

function send(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (!response) {
        reject(new Error("Sin respuesta del background"));
        return;
      }

      if (!response.ok) {
        reject(new Error(response.error || "Error desconocido"));
        return;
      }

      resolve(response);
    });
  });
}