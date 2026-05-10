const STORE_KEYS = {
  flowTabId: "flowTabId",
  youtubeTabId: "youtubeTabId",
  roiFlow: "roiFlow",
  roiYoutube: "roiYoutube",
  thresholdMs: "thresholdMs"
};

const FLOW_HOST = "portal.app.flow.com.ar";
const YT_HOSTS = ["www.youtube.com", "youtube.com", "m.youtube.com"];
const SAMPLE_DURATION_MS = 5000;
const SAMPLE_INTERVAL_MS = 250;
const TAB_SETTLE_MS = 400;
const DEFAULT_THRESHOLD_MS = 50;

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get([STORE_KEYS.thresholdMs]);
  if (typeof data[STORE_KEYS.thresholdMs] !== "number") {
    await chrome.storage.local.set({ [STORE_KEYS.thresholdMs]: DEFAULT_THRESHOLD_MS });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "ocrTimer") {
    return false;
  }

  (async () => {
    try {
      if (message?.type === "autodetectTabs") {
        const result = await autodetectTabs();
        sendResponse({ ok: true, ...result });
        return;
      }

      if (message?.type === "getState") {
        const state = await getState();
        sendResponse({ ok: true, state });
        return;
      }

      if (message?.type === "setThreshold") {
        const threshold = Number(message.thresholdMs);
        if (!Number.isFinite(threshold) || threshold < 0) {
          throw new Error("Threshold invalido");
        }
        await chrome.storage.local.set({ [STORE_KEYS.thresholdMs]: threshold });
        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "startRoiSetup") {
        const state = await getState();
        await ensureTabReady(state.flowTabId);
        await ensureTabReady(state.youtubeTabId);

        await requestRoiSelection(state.flowTabId, "flow");
        await requestRoiSelection(state.youtubeTabId, "youtube");

        sendResponse({ ok: true });
        return;
      }

      if (message?.type === "syncNow") {
        const result = await syncNow();
        sendResponse({ ok: true, result });
        return;
      }

      sendResponse({ ok: false, error: "Mensaje no reconocido" });
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || String(error) });
    }
  })();

  return true;
});

async function getState() {
  const data = await chrome.storage.local.get([
    STORE_KEYS.flowTabId,
    STORE_KEYS.youtubeTabId,
    STORE_KEYS.roiFlow,
    STORE_KEYS.roiYoutube,
    STORE_KEYS.thresholdMs
  ]);

  return {
    flowTabId: data[STORE_KEYS.flowTabId] || null,
    youtubeTabId: data[STORE_KEYS.youtubeTabId] || null,
    roiFlow: data[STORE_KEYS.roiFlow] || null,
    roiYoutube: data[STORE_KEYS.roiYoutube] || null,
    thresholdMs:
      typeof data[STORE_KEYS.thresholdMs] === "number"
        ? data[STORE_KEYS.thresholdMs]
        : DEFAULT_THRESHOLD_MS
  };
}

async function autodetectTabs() {
  const tabs = await chrome.tabs.query({});
  let flowTab = null;
  let youtubeTab = null;

  for (const tab of tabs) {
    if (!tab.url) {
      continue;
    }
    const host = safeHost(tab.url);
    if (!host) {
      continue;
    }
    if (!flowTab && host === FLOW_HOST) {
      flowTab = tab;
      continue;
    }
    if (!youtubeTab && YT_HOSTS.includes(host)) {
      youtubeTab = tab;
    }
  }

  if (!flowTab || !youtubeTab) {
    throw new Error("No encontre ambas pestañas (FLOW + YouTube) abiertas");
  }

  await chrome.storage.local.set({
    [STORE_KEYS.flowTabId]: flowTab.id,
    [STORE_KEYS.youtubeTabId]: youtubeTab.id
  });

  return {
    flowTabId: flowTab.id,
    youtubeTabId: youtubeTab.id
  };
}

async function requestRoiSelection(tabId, role) {
  await chrome.tabs.update(tabId, { active: true });
  await sleep(TAB_SETTLE_MS);

  const response = await chrome.tabs.sendMessage(tabId, {
    type: "selectRoi",
    role
  });

  if (!response?.ok || !response.roi) {
    throw new Error(`No se pudo seleccionar ROI en ${role}`);
  }

  const key = role === "flow" ? STORE_KEYS.roiFlow : STORE_KEYS.roiYoutube;
  await chrome.storage.local.set({ [key]: response.roi });
}

