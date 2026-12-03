const dropZone = document.getElementById("dropZone");
const browseBtn = document.getElementById("browseBtn");
const sampleBtn = document.getElementById("sampleBtn");
const newImgBtn = document.getElementById("newImgBtn");
const fileInput = document.getElementById("fileInput");
const fileBadge = document.getElementById("fileBadge");
const fileMeta = document.getElementById("fileMeta");

const canvasViewport = document.getElementById("canvasViewport");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });

const scanBtn = document.getElementById("scanBtn");
const scanBtnText = document.getElementById("scanBtnText");
const undoBtn = document.getElementById("undoBtn");
const clearManualBtn = document.getElementById("clearManualBtn");
const peekBtn = document.getElementById("peekBtn");
const copyBtn = document.getElementById("copyBtn");
const downloadBtn = document.getElementById("downloadBtn");
const auditBtn = document.getElementById("auditBtn");

const modeSegmented = document.getElementById("modeSegmented");
const strengthWrap = document.getElementById("strengthWrap");
const intensityInput = document.getElementById("intensity");
const intensityVal = document.getElementById("intensityVal");
const customKeywordsInput = document.getElementById("customKeywords");
const darkBoostToggle = document.getElementById("darkBoost");

const scanOverlay = document.getElementById("scanOverlay");
const statusText = document.getElementById("statusText");
const statusPct = document.getElementById("statusPct");
const matchCount = document.getElementById("matchCount");
const matchList = document.getElementById("matchList");
const auditTotal = document.getElementById("auditTotal");
const auditSplit = document.getElementById("auditSplit");
const toastEl = document.getElementById("toast");

let loadedImage = null;
let loadedFileName = "screenshot.png";
let ocrBlocks = null;
let lastOcrScale = 1;
let autoDetections = [];
let manualDetections = [];
let activeMode = "pixelate";
let hoveredItemId = null;
let ocrWorker = null;
let toastTimer = null;

// Manual drag-to-redact state
let isDrawing = false;
let dragStart = null;
let dragCurrent = null;

// --- File & Clipboard Input ---
browseBtn.addEventListener("click", () => fileInput.click());
newImgBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (e) => {
  if (e.target.files[0]) loadFile(e.target.files[0]);
  fileInput.value = "";
});

// Allow drag-and-drop anywhere on the window
window.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("dragover");
});
window.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) dropZone.classList.remove("dragover");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file && file.type.startsWith("image/")) loadFile(file);
});

window.addEventListener("paste", (e) => {
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
  if (item) loadFile(item.getAsFile());
});

// --- 1-Click Synthetic Sample Screenshot Generator ---
sampleBtn.addEventListener("click", () => {
  const off = document.createElement("canvas");
  off.width = 1120;
  off.height = 640;
  const c = off.getContext("2d");

  // Dark VS Code-style editor frame
  c.fillStyle = "#0f141e";
  c.fillRect(0, 0, off.width, off.height);

  c.fillStyle = "#161d2b";
  c.fillRect(0, 0, off.width, 48);

  // macOS window dots
  [["#ef4444", 26], ["#f59e0b", 48], ["#22c55e", 70]].forEach(([col, x]) => {
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, 24, 6.5, 0, Math.PI * 2);
    c.fill();
  });

  c.fillStyle = "#94a3b8";
  c.font = "600 15px monospace";
  c.fillText(".env.production — ProjectOrion (Demo)", 110, 29);

  // Sidebar gutter
  c.fillStyle = "#121824";
  c.fillRect(0, 48, 66, off.height - 48);

  const lines = [
    ["# Production Environment Config (Synthetic Demo)", "#64748b"],
    ["APP_NAME=ProjectOrion", "#e2e8f0"],
    ["ADMIN_EMAIL=alex.dev@example.com", "#38bdf8"],
    ["SERVER_IP=192.168.42.18", "#a78bfa"],
    ["STRIPE_KEY=sk_test_demo9876543210abcdef", "#34d399"],
    ["AWS_ACCESS_KEY=AKIAIOSFODNN7EXAMPLE", "#fbbf24"],
    ["SUPPORT_PHONE=+91 98765 43210", "#f472b6"],
    ["DB_PASS=SuperSecretDemoPass99", "#fb7185"],
    ["NODE_ENV=production", "#e2e8f0"]
  ];

  c.font = "500 24px monospace";
  lines.forEach(([text, color], idx) => {
    const y = 112 + idx * 54;
    c.fillStyle = "#475569";
    c.fillText(String(idx + 1).padStart(2, " "), 20, y);
    c.fillStyle = color;
    c.fillText(text, 92, y);
  });

  off.toBlob((blob) => {
    const file = new File([blob], "demo-env-screenshot.png", { type: "image/png" });
    loadFile(file);
    showToast("Sample screenshot loaded — click Scan & Auto-Redact!");
  }, "image/png");
});

