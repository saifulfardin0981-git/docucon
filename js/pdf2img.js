/**
 * DocuCon Feature Module: PDF to JPG / PNG / WebP Converter
 * Converts PDF pages to high-quality images locally via PDF.js + Canvas,
 * with live thumbnail previews, single-page downloads, and fast JSZip export.
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("pdf2img-dropzone");
  const inputEl = document.getElementById("pdf2img-input");
  const workspaceEl = document.getElementById("pdf2img-workspace");
  const fileInfoEl = document.getElementById("pdf2img-file-info");

  const formatSelectEl = document.getElementById("pdf2img-format");
  const scaleSelectEl = document.getElementById("pdf2img-scale");
  const qualityWrapEl = document.getElementById("pdf2img-quality-wrap");
  const qualitySelectEl = document.getElementById("pdf2img-quality");
  const rangeInputEl = document.getElementById("pdf2img-range");

  const progressWrapEl = document.getElementById("pdf2img-progress-wrap");
  const progressLabelEl = document.getElementById("pdf2img-progress-label");
  const progressPercentEl = document.getElementById("pdf2img-progress-percent");
  const progressBarEl = document.getElementById("pdf2img-progress-bar");

  const resetBtn = document.getElementById("pdf2img-reset-btn");
  const cancelBtn = document.getElementById("pdf2img-cancel-btn");
  const submitBtn = document.getElementById("pdf2img-submit-btn");

  const resultsEl = document.getElementById("pdf2img-results");
  const resultsSummaryEl = document.getElementById("pdf2img-results-summary");
  const zipBtn = document.getElementById("pdf2img-zip-btn");
  const previewGridEl = document.getElementById("pdf2img-preview-grid");

  if (!dropzoneEl || !inputEl) return;

  const SCALE_PRESETS = {
    standard: { scale: 1.5, maxEdge: 1800 },
    high: { scale: 2.0, maxEdge: 2400 },
    ultra: { scale: 2.8, maxEdge: 3200 },
  };

  const EXT_MAP = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };

  let pdfJsDoc = null;
  let currentFile = null; // { name, size, pageCount }
  let convertedItems = []; // [{ pageNum, blob, url, filename, mime, size, width, height }]
  let isConverting = false;
  let cancelRequested = false;

  function syncQualityVisibility() {
    const isPng = formatSelectEl.value === "image/png";
    qualityWrapEl.classList.toggle("hidden", isPng);
  }

  function clearResults() {
    convertedItems.forEach((item) => {
      if (item.url) URL.revokeObjectURL(item.url);
    });
    convertedItems = [];
    previewGridEl.innerHTML = "";
    resultsSummaryEl.textContent = "";
    resultsEl.classList.add("hidden");
  }

  function setProgress(pct, label) {
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    progressBarEl.style.width = `${safePct}%`;
    progressPercentEl.textContent = `${safePct}%`;
    if (label) progressLabelEl.textContent = label;
  }

  function triggerUrlDownload(url, filename) {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function parsePageList(inputStr, maxPages) {
    const cleaned = (inputStr || "").trim();
    if (!cleaned) {
      return Array.from({ length: maxPages }, (_, idx) => idx + 1);
    }

    const parts = cleaned.split(",");
    const seen = new Set();
    const pages = [];

    for (const rawPart of parts) {
      const part = rawPart.trim();
      if (!part) continue;

      if (part.includes("-")) {
        const bounds = part.split("-").map((s) => s.trim());
        if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]) || !/^\d+$/.test(bounds[1])) {
          throw new Error(`Invalid range format: "${part}". Use format like 1-3.`);
        }
        const start = parseInt(bounds[0], 10);
        const end = parseInt(bounds[1], 10);

        if (start < 1 || end < 1) {
          throw new Error("Page numbers must start from 1.");
        }
        if (start > end) {
          throw new Error(`Invalid range "${part}": start page cannot exceed end page.`);
        }
        if (end > maxPages) {
          throw new Error(`Page ${end} exceeds total pages (${maxPages}).`);
        }

        for (let p = start; p <= end; p++) {
          if (!seen.has(p)) {
            seen.add(p);
            pages.push(p);
          }
        }
      } else {
        if (!/^\d+$/.test(part)) {
          throw new Error(`Invalid page number: "${part}".`);
        }
        const pageNum = parseInt(part, 10);
        if (pageNum < 1) {
          throw new Error("Page numbers must start from 1.");
        }
        if (pageNum > maxPages) {
          throw new Error(`Page ${pageNum} exceeds total pages (${maxPages}).`);
        }
        if (!seen.has(pageNum)) {
          seen.add(pageNum);
          pages.push(pageNum);
        }
      }
    }

    if (pages.length === 0) {
      throw new Error("Please enter at least one valid page number.");
    }

    return pages;
  }

  function renderResultsGallery() {
    const utils = window.DocuConUtils;
    if (convertedItems.length === 0) {
      resultsEl.classList.add("hidden");
      return;
    }

    const totalBytes = convertedItems.reduce((sum, item) => sum + item.size, 0);
    const ext = (EXT_MAP[convertedItems[0].mime] || "img").toUpperCase();

    resultsSummaryEl.textContent = `${convertedItems.length} ${convertedItems.length === 1 ? "image" : "images"} ready (${ext} • ${utils.formatBytes(totalBytes)} total)`;

    if (convertedItems.length === 1) {
      zipBtn.textContent = `Download ${ext} (${utils.formatBytes(convertedItems[0].size)})`;
    } else {
      zipBtn.textContent = `Download All (${convertedItems.length}) as ZIP`;
    }

    previewGridEl.innerHTML = convertedItems
      .map(
        (item, index) => `
          <div class="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div class="relative aspect-[3/4] bg-slate-200/70 overflow-hidden flex items-center justify-center p-1.5">
              <span class="absolute top-2 left-2 z-10 bg-slate-900/80 text-white text-[11px] font-bold px-2 py-0.5 rounded-md">
                Page ${item.pageNum}
              </span>
              <img
                src="${item.url}"
                alt="Page ${item.pageNum}"
                loading="lazy"
                class="max-w-full max-h-full object-contain shadow-xs bg-white rounded"
              />
            </div>

            <div class="p-2.5 bg-white border-t border-slate-100 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <p class="text-xs font-bold text-slate-800">${utils.formatBytes(item.size)}</p>
                <p class="text-[11px] text-slate-400 truncate">${item.width} × ${item.height} px</p>
              </div>
              <button
                type="button"
                data-dl-index="${index}"
                class="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white transition shrink-0 cursor-pointer"
              >
                Download
              </button>
            </div>
          </div>
        `
      )
      .join("");

    resultsEl.classList.remove("hidden");
  }

  async function handleFileSelected(files) {
    const utils = window.DocuConUtils;
    if (!window.pdfjsLib) {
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
      utils.showToast("PDF to Image opens one PDF at a time. Loaded the first file.", "info");
    }

    const file = pdfFiles[0];

    try {
      utils.ensurePdfJsWorker();
      const bytes = new Uint8Array(await file.arrayBuffer());

      if (pdfJsDoc) {
        await pdfJsDoc.destroy();
        pdfJsDoc = null;
      }

      pdfJsDoc = await window.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
      const pageCount = pdfJsDoc.numPages;

      if (pageCount === 0) {
        await pdfJsDoc.destroy();
        pdfJsDoc = null;
        utils.showToast("This PDF has 0 pages.", "error");
        return;
      }

      currentFile = { name: file.name, size: file.size, pageCount };
      clearResults();
      rangeInputEl.value = "";
      progressWrapEl.classList.add("hidden");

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
              ${utils.formatBytes(file.size)} &bull; <span class="font-semibold text-indigo-600">${pageCount} ${pageCount === 1 ? "Page" : "Pages"} Ready</span>
            </p>
          </div>
        </div>
        <span class="text-xs font-medium bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full shrink-0">
          Ready
        </span>
      `;

      dropzoneEl.classList.add("hidden");
      workspaceEl.classList.remove("hidden");
      syncQualityVisibility();
      utils.showToast(`Loaded "${file.name}" (${pageCount} pages).`, "success");
    } catch (err) {
      console.error("Failed to open PDF for image export:", err);
      const isPassword = err?.name === "PasswordException";
      utils.showToast(
        isPassword
          ? `"${file.name}" is password-protected and cannot be opened.`
          : `Could not read "${file.name}". It may be corrupted.`,
        "error"
      );
    }
  }

  async function resetWorkspace() {
    cancelRequested = true;
    clearResults();
    if (pdfJsDoc) {
      try {
        await pdfJsDoc.destroy();
      } catch {
        // Ignore teardown warning
      }
      pdfJsDoc = null;
    }
    currentFile = null;
    isConverting = false;
    rangeInputEl.value = "";
    fileInfoEl.innerHTML = "";
    progressWrapEl.classList.add("hidden");
    cancelBtn.classList.add("hidden");
    submitBtn.disabled = false;
    submitBtn.textContent = "Convert Pages to Images";
    workspaceEl.classList.add("hidden");
    dropzoneEl.classList.remove("hidden");
  }

  formatSelectEl.addEventListener("change", syncQualityVisibility);
  resetBtn.addEventListener("click", resetWorkspace);

  cancelBtn.addEventListener("click", () => {
    cancelRequested = true;
    cancelBtn.disabled = true;
    cancelBtn.textContent = "Stopping...";
  });

  rangeInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitBtn.click();
    }
  });

  submitBtn.addEventListener("click", async () => {
    const utils = window.DocuConUtils;
    if (!pdfJsDoc || !currentFile) {
      utils.showToast("Please select a PDF file first.", "error");
      return;
    }
    if (isConverting) return;

    let pagesToConvert;
    try {
      pagesToConvert = parsePageList(rangeInputEl.value, currentFile.pageCount);
    } catch (validationErr) {
      utils.showToast(validationErr.message, "error");
      rangeInputEl.focus();
      return;
    }

    const mime = formatSelectEl.value;
    const ext = EXT_MAP[mime] || "jpg";
    const quality = mime === "image/png" ? 1.0 : parseFloat(qualitySelectEl.value) || 0.85;
    const preset = SCALE_PRESETS[scaleSelectEl.value] || SCALE_PRESETS.high;
    const baseName = currentFile.name.replace(/\.pdf$/i, "");
    const padWidth = Math.max(2, String(currentFile.pageCount).length);

    clearResults();
    isConverting = true;
    cancelRequested = false;
    submitBtn.disabled = true;
    submitBtn.textContent = "Converting...";
    cancelBtn.disabled = false;
    cancelBtn.textContent = "Cancel";
    cancelBtn.classList.remove("hidden");
    progressWrapEl.classList.remove("hidden");
    setProgress(2, `Preparing ${pagesToConvert.length} ${pagesToConvert.length === 1 ? "page" : "pages"}...`);
    await utils.yieldToUI(25);

    try {
      for (let i = 0; i < pagesToConvert.length; i++) {
        if (cancelRequested) break;

        const pageNum = pagesToConvert[i];
        setProgress(
          (i / pagesToConvert.length) * 95,
          `Rendering page ${pageNum} (${i + 1}/${pagesToConvert.length})...`
        );

        const page = await pdfJsDoc.getPage(pageNum);
        const unitViewport = page.getViewport({ scale: 1.0 });

        let renderScale = preset.scale;
        const maxDim = Math.max(
          unitViewport.width * renderScale,
          unitViewport.height * renderScale
        );
        if (maxDim > preset.maxEdge) {
          renderScale = preset.maxEdge / Math.max(unitViewport.width, unitViewport.height);
        }

        const viewport = page.getViewport({ scale: renderScale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d");

        // Always fill crisp white page background so text stays readable everywhere
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;

        const outWidth = canvas.width;
        const outHeight = canvas.height;
        const blob = await utils.canvasToBlob(canvas, mime, quality);

        canvas.width = 0;
        canvas.height = 0;

        if (cancelRequested) break;

        const url = URL.createObjectURL(blob);
        const paddedPage = String(pageNum).padStart(padWidth, "0");

        convertedItems.push({
          pageNum,
          blob,
          url,
          mime,
          size: blob.size,
          width: outWidth,
          height: outHeight,
          filename: `${baseName}-page-${paddedPage}.${ext}`,
        });

        await utils.yieldToUI(20);
      }

      if (cancelRequested) {
        if (convertedItems.length > 0) {
          renderResultsGallery();
          utils.showToast(`Stopped early. ${convertedItems.length} pages ready.`, "info");
        } else {
          utils.showToast("Conversion cancelled.", "info");
        }
      } else {
        setProgress(100, "Done!");
        renderResultsGallery();
        utils.showToast(
          `Converted ${convertedItems.length} ${convertedItems.length === 1 ? "page" : "pages"} to ${ext.toUpperCase()}!`,
          "success"
        );
      }
    } catch (err) {
      console.error("PDF to Image conversion failed:", err);
      utils.showToast(err?.message || "Failed to convert PDF pages.", "error");
    } finally {
      isConverting = false;
      cancelBtn.classList.add("hidden");
      submitBtn.disabled = false;
      submitBtn.textContent = "Convert Pages to Images";
    }
  });

  previewGridEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-dl-index]");
    if (!btn) return;
    const idx = parseInt(btn.dataset.dlIndex, 10);
    const item = convertedItems[idx];
    if (!item) return;

    triggerUrlDownload(item.url, item.filename);
    window.DocuConUtils.showToast(`Downloaded ${item.filename}`, "success");
  });

  zipBtn.addEventListener("click", async () => {
    const utils = window.DocuConUtils;
    if (convertedItems.length === 0) return;

    // Single image: direct download with zero ZIP overhead
    if (convertedItems.length === 1) {
      const only = convertedItems[0];
      triggerUrlDownload(only.url, only.filename);
      utils.showToast(`Downloaded ${only.filename}`, "success");
      return;
    }

    if (!window.JSZip) {
      utils.showToast("ZIP engine failed to load. Download images individually or refresh while online.", "error");
      return;
    }

    const originalText = zipBtn.textContent;
    zipBtn.disabled = true;
    zipBtn.textContent = "Packing ZIP...";
    await utils.yieldToUI(25);

    try {
      const zip = new window.JSZip();
      const isPng = convertedItems[0].mime === "image/png";

      convertedItems.forEach((item) => {
        zip.file(item.filename, item.blob);
      });

      const zipBytes = await zip.generateAsync({
        type: "uint8array",
        compression: isPng ? "DEFLATE" : "STORE",
        compressionOptions: isPng ? { level: 3 } : undefined,
      });

      const baseName = (currentFile?.name || "DocuCon").replace(/\.pdf$/i, "");
      const zipFilename = `${baseName}-images.zip`;

      utils.downloadBlob(zipBytes, zipFilename, "application/zip");
      utils.showToast(`Downloaded ${zipFilename} (${utils.formatBytes(zipBytes.length)})!`, "success");
    } catch (err) {
      console.error("ZIP creation failed:", err);
      utils.showToast(err?.message || "Could not create ZIP archive.", "error");
    } finally {
      zipBtn.disabled = false;
      zipBtn.textContent = originalText;
    }
  });

  syncQualityVisibility();
  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFileSelected);
});