/**
 * DocuCon Feature Module: Universal Document Size Reducer
 * 100% client-side compression for:
 *  - PDF (.pdf) via PDF.js + pdf-lib (Smart Visual & Lossless Clean modes)
 *  - Office Docs (.docx, .pptx, .xlsx) via JSZip media re-compression + DEFLATE-9
 *  - Images / Scanned Docs (.jpg, .jpeg, .png, .webp) via Canvas + Target KB binary search
 *  - Any other document (.txt, .csv, .doc, etc.) via DEFLATE-9 .zip packaging
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("compress-dropzone");
  const inputEl = document.getElementById("compress-input");
  const workspaceEl = document.getElementById("compress-workspace");
  const fileInfoEl = document.getElementById("compress-file-info");
  const levelGroupEl = document.getElementById("compress-level-group");
  const pdfOptionsEl = document.getElementById("compress-pdf-options");
  const pdfModeSelect = document.getElementById("compress-pdf-mode");
  const imgOptionsEl = document.getElementById("compress-img-options");
  const imgFormatSelect = document.getElementById("compress-img-format");
  const officeNoteEl = document.getElementById("compress-office-note");
  const otherNoteEl = document.getElementById("compress-other-note");
  const targetWrapEl = document.getElementById("compress-target-wrap");
  const targetKbInput = document.getElementById("compress-target-kb");
  const presetChipsEl = document.getElementById("compress-preset-chips");
  const progressWrapEl = document.getElementById("compress-progress-wrap");
  const progressLabelEl = document.getElementById("compress-progress-label");
  const progressPercentEl = document.getElementById("compress-progress-percent");
  const progressBarEl = document.getElementById("compress-progress-bar");
  const resultBoxEl = document.getElementById("compress-result-box");
  const resetBtn = document.getElementById("compress-reset-btn");
  const submitBtn = document.getElementById("compress-submit-btn");

  if (!dropzoneEl || !inputEl) return;

  // Configure PDF.js worker once if loaded
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  let currentFile = null; // { name, size, ext, category, mime, bytes }
  let selectedLevel = "balanced"; // "light" | "balanced" | "extreme"
  let lastResult = null; // { bytes, filename, mime }

  const OFFICE_MIMES = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  function getFileExtension(filename) {
    const idx = filename.lastIndexOf(".");
    return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : "";
  }

  function getBaseName(filename) {
    const idx = filename.lastIndexOf(".");
    return idx >= 0 ? filename.slice(0, idx) : filename;
  }

  function detectCategory(file) {
    const ext = getFileExtension(file.name);
    const mime = (file.type || "").toLowerCase();

    if (ext === "pdf" || mime === "application/pdf") {
      return { ext: "pdf", category: "pdf", label: "PDF", badgeClass: "bg-rose-100 text-rose-700" };
    }
    if (["docx", "pptx", "xlsx"].includes(ext)) {
      return { ext, category: "office", label: ext.toUpperCase(), badgeClass: "bg-blue-100 text-blue-700" };
    }
    if (
      ["jpg", "jpeg", "png", "webp"].includes(ext) ||
      ["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(mime)
    ) {
      const normalizedExt = ext || (mime.split("/")[1] === "jpeg" ? "jpg" : mime.split("/")[1] || "jpg");
      return { ext: normalizedExt, category: "image", label: "IMAGE", badgeClass: "bg-amber-100 text-amber-800" };
    }
    return { ext: ext || "file", category: "other", label: (ext || "FILE").toUpperCase().slice(0, 5), badgeClass: "bg-slate-200 text-slate-700" };
  }

  function updateProgress(percent, label) {
    progressWrapEl.classList.remove("hidden");
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    progressBarEl.style.width = `${clamped}%`;
    progressPercentEl.textContent = `${clamped}%`;
    if (label) progressLabelEl.textContent = label;
  }

  function hideProgress() {
    progressWrapEl.classList.add("hidden");
    progressBarEl.style.width = "0%";
    progressPercentEl.textContent = "0%";
  }

  function updateLevelButtons() {
    levelGroupEl.querySelectorAll("button[data-level]").forEach((btn) => {
      const active = btn.dataset.level === selectedLevel;
      btn.classList.toggle("border-indigo-600", active);
      btn.classList.toggle("bg-indigo-50", active);
      btn.classList.toggle("text-indigo-700", active);
      btn.classList.toggle("border-slate-200", !active);
      btn.classList.toggle("bg-white", !active);
      btn.classList.toggle("text-slate-700", !active);
    });
  }

  function toggleCategoryOptions(category) {
    pdfOptionsEl.classList.toggle("hidden", category !== "pdf");
    imgOptionsEl.classList.toggle("hidden", category !== "image");
    officeNoteEl.classList.toggle("hidden", category !== "office");
    otherNoteEl.classList.toggle("hidden", category !== "other");

    // Target KB input applies to PDF (smart mode) and Image
    const showTarget = category === "image" || (category === "pdf" && pdfModeSelect.value === "smart");
    targetWrapEl.classList.toggle("hidden", !showTarget);
  }

  function canvasToBlob(canvas, mime, quality) {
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
  }

  function loadImageFromBlob(blob) {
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
  }

  function drawScaledCanvas(img, scale, fillWhite) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (fillWhite) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function renderAndCompressImage(img, mime, scale, quality) {
    const fillWhite = mime === "image/jpeg";
    const canvas = drawScaledCanvas(img, scale, fillWhite);
    const blob = await canvasToBlob(canvas, mime, quality);
    canvas.width = 0;
    canvas.height = 0;
    return blob;
  }

  /**
   * 1. Handle file selection
   */
  async function handleFileSelected(files) {
    const { showToast, formatBytes } = window.DocuConUtils;
    const file = files[0];
    if (!file) return;

    if (files.length > 1) {
      showToast("Size Reducer processes one document at a time. Loaded the first file.", "info");
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const info = detectCategory(file);

      currentFile = {
        name: file.name,
        size: file.size,
        ext: info.ext,
        category: info.category,
        mime: file.type || "application/octet-stream",
        bytes,
      };
      lastResult = null;
      resultBoxEl.innerHTML = "";
      resultBoxEl.classList.add("hidden");
      hideProgress();

      fileInfoEl.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
          <div class="px-2.5 h-10 rounded-lg ${info.badgeClass} flex items-center justify-center font-bold text-xs shrink-0">
            ${escapeHtml(info.label)}
          </div>
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate" title="${escapeHtml(file.name)}">
              ${escapeHtml(file.name)}
            </p>
            <p class="text-xs text-slate-500">
              Original Size: <span class="font-semibold text-slate-800">${formatBytes(file.size)}</span>
              (${Math.max(1, Math.round(file.size / 1024))} KB)
            </p>
          </div>
        </div>
        <span class="text-xs font-medium bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full shrink-0">
          Ready
        </span>
      `;

      toggleCategoryOptions(info.category);
      dropzoneEl.classList.add("hidden");
      workspaceEl.classList.remove("hidden");

      showToast(`Loaded "${file.name}" (${formatBytes(file.size)}).`, "success");
    } catch (err) {
      console.error("Failed to read file:", err);
      showToast("Could not read this file. Please try again.", "error");
    }
  }

  /**
   * 2. Compress Image (JPG / PNG / WebP) with optional Target KB binary search
   */
  async function compressImage(level, targetBytes) {
    updateProgress(15, "Decoding image...");
    const origBlob = new Blob([currentFile.bytes], { type: currentFile.mime });
    const img = await loadImageFromBlob(origBlob);

    const chosenFormat = imgFormatSelect.value; // "auto" | "image/jpeg" | "image/webp" | "keep"
    const isPng = currentFile.ext === "png" || currentFile.mime === "image/png";

    let outMime = currentFile.mime;
    if (chosenFormat === "image/jpeg" || chosenFormat === "image/webp") {
      outMime = chosenFormat;
    } else if (chosenFormat === "auto") {
      if (isPng && (level === "extreme" || targetBytes > 0)) {
        outMime = "image/jpeg"; // PNG ignores quality param; JPEG shrinks drastically
      } else if (!["image/jpeg", "image/png", "image/webp"].includes(outMime)) {
        outMime = "image/jpeg";
      }
    }

    const outExt = outMime === "image/webp" ? "webp" : outMime === "image/png" ? "png" : "jpg";
    const presetMap = {
      light: { maxDim: 2560, quality: 0.85 },
      balanced: { maxDim: 1600, quality: 0.7 },
      extreme: { maxDim: 1100, quality: 0.45 },
    };
    const preset = presetMap[level];
    const maxNatural = Math.max(img.naturalWidth, img.naturalHeight);
    let scale = maxNatural > preset.maxDim ? preset.maxDim / maxNatural : 1;

    let bestBlob = null;

    if (targetBytes > 0) {
      // Binary search quality (for lossy formats) + progressive downscale fallback
      scale = maxNatural > 2200 ? 2200 / maxNatural : 1;
      for (let pass = 0; pass < 6; pass++) {
        updateProgress(25 + pass * 11, `Targeting ${Math.round(targetBytes / 1024)} KB (Pass ${pass + 1}/6)...`);

        if (outMime === "image/png") {
          const candidate = await renderAndCompressImage(img, "image/png", scale, 1);
          bestBlob = candidate;
          if (candidate.size <= targetBytes) break;
        } else {
          let lo = 0.08;
          let hi = 0.94;
          let passFit = null;
          let passSmallest = null;

          for (let i = 0; i < 6; i++) {
            const q = (lo + hi) / 2;
            const candidate = await renderAndCompressImage(img, outMime, scale, q);
            if (!passSmallest || candidate.size < passSmallest.size) {
              passSmallest = candidate;
            }
            if (candidate.size <= targetBytes) {
              passFit = candidate;
              lo = q; // try higher quality that still fits target
            } else {
              hi = q;
            }
          }

          if (passFit) {
            bestBlob = passFit;
            break;
          }
          bestBlob = passSmallest;
        }

        const nextW = img.naturalWidth * scale * 0.78;
        const nextH = img.naturalHeight * scale * 0.78;
        if (Math.min(nextW, nextH) < 160) break;
        scale *= 0.78;
      }
    } else {
      updateProgress(55, "Compressing image locally...");
      bestBlob = await renderAndCompressImage(img, outMime, scale, preset.quality);
    }

    updateProgress(95, "Finalizing output...");
    const bytes = new Uint8Array(await bestBlob.arrayBuffer());
    const note =
      targetBytes > 0 && bytes.length > targetBytes
        ? `Reached minimum practical size (${Math.round(bytes.length / 1024)} KB). Try selecting JPEG/WebP format for further reduction.`
        : `Output format: ${outExt.toUpperCase()} (${Math.round(img.naturalWidth * scale)}×${Math.round(img.naturalHeight * scale)} px approx.)`;

    return {
      bytes,
      filename: `${getBaseName(currentFile.name)}-compressed.${outExt}`,
      mime: outMime,
      note,
    };
  }

  /**
   * 3. Compress PDF (Lossless Clean or Smart Visual Compress with optional Target KB)
   */
  async function compressPdf(level, targetBytes) {
    const { PDFDocument } = window.PDFLib;
    const mode = pdfModeSelect.value; // "smart" | "lossless"

    if (mode === "lossless") {
      updateProgress(35, "Cleaning PDF metadata & optimizing structure...");
      const pdfDoc = await PDFDocument.load(currentFile.bytes.slice(0));
      pdfDoc.setTitle("");
      pdfDoc.setAuthor("");
      pdfDoc.setSubject("");
      pdfDoc.setKeywords([]);
      pdfDoc.setProducer("");
      pdfDoc.setCreator("");

      const outBytes = await pdfDoc.save({ useObjectStreams: true });
      updateProgress(95, "Finalizing optimized PDF...");
      return {
        bytes: outBytes,
        filename: `${getBaseName(currentFile.name)}-optimized.pdf`,
        mime: "application/pdf",
        note: "Lossless mode kept all selectable text & vector graphics sharp. For much smaller scanned/image PDFs, switch to Smart Visual Compress.",
      };
    }

    // Smart Visual Compress via PDF.js + pdf-lib
    if (!window.pdfjsLib) {
      throw new Error("PDF.js engine failed to load. Connect to the internet once and refresh the page.");
    }

    const baseProfiles = {
      light: [{ scale: 1.8, quality: 0.8 }],
      balanced: [{ scale: 1.35, quality: 0.62 }],
      extreme: [{ scale: 1.0, quality: 0.42 }],
    };

    const targetProfiles = [
      { scale: 1.5, quality: 0.72 },
      { scale: 1.25, quality: 0.56 },
      { scale: 1.0, quality: 0.44 },
      { scale: 0.85, quality: 0.32 },
      { scale: 0.7, quality: 0.22 },
    ];

    const profilesToTry = targetBytes > 0 ? targetProfiles : baseProfiles[level];
    let bestBytes = null;
    let bestProfile = null;
    let totalPages = 0;

    for (let pIdx = 0; pIdx < profilesToTry.length; pIdx++) {
      const profile = profilesToTry[pIdx];
      let srcPdf = null;

      try {
        // Use .slice(0) so PDF.js worker never detaches our original buffer
        srcPdf = await window.pdfjsLib.getDocument({ data: currentFile.bytes.slice(0) }).promise;
        totalPages = srcPdf.numPages;

        const outPdf = await PDFDocument.create();

        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          const overallFraction = (pIdx + pageNum / totalPages) / profilesToTry.length;
          const label =
            targetBytes > 0
              ? `Attempt ${pIdx + 1}/${profilesToTry.length}: Rendering page ${pageNum}/${totalPages}...`
              : `Compressing page ${pageNum} of ${totalPages}...`;
          updateProgress(10 + overallFraction * 80, label);

          const page = await srcPdf.getPage(pageNum);
          const origViewport = page.getViewport({ scale: 1.0 });

          // Cap max pixel edge at 2400px to protect mobile browser memory
          let renderScale = profile.scale;
          const maxEdge = Math.max(origViewport.width * renderScale, origViewport.height * renderScale);
          if (maxEdge > 2400) {
            renderScale = (2400 / Math.max(origViewport.width, origViewport.height));
          }

          const renderViewport = page.getViewport({ scale: renderScale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(renderViewport.width));
          canvas.height = Math.max(1, Math.round(renderViewport.height));
          const ctx = canvas.getContext("2d");

          // Fill white background because JPEG does not support transparency
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;

          const jpgBlob = await canvasToBlob(canvas, "image/jpeg", profile.quality);
          const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());

          // Release canvas buffer immediately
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
        }

        const candidateBytes = await outPdf.save({ useObjectStreams: true });
        if (!bestBytes || candidateBytes.length < bestBytes.length) {
          bestBytes = candidateBytes;
          bestProfile = profile;
        }

        if (targetBytes > 0 && candidateBytes.length <= targetBytes) {
          break;
        }
      } finally {
        if (srcPdf) {
          await srcPdf.destroy();
        }
      }
    }

    updateProgress(95, "Finalizing compressed PDF...");

    let note = `Processed ${totalPages} ${totalPages === 1 ? "page" : "pages"} (scale ${bestProfile.scale}x, quality ${Math.round(bestProfile.quality * 100)}%).`;
    if (targetBytes > 0 && bestBytes.length > targetBytes) {
      note += ` Target ${Math.round(targetBytes / 1024)} KB was lower than the minimum readable size for ${totalPages} pages.`;
    }

    return {
      bytes: bestBytes,
      filename: `${getBaseName(currentFile.name)}-compressed.pdf`,
      mime: "application/pdf",
      note,
    };
  }

  /**
   * 4. Compress Office Docs (.docx, .pptx, .xlsx) by optimizing embedded media + DEFLATE-9
   */
  async function compressOfficeDoc(level) {
    if (!window.JSZip) {
      throw new Error("ZIP compression library failed to load. Check internet connection and refresh.");
    }

    const presetMap = {
      light: { maxDim: 1920, quality: 0.8 },
      balanced: { maxDim: 1400, quality: 0.65 },
      extreme: { maxDim: 960, quality: 0.45 },
    };
    const preset = presetMap[level];

    updateProgress(15, `Unpacking ${currentFile.ext.toUpperCase()} document...`);
    const zip = await window.JSZip.loadAsync(currentFile.bytes.slice(0));

    // Match embedded images inside word/media, ppt/media, xl/media
    const mediaPaths = Object.keys(zip.files).filter((path) => {
      const entry = zip.files[path];
      return !entry.dir && /^(word|ppt|xl)\/media\/.+\.(jpe?g|png)$/i.test(path);
    });

    let optimizedCount = 0;

    for (let i = 0; i < mediaPaths.length; i++) {
      const path = mediaPaths[i];
      updateProgress(
        20 + ((i + 1) / Math.max(1, mediaPaths.length)) * 55,
        `Optimizing embedded media ${i + 1}/${mediaPaths.length}...`
      );

      const entry = zip.files[path];
      const rawBytes = await entry.async("uint8array");
      const isPng = /\.png$/i.test(path);
      const mime = isPng ? "image/png" : "image/jpeg";

      try {
        const blob = new Blob([rawBytes], { type: mime });
        const img = await loadImageFromBlob(blob);
        const maxNatural = Math.max(img.naturalWidth, img.naturalHeight);
        const scale = maxNatural > preset.maxDim ? preset.maxDim / maxNatural : 1;

        // Only rewrite PNG if resizing down (keeps format & XML relationships 100% valid)
        if (isPng && scale === 1) continue;

        const outBlob = await renderAndCompressImage(img, mime, scale, preset.quality);
        const newBytes = new Uint8Array(await outBlob.arrayBuffer());

        if (newBytes.length < rawBytes.length) {
          zip.file(path, newBytes);
          optimizedCount++;
        }
      } catch (mediaErr) {
        console.warn(`Skipped media entry ${path}:`, mediaErr);
      }
    }

    updateProgress(85, "Repacking document with maximum DEFLATE compression...");
    const outBytes = await zip.generateAsync({
      type: "uint8array",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    });

    updateProgress(95, "Finalizing Office file...");

    const note =
      mediaPaths.length === 0
        ? "No embedded images found — applied level-9 XML/ZIP compression. Text & formatting remain untouched."
        : `Optimized ${optimizedCount} of ${mediaPaths.length} embedded images + level-9 ZIP compression. Text, slides & formulas remain untouched.`;

    return {
      bytes: outBytes,
      filename: `${getBaseName(currentFile.name)}-compressed.${currentFile.ext}`,
      mime: OFFICE_MIMES[currentFile.ext] || "application/octet-stream",
      note,
    };
  }

  /**
   * 5. Fallback for any other document (.txt, .csv, .json, .doc, etc.): DEFLATE-9 .zip archive
   */
  async function compressOtherFile() {
    if (!window.JSZip) {
      throw new Error("ZIP compression library failed to load. Check internet connection and refresh.");
    }

    updateProgress(40, "Compressing file into maximum-level ZIP archive...");
    const zip = new window.JSZip();
    zip.file(currentFile.name, currentFile.bytes);

    const outBytes = await zip.generateAsync({
      type: "uint8array",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    });

    updateProgress(95, "Finalizing ZIP archive...");
    return {
      bytes: outBytes,
      filename: `${getBaseName(currentFile.name)}-compressed.zip`,
      mime: "application/zip",
      note: "Packaged into a maximum-compression .zip archive inside your browser.",
    };
  }

  /**
   * Render before/after result comparison card
   */
  function renderResult(result) {
    const { formatBytes, downloadBlob } = window.DocuConUtils;
    const origSize = currentFile.size;
    const newSize = result.bytes.length;
    const diff = origSize - newSize;
    const pct = origSize > 0 ? Math.round((diff / origSize) * 100) : 0;
    const isSmaller = newSize < origSize;

    lastResult = result;

    resultBoxEl.classList.remove("hidden");
    resultBoxEl.innerHTML = `
      <div class="p-4 sm:p-5 rounded-xl border ${isSmaller ? "bg-emerald-50/70 border-emerald-200" : "bg-amber-50/70 border-amber-200"}">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="space-y-1">
            <div class="flex items-center flex-wrap gap-2">
              <span class="text-sm font-bold ${isSmaller ? "text-emerald-900" : "text-amber-900"}">
                ${isSmaller ? "Compression Complete!" : "File Is Already Tightly Compressed"}
              </span>
              <span class="text-xs font-bold px-2 py-0.5 rounded-full ${isSmaller ? "bg-emerald-600 text-white" : "bg-amber-500 text-white"}">
                ${isSmaller ? `-${pct}% Smaller` : `${Math.abs(pct)}% Larger`}
              </span>
            </div>
            <p class="text-xs sm:text-sm text-slate-700">
              ${formatBytes(origSize)} &rarr; <strong class="text-slate-900">${formatBytes(newSize)}</strong>
              (${Math.max(1, Math.round(newSize / 1024))} KB)
            </p>
            <p class="text-xs text-slate-600">${escapeHtml(result.note || "")}</p>
          </div>

          <button
            type="button"
            id="compress-download-btn"
            class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm px-5 py-2.5 rounded-xl shadow-sm transition shrink-0 flex items-center justify-center gap-2 cursor-pointer"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            <span>Download File</span>
          </button>
        </div>

        ${
          !isSmaller
            ? `<p class="text-xs text-amber-800 mt-3 pt-2 border-t border-amber-200/70">
                 Tip: For PDFs, try switching to <strong>Smart Visual Compress</strong> or <strong>Extreme</strong> level. For already-compressed ZIP/PNG/text files, original may already be optimal.
               </p>`
            : ""
        }
      </div>
    `;

    document.getElementById("compress-download-btn")?.addEventListener("click", () => {
      if (lastResult) {
        downloadBlob(lastResult.bytes, lastResult.filename, lastResult.mime);
        window.DocuConUtils.showToast("Download started!", "success");
      }
    });
  }

  // Event bindings
  levelGroupEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-level]");
    if (!btn) return;
    selectedLevel = btn.dataset.level;
    updateLevelButtons();
  });

  pdfModeSelect.addEventListener("change", () => {
    if (currentFile) toggleCategoryOptions(currentFile.category);
  });

  presetChipsEl.addEventListener("click", (e) => {
    const chip = e.target.closest("button[data-kb]");
    if (!chip) return;
    targetKbInput.value = chip.dataset.kb;
  });

  resetBtn.addEventListener("click", () => {
    currentFile = null;
    lastResult = null;
    targetKbInput.value = "";
    fileInfoEl.innerHTML = "";
    resultBoxEl.innerHTML = "";
    resultBoxEl.classList.add("hidden");
    hideProgress();
    workspaceEl.classList.add("hidden");
    dropzoneEl.classList.remove("hidden");
  });

  submitBtn.addEventListener("click", async () => {
    const { showToast, downloadBlob } = window.DocuConUtils;
    if (!currentFile) {
      showToast("Please select a file first.", "error");
      return;
    }

    const rawKb = parseFloat(targetKbInput.value);
    const targetBytes =
      !Number.isNaN(rawKb) && rawKb > 0 ? Math.round(rawKb * 1024) : 0;

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Reducing Size...";
    resultBoxEl.classList.add("hidden");

    try {
      let result;
      if (currentFile.category === "pdf") {
        result = await compressPdf(selectedLevel, targetBytes);
      } else if (currentFile.category === "office") {
        result = await compressOfficeDoc(selectedLevel);
      } else if (currentFile.category === "image") {
        result = await compressImage(selectedLevel, targetBytes);
      } else {
        result = await compressOtherFile();
      }

      updateProgress(100, "Done!");
      renderResult(result);

      if (result.bytes.length < currentFile.size) {
        downloadBlob(result.bytes, result.filename, result.mime);
        const savedPct = Math.round(((currentFile.size - result.bytes.length) / currentFile.size) * 100);
        showToast(`Reduced by ${savedPct}%! Download started.`, "success");
      } else {
        showToast("Processed! Check the comparison box below before downloading.", "info");
      }
    } catch (err) {
      console.error("Compression failed:", err);
      hideProgress();
      showToast(err.message || "Could not compress this file. It may be password-protected or corrupted.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });

  updateLevelButtons();
  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFileSelected);
});