function loadFile(file) {
  loadedFileName = file.name || "clipboard-screenshot.png";
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    loadedImage = img;
    ocrBlocks = null;
    lastOcrScale = 1;
    autoDetections = [];
    manualDetections = [];
    hoveredItemId = null;

    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;

    dropZone.classList.add("hidden");
    canvasViewport.classList.remove("hidden");
    newImgBtn.classList.remove("hidden");
    fileBadge.classList.remove("hidden");
    fileMeta.textContent = `${loadedFileName} (${img.naturalWidth}×${img.naturalHeight})`;

    scanBtn.disabled = false;
    peekBtn.disabled = false;
    copyBtn.disabled = false;
    downloadBtn.disabled = false;
    auditBtn.disabled = false;

    updateManualButtons();
    renderMatchList();
    renderCanvas(true);
  };
  img.src = url;
}

// --- Offscreen Image Preprocessing (Dark-Mode Booster + Upscale) ---
function preprocessForOCR(img, enableBoost) {
  const scale = enableBoost && img.naturalWidth < 1600 ? 2 : 1;
  const off = document.createElement("canvas");
  off.width = Math.round(img.naturalWidth * scale);
  off.height = Math.round(img.naturalHeight * scale);
  const octx = off.getContext("2d", { willReadFrequently: true });

  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(img, 0, 0, off.width, off.height);

  if (!enableBoost) {
    return { source: off, scale: 1, inverted: false };
  }

  const imgData = octx.getImageData(0, 0, off.width, off.height);
  const data = imgData.data;

  let lumSum = 0;
  let samples = 0;
  for (let i = 0; i < data.length; i += 16) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    samples++;
  }
  const isDark = lumSum / (samples || 1) < 128;

  const contrast = 1.35;
  for (let i = 0; i < data.length; i += 4) {
    let g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (isDark) g = 255 - g;
    g = (g - 128) * contrast + 128;
    const clamped = Math.max(0, Math.min(255, g));
    data[i] = clamped;
    data[i + 1] = clamped;
    data[i + 2] = clamped;
  }
  octx.putImageData(imgData, 0, 0);

  return { source: off, scale, inverted: isDark };
}

// --- OCR Scan with Animated Laser Overlay ---
scanBtn.addEventListener("click", async () => {
  if (!loadedImage) return;
  scanBtn.disabled = true;
  scanBtnText.textContent = "Scanning Locally...";
  scanOverlay.classList.remove("hidden");

  const prep = preprocessForOCR(loadedImage, darkBoostToggle.checked);
  lastOcrScale = prep.scale;

  statusText.textContent = prep.inverted
    ? "Dark mode boost active..."
    : "Initializing local WASM OCR...";
  statusPct.textContent = "10%";

  try {
    if (!ocrWorker) {
      ocrWorker = await Tesseract.createWorker("eng", 1, {
        logger: (m) => {
          if (m.status === "recognizing text") {
            const pct = Math.round(20 + m.progress * 80);
            statusText.textContent = "Scanning text locally...";
            statusPct.textContent = `${pct}%`;
          }
        }
      });
    }

    const { data } = await ocrWorker.recognize(prep.source, {}, { blocks: true });
    ocrBlocks = data.blocks || [];

    recomputeDetections();
    const boostNote = prep.inverted ? " • Dark-mode boosted" : "";
    showToast(`Detected ${autoDetections.length} sensitive item(s)${boostNote}`);
  } catch (err) {
    console.error(err);
    showToast("OCR failed — open DevTools console for details.");
  } finally {
    scanOverlay.classList.add("hidden");
    scanBtn.disabled = false;
    scanBtnText.textContent = "Scan & Auto-Redact";
  }
});

