/**
 * DocuCon Feature Module: Quick Edit / Fix Text in PDF
 * Supports:
 *  - Cover / Whiteout + Replacement Text (visual patch + live text overlay)
 *  - Add Transparent Text (Helvetica, Times Roman, Courier + Bold/Italic/Color/Align)
 *  - Eyedropper Background Color Matcher (reads exact page pixel from canvas)
 *  - Mouse & Touch Select / Drag / Resize + Undo stack
 *  - Auto Unicode / Bangla fallback via high-DPI Canvas patch (never crashes WinAnsi)
 *  - Full rotation support (0 / 90 / 180 / 270) & CropBox coordinate mapping
 *  - Integrates with DocuConUtils 3-tier Download Quality & Size Picker Modal
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("edit-dropzone");
  const inputEl = document.getElementById("edit-input");
  const workspaceEl = document.getElementById("edit-workspace");
  const fileLabelEl = document.getElementById("edit-file-label");

  const prevPageBtn = document.getElementById("edit-prev-page");
  const pageIndicatorEl = document.getElementById("edit-page-indicator");
  const nextPageBtn = document.getElementById("edit-next-page");
  const modeGroupEl = document.getElementById("edit-mode-group");
  const zoomSelectEl = document.getElementById("edit-zoom-select");
  const undoBtn = document.getElementById("edit-undo-btn");
  const clearPageBtn = document.getElementById("edit-clear-page-btn");
  const hintBarEl = document.getElementById("edit-hint-bar");

  // Selected edit inspector controls
  const inspectorEl = document.getElementById("edit-inspector");
  const propTextEl = document.getElementById("edit-prop-text");
  const propFontEl = document.getElementById("edit-prop-font");
  const propSizeEl = document.getElementById("edit-prop-size");
  const propBoldBtn = document.getElementById("edit-prop-bold");
  const propItalicBtn = document.getElementById("edit-prop-italic");
  const propAlignEl = document.getElementById("edit-prop-align");
  const propTextColorEl = document.getElementById("edit-prop-text-color");
  const propHasCoverEl = document.getElementById("edit-prop-has-cover");
  const propFillWrapEl = document.getElementById("edit-prop-fill-wrap");
  const propFillColorEl = document.getElementById("edit-prop-fill-color");
  const propDeleteBtn = document.getElementById("edit-prop-delete");

  // Stage & Canvas
  const stageInnerEl = document.getElementById("edit-stage-inner");
  const pdfCanvas = document.getElementById("edit-pdf-canvas");
  const overlayEl = document.getElementById("edit-overlay");

  // Footer controls
  const resetBtn = document.getElementById("edit-reset-btn");
  const summaryCountEl = document.getElementById("edit-summary-count");
  const submitBtn = document.getElementById("edit-submit-btn");

  if (!dropzoneEl || !inputEl || !pdfCanvas || !overlayEl) return;

  // Document & UI state
  let currentFile = null; // { name, size, bytes: Uint8Array, pageCount }
  let pdfJsDoc = null;
  let currentPage = 1;
  let currentPageDispW = 595.28;
  let currentPageDispH = 841.89;
  let renderToken = 0;

  let activeMode = "cover"; // "cover" | "text" | "select" | "eyedropper"
  let prevNonEyedropperMode = "cover";
  let defaultFillColor = "#ffffff";
  let defaultTextColor = "#0f172a";
  let defaultFontFamily = "helvetica";
  let defaultFontSize = 12;

  // Annotations stored per 1-based page number using normalized top-left coordinates (0..1)
  // Item shape:
  // { id, hasCover, fillColor, text, textColor, fontFamily, fontSize, bold, italic, align, nx, ny, nw, nh }
  let editsByPage = {};
  let selectedId = null;
  let undoStack = [];
  let interaction = null; // { type: "draw"|"move"|"resize", ... }

  const MODE_HINTS = {
    cover: "Drag a box over the text/date you want to hide & replace (or just tap to place a box).",
    text: "Click or tap anywhere on the page to add new transparent text.",
    select: "Click any edit to select, drag to move, or drag its corner square to resize.",
    eyedropper: "Click any blank spot on the page to copy its exact background color.",
  };

  function getCssFontFamily(family) {
    if (family === "times") return '"Times New Roman", Times, serif';
    if (family === "courier") return '"Courier New", Courier, monospace';
    return "Helvetica, Arial, sans-serif";
  }

  function hexToRgbUnit(hex) {
    const clean = (hex || "#000000").replace("#", "").trim();
    const full =
      clean.length === 3
        ? clean
            .split("")
            .map((c) => c + c)
            .join("")
        : clean.padEnd(6, "0").slice(0, 6);
    const num = parseInt(full, 16);
    return {
      r: ((num >> 16) & 255) / 255,
      g: ((num >> 8) & 255) / 255,
      b: (num & 255) / 255,
    };
  }

  function getPageItems(pageNum = currentPage) {
    if (!editsByPage[pageNum]) editsByPage[pageNum] = [];
    return editsByPage[pageNum];
  }

  function getSelectedItem() {
    if (!selectedId) return null;
    return getPageItems().find((it) => it.id === selectedId) || null;
  }

  function pushUndo() {
    try {
      undoStack.push(JSON.stringify(editsByPage));
      if (undoStack.length > 30) undoStack.shift();
      undoBtn.disabled = false;
    } catch {
      // Ignore snapshot error
    }
  }

  function updateSummaryCount() {
    let totalEdits = 0;
    let touchedPages = 0;
    for (const key of Object.keys(editsByPage)) {
      const len = editsByPage[key]?.length || 0;
      if (len > 0) {
        totalEdits += len;
        touchedPages++;
      }
    }
    summaryCountEl.textContent =
      totalEdits === 0
        ? "No edits yet"
        : `${totalEdits} ${totalEdits === 1 ? "edit" : "edits"} on ${touchedPages} ${touchedPages === 1 ? "page" : "pages"}`;
    undoBtn.disabled = undoStack.length === 0;
  }

  function updateModeUI() {
    modeGroupEl.querySelectorAll("button[data-mode]").forEach((btn) => {
      const isActive = btn.dataset.mode === activeMode;
      btn.classList.toggle("bg-indigo-600", isActive);
      btn.classList.toggle("text-white", isActive);
      btn.classList.toggle("border-indigo-600", isActive);
      btn.classList.toggle("bg-white", !isActive);
      btn.classList.toggle("text-slate-700", !isActive);
      btn.classList.toggle("border-slate-300", !isActive);
    });

    if (activeMode === "eyedropper") {
      overlayEl.style.cursor = "crosshair";
    } else if (activeMode === "cover") {
      overlayEl.style.cursor = "crosshair";
    } else if (activeMode === "text") {
      overlayEl.style.cursor = "text";
    } else {
      overlayEl.style.cursor = "default";
    }

    hintBarEl.textContent = MODE_HINTS[activeMode] || "";
  }

  function setMode(nextMode) {
    if (nextMode === "eyedropper" && activeMode !== "eyedropper") {
      prevNonEyedropperMode = activeMode;
    }
    activeMode = nextMode;
    updateModeUI();
  }

  function updateZoomUI() {
    const val = zoomSelectEl.value || "100";
    stageInnerEl.style.width = val === "100" ? "100%" : `${val}%`;
    stageInnerEl.style.maxWidth = val === "100" ? "820px" : "none";
    // Wait one animation frame for layout width to settle before scaling overlay text
    requestAnimationFrame(() => renderOverlay());
  }

  function syncInspector() {
    const item = getSelectedItem();
    if (!item) {
      inspectorEl.classList.add("hidden");
      return;
    }

    inspectorEl.classList.remove("hidden");
    if (document.activeElement !== propTextEl) {
      propTextEl.value = item.text || "";
    }
    propFontEl.value = item.fontFamily;
    propSizeEl.value = item.fontSize;
    propAlignEl.value = item.align || "left";
    propTextColorEl.value = item.textColor || "#0f172a";
    propHasCoverEl.checked = Boolean(item.hasCover);
    propFillColorEl.value = item.fillColor || "#ffffff";
    propFillWrapEl.classList.toggle("opacity-40", !item.hasCover);
    propFillWrapEl.classList.toggle("pointer-events-none", !item.hasCover);

    propBoldBtn.classList.toggle("bg-indigo-600", Boolean(item.bold));
    propBoldBtn.classList.toggle("text-white", Boolean(item.bold));
    propBoldBtn.classList.toggle("bg-white", !item.bold);
    propBoldBtn.classList.toggle("text-slate-700", !item.bold);

    propItalicBtn.classList.toggle("bg-indigo-600", Boolean(item.italic));
    propItalicBtn.classList.toggle("text-white", Boolean(item.italic));
    propItalicBtn.classList.toggle("bg-white", !item.italic);
    propItalicBtn.classList.toggle("text-slate-700", !item.italic);
  }

  function getDisplayScale() {
    const rect = overlayEl.getBoundingClientRect();
    if (!rect.width || !currentPageDispW) return 1;
    return rect.width / currentPageDispW;
  }

  /**
   * Renders all annotations on the current page inside #edit-overlay
   */
  function renderOverlay() {
    const items = getPageItems();
    const displayScale = getDisplayScale();

    overlayEl.innerHTML = "";

    items.forEach((item) => {
      const isSelected = item.id === selectedId;
      const el = document.createElement("div");
      el.dataset.editId = item.id;

      const justifyMap = {
        left: "flex-start",
        center: "center",
        right: "flex-end",
      };

      el.style.position = "absolute";
      el.style.left = `${item.nx * 100}%`;
      el.style.top = `${item.ny * 100}%`;
      el.style.touchAction = "none";
      el.style.boxSizing = "border-box";
      el.style.cursor = "move";
      el.style.userSelect = "none";

      if (item.hasCover) {
        el.style.width = `${item.nw * 100}%`;
        el.style.height = `${item.nh * 100}%`;
        el.style.backgroundColor = item.fillColor || "#ffffff";
        el.style.display = "flex";
        el.style.alignItems = "center";
        el.style.justifyContent = justifyMap[item.align || "left"];
        el.style.padding = `0 ${Math.max(1, 2 * displayScale)}px`;
        el.style.overflow = "hidden";
      } else {
        el.style.minWidth = "12px";
        el.style.minHeight = `${Math.max(12, item.fontSize * displayScale)}px`;
        el.style.backgroundColor = "transparent";
        el.style.textAlign = item.align || "left";
      }

      if (isSelected) {
        el.style.outline = "2px solid #4f46e5";
        el.style.outlineOffset = "0px";
        el.style.zIndex = "20";
      } else {
        el.style.outline = item.hasCover
          ? "1px dashed rgba(79,70,229,0.45)"
          : "1px dashed rgba(79,70,229,0.35)";
        el.style.zIndex = "10";
      }

      const textSpan = document.createElement("div");
      textSpan.style.fontFamily = getCssFontFamily(item.fontFamily);
      textSpan.style.fontSize = `${Math.max(4, item.fontSize * displayScale)}px`;
      textSpan.style.fontWeight = item.bold ? "700" : "400";
      textSpan.style.fontStyle = item.italic ? "italic" : "normal";
      textSpan.style.color = item.textColor || "#0f172a";
      textSpan.style.lineHeight = "1.2";
      textSpan.style.whiteSpace = "pre";
      textSpan.style.textAlign = item.align || "left";
      textSpan.style.pointerEvents = "none";

      if (item.text) {
        textSpan.textContent = item.text;
      } else if (!item.hasCover) {
        textSpan.textContent = "Type text...";
        textSpan.style.opacity = "0.45";
      }

      el.appendChild(textSpan);

      // Resize handle on selected cover box
      if (isSelected && item.hasCover) {
        const handle = document.createElement("div");
        handle.dataset.resizeId = item.id;
        handle.title = "Drag to resize";
        handle.style.position = "absolute";
        handle.style.right = "-5px";
        handle.style.bottom = "-5px";
        handle.style.width = "12px";
        handle.style.height = "12px";
        handle.style.backgroundColor = "#4f46e5";
        handle.style.border = "2px solid #ffffff";
        handle.style.borderRadius = "3px";
        handle.style.cursor = "nwse-resize";
        handle.style.touchAction = "none";
        el.appendChild(handle);
      }

      overlayEl.appendChild(el);
    });

    updateSummaryCount();
    syncInspector();
  }

  /**
   * Renders the active PDF page to #edit-pdf-canvas via PDF.js
   */
  async function renderPage(pageNum) {
    if (!pdfJsDoc) return;
    const token = ++renderToken;
    const page = await pdfJsDoc.getPage(pageNum);
    if (token !== renderToken) return;

    const unitViewport = page.getViewport({ scale: 1.0 });
    currentPageDispW = unitViewport.width;
    currentPageDispH = unitViewport.height;

    // Render crisp internal resolution capped at 2200px to keep mobile RAM safe
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let renderScale = Math.max(1.5, dpr * 1.25);
    const maxEdge = Math.max(unitViewport.width * renderScale, unitViewport.height * renderScale);
    if (maxEdge > 2200) {
      renderScale = 2200 / Math.max(unitViewport.width, unitViewport.height);
    }

    const viewport = page.getViewport({ scale: renderScale });
    pdfCanvas.width = Math.max(1, Math.round(viewport.width));
    pdfCanvas.height = Math.max(1, Math.round(viewport.height));

    const ctx = pdfCanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pdfCanvas.width, pdfCanvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    if (token !== renderToken) return;

    pageIndicatorEl.textContent = `Page ${currentPage} / ${currentFile.pageCount}`;
    prevPageBtn.disabled = currentPage <= 1;
    nextPageBtn.disabled = currentPage >= currentFile.pageCount;

    renderOverlay();
  }

  /**
   * Handles loading a PDF file into the editor
   */
  async function handleFileSelected(files) {
    const utils = window.DocuConUtils;
    if (!window.pdfjsLib || !window.PDFLib) {
      utils.showToast("PDF engine failed to load. Check internet connection and refresh.", "error");
      return;
    }

    const pdfFiles = files.filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    );
    if (pdfFiles.length === 0) {
      utils.showToast("Please select a valid PDF (.pdf) file.", "error");
      return;
    }

    const file = pdfFiles[0];
    if (pdfFiles.length > 1) {
      utils.showToast("Edit mode opens one PDF at a time. Loaded the first file.", "info");
    }

    try {
      utils.ensurePdfJsWorker();
      const bytes = new Uint8Array(await file.arrayBuffer());

      // Validate with pdf-lib first (catches encrypted/corrupted PDFs cleanly)
      const { PDFDocument } = window.PDFLib;
      const checkDoc = await PDFDocument.load(bytes.slice(0));
      const pageCount = checkDoc.getPageCount();
      if (pageCount === 0) {
        utils.showToast("This PDF has 0 pages.", "error");
        return;
      }

      if (pdfJsDoc) {
        await pdfJsDoc.destroy();
        pdfJsDoc = null;
      }

      pdfJsDoc = await window.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
      currentFile = { name: file.name, size: file.size, bytes, pageCount };
      currentPage = 1;
      editsByPage = {};
      undoStack = [];
      selectedId = null;

      fileLabelEl.textContent = `${file.name} (${utils.formatBytes(file.size)} • ${pageCount} ${pageCount === 1 ? "page" : "pages"})`;
      dropzoneEl.classList.add("hidden");
      workspaceEl.classList.remove("hidden");
      setMode("cover");
      updateZoomUI();

      await renderPage(1);
      utils.showToast(`Loaded "${file.name}" for editing.`, "success");
    } catch (err) {
      console.error("Failed to open PDF for editing:", err);
      utils.showToast(
        `Could not read "${file.name}". It may be password-protected or corrupted.`,
        "error"
      );
    }
  }

  /**
   * Pointer interactions on #edit-overlay (draw box, add text, select, move, resize, eyedropper)
   */
  overlayEl.addEventListener("pointerdown", (e) => {
    if (!currentFile) return;

    const rect = overlayEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const clampedNx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const clampedNy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    // 1. Eyedropper mode: sample exact pixel from rendered PDF canvas
    if (activeMode === "eyedropper") {
      e.preventDefault();
      try {
        const px = Math.min(pdfCanvas.width - 1, Math.max(0, Math.floor(clampedNx * pdfCanvas.width)));
        const py = Math.min(pdfCanvas.height - 1, Math.max(0, Math.floor(clampedNy * pdfCanvas.height)));
        const data = pdfCanvas.getContext("2d").getImageData(px, py, 1, 1).data;
        const hex =
          "#" +
          [data[0], data[1], data[2]]
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");

        defaultFillColor = hex;
        const sel = getSelectedItem();
        if (sel) {
          pushUndo();
          sel.hasCover = true;
          sel.fillColor = hex;
        }
        window.DocuConUtils.showToast(`Picked background color: ${hex.toUpperCase()}`, "success");
        setMode(prevNonEyedropperMode || "cover");
        renderOverlay();
      } catch (err) {
        console.error("Color pick failed:", err);
        window.DocuConUtils.showToast("Could not sample color from this page.", "error");
        setMode(prevNonEyedropperMode || "cover");
      }
      return;
    }

    // 2. Resize handle drag on selected cover box
    const resizeTarget = e.target.closest("[data-resize-id]");
    if (resizeTarget) {
      e.preventDefault();
      const item = getPageItems().find((it) => it.id === resizeTarget.dataset.resizeId);
      if (!item) return;
      pushUndo();
      interaction = {
        type: "resize",
        item,
        el: overlayEl.querySelector(`[data-edit-id="${item.id}"]`),
        startNx: clampedNx,
        startNy: clampedNy,
        origNw: item.nw,
        origNh: item.nh,
      };
      overlayEl.setPointerCapture(e.pointerId);
      return;
    }

    // 3. Clicking an existing annotation selects & starts moving it
    const itemTarget = e.target.closest("[data-edit-id]");
    if (itemTarget) {
      e.preventDefault();
      const id = itemTarget.dataset.editId;
      const item = getPageItems().find((it) => it.id === id);
      if (!item) return;
      selectedId = id;
      renderOverlay();
      const freshEl = overlayEl.querySelector(`[data-edit-id="${id}"]`);
      interaction = {
        type: "move",
        item,
        el: freshEl,
        startNx: clampedNx,
        startNy: clampedNy,
        origNx: item.nx,
        origNy: item.ny,
        moved: false,
      };
      overlayEl.setPointerCapture(e.pointerId);
      return;
    }

    // 4. Add Text mode on empty canvas
    if (activeMode === "text") {
      e.preventDefault();
      pushUndo();
      const newItem = {
        id: `ed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        hasCover: false,
        fillColor: defaultFillColor,
        text: "",
        textColor: defaultTextColor,
        fontFamily: defaultFontFamily,
        fontSize: defaultFontSize,
        bold: false,
        italic: false,
        align: "left",
        nx: Math.min(0.92, clampedNx),
        ny: Math.min(0.94, clampedNy),
        nw: 0.22,
        nh: 0.04,
      };
      getPageItems().push(newItem);
      selectedId = newItem.id;
      renderOverlay();
      propTextEl.focus();
      return;
    }

    // 5. Cover / Fix Text mode: drag rectangle (or quick tap for default box)
    if (activeMode === "cover") {
      e.preventDefault();
      const previewBox = document.createElement("div");
      previewBox.style.position = "absolute";
      previewBox.style.border = "2px dashed #4f46e5";
      previewBox.style.backgroundColor = defaultFillColor;
      previewBox.style.opacity = "0.85";
      previewBox.style.left = `${clampedNx * 100}%`;
      previewBox.style.top = `${clampedNy * 100}%`;
      previewBox.style.width = "0%";
      previewBox.style.height = "0%";
      previewBox.style.pointerEvents = "none";
      previewBox.style.zIndex = "30";
      overlayEl.appendChild(previewBox);

      interaction = {
        type: "draw",
        previewEl: previewBox,
        startNx: clampedNx,
        startNy: clampedNy,
        currNx: clampedNx,
        currNy: clampedNy,
      };
      overlayEl.setPointerCapture(e.pointerId);
      return;
    }

    // 6. Select mode clicking blank space deselects
    selectedId = null;
    renderOverlay();
  });

  overlayEl.addEventListener("pointermove", (e) => {
    if (!interaction) return;
    const rect = overlayEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (interaction.type === "draw") {
      interaction.currNx = nx;
      interaction.currNy = ny;
      const x = Math.min(interaction.startNx, nx);
      const y = Math.min(interaction.startNy, ny);
      const w = Math.abs(nx - interaction.startNx);
      const h = Math.abs(ny - interaction.startNy);
      interaction.previewEl.style.left = `${x * 100}%`;
      interaction.previewEl.style.top = `${y * 100}%`;
      interaction.previewEl.style.width = `${w * 100}%`;
      interaction.previewEl.style.height = `${h * 100}%`;
    } else if (interaction.type === "move") {
      const dx = nx - interaction.startNx;
      const dy = ny - interaction.startNy;
      if (!interaction.moved && (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002)) {
        pushUndo();
        interaction.moved = true;
      }
      if (interaction.moved) {
        const maxX = interaction.item.hasCover ? 1 - interaction.item.nw : 0.96;
        const maxY = interaction.item.hasCover ? 1 - interaction.item.nh : 0.96;
        interaction.item.nx = Math.max(0, Math.min(maxX, interaction.origNx + dx));
        interaction.item.ny = Math.max(0, Math.min(maxY, interaction.origNy + dy));
        if (interaction.el) {
          interaction.el.style.left = `${interaction.item.nx * 100}%`;
          interaction.el.style.top = `${interaction.item.ny * 100}%`;
        }
      }
    } else if (interaction.type === "resize") {
      const dx = nx - interaction.startNx;
      const dy = ny - interaction.startNy;
      interaction.item.nw = Math.max(0.025, Math.min(1 - interaction.item.nx, interaction.origNw + dx));
      interaction.item.nh = Math.max(0.015, Math.min(1 - interaction.item.ny, interaction.origNh + dy));
      if (interaction.el) {
        interaction.el.style.width = `${interaction.item.nw * 100}%`;
        interaction.el.style.height = `${interaction.item.nh * 100}%`;
      }
    }
  });

  function finalizePointer(e) {
    if (!interaction) return;
    if (overlayEl.hasPointerCapture && e.pointerId != null && overlayEl.hasPointerCapture(e.pointerId)) {
      overlayEl.releasePointerCapture(e.pointerId);
    }

    const done = interaction;
    interaction = null;

    if (done.type === "draw") {
      done.previewEl.remove();
      const rawW = Math.abs(done.currNx - done.startNx);
      const rawH = Math.abs(done.currNy - done.startNy);

      let nx = Math.min(done.startNx, done.currNx);
      let ny = Math.min(done.startNy, done.currNy);
      let nw = rawW;
      let nh = rawH;

      // Single tap fallback -> neat default whiteout box centered on tap
      if (rawW < 0.018 && rawH < 0.012) {
        nw = 0.22;
        nh = 0.036;
        nx = Math.max(0, Math.min(1 - nw, done.startNx - nw / 2));
        ny = Math.max(0, Math.min(1 - nh, done.startNy - nh / 2));
      } else {
        nw = Math.max(0.025, nw);
        nh = Math.max(0.015, nh);
      }

      pushUndo();
      const newItem = {
        id: `ed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        hasCover: true,
        fillColor: defaultFillColor,
        text: "",
        textColor: defaultTextColor,
        fontFamily: defaultFontFamily,
        fontSize: defaultFontSize,
        bold: false,
        italic: false,
        align: "left",
        nx,
        ny,
        nw,
        nh,
      };
      getPageItems().push(newItem);
      selectedId = newItem.id;
      renderOverlay();
      propTextEl.focus();
    } else if (done.type === "resize" || (done.type === "move" && done.moved)) {
      renderOverlay();
    }
  }

  overlayEl.addEventListener("pointerup", finalizePointer);
  overlayEl.addEventListener("pointercancel", finalizePointer);

  // Toolbar bindings
  modeGroupEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    setMode(btn.dataset.mode);
  });

  zoomSelectEl.addEventListener("change", updateZoomUI);

  prevPageBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage--;
      selectedId = null;
      renderPage(currentPage);
    }
  });

  nextPageBtn.addEventListener("click", () => {
    if (currentFile && currentPage < currentFile.pageCount) {
      currentPage++;
      selectedId = null;
      renderPage(currentPage);
    }
  });

  undoBtn.addEventListener("click", () => {
    if (undoStack.length === 0) return;
    try {
      editsByPage = JSON.parse(undoStack.pop());
      if (selectedId && !getSelectedItem()) selectedId = null;
      renderOverlay();
      window.DocuConUtils.showToast("Undid last action.", "info");
    } catch {
      undoStack = [];
      updateSummaryCount();
    }
  });

  clearPageBtn.addEventListener("click", () => {
    if (getPageItems().length === 0) return;
    pushUndo();
    editsByPage[currentPage] = [];
    selectedId = null;
    renderOverlay();
    window.DocuConUtils.showToast(`Cleared edits on page ${currentPage}.`, "info");
  });

  // Inspector bindings
  propTextEl.addEventListener("input", () => {
    const item = getSelectedItem();
    if (!item) return;
    item.text = propTextEl.value;
    renderOverlay();
  });

  propFontEl.addEventListener("change", () => {
    const item = getSelectedItem();
    if (!item) return;
    pushUndo();
    item.fontFamily = propFontEl.value;
    defaultFontFamily = item.fontFamily;
    renderOverlay();
  });

  propSizeEl.addEventListener("input", () => {
    const item = getSelectedItem();
    if (!item) return;
    const val = Math.max(6, Math.min(96, parseFloat(propSizeEl.value) || 12));
    item.fontSize = val;
    defaultFontSize = val;
    renderOverlay();
  });

  propBoldBtn.addEventListener("click", () => {
    const item = getSelectedItem();
    if (!item) return;
    pushUndo();
    item.bold = !item.bold;
    renderOverlay();
  });

  propItalicBtn.addEventListener("click", () => {
    const item = getSelectedItem();
    if (!item) return;
    pushUndo();
    item.italic = !item.italic;
    renderOverlay();
  });

  propAlignEl.addEventListener("change", () => {
    const item = getSelectedItem();
    if (!item) return;
    pushUndo();
    item.align = propAlignEl.value;
    renderOverlay();
  });

  propTextColorEl.addEventListener("input", () => {
    const item = getSelectedItem();
    if (!item) return;
    item.textColor = propTextColorEl.value;
    defaultTextColor = item.textColor;
    renderOverlay();
  });

  propHasCoverEl.addEventListener("change", () => {
    const item = getSelectedItem();
    if (!item) return;
    pushUndo();
    item.hasCover = propHasCoverEl.checked;
    renderOverlay();
  });

  propFillColorEl.addEventListener("input", () => {
    const item = getSelectedItem();
    if (!item) return;
    item.fillColor = propFillColorEl.value;
    defaultFillColor = item.fillColor;
    renderOverlay();
  });

  propDeleteBtn.addEventListener("click", () => {
    if (!selectedId) return;
    pushUndo();
    editsByPage[currentPage] = getPageItems().filter((it) => it.id !== selectedId);
    selectedId = null;
    renderOverlay();
  });

  // Delete key shortcut when not typing in an input
  document.addEventListener("keydown", (e) => {
    if (!selectedId || workspaceEl.classList.contains("hidden")) return;
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    if (["input", "textarea", "select"].includes(tag)) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      propDeleteBtn.click();
    }
  });

  // Keep overlay synced on resize / tab reveal / phone orientation change
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      if (pdfJsDoc && !workspaceEl.classList.contains("hidden")) {
        renderOverlay();
      }
    });
    ro.observe(pdfCanvas);
  } else {
    window.addEventListener("resize", () => {
      if (pdfJsDoc && !workspaceEl.classList.contains("hidden")) {
        renderOverlay();
      }
    });
  }

  resetBtn.addEventListener("click", async () => {
    if (pdfJsDoc) {
      await pdfJsDoc.destroy();
      pdfJsDoc = null;
    }
    currentFile = null;
    editsByPage = {};
    undoStack = [];
    selectedId = null;
    overlayEl.innerHTML = "";
    workspaceEl.classList.add("hidden");
    dropzoneEl.classList.remove("hidden");
  });

  /**
   * Checks if text contains characters outside WinAnsi (e.g., Bangla, Arabic, emoji)
   */
  function needsUnicodeFallback(pdfFont, text) {
    const lines = text.split("\n");
    for (const line of lines) {
      if (!line) continue;
      try {
        pdfFont.encodeText(line);
      } catch {
        return true;
      }
    }
    return false;
  }

  /**
   * Renders a Unicode / Bangla annotation into a crisp 3x Canvas image patch for pdf-lib
   */
  async function renderUnicodePatch(item, boxWPt, boxHPt) {
    const utils = window.DocuConUtils;
    const lines = (item.text || "").split("\n");
    const fontSizePt = item.fontSize || 12;
    const lineHeightPt = fontSizePt * 1.2;
    const pxScale = 3;

    const tempCanvas = document.createElement("canvas");
    const tCtx = tempCanvas.getContext("2d");
    const fontStr = `${item.italic ? "italic " : ""}${item.bold ? "700 " : "400 "}${fontSizePt * pxScale}px ${getCssFontFamily(item.fontFamily)}`;
    tCtx.font = fontStr;

    let vwPt = boxWPt;
    let vhPt = boxHPt;

    if (!item.hasCover) {
      let maxW = 10;
      for (const line of lines) {
        maxW = Math.max(maxW, tCtx.measureText(line || " ").width / pxScale);
      }
      vwPt = maxW + 4;
      vhPt = Math.max(fontSizePt * 1.3, lines.length * lineHeightPt + 2);
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(8, Math.min(1600, Math.round(vwPt * pxScale)));
    canvas.height = Math.max(8, Math.min(1600, Math.round(vhPt * pxScale)));
    const ctx = canvas.getContext("2d");

    if (item.hasCover) {
      ctx.fillStyle = item.fillColor || "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.font = fontStr;
    ctx.fillStyle = item.textColor || "#0f172a";
    ctx.textBaseline = "middle";

    const align = item.align || "left";
    ctx.textAlign = align;
    const padX = item.hasCover ? 2 * pxScale : 0;
    const drawX =
      align === "center"
        ? canvas.width / 2
        : align === "right"
          ? canvas.width - padX
          : padX;

    const lineHeightPx = lineHeightPt * pxScale;
    const blockStartY =
      canvas.height / 2 - ((lines.length - 1) * lineHeightPx) / 2;

    lines.forEach((line, idx) => {
      ctx.fillText(line, drawX, blockStartY + idx * lineHeightPx);
    });

    const mime = item.hasCover ? "image/jpeg" : "image/png";
    const blob = await utils.canvasToBlob(canvas, mime, 0.95);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    canvas.width = 0;
    canvas.height = 0;
    return { bytes, mime, vwPt, vhPt };
  }

  /**
   * Maps visual top-left coordinates (vx, vy) onto unrotated pdf-lib CropBox space
   */
  function drawRectInDisplaySpace(page, box, rot, vx, vy, vw, vh, fillRgb, degreesFn) {
    let x = box.x + vx;
    let y = box.y + (box.height - vy - vh);
    let w = vw;
    let h = vh;

    if (rot === 90) {
      x = box.x + vy;
      y = box.y + vx;
      w = vh;
      h = vw;
    } else if (rot === 180) {
      x = box.x + (box.width - vx - vw);
      y = box.y + vy;
      w = vw;
      h = vh;
    } else if (rot === 270) {
      x = box.x + (box.width - vy - vh);
      y = box.y + (box.height - vx - vw);
      w = vh;
      h = vw;
    }

    page.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      color: fillRgb,
      rotate: degreesFn(0),
    });
  }

  function mapPointToPdf(box, rot, vx, vy) {
    if (rot === 90) {
      return { x: box.x + vy, y: box.y + vx };
    }
    if (rot === 180) {
      return { x: box.x + (box.width - vx), y: box.y + vy };
    }
    if (rot === 270) {
      return { x: box.x + (box.width - vy), y: box.y + (box.height - vx) };
    }
    return { x: box.x + vx, y: box.y + (box.height - vy) };
  }

  /**
   * Applies all edits cleanly into the PDF bytes using pdf-lib
   */
  async function applyEditsToPdf() {
    const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
    const pdfDoc = await PDFDocument.load(currentFile.bytes.slice(0));
    const fontCache = {};

    async function getFont(family, bold, italic) {
      const key = `${family}-${bold ? "b" : "r"}-${italic ? "i" : "n"}`;
      if (fontCache[key]) return fontCache[key];

      let stdName = StandardFonts.Helvetica;
      if (family === "helvetica") {
        stdName =
          bold && italic
            ? StandardFonts.HelveticaBoldOblique
            : bold
              ? StandardFonts.HelveticaBold
              : italic
                ? StandardFonts.HelveticaOblique
                : StandardFonts.Helvetica;
      } else if (family === "times") {
        stdName =
          bold && italic
            ? StandardFonts.TimesRomanBoldItalic
            : bold
              ? StandardFonts.TimesRomanBold
              : italic
                ? StandardFonts.TimesRomanItalic
                : StandardFonts.TimesRoman;
      } else if (family === "courier") {
        stdName =
          bold && italic
            ? StandardFonts.CourierBoldOblique
            : bold
              ? StandardFonts.CourierBold
              : italic
                ? StandardFonts.CourierOblique
                : StandardFonts.Courier;
      }

      fontCache[key] = await pdfDoc.embedFont(stdName);
      return fontCache[key];
    }

    const pages = pdfDoc.getPages();

    for (let p = 1; p <= pages.length; p++) {
      const items = editsByPage[p];
      if (!items || items.length === 0) continue;

      const page = pages[p - 1];
      const box = page.getCropBox();
      const rawRot = page.getRotation().angle || 0;
      const rot = ((rawRot % 360) + 360) % 360;
      const dispW = rot === 90 || rot === 270 ? box.height : box.width;
      const dispH = rot === 90 || rot === 270 ? box.width : box.height;

      for (const item of items) {
        const vx = item.nx * dispW;
        const vy = item.ny * dispH;
        const vw = item.nw * dispW;
        const vh = item.nh * dispH;
        const hasText = Boolean(item.text && item.text.length > 0);
        const font = await getFont(item.fontFamily, item.bold, item.italic);

        // Unicode / Bangla text fallback via high-DPI Canvas patch
        if (hasText && needsUnicodeFallback(font, item.text)) {
          const patch = await renderUnicodePatch(item, vw, vh);
          const embedded =
            patch.mime === "image/jpeg"
              ? await pdfDoc.embedJpg(patch.bytes)
              : await pdfDoc.embedPng(patch.bytes);
          const anchor = mapPointToPdf(box, rot, vx, vy + patch.vhPt);
          page.drawImage(embedded, {
            x: anchor.x,
            y: anchor.y,
            width: patch.vwPt,
            height: patch.vhPt,
            rotate: degrees(rot),
          });
          continue;
        }

        // Draw solid whiteout / color cover patch
        if (item.hasCover) {
          const fc = hexToRgbUnit(item.fillColor);
          drawRectInDisplaySpace(
            page,
            box,
            rot,
            vx,
            vy,
            vw,
            vh,
            rgb(fc.r, fc.g, fc.b),
            degrees
          );
        }

        // Draw crisp vector text
        if (hasText) {
          const tc = hexToRgbUnit(item.textColor);
          const color = rgb(tc.r, tc.g, tc.b);
          const fontSize = item.fontSize || 12;
          const lineHeight = fontSize * 1.2;
          const lines = item.text.split("\n");
          const padX = item.hasCover ? 2 : 0;

          const firstBaselineVy = item.hasCover
            ? vy + vh / 2 - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.34
            : vy + fontSize * 0.85;

          lines.forEach((line, idx) => {
            if (!line) return;
            const lineWidth = font.widthOfTextAtSize(line, fontSize);
            let lineVx = vx + padX;
            if (item.hasCover) {
              if (item.align === "center") {
                lineVx = vx + (vw - lineWidth) / 2;
              } else if (item.align === "right") {
                lineVx = vx + vw - padX - lineWidth;
              }
            }
            const lineVy = firstBaselineVy + idx * lineHeight;
            const pt = mapPointToPdf(box, rot, lineVx, lineVy);

            page.drawText(line, {
              x: pt.x,
              y: pt.y,
              size: fontSize,
              font,
              color,
              rotate: degrees(rot),
            });
          });
        }
      }
    }

    return pdfDoc.save({ useObjectStreams: false });
  }

  // Save & open 3-tier Download Quality & Size Picker Modal
  submitBtn.addEventListener("click", async () => {
    const utils = window.DocuConUtils;
    if (!currentFile) {
      utils.showToast("Please open a PDF file first.", "error");
      return;
    }

    const totalEdits = Object.values(editsByPage).reduce(
      (acc, arr) => acc + (arr?.length || 0),
      0
    );
    if (totalEdits === 0) {
      utils.showToast("Add at least one cover patch or text edit before saving.", "info");
      return;
    }

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Applying Edits...";
    await utils.yieldToUI(30);

    try {
      const editedBestBytes = await applyEditsToPdf();
      const baseName = currentFile.name.replace(/\.pdf$/i, "");
      const autoCompress = currentFile.pageCount <= 15 && Boolean(window.pdfjsLib);

      utils.openDownloadOptionsModal({
        title: "Choose Edited PDF Quality & Size",
        subtitle: `${totalEdits} ${totalEdits === 1 ? "edit" : "edits"} applied to "${currentFile.name}".`,
        note: "For sensitive data you covered with a whiteout box, choose Balanced or Compressed so hidden text underneath is permanently flattened into pixels.",
        variants: [
          {
            id: "best",
            label: "Best Quality (Vector)",
            shortLabel: "Best Quality",
            description: "Keeps original sharpness & selectable text (visual cover).",
            filename: `${baseName}-edited.pdf`,
            autoRun: true,
            build: async () => editedBestBytes,
          },
          {
            id: "balanced",
            label: "Balanced (Flattened & Safe)",
            shortLabel: "Balanced",
            description: "Permanently bakes cover boxes into crisp images.",
            recommended: true,
            filename: `${baseName}-edited-safe.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                editedBestBytes,
                { scale: 1.45, quality: 0.72, maxEdge: 2200 },
                onProgress,
                isCancelled
              ),
          },
          {
            id: "smallest",
            label: "Compressed (Smallest)",
            shortLabel: "Compressed",
            description: "Smallest flattened file for email & portals.",
            filename: `${baseName}-edited-compressed.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                editedBestBytes,
                { scale: 1.0, quality: 0.45, maxEdge: 1600 },
                onProgress,
                isCancelled
              ),
          },
        ],
      });
    } catch (err) {
      console.error("Failed to apply PDF edits:", err);
      utils.showToast(err?.message || "Could not save edits to this PDF.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });

  updateModeUI();
  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFileSelected);
});