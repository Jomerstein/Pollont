let selectorOpen = false;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type === "selectRoi") {
        if (selectorOpen) {
          throw new Error("Ya hay una seleccion en curso en esta pestaña");
        }
        selectorOpen = true;
        const roi = await openRoiSelector(message.role);
        selectorOpen = false;
        sendResponse({ ok: true, roi });
        return;
      }

      if (message?.type === "pauseMedia") {
        const ok = setPlayback(false);
        sendResponse(ok ? { ok: true } : { ok: false, error: "No encontre media activa" });
        return;
      }

      if (message?.type === "playMedia") {
        const ok = setPlayback(true);
        sendResponse(ok ? { ok: true } : { ok: false, error: "No encontre media activa" });
        return;
      }

      sendResponse({ ok: false, error: "Mensaje no soportado" });
    } catch (error) {
      selectorOpen = false;
      sendResponse({ ok: false, error: error?.message || String(error) });
    }
  })();

  return true;
});

function setPlayback(shouldPlay) {
  const videos = Array.from(document.querySelectorAll("video"));
  if (!videos.length) {
    return false;
  }

  const target = videos
    .filter((v) => v.readyState >= 2)
    .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];

  if (!target) {
    return false;
  }

  if (shouldPlay) {
    const playPromise = target.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {});
    }
  } else {
    target.pause();
  }

  return true;
}

function openRoiSelector(role) {
  return new Promise((resolve, reject) => {
    const overlay = document.createElement("div");
    overlay.style.position = "fixed";
    overlay.style.inset = "0";
    overlay.style.zIndex = "2147483647";
    overlay.style.cursor = "crosshair";
    overlay.style.background = "rgba(0, 0, 0, 0.15)";

    const box = document.createElement("div");
    box.style.position = "fixed";
    box.style.border = "2px solid #00ffd0";
    box.style.background = "rgba(0, 255, 208, 0.15)";
    box.style.pointerEvents = "none";
    box.style.display = "none";

    const hint = document.createElement("div");
    hint.style.position = "fixed";
    hint.style.top = "16px";
    hint.style.left = "16px";
    hint.style.padding = "8px 10px";
    hint.style.background = "rgba(0, 0, 0, 0.8)";
    hint.style.color = "#fff";
    hint.style.borderRadius = "8px";
    hint.style.font = "12px/1.4 sans-serif";
    hint.textContent = `Selecciona el rectangulo del timer en ${role.toUpperCase()} (Esc para cancelar)`;

    let startX = 0;
    let startY = 0;
    let dragging = false;

    const cleanup = () => {
      overlay.remove();
      box.remove();
      hint.remove();
      window.removeEventListener("keydown", onKey);
    };

    const onKey = (e) => {
      if (e.key === "Escape") {
        cleanup();
        reject(new Error("Seleccion cancelada"));
      }
    };

    overlay.addEventListener("mousedown", (e) => {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      box.style.display = "block";
      box.style.left = `${startX}px`;
      box.style.top = `${startY}px`;
      box.style.width = "0px";
      box.style.height = "0px";
    });

    overlay.addEventListener("mousemove", (e) => {
      if (!dragging) {
        return;
      }

      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);

      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
    });

    overlay.addEventListener("mouseup", (e) => {
      if (!dragging) {
        return;
      }
      dragging = false;

      const x1 = Math.min(startX, e.clientX);
      const y1 = Math.min(startY, e.clientY);
      const x2 = Math.max(startX, e.clientX);
      const y2 = Math.max(startY, e.clientY);

      const width = x2 - x1;
      const height = y2 - y1;

      if (width < 20 || height < 12) {
        cleanup();
        reject(new Error("Rectangulo demasiado chico"));
        return;
      }

      const vw = Math.max(document.documentElement.clientWidth, window.innerWidth || 0);
      const vh = Math.max(document.documentElement.clientHeight, window.innerHeight || 0);

      const roi = {
        x: x1 / vw,
        y: y1 / vh,
        width: width / vw,
        height: height / vh
      };

      cleanup();
      resolve(roi);
    });

    window.addEventListener("keydown", onKey);
    document.documentElement.appendChild(overlay);
    document.documentElement.appendChild(box);
    document.documentElement.appendChild(hint);
  });
}