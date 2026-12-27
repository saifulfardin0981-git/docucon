/**
 * DocuCon Core UI & Shared Utilities
 * Provides tab switching, drag-and-drop, toast alerts, PDF/image helpers,
 * and a shared 3-tier Download Quality & Size Picker Modal.
 */

document.addEventListener("DOMContentLoaded", () => {
  // Set current year in footer
  const yearEl = document.getElementById("current-year");
  if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
  }

  // Tab Switching Logic
  const tabButtons = document.querySelectorAll(".tab-btn");
  const toolPanels = document.querySelectorAll(".tool-panel");

  function switchTab(targetTab) {
    tabButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === targetTab);
    });

    toolPanels.forEach((panel) => {
      panel.classList.toggle("hidden", panel.id !== `panel-${targetTab}`);
    });
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
});

/**
 * Shared Helper Namespace for all DocuCon Feature Modules
 */
window.DocuConUtils = {
  /**
   * Escapes special HTML characters safely
   */
  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
  },

  /**
   * Formats byte size into human-readable Bytes / KB / MB / GB
   */
  formatBytes(bytes, decimals = 2) {
    if (!+bytes) return "0 Bytes";
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    const finalDecimals = i >= 2 ? Math.min(dm, 2) : i === 1 ? 0 : 0;
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(finalDecimals))} ${sizes[i]}`;
  },

  /**
   * Configures PDF.js worker URL safely
   */
  ensurePdfJsWorker() {
    if (window.pdfjsLib && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }
  },

  /**
   * Displays a clean floating toast notification
   */
  showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const colors = {
      success: "bg-emerald-600 text-white",
      error: "bg-rose-600 text-white",
      info: "bg-slate-800 text-white",
    };

    const toast = document.createElement("div");
    toast.className = `${colors[type] || colors.info} pointer-events-auto px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center justify-between gap-3 transition-all duration-300 opacity-0 translate-y-2`;
    toast.innerHTML = `
      <span>${this.escapeHtml(message)}</span>
      <button type="button" class="text-white/80 hover:text-white text-xs font-bold cursor-pointer">&times;</button>
    `;

    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.remove("opacity-0", "translate-y-2");
    });

    const removeToast = () => {
      toast.classList.add("opacity-0", "translate-y-2");
      setTimeout(() => toast.remove(), 300);
    };

    toast.querySelector("button").addEventListener("click", removeToast);
    setTimeout(removeToast, 3500);
  },

  /**
   * Triggers browser download from a Uint8Array or Blob
   */
  downloadBlob(dataBytes, filename, mimeType = "application/pdf") {
    const blob = new Blob([dataBytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /**
   * Binds click and drag-and-drop events to a dropzone element
   */
  setupDropzone(dropzoneEl, inputEl, onFilesSelected) {
    if (!dropzoneEl || !inputEl) return;

    dropzoneEl.addEventListener("click", () => inputEl.click());

    inputEl.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        onFilesSelected(Array.from(e.target.files));
        inputEl.value = "";
      }
    });

    ["dragenter", "dragover"].forEach((eventName) => {
      dropzoneEl.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.add("drag-active");
      });
    });

    ["dragleave", "drop"].forEach((eventName) => {
      dropzoneEl.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.remove("drag-active");
      });
    });

    dropzoneEl.addEventListener("drop", (e) => {
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        onFilesSelected(Array.from(files));
      }
    });
  },

  /**
   * Promise wrapper for HTMLCanvasElement.toBlob
   */
  canvasToBlob(canvas, mime = "image/jpeg", quality = 0.8) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error("Canvas encoding failed"));
          else resolve(blob);
        },
        mime,
        quality
      );
    });
  },

  /**
   * Decodes a File or Blob into an HTMLImageElement and cleans up its Object URL
   */
  loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Failed to decode image"));
      };
      img.src = url;
    });
  },

  /**
   * Fast check for whether an image has transparent pixels
   */
  hasImageTransparency(img) {
    const sampleSize = 64;
    const canvas = document.createElement("canvas");
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
    canvas.width = 0;
    canvas.height = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true;
    }
    return false;
  },

  /**
   * Renders & compresses an HTMLImageElement to JPEG/PNG Uint8Array
   */
  async encodeImageToBytes(img, { maxDim = 1800, quality = 0.78, mime = "image/jpeg" } = {}) {
    const naturalW = img.naturalWidth;
    const naturalH = img.naturalHeight;
    const longest = Math.max(naturalW, naturalH);
    const scale = maxDim && longest > maxDim ? maxDim / longest : 1;

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(naturalW * scale));
    canvas.height = Math.max(1, Math.round(naturalH * scale));
    const ctx = canvas.getContext("2d");

    if (mime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await this.canvasToBlob(canvas, mime, quality);
    const bytes = new Uint8Array(await blob.arrayBuffer());

    canvas.width = 0;
    canvas.height = 0;
    return bytes;
  },

  /**
   * Visually compresses a PDF Uint8Array locally via PDF.js + pdf-lib.
   * Always copies buffer via .slice(0) so the caller's bytes never detach.
   */
  async compressPdfBytes(
    pdfBytes,
    { scale = 1.35, quality = 0.65, maxEdge = 2200 } = {},
    onProgress,
    isCancelled
  ) {
    if (!window.pdfjsLib || !window.PDFLib) {
      throw new Error("PDF engine not loaded. Refresh while online.");
    }
    this.ensurePdfJsWorker();
    const { PDFDocument } = window.PDFLib;
    let srcPdf = null;

    try {
      srcPdf = await window.pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;
      const totalPages = srcPdf.numPages;
      const outPdf = await PDFDocument.create();

      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        if (isCancelled && isCancelled()) return null;

        if (onProgress) {
          onProgress(
            Math.round(((pageNum - 1) / totalPages) * 90),
            `Page ${pageNum}/${totalPages}`
          );
        }

        const page = await srcPdf.getPage(pageNum);
        const origViewport = page.getViewport({ scale: 1.0 });

        let renderScale = scale;
        const maxDim = Math.max(
          origViewport.width * renderScale,
          origViewport.height * renderScale
        );
        if (maxDim > maxEdge) {
          renderScale = maxEdge / Math.max(origViewport.width, origViewport.height);
        }

        const renderViewport = page.getViewport({ scale: renderScale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(renderViewport.width));
        canvas.height = Math.max(1, Math.round(renderViewport.height));
        const ctx = canvas.getContext("2d");

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;

        const jpgBlob = await this.canvasToBlob(canvas, "image/jpeg", quality);
        const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());

        canvas.width = 0;
        canvas.height = 0;

        const embeddedJpg = await outPdf.embedJpg(jpgBytes);
        const newPage = outPdf.addPage([origViewport.width, origViewport.height]);
        newPage.drawImage(embeddedJpg, {
          x: 0,
          y: 0,
          width: origViewport.width,
          height: origViewport.height,
        });

        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      if (isCancelled && isCancelled()) return null;
      if (onProgress) onProgress(95, "Packing PDF...");

      const outBytes = await outPdf.save({ useObjectStreams: true });
      if (onProgress) onProgress(100, "Ready");
      return outBytes;
    } finally {
      if (srcPdf) {
        await srcPdf.destroy();
      }
    }
  },

  /**
   * Opens a reusable Download Quality & Size Picker Modal.
   * Users can compare exact KB/MB sizes across quality tiers before downloading.
   */
  openDownloadOptionsModal({ title, subtitle, note, variants }) {
    const existing = document.getElementById("docucon-download-modal");
    if (existing) existing.remove();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const esc = (s) => this.escapeHtml(s);
    const fmt = (b) => this.formatBytes(b);

    let cancelled = false;
    let selectedId = null;
    let userManuallySelected = false;

    const state = {}; // id -> { status: "idle"|"queued"|"running"|"ready"|"error", bytes, errorMsg }
    variants.forEach((v) => {
      state[v.id] = {
        status: v.autoRun === false ? "idle" : "queued",
        bytes: null,
        errorMsg: "",
      };
    });

    const overlay = document.createElement("div");
    overlay.id = "docucon-download-modal";
    overlay.className =
      "fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4";

    const cardsHtml = variants
      .map(
        (v) => `
          <div
            id="dc-card-${esc(v.id)}"
            data-variant-id="${esc(v.id)}"
            role="button"
            tabindex="0"
            class="rounded-xl border-2 border-slate-200 bg-white p-4 transition select-none"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-start gap-3 min-w-0">
                <div
                  id="dc-radio-${esc(v.id)}"
                  class="mt-0.5 w-5 h-5 rounded-full border-2 border-slate-300 flex items-center justify-center shrink-0 transition"
                ></div>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm sm:text-base font-bold text-slate-900">${esc(v.label)}</span>
                    ${
                      v.recommended
                        ? `<span class="text-[10px] font-bold uppercase tracking-wide bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">Recommended</span>`
                        : ""
                    }
                    <span id="dc-badge-${esc(v.id)}" class="hidden text-[11px] font-bold px-2 py-0.5 rounded-full"></span>
                  </div>
                  <p class="text-xs text-slate-500 mt-0.5">${esc(v.description)}</p>
                </div>
              </div>

              <div class="text-right shrink-0 min-w-[92px]">
                <div id="dc-size-${esc(v.id)}" class="text-sm sm:text-base font-extrabold text-slate-400">
                  ${v.autoRun === false ? "On demand" : "..."}
                </div>
                <div id="dc-status-${esc(v.id)}" class="text-[11px] text-slate-400 mt-0.5">
                  ${v.autoRun === false ? "" : "Queued"}
                </div>
              </div>
            </div>

            <div id="dc-prog-wrap-${esc(v.id)}" class="hidden mt-3">
              <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div id="dc-prog-bar-${esc(v.id)}" class="h-full bg-indigo-600 transition-all duration-150" style="width: 0%;"></div>
              </div>
            </div>

            ${
              v.autoRun === false
                ? `<div class="mt-3 flex justify-end">
                     <button
                       type="button"
                       id="dc-calc-btn-${esc(v.id)}"
                       class="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 transition cursor-pointer"
                     >
                       Calculate Size
                     </button>
                   </div>`
                : ""
            }
          </div>
        `
      )
      .join("");

    overlay.innerHTML = `
      <div class="bg-slate-50 border border-slate-200 rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <!-- Modal Header -->
        <div class="bg-white px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <h3 class="text-lg font-extrabold text-slate-900">${esc(title || "Choose Output Quality & Size")}</h3>
            <p class="text-xs sm:text-sm text-slate-500 mt-0.5">${esc(subtitle || "Compare exact sizes below and pick the version you want to download.")}</p>
          </div>
          <button
            type="button"
            id="dc-modal-close"
            aria-label="Close"
            class="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center text-xl font-bold leading-none cursor-pointer shrink-0"
          >&times;</button>
        </div>

        <!-- Variant Cards -->
        <div class="p-5 space-y-3 overflow-y-auto">
          ${cardsHtml}
          ${
            note
              ? `<p class="text-[11px] text-slate-500 bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5">${esc(note)}</p>`
              : ""
          }
        </div>

        <!-- Modal Footer -->
        <div class="bg-white px-5 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            id="dc-modal-cancel"
            class="text-sm font-medium text-slate-500 hover:text-slate-800 px-3 py-2 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            id="dc-modal-download"
            disabled
            class="bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold text-sm px-5 py-2.5 rounded-xl shadow-sm transition flex items-center gap-2 cursor-pointer"
          >
            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            <span id="dc-modal-dl-label">Preparing sizes...</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const downloadBtn = overlay.querySelector("#dc-modal-download");
    const downloadLabel = overlay.querySelector("#dc-modal-dl-label");
    const closeBtn = overlay.querySelector("#dc-modal-close");
    const cancelBtn = overlay.querySelector("#dc-modal-cancel");

    const bestVariant = variants[0];

    function updateCardSelectionStyles() {
      variants.forEach((v) => {
        const card = overlay.querySelector(`#dc-card-${v.id}`);
        const radio = overlay.querySelector(`#dc-radio-${v.id}`);
        const s = state[v.id];
        const isSelected = selectedId === v.id;

        card.classList.toggle("border-indigo-600", isSelected);
        card.classList.toggle("bg-indigo-50/40", isSelected);
        card.classList.toggle("border-slate-200", !isSelected);
        card.classList.toggle("bg-white", !isSelected);
        card.classList.toggle("cursor-pointer", s.status === "ready");
        card.classList.toggle("hover:border-indigo-300", s.status === "ready" && !isSelected);

        if (isSelected) {
          radio.className =
            "mt-0.5 w-5 h-5 rounded-full border-2 border-indigo-600 bg-indigo-600 flex items-center justify-center shrink-0 transition";
          radio.innerHTML = `<span class="w-2 h-2 rounded-full bg-white"></span>`;
        } else {
          radio.className =
            "mt-0.5 w-5 h-5 rounded-full border-2 border-slate-300 flex items-center justify-center shrink-0 transition";
          radio.innerHTML = "";
        }
      });
    }

    function refreshBadges() {
      const bestBytes = bestVariant ? state[bestVariant.id]?.bytes : null;
      variants.forEach((v) => {
        const badge = overlay.querySelector(`#dc-badge-${v.id}`);
        const s = state[v.id];
        if (!badge) return;

        if (s.status !== "ready" || !s.bytes) {
          badge.classList.add("hidden");
          return;
        }

        if (v.id === bestVariant.id) {
          badge.textContent = "Original";
          badge.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600";
          badge.classList.remove("hidden");
        } else if (bestBytes) {
          const diff = bestBytes.length - s.bytes.length;
          if (diff > 0) {
            const pct = Math.max(1, Math.round((diff / bestBytes.length) * 100));
            badge.textContent = `-${pct}% Smaller`;
            badge.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700";
          } else {
            badge.textContent = "Not smaller";
            badge.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800";
          }
          badge.classList.remove("hidden");
        }
      });
    }

    function updateDownloadBtn() {
      const chosen = variants.find((v) => v.id === selectedId);
      const s = chosen ? state[chosen.id] : null;
      if (chosen && s && s.status === "ready" && s.bytes) {
        downloadBtn.disabled = false;
        downloadLabel.textContent = `Download ${chosen.shortLabel || chosen.label} (${fmt(s.bytes.length)})`;
      } else {
        downloadBtn.disabled = true;
        downloadLabel.textContent = "Preparing sizes...";
      }
    }

    async function runVariant(v) {
      const s = state[v.id];
      if (s.status === "running" || s.status === "ready" || cancelled) return;

      s.status = "running";
      const sizeEl = overlay.querySelector(`#dc-size-${v.id}`);
      const statusEl = overlay.querySelector(`#dc-status-${v.id}`);
      const progWrap = overlay.querySelector(`#dc-prog-wrap-${v.id}`);
      const progBar = overlay.querySelector(`#dc-prog-bar-${v.id}`);
      const calcBtn = overlay.querySelector(`#dc-calc-btn-${v.id}`);

      if (calcBtn) calcBtn.classList.add("hidden");
      if (progWrap) progWrap.classList.remove("hidden");
      if (progBar) progBar.style.width = "6%";
      if (sizeEl) {
        sizeEl.textContent = "...";
        sizeEl.className = "text-sm sm:text-base font-extrabold text-indigo-600";
      }
      if (statusEl) statusEl.textContent = "Calculating";

      try {
        const bytes = await v.build({
          onProgress: (pct, text) => {
            if (cancelled) return;
            if (progBar) progBar.style.width = `${Math.max(4, Math.min(100, pct))}%`;
            if (statusEl && text) statusEl.textContent = text;
          },
          isCancelled: () => cancelled,
        });

        if (cancelled || !bytes) return;

        s.status = "ready";
        s.bytes = bytes;

        if (progWrap) progWrap.classList.add("hidden");
        if (sizeEl) {
          sizeEl.textContent = fmt(bytes.length);
          sizeEl.className = "text-sm sm:text-base font-extrabold text-slate-900";
        }
        if (statusEl) {
          statusEl.textContent = `${Math.max(1, Math.round(bytes.length / 1024))} KB`;
          statusEl.className = "text-[11px] text-slate-500 mt-0.5";
        }

        // Auto-select first ready result, or upgrade to Recommended if strictly smaller
        const bestBytes = state[bestVariant.id]?.bytes;
        if (!selectedId) {
          selectedId = v.id;
        } else if (
          !userManuallySelected &&
          v.recommended &&
          bestBytes &&
          bytes.length < bestBytes.length
        ) {
          selectedId = v.id;
        }

        refreshBadges();
        updateCardSelectionStyles();
        updateDownloadBtn();
      } catch (err) {
        if (cancelled) return;
        console.error(`Variant "${v.id}" failed:`, err);
        s.status = "error";
        s.errorMsg = err?.message || "Failed";
        if (progWrap) progWrap.classList.add("hidden");
        if (sizeEl) {
          sizeEl.textContent = "Failed";
          sizeEl.className = "text-sm font-bold text-rose-600";
        }
        if (statusEl) statusEl.textContent = "Unavailable";
      }
    }

    function closeModal() {
      cancelled = true;
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      variants.forEach((v) => {
        state[v.id].bytes = null;
      });
      overlay.remove();
    }

    function onKeyDown(e) {
      if (e.key === "Escape") closeModal();
    }

    document.addEventListener("keydown", onKeyDown);
    closeBtn.addEventListener("click", closeModal);
    cancelBtn.addEventListener("click", closeModal);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal();
    });

    // Card click selection & on-demand Calculate buttons
    variants.forEach((v) => {
      const card = overlay.querySelector(`#dc-card-${v.id}`);
      const selectCard = () => {
        if (state[v.id].status !== "ready") return;
        selectedId = v.id;
        userManuallySelected = true;
        updateCardSelectionStyles();
        updateDownloadBtn();
      };

      card.addEventListener("click", selectCard);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectCard();
        }
      });

      const calcBtn = overlay.querySelector(`#dc-calc-btn-${v.id}`);
      if (calcBtn) {
        calcBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          runVariant(v);
        });
      }
    });

    // Download Selected button
    downloadBtn.addEventListener("click", () => {
      const chosen = variants.find((v) => v.id === selectedId);
      const s = chosen ? state[chosen.id] : null;
      if (!chosen || !s || !s.bytes) return;

      this.downloadBlob(s.bytes, chosen.filename, chosen.mimeType || "application/pdf");
      this.showToast(`Downloaded ${chosen.shortLabel || chosen.label} (${fmt(s.bytes.length)})!`, "success");
    });

    // Sequentially build autoRun variants to protect browser memory
    (async () => {
      for (const v of variants) {
        if (cancelled) break;
        if (v.autoRun !== false) {
          await runVariant(v);
        }
      }
    })();
  },
};