async function syncNow() {
  const state = await getState();

  if (!state.flowTabId || !state.youtubeTabId) {
    throw new Error("Primero detecta las pestañas");
  }
  if (!state.roiFlow || !state.roiYoutube) {
    throw new Error("Primero configura el rectangulo de timer en ambas pestañas");
  }

  await ensureTabReady(state.flowTabId);
  await ensureTabReady(state.youtubeTabId);

  await ensureOffscreenDocument();

  const flowSamples = await captureSamples(state.flowTabId, state.roiFlow, "flow");
  const ytSamples = await captureSamples(state.youtubeTabId, state.roiYoutube, "youtube");

  const flowDelayMs = estimateDelayMs(flowSamples);
  const ytDelayMs = estimateDelayMs(ytSamples);

  if (!Number.isFinite(flowDelayMs) || !Number.isFinite(ytDelayMs)) {
    throw new Error("No pude estimar delays. Revisa ROI y visibilidad del timer");
  }

  const deltaMs = flowDelayMs - ytDelayMs;
  const absDelta = Math.abs(deltaMs);
  const threshold = state.thresholdMs;

  if (absDelta <= threshold) {
    return {
      synced: true,
      action: "none",
      deltaMs,
      thresholdMs: threshold,
      message: "Ya estaban sincronizados dentro del umbral"
    };
  }

  // delta > 0 => FLOW mas atrasado, entonces YouTube esta adelantado.
  if (deltaMs > 0) {
    await pauseFor(state.youtubeTabId, absDelta);
    return {
      synced: true,
      action: "pause_youtube",
      deltaMs,
      pausedMs: absDelta
    };
  }

  await pauseFor(state.flowTabId, absDelta);
  return {
    synced: true,
    action: "pause_flow",
    deltaMs,
    pausedMs: absDelta
  };
}

async function captureSamples(tabId, roi, label) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.windowId) {
    throw new Error(`No pude resolver ventana de ${label}`);
  }

  await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  await sleep(TAB_SETTLE_MS);

  const samples = [];
  const start = Date.now();

  while (Date.now() - start < SAMPLE_DURATION_MS) {
    const capturedAt = Date.now();
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const ocr = await runOcr(dataUrl, roi);

    if (ocr?.ok && Number.isFinite(ocr.seconds)) {
      samples.push({
        capturedAt,
        seconds: ocr.seconds,
        raw: ocr.raw
      });
    }

    await sleep(SAMPLE_INTERVAL_MS);
  }

  if (samples.length < 4) {
    throw new Error(`OCR insuficiente en ${label}. Solo ${samples.length} muestras validas`);
  }

  return samples;
}

function estimateDelayMs(samples) {
  const offsets = samples
    .map((s) => s.capturedAt - s.seconds * 1000)
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);

  if (!offsets.length) {
    return NaN;
  }

  const mid = Math.floor(offsets.length / 2);
  if (offsets.length % 2 === 0) {
    return (offsets[mid - 1] + offsets[mid]) / 2;
  }
  return offsets[mid];
}

async function pauseFor(tabId, ms) {
  await withMediaControl(tabId, "pauseMedia");
  await sleep(ms);
  await withMediaControl(tabId, "playMedia");
}

async function withMediaControl(tabId, type) {
  const result = await chrome.tabs.sendMessage(tabId, { type });
  if (!result?.ok) {
    throw new Error(result?.error || `No se pudo ejecutar ${type}`);
  }
}

async function runOcr(dataUrl, roi) {
  const response = await chrome.runtime.sendMessage({
    type: "ocrTimer",
    dataUrl,
    roi
  });

  if (!response?.ok) {
    return { ok: false };
  }

  return response;
}

async function ensureOffscreenDocument() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL("offscreen.html")]
  });

  if (existing.length > 0) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["DOM_SCRAPING"],
    justification: "OCR local de capturas para leer timer de partido"
  });
}

async function ensureTabReady(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab || !tab.id) {
    throw new Error(`Pestaña ${tabId} no disponible`);
  }
}

function safeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}