function getActiveRuleIds() {
  return [...document.querySelectorAll("#ruleToggles input:checked")].map((el) => el.value);
}

function getAllRedactions() {
  return [...autoDetections, ...manualDetections];
}

function recomputeDetections() {
  if (ocrBlocks) {
    autoDetections = extractRedactionBoxes(
      ocrBlocks,
      getActiveRuleIds(),
      customKeywordsInput.value,
      lastOcrScale
    );
  }
  renderMatchList();
  renderCanvas(true);
}

// Controls: Rules, Custom Keywords, Segmented Effect Tabs, Strength Slider
document.getElementById("ruleToggles").addEventListener("change", recomputeDetections);
customKeywordsInput.addEventListener("input", recomputeDetections);

modeSegmented.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn) return;
  activeMode = btn.dataset.mode;
  modeSegmented.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
  strengthWrap.classList.toggle("disabled", activeMode === "blackout");
  renderCanvas(true);
});

intensityInput.addEventListener("input", () => {
  intensityVal.textContent = `${intensityInput.value}px`;
  renderCanvas(true);
});

// --- Manual Drag-to-Redact ---
function getCanvasCoords(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: Math.max(0, Math.min(canvas.width, (clientX - rect.left) * scaleX)),
    y: Math.max(0, Math.min(canvas.height, (clientY - rect.top) * scaleY))
  };
}

function startDrag(clientX, clientY) {
  if (!loadedImage) return;
  isDrawing = true;
  dragStart = getCanvasCoords(clientX, clientY);
  dragCurrent = dragStart;
}

function moveDrag(clientX, clientY) {
  if (!isDrawing) return;
  dragCurrent = getCanvasCoords(clientX, clientY);
  renderCanvas(true);
  drawSelectionPreview();
}

