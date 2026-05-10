let workerPromise = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type !== "ocrTimer") {
        sendResponse({ ok: false, error: "Mensaje no soportado" });
        return;
      }

      const result = await ocrTimer(message.dataUrl, message.roi);
      sendResponse(result);
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || String(error) });
    }
  })();

  return true;
});

async function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker();
  }
  return workerPromise;
}

async function createWorker() {
  const worker = await Tesseract.createWorker("eng", 1, {
    workerPath: chrome.runtime.getURL("node_modules/tesseract.js/dist/worker.min.js"),
    corePath: chrome.runtime.getURL("node_modules/tesseract.js-core")
  });

  await worker.setParameters({
    tessedit_pageseg_mode: "7",
    tessedit_char_whitelist: "0123456789:"
  });

  return worker;
}

async function ocrTimer(dataUrl, roi) {
  const prepared = await cropAndPreprocess(dataUrl, roi);
  const worker = await getWorker();
  const out = await worker.recognize(prepared);

  const raw = (out?.data?.text || "").replace(/\s+/g, "").trim();
  const seconds = parseTimerToSeconds(raw);

  if (!Number.isFinite(seconds)) {
    return { ok: false, raw };
  }

  return { ok: true, raw, seconds };
}

async function cropAndPreprocess(dataUrl, roi) {
  const image = await loadImage(dataUrl);
  const fullW = image.naturalWidth || image.width;
  const fullH = image.naturalHeight || image.height;

  const x = clamp(Math.round(roi.x * fullW), 0, fullW - 1);
  const y = clamp(Math.round(roi.y * fullH), 0, fullH - 1);
  const w = clamp(Math.round(roi.width * fullW), 1, fullW - x);
  const h = clamp(Math.round(roi.height * fullH), 1, fullH - y);

  const srcCanvas = new OffscreenCanvas(w, h);
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  srcCtx.drawImage(image, x, y, w, h, 0, 0, w, h);

  const scale = 3;
  const outCanvas = new OffscreenCanvas(w * scale, h * scale);
  const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
  outCtx.imageSmoothingEnabled = false;
  outCtx.drawImage(srcCanvas, 0, 0, w * scale, h * scale);

  const imgData = outCtx.getImageData(0, 0, outCanvas.width, outCanvas.height);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    const v = gray > 150 ? 255 : 0;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }

  outCtx.putImageData(imgData, 0, 0);

  return await blobFromCanvas(outCanvas);
}

function parseTimerToSeconds(raw) {
  // Formatos soportados: MM:SS o H:MM:SS
  if (!raw) {
    return NaN;
  }

  const matchH = raw.match(/(\d{1,2}):(\d{2}):(\d{2})/);
  if (matchH) {
    const h = Number(matchH[1]);
    const m = Number(matchH[2]);
    const s = Number(matchH[3]);
    if (m <= 59 && s <= 59) {
      return h * 3600 + m * 60 + s;
    }
  }

  const matchM = raw.match(/(\d{1,3}):(\d{2})/);
  if (matchM) {
    const m = Number(matchM[1]);
    const s = Number(matchM[2]);
    if (s <= 59) {
      return m * 60 + s;
    }
  }

  return NaN;
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo cargar imagen para OCR"));
    img.src = dataUrl;
  });
}

async function blobFromCanvas(canvas) {
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return blob;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}