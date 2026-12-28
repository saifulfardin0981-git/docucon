/**
 * DocuCon Feature Module: Organize, Rotate, Reorder, Duplicate & Delete PDF Pages
 * - Visual thumbnail grid rendered locally via PDF.js (memory-safe & non-blocking)
 * - Desktop drag-and-drop + mobile-friendly Left/Right reorder buttons
 * - Individual & bulk rotation (-90° / +90°), Reverse Order, Duplicate, Blank Page, Delete
 * - Independent PDFPageLeaf handling for duplicated pages with different rotations
 * - Undo history stack + Restore Original + DocuCon 3-tier Download Quality Modal
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("org-dropzone");
  const inputEl = document.getElementById("org-input");
  const workspaceEl = document.getElementById("org-workspace");
  const fileInfoEl = document.getElementById("org-file-info");

  const rotAllLeftBtn = document.getElementById("org-rot-all-left");
  const rotAllRightBtn = document.getElementById("org-rot-all-right");
  const reverseBtn = document.getElementById("org-reverse-btn");
  const addBlankBtn = document.getElementById("org-add-blank-btn");
  const undoBtn = document.getElementById("org-undo-btn");
  const restoreBtn = document.getElementById("org-restore-btn");

  const progressWrapEl = document.getElementById("org-progress-wrap");
  const progressLabelEl = document.getElementById("org-progress-label");
  const progressPercentEl = document.getElementById("org-progress-percent");
  const progressBarEl = document.getElementById("org-progress-bar");

  const gridEl = document.getElementById("org-grid");
  const resetBtn = document.getElementById("org-reset-btn");
  const summaryCountEl = document.getElementById("org-summary-count");
  const submitBtn = document.getElementById("org-submit-btn");

  if (!dropzoneEl || !inputEl || !gridEl) return;

  let currentFile = null; // { name, size, bytes: Uint8Array, pageCount }
  let pdfJsDoc = null;
  let pagesState = []; // [{ uid, origIndex, addedRot, thumbUrl, isBlank }]
  let initialThumbs = []; // cached thumbUrl strings by 0-based origIndex
  let allThumbUrls = []; // tracked for clean revocation on reset/replace
  let undoStack = [];
  let renderToken = 0;
  let dragSourceIndex = null;

  function normalizeAngle(deg) {
    return ((Math.round(deg) % 360) + 360) % 360;
  }

  function makeUid() {
    return `pg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function revokeAllThumbs() {
    allThumbUrls.forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
    allThumbUrls = [];
    initialThumbs = [];
  }

  function setProgress(pct, label) {
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    progressBarEl.style.width = `${safePct}%`;
    progressPercentEl.textContent = `${safePct}%`;
    if (label) progressLabelEl.textContent = label;
  }

  function pushUndo() {
    try {
      undoStack.push(JSON.stringify(pagesState));
      if (undoStack.length > 30) undoStack.shift();
      undoBtn.disabled = false;
    } catch {
      // Ignore snapshot error
    }
  }

  function updateSummary() {
    const count = pagesState.length;
    const origCount = currentFile?.pageCount || 0;
    const rotatedCount = pagesState.filter((p) => normalizeAngle(p.addedRot) !== 0).length;
    const blankCount = pagesState.filter((p) => p.isBlank).length;

    const parts = [`${count} ${count === 1 ? "page" : "pages"} in output`];
    if (origCount && count !== origCount && blankCount === 0) {
      parts.push(`was ${origCount}`);
    }
    if (blankCount > 0) {
      parts.push(`${blankCount} blank`);
    }
    if (rotatedCount > 0) {
      parts.push(`${rotatedCount} rotated`);
    }

    summaryCountEl.textContent = parts.join(" • ");
    undoBtn.disabled = undoStack.length === 0;
    submitBtn.disabled = count === 0;
  }

  function renderGrid() {
    if (pagesState.length === 0) {
      gridEl.innerHTML = `
        <div class="col-span-full py-10 text-center bg-slate-50 border border-dashed border-slate-300 rounded-xl">
          <p class="text-sm font-semibold text-slate-700">All pages were removed.</p>
          <p class="text-xs text-slate-500 mt-1">Click <strong>Undo</strong>, <strong>Restore Original</strong>, or <strong>+ Blank Page</strong> to continue.</p>
        </div>
      `;
      updateSummary();
      return;
    }

    gridEl.innerHTML = pagesState
      .map((item, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === pagesState.length - 1;
        const rot = normalizeAngle(item.addedRot);
        const origLabel = item.isBlank ? "Blank" : `Orig P${item.origIndex + 1}`;

        const thumbContent = item.isBlank
          ? `<div class="w-[72%] aspect-[210/297] bg-white border border-dashed border-slate-300 rounded shadow-xs flex items-center justify-center text-[11px] font-semibold text-slate-400 select-none" style="transform: rotate(${rot}deg); transition: transform 0.2s ease;">
               Blank Page
             </div>`
          : item.thumbUrl
            ? `<img
                 src="${item.thumbUrl}"
                 alt="${origLabel}"
                 draggable="false"
                 class="max-w-full max-h-full object-contain bg-white rounded shadow-xs select-none"
                 style="transform: rotate(${rot}deg); transition: transform 0.2s ease;"
               />`
            : `<div class="w-[68%] aspect-[210/297] bg-white border border-slate-200 rounded animate-pulse flex items-center justify-center text-[10px] font-semibold text-slate-400">
                 Loading...
               </div>`;

        return `
          <div
            data-org-index="${idx}"
            data-org-uid="${item.uid}"
            draggable="true"
            class="org-card group relative bg-white border border-slate-200 hover:border-indigo-300 rounded-xl overflow-hidden flex flex-col shadow-xs transition select-none cursor-grab active:cursor-grabbing"
          >
            <!-- Top overlay badges -->
            <div class="relative aspect-square bg-slate-100 p-2.5 flex items-center justify-center overflow-hidden">
              <span class="absolute top-2 left-2 z-10 bg-slate-900/85 text-white text-[11px] font-bold px-2 py-0.5 rounded-md shadow-xs">
                ${idx + 1}
              </span>

              <div class="absolute top-2 right-2 z-10 flex items-center gap-1">
                ${
                  rot !== 0
                    ? `<span class="bg-indigo-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md shadow-xs">${rot}&deg;</span>`
                    : ""
                }
                <span class="bg-white/90 text-slate-600 border border-slate-200 text-[10px] font-semibold px-1.5 py-0.5 rounded-md">
                  ${origLabel}
                </span>
              </div>

              <div data-thumb-slot="${item.uid}" class="w-full h-full flex items-center justify-center">
                ${thumbContent}
              </div>
            </div>

            <!-- Action Controls -->
            <div class="p-2 bg-white border-t border-slate-100 space-y-1.5">
              <div class="flex items-center justify-between gap-1">
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    data-action="left"
                    data-index="${idx}"
                    ${isFirst ? "disabled" : ""}
                    title="Move Earlier"
                    class="w-7 h-7 rounded-lg border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center transition cursor-pointer"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    data-action="right"
                    data-index="${idx}"
                    ${isLast ? "disabled" : ""}
                    title="Move Later"
                    class="w-7 h-7 rounded-lg border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center transition cursor-pointer"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>

                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    data-action="rot-left"
                    data-index="${idx}"
                    title="Rotate Left (-90°)"
                    class="w-7 h-7 rounded-lg border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 flex items-center justify-center transition cursor-pointer"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M3 10h4V6M3.5 14A9 9 0 1012 3a9 9 0 00-7.7 4.3L3 10" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    data-action="rot-right"
                    data-index="${idx}"
                    title="Rotate Right (+90°)"
                    class="w-7 h-7 rounded-lg border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 flex items-center justify-center transition cursor-pointer"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M21 10h-4V6M20.5 14A9 9 0 1112 3a9 9 0 017.7 4.3L21 10" />
                    </svg>
                  </button>
                </div>
              </div>

              <div class="flex items-center justify-between gap-1">
                <button
                  type="button"
                  data-action="duplicate"
                  data-index="${idx}"
                  title="Duplicate Page"
                  class="flex-1 text-[11px] font-semibold py-1 px-2 rounded-lg bg-slate-50 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 transition cursor-pointer"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  data-action="delete"
                  data-index="${idx}"
                  title="Delete Page"
                  class="text-[11px] font-semibold py-1 px-2 rounded-lg bg-slate-50 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    updateSummary();
  }

  /**
   * Renders lightweight JPEG thumbnails sequentially into existing cards
   */
  async function renderThumbnails(token) {
    const utils = window.DocuConUtils;
    if (!pdfJsDoc || !currentFile) return;

    const total = currentFile.pageCount;
    progressWrapEl.classList.remove("hidden");
    setProgress(2, `Loading previews (0/${total})...`);

    try {
      for (let pageNum = 1; pageNum <= total; pageNum++) {
        if (token !== renderToken || !pdfJsDoc) return;

        const page = await pdfJsDoc.getPage(pageNum);
        if (token !== renderToken) return;

        const unitViewport = page.getViewport({ scale: 1.0 });
        const maxEdge = 320;
        const scale = Math.min(
          0.6,
          maxEdge / Math.max(unitViewport.width, unitViewport.height)
        );
        const viewport = page.getViewport({ scale: Math.max(0.15, scale) });

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d");

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;
        const blob = await utils.canvasToBlob(canvas, "image/jpeg", 0.72);
        canvas.width = 0;
        canvas.height = 0;

        if (token !== renderToken) return;

        const url = URL.createObjectURL(blob);
        allThumbUrls.push(url);
        initialThumbs[pageNum - 1] = url;

        // Patch any matching item currently in pagesState (handles user reordering mid-load)
        pagesState.forEach((item) => {
          if (!item.isBlank && item.origIndex === pageNum - 1) {
            item.thumbUrl = url;
            const slot = gridEl.querySelector(`[data-thumb-slot="${item.uid}"]`);
            if (slot) {
              const rot = normalizeAngle(item.addedRot);
              slot.innerHTML = `<img src="${url}" alt="Orig P${pageNum}" draggable="false" class="max-w-full max-h-full object-contain bg-white rounded shadow-xs select-none" style="transform: rotate(${rot}deg); transition: transform 0.2s ease;" />`;
            }
          }
        });

        setProgress(
          (pageNum / total) * 100,
          pageNum === total
            ? "All previews ready!"
            : `Loading previews (${pageNum}/${total})...`
        );

        await utils.yieldToUI(12);
      }

      if (token === renderToken) {
        setTimeout(() => {
          if (token === renderToken) progressWrapEl.classList.add("hidden");
        }, 500);
      }
    } catch (err) {
      if (token === renderToken) {
        console.error("Thumbnail rendering error:", err);
        progressWrapEl.classList.add("hidden");
        utils.showToast("Some page previews could not be rendered, but saving still works.", "info");
      }
    }
  }

  async function handleFileSelected(files) {
    const utils = window.DocuConUtils;
    if (!window.PDFLib || !window.pdfjsLib) {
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

    if (pdfFiles.length > 1) {
      utils.showToast("Organize mode opens one PDF at a time. Loaded the first file.", "info");
    }

    const file = pdfFiles[0];

    try {
      utils.ensurePdfJsWorker();
      const bytes = new Uint8Array(await file.arrayBuffer());

      // Validate cleanly with pdf-lib first
      const { PDFDocument } = window.PDFLib;
      const checkDoc = await PDFDocument.load(bytes.slice(0));
      const pageCount = checkDoc.getPageCount();
      if (pageCount === 0) {
        utils.showToast("This PDF has 0 pages.", "error");
        return;
      }

      // Clean up any previous file
      renderToken++;
      const myToken = renderToken;
      revokeAllThumbs();
      if (pdfJsDoc) {
        await pdfJsDoc.destroy();
        pdfJsDoc = null;
      }

      pdfJsDoc = await window.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
      currentFile = { name: file.name, size: file.size, bytes, pageCount };
      undoStack = [];
      pagesState = Array.from({ length: pageCount }, (_, i) => ({
        uid: makeUid(),
        origIndex: i,
        addedRot: 0,
        thumbUrl: null,
        isBlank: false,
      }));

      fileInfoEl.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-xs shrink-0">
            PDF
          </div>
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate" title="${utils.escapeHtml(file.name)}">
              ${utils.escapeHtml(file.name)}
            </p>
            <p class="text-xs text-slate-500">
              ${utils.formatBytes(file.size)} &bull; <span class="font-semibold text-indigo-600">${pageCount} Original ${pageCount === 1 ? "Page" : "Pages"}</span>
            </p>
          </div>
        </div>
        <span class="text-xs font-medium bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full shrink-0">
          Ready
        </span>
      `;

      dropzoneEl.classList.add("hidden");
      workspaceEl.classList.remove("hidden");
      renderGrid();
      utils.showToast(`Loaded "${file.name}" (${pageCount} pages).`, "success");

      renderThumbnails(myToken);
    } catch (err) {
      console.error("Failed to open PDF for organizing:", err);
      const isPassword =
        err?.name === "PasswordException" ||
        /encrypted|password/i.test(err?.message || "");
      utils.showToast(
        isPassword
          ? `"${file.name}" is password-protected and cannot be opened.`
          : `Could not read "${file.name}". It may be corrupted.`,
        "error"
      );
    }
  }

  // Card action button clicks
  gridEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    e.stopPropagation();

    const action = btn.dataset.action;
    const idx = parseInt(btn.dataset.index, 10);
    if (Number.isNaN(idx) || idx < 0 || idx >= pagesState.length) return;

    if (action === "left" && idx > 0) {
      pushUndo();
      [pagesState[idx - 1], pagesState[idx]] = [pagesState[idx], pagesState[idx - 1]];
      renderGrid();
    } else if (action === "right" && idx < pagesState.length - 1) {
      pushUndo();
      [pagesState[idx], pagesState[idx + 1]] = [pagesState[idx + 1], pagesState[idx]];
      renderGrid();
    } else if (action === "rot-left") {
      pushUndo();
      pagesState[idx].addedRot = normalizeAngle(pagesState[idx].addedRot - 90);
      renderGrid();
    } else if (action === "rot-right") {
      pushUndo();
      pagesState[idx].addedRot = normalizeAngle(pagesState[idx].addedRot + 90);
      renderGrid();
    } else if (action === "duplicate") {
      pushUndo();
      const orig = pagesState[idx];
      const copy = { ...orig, uid: makeUid() };
      pagesState.splice(idx + 1, 0, copy);
      renderGrid();
      window.DocuConUtils.showToast(`Duplicated page ${idx + 1}.`, "info");
    } else if (action === "delete") {
      pushUndo();
      pagesState.splice(idx, 1);
      renderGrid();
    }
  });

  // Desktop drag-and-drop reorder
  gridEl.addEventListener("dragstart", (e) => {
    const card = e.target.closest(".org-card");
    if (!card) return;
    dragSourceIndex = parseInt(card.dataset.orgIndex, 10);
    card.classList.add("opacity-40");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(dragSourceIndex));
    }
  });

  gridEl.addEventListener("dragover", (e) => {
    const card = e.target.closest(".org-card");
    if (!card || dragSourceIndex === null) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    const targetIdx = parseInt(card.dataset.orgIndex, 10);
    if (targetIdx !== dragSourceIndex) {
      card.classList.add("ring-2", "ring-indigo-500", "border-indigo-500");
    }
  });

  gridEl.addEventListener("dragleave", (e) => {
    const card = e.target.closest(".org-card");
    if (!card || card.contains(e.relatedTarget)) return;
    card.classList.remove("ring-2", "ring-indigo-500", "border-indigo-500");
  });

  gridEl.addEventListener("drop", (e) => {
    const card = e.target.closest(".org-card");
    if (!card || dragSourceIndex === null) return;
    e.preventDefault();
    card.classList.remove("ring-2", "ring-indigo-500", "border-indigo-500");

    const targetIdx = parseInt(card.dataset.orgIndex, 10);
    if (Number.isNaN(targetIdx) || targetIdx === dragSourceIndex) return;

    pushUndo();
    const [moved] = pagesState.splice(dragSourceIndex, 1);
    pagesState.splice(targetIdx, 0, moved);
    dragSourceIndex = null;
    renderGrid();
  });

  gridEl.addEventListener("dragend", () => {
    dragSourceIndex = null;
    gridEl.querySelectorAll(".org-card").forEach((c) => {
      c.classList.remove("opacity-40", "ring-2", "ring-indigo-500", "border-indigo-500");
    });
  });

  // Bulk toolbar controls
  rotAllLeftBtn.addEventListener("click", () => {
    if (pagesState.length === 0) return;
    pushUndo();
    pagesState.forEach((p) => {
      p.addedRot = normalizeAngle(p.addedRot - 90);
    });
    renderGrid();
  });

  rotAllRightBtn.addEventListener("click", () => {
    if (pagesState.length === 0) return;
    pushUndo();
    pagesState.forEach((p) => {
      p.addedRot = normalizeAngle(p.addedRot + 90);
    });
    renderGrid();
  });

  reverseBtn.addEventListener("click", () => {
    if (pagesState.length < 2) return;
    pushUndo();
    pagesState.reverse();
    renderGrid();
    window.DocuConUtils.showToast("Reversed page order.", "info");
  });

  addBlankBtn.addEventListener("click", () => {
    pushUndo();
    pagesState.push({
      uid: makeUid(),
      origIndex: -1,
      addedRot: 0,
      thumbUrl: null,
      isBlank: true,
    });
    renderGrid();
    window.DocuConUtils.showToast("Added blank page at the end.", "info");
  });

  undoBtn.addEventListener("click", () => {
    if (undoStack.length === 0) return;
    try {
      pagesState = JSON.parse(undoStack.pop());
      // Ensure already-rendered thumbnail URLs stay attached after undo
      pagesState.forEach((p) => {
        if (!p.isBlank && !p.thumbUrl && initialThumbs[p.origIndex]) {
          p.thumbUrl = initialThumbs[p.origIndex];
        }
      });
      renderGrid();
      window.DocuConUtils.showToast("Undid last change.", "info");
    } catch {
      undoStack = [];
      updateSummary();
    }
  });

  restoreBtn.addEventListener("click", () => {
    if (!currentFile) return;
    pushUndo();
    pagesState = Array.from({ length: currentFile.pageCount }, (_, i) => ({
      uid: makeUid(),
      origIndex: i,
      addedRot: 0,
      thumbUrl: initialThumbs[i] || null,
      isBlank: false,
    }));
    renderGrid();
    window.DocuConUtils.showToast("Restored original page order & rotations.", "info");
  });

  resetBtn.addEventListener("click", async () => {
    renderToken++;
    revokeAllThumbs();
    if (pdfJsDoc) {
      try {
        await pdfJsDoc.destroy();
      } catch {
        // Ignore teardown warning
      }
      pdfJsDoc = null;
    }
    currentFile = null;
    pagesState = [];
    undoStack = [];
    gridEl.innerHTML = "";
    fileInfoEl.innerHTML = "";
    progressWrapEl.classList.add("hidden");
    workspaceEl.classList.add("hidden");
    dropzoneEl.classList.remove("hidden");
  });

  /**
   * Builds the reorganized PDF cleanly via pdf-lib.
   * Duplicated pages are loaded in separate copier layers so independent rotations never collide.
   */
  async function buildOrganizedPdf() {
    const { PDFDocument, degrees } = window.PDFLib;
    const outPdf = await PDFDocument.create();

    let blankW = 595.28;
    let blankH = 841.89;

    const seenCountByOrig = new Map();
    const slotMeta = pagesState.map((item) => {
      if (item.isBlank) return { item, layer: -1 };
      const layer = seenCountByOrig.get(item.origIndex) || 0;
      seenCountByOrig.set(item.origIndex, layer + 1);
      return { item, layer };
    });

    const maxLayer = slotMeta.reduce((m, s) => Math.max(m, s.layer), -1);
    const copiedMap = new Map();

    for (let layer = 0; layer <= maxLayer; layer++) {
      const srcDoc = await PDFDocument.load(currentFile.bytes.slice(0));
      const layerIndices = slotMeta
        .filter((s) => s.layer === layer)
        .map((s) => s.item.origIndex);

      if (layerIndices.length > 0) {
        const copiedPages = await outPdf.copyPages(srcDoc, layerIndices);
        layerIndices.forEach((origIdx, i) => {
          copiedMap.set(`${layer}:${origIdx}`, copiedPages[i]);
        });

        if (layer === 0 && copiedPages[0]) {
          const { width, height } = copiedPages[0].getSize();
          blankW = width;
          blankH = height;
        }
      }
      await window.DocuConUtils.yieldToUI(10);
    }

    for (const { item, layer } of slotMeta) {
      if (item.isBlank) {
        const blankPage = outPdf.addPage([blankW, blankH]);
        if (normalizeAngle(item.addedRot) !== 0) {
          blankPage.setRotation(degrees(normalizeAngle(item.addedRot)));
        }
      } else {
        const page = copiedMap.get(`${layer}:${item.origIndex}`);
        if (normalizeAngle(item.addedRot) !== 0) {
          const baseRot = page.getRotation().angle || 0;
          page.setRotation(degrees(normalizeAngle(baseRot + item.addedRot)));
        }
        outPdf.addPage(page);
      }
    }

    return outPdf.save({ useObjectStreams: false });
  }

  submitBtn.addEventListener("click", async () => {
    const utils = window.DocuConUtils;
    if (!currentFile) {
      utils.showToast("Please select a PDF file first.", "error");
      return;
    }
    if (pagesState.length === 0) {
      utils.showToast("At least 1 page is required to save a PDF.", "error");
      return;
    }

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Building PDF...";
    await utils.yieldToUI(30);

    try {
      const organizedBytes = await buildOrganizedPdf();
      const baseName = currentFile.name.replace(/\.pdf$/i, "");
      const pageTotal = pagesState.length;
      const autoCompress = pageTotal <= 15 && Boolean(window.pdfjsLib);

      utils.openDownloadOptionsModal({
        title: "Choose Organized PDF Quality & Size",
        subtitle: `${pageTotal} ${pageTotal === 1 ? "page" : "pages"} organized — pick the version you want to download.`,
        note: autoCompress
          ? "Best Quality preserves original text & vector clarity. Balanced and Compressed flatten pages into optimized images for smaller file size."
          : `This PDF has ${pageTotal} pages. Click "Calculate Size" on Balanced or Compressed only if you need a smaller image-flattened PDF.`,
        variants: [
          {
            id: "best",
            label: "Best Quality (Original)",
            shortLabel: "Best Quality",
            description: "Original sharpness, links & selectable text kept intact.",
            filename: `${baseName}-organized.pdf`,
            autoRun: true,
            build: async () => organizedBytes,
          },
          {
            id: "balanced",
            label: "Balanced",
            shortLabel: "Balanced",
            description: "Sharp visual quality for sharing (flattens text).",
            recommended: true,
            filename: `${baseName}-organized-balanced.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                organizedBytes,
                { scale: 1.35, quality: 0.65, maxEdge: 2200 },
                onProgress,
                isCancelled
              ),
          },
          {
            id: "smallest",
            label: "Compressed (Smallest)",
            shortLabel: "Compressed",
            description: "Smallest size for email & portals (flattens text).",
            filename: `${baseName}-organized-compressed.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                organizedBytes,
                { scale: 1.0, quality: 0.42, maxEdge: 1600 },
                onProgress,
                isCancelled
              ),
          },
        ],
      });
    } catch (err) {
      console.error("Failed to build organized PDF:", err);
      utils.showToast(err?.message || "An error occurred while saving your PDF.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });

  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFileSelected);
});