function endDrag() {
  if (!isDrawing) return;
  isDrawing = false;

  const x = Math.min(dragStart.x, dragCurrent.x);
  const y = Math.min(dragStart.y, dragCurrent.y);
  const w = Math.abs(dragCurrent.x - dragStart.x);
  const h = Math.abs(dragCurrent.y - dragStart.y);

  if (w >= 8 && h >= 8) {
    manualDetections.push({
      id: crypto.randomUUID(),
      source: "manual",
      label: "Manual",
      preview: `Box ${Math.round(w)}×${Math.round(h)}`,
      enabled: true,
      box: { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
    });
    updateManualButtons();
    renderMatchList();
  }

  dragStart = null;
  dragCurrent = null;
  renderCanvas(true);
}

canvas.addEventListener("mousedown", (e) => startDrag(e.clientX, e.clientY));
window.addEventListener("mousemove", (e) => moveDrag(e.clientX, e.clientY));
window.addEventListener("mouseup", endDrag);

canvas.addEventListener("touchstart", (e) => {
  e.preventDefault();
  startDrag(e.touches[0].clientX, e.touches[0].clientY);
});
window.addEventListener("touchmove", (e) => {
  if (!isDrawing) return;
  moveDrag(e.touches[0].clientX, e.touches[0].clientY);
});
window.addEventListener("touchend", endDrag);

function drawSelectionPreview() {
  if (!dragStart || !dragCurrent) return;
  const x = Math.min(dragStart.x, dragCurrent.x);
  const y = Math.min(dragStart.y, dragCurrent.y);
  const w = Math.abs(dragCurrent.x - dragStart.x);
  const h = Math.abs(dragCurrent.y - dragStart.y);

  ctx.save();
  ctx.fillStyle = "rgba(192, 132, 252, 0.2)";
  ctx.strokeStyle = "#c084fc";
  ctx.lineWidth = Math.max(2, canvas.width / 480);
  ctx.setLineDash([8, 5]);
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

function undoLastManual() {
  if (!manualDetections.length) return;
  manualDetections.pop();
  updateManualButtons();
  renderMatchList();
  renderCanvas(true);
}

undoBtn.addEventListener("click", undoLastManual);
clearManualBtn.addEventListener("click", () => {
  manualDetections = [];
  updateManualButtons();
  renderMatchList();
  renderCanvas(true);
});

function updateManualButtons() {
  const hasManual = manualDetections.length > 0;
  undoBtn.disabled = !hasManual;
  clearManualBtn.disabled = !hasManual;
}

// --- Canvas Rendering & Hover Spotlight ---
function renderCanvas(applyRedactions, showHoverOverlay = true) {
  if (!loadedImage) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(loadedImage, 0, 0);

  if (!applyRedactions) return;

  const strength = parseInt(intensityInput.value, 10);
  const all = getAllRedactions();

  for (const item of all) {
    if (!item.enabled) continue;
    const { x, y, w, h } = clampBox(item.box, canvas.width, canvas.height);
    if (w <= 0 || h <= 0) continue;

    if (activeMode === "blackout") {
      ctx.fillStyle = "#070a10";
      ctx.fillRect(x, y, w, h);
    } else if (activeMode === "blur") {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.filter = `blur(${strength}px)`;
      ctx.drawImage(loadedImage, 0, 0);
      ctx.restore();
    } else {
      pixelateRegion(ctx, x, y, w, h, strength);
    }
  }

  // Highlight hovered sidebar item on canvas (never baked into exports)
  if (showHoverOverlay && hoveredItemId) {
    const target = all.find((d) => d.id === hoveredItemId);
    if (target) {
      const { x, y, w, h } = clampBox(target.box, canvas.width, canvas.height);
      ctx.save();
      ctx.strokeStyle = target.source === "manual" ? "#c084fc" : "#38bdf8";
      ctx.lineWidth = Math.max(3, canvas.width / 350);
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 14;
      ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
      ctx.restore();
    }
  }
}

function pixelateRegion(context, x, y, w, h, blockSize) {
  const imgData = context.getImageData(x, y, w, h);
  const data = imgData.data;

  for (let by = 0; by < h; by += blockSize) {
    for (let bx = 0; bx < w; bx += blockSize) {
      let r = 0, g = 0, b = 0, count = 0;
      const maxY = Math.min(by + blockSize, h);
      const maxX = Math.min(bx + blockSize, w);

      for (let py = by; py < maxY; py++) {
        for (let px = bx; px < maxX; px++) {
          const idx = (py * w + px) * 4;
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          count++;
        }
      }

      context.fillStyle = `rgb(${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)})`;
      context.fillRect(x + bx, y + by, maxX - bx, maxY - by);
    }
  }
}

function clampBox(box, maxW, maxH) {
  const x = Math.max(0, Math.min(box.x, maxW));
  const y = Math.max(0, Math.min(box.y, maxH));
  const w = Math.min(box.w, maxW - x);
  const h = Math.min(box.h, maxH - y);
  return { x, y, w, h };
}

// --- Sidebar List & Live Audit Counters ---
function updateAuditSummary() {
  const activeAuto = autoDetections.filter((d) => d.enabled).length;
  const activeManual = manualDetections.filter((d) => d.enabled).length;
  auditTotal.textContent = activeAuto + activeManual;
  auditSplit.textContent = `${activeAuto} / ${activeManual}`;
}

function renderMatchList() {
  const all = getAllRedactions();
  matchCount.textContent = all.filter((d) => d.enabled).length;
  updateAuditSummary();
  matchList.innerHTML = "";

  if (!all.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = loadedImage
      ? "No matches yet. Click Scan or drag on image."
      : "Load an image & scan, or drag on canvas.";
    matchList.appendChild(empty);
    return;
  }

  for (const item of all) {
    const li = document.createElement("li");
    if (!item.enabled) li.classList.add("disabled");

    const textSpan = document.createElement("span");
    textSpan.className = "match-preview";
    textSpan.textContent = item.preview;

    const meta = document.createElement("span");
    meta.className = "match-meta";

    const tag = document.createElement("span");
    tag.className = item.source === "manual" ? "match-tag manual" : "match-tag";
    tag.textContent = item.label;
    meta.appendChild(tag);

    if (item.source === "manual") {
      const del = document.createElement("button");
      del.className = "del-btn";
      del.textContent = "×";
      del.title = "Remove manual box";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        manualDetections = manualDetections.filter((m) => m.id !== item.id);
        hoveredItemId = null;
        updateManualButtons();
        renderMatchList();
        renderCanvas(true);
      });
      meta.appendChild(del);
    }

    li.appendChild(textSpan);
    li.appendChild(meta);

    li.addEventListener("mouseenter", () => {
      hoveredItemId = item.id;
      renderCanvas(true, true);
    });
    li.addEventListener("mouseleave", () => {
      hoveredItemId = null;
      renderCanvas(true, false);
    });
    li.addEventListener("click", () => {
      item.enabled = !item.enabled;
      renderMatchList();
      renderCanvas(true, true);
    });

    matchList.appendChild(li);
  }
}

// --- Hold to Peek Original (Mouse, Touch & Spacebar) ---
const showOriginal = () => renderCanvas(false, false);
const showRedacted = () => renderCanvas(true, false);

peekBtn.addEventListener("mousedown", showOriginal);
peekBtn.addEventListener("mouseup", showRedacted);
peekBtn.addEventListener("mouseleave", showRedacted);
peekBtn.addEventListener("touchstart", (e) => { e.preventDefault(); showOriginal(); });
peekBtn.addEventListener("touchend", showRedacted);

window.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    undoLastManual();
  } else if (e.code === "Space" && loadedImage && !e.repeat) {
    e.preventDefault();
    showOriginal();
  }
});

window.addEventListener("keyup", (e) => {
  if (e.code === "Space" && loadedImage) {
    showRedacted();
  }
});

// --- Clean Copy & Export (Strips any hover outline before capture) ---
copyBtn.addEventListener("click", async () => {
  if (!loadedImage) return;
  if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
    showToast("Clipboard copy requires HTTPS or localhost.");
    return;
  }

  try {
    renderCanvas(true, false);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    showToast("Redacted PNG copied to clipboard.");
  } catch (err) {
    console.error(err);
    showToast("Clipboard permission blocked — use Export PNG.");
  }
});

downloadBtn.addEventListener("click", () => {
  if (!loadedImage) return;
  renderCanvas(true, false);
  const link = document.createElement("a");
  link.download = `ghostblur-redacted-${Date.now()}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  showToast("Exported lossless PNG (EXIF stripped).");
});

auditBtn.addEventListener("click", () => {
  const active = getAllRedactions().filter((d) => d.enabled);
  const counts = {};
  for (const item of active) {
    counts[item.label] = (counts[item.label] || 0) + 1;
  }

  const breakdownLines = Object.keys(counts).length
    ? Object.entries(counts).map(([label, n]) => `  - ${label}: ${n}`).join("\n")
    : "  - None";

  const report = [
    "GHOSTBLUR REDACTION AUDIT REPORT",
    "================================",
    `Timestamp       : ${new Date().toISOString()}`,
    `Source File     : ${loadedFileName}`,
    `Resolution      : ${canvas.width} x ${canvas.height} px`,
    `Redaction Mode  : ${activeMode} (${intensityInput.value}px)`,
    `Processing Mode : 100% Client-Side WASM (0 KB uploaded)`,
    `EXIF Metadata   : Stripped via Canvas re-encoding`,
    "",
    `Total Redacted Regions: ${active.length}`,
    breakdownLines,
    "",
    "Note: Raw sensitive values are intentionally excluded from this audit log."
  ].join("\n");

  const blob = new Blob([report], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = `ghostblur-audit-${Date.now()}.txt`;
  link.href = url;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Audit report downloaded.");
});

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
}