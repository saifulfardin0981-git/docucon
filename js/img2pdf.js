/**
 * DocuCon Feature Module: Images to PDF Converter
 * Fast, non-blocking 3-tier PDF generation with safe PNG fallback.
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("img-dropzone");
  const inputEl = document.getElementById("img-input");
  const workspaceEl = document.getElementById("img-workspace");
  const pageSizeSelect = document.getElementById("img-page-size");
  const clearBtn = document.getElementById("img-clear-btn");
  const previewListEl = document.getElementById("img-preview-list");
  const submitBtn = document.getElementById("img-submit-btn");

  if (!dropzoneEl || !inputEl) return;

  submitBtn.textContent = "Create PDF & Choose Size";

  // Above 350 KB, PNGs are fast-encoded via native browser Canvas to avoid pdf-lib embedPng() hangs
  const SAFE_RAW_PNG_LIMIT = 350 * 1024;

  let imageQueue = [];

  function handleImagesAdded(files) {
    const utils = window.DocuConUtils;
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

    const validImages = files.filter(
      (file) =>
        allowedTypes.includes(file.type.toLowerCase()) ||
        /\.(jpe?g|png|webp)$/i.test(file.name)
    );

    if (validImages.length === 0) {
      utils.showToast("Please select JPG, PNG, or WebP images only.", "error");
      return;
    }

    if (validImages.length < files.length) {
      utils.showToast("Skipped unsupported files. Only JPG, PNG, and WebP were added.", "info");
    }

    for (const file of validImages) {
      imageQueue.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        size: file.size,
        type: file.type.toLowerCase(),
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    renderImageGrid();
    utils.showToast(
      `Added ${validImages.length} ${validImages.length === 1 ? "image" : "images"}.`,
      "success"
    );
  }

  function renderImageGrid() {
    const utils = window.DocuConUtils;

    if (imageQueue.length === 0) {
      previewListEl.innerHTML = "";
      workspaceEl.classList.add("hidden");
      return;
    }

    workspaceEl.classList.remove("hidden");

    previewListEl.innerHTML = imageQueue
      .map((item, index) => {
        const isFirst = index === 0;
        const isLast = index === imageQueue.length - 1;

        return `
          <div class="group relative bg-slate-50 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <span class="absolute top-2 left-2 z-10 bg-slate-900/80 text-white text-[11px] font-bold px-2 py-0.5 rounded-md">
              Page ${index + 1}
            </span>

            <button
              type="button"
              data-action="remove"
              data-index="${index}"
              title="Remove Image"
              class="absolute top-2 right-2 z-10 w-6 h-6 rounded-full bg-white/90 hover:bg-rose-600 text-slate-700 hover:text-white shadow-sm flex items-center justify-center text-xs font-bold transition cursor-pointer"
            >
              &times;
            </button>

            <div class="aspect-[4/3] bg-slate-200/60 overflow-hidden flex items-center justify-center">
              <img
                src="${item.previewUrl}"
                alt="${utils.escapeHtml(item.name)}"
                class="w-full h-full object-cover"
              />
            </div>

            <div class="p-2.5 flex items-center justify-between gap-1 bg-white border-t border-slate-100">
              <div class="min-w-0">
                <p class="text-xs font-semibold text-slate-800 truncate" title="${utils.escapeHtml(item.name)}">
                  ${utils.escapeHtml(item.name)}
                </p>
                <p class="text-[11px] text-slate-400">${utils.formatBytes(item.size)}</p>
              </div>

              <div class="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-action="left"
                  data-index="${index}"
                  ${isFirst ? "disabled" : ""}
                  title="Move Earlier"
                  class="p-1 rounded border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                >
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <button
                  type="button"
                  data-action="right"
                  data-index="${index}"
                  ${isLast ? "disabled" : ""}
                  title="Move Later"
                  class="p-1 rounded border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                >
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  previewListEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;

    const action = btn.dataset.action;
    const index = parseInt(btn.dataset.index, 10);
    if (Number.isNaN(index) || index < 0 || index >= imageQueue.length) return;

    if (action === "left" && index > 0) {
      [imageQueue[index - 1], imageQueue[index]] = [imageQueue[index], imageQueue[index - 1]];
      renderImageGrid();
    } else if (action === "right" && index < imageQueue.length - 1) {
      [imageQueue[index], imageQueue[index + 1]] = [imageQueue[index + 1], imageQueue[index]];
      renderImageGrid();
    } else if (action === "remove") {
      URL.revokeObjectURL(imageQueue[index].previewUrl);
      imageQueue.splice(index, 1);
      renderImageGrid();
    }
  });

  clearBtn.addEventListener("click", () => {
    imageQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    imageQueue = [];
    renderImageGrid();
    window.DocuConUtils.showToast("Removed all images.", "info");
  });

  function addImagePage(pdfDoc, embeddedImage, pageWidthRef, pageHeightRef, pageMode) {
    const PAGE_SIZES = {
      a4: [595.28, 841.89],
      letter: [612, 792],
    };

    if (pageMode === "fit") {
      const page = pdfDoc.addPage([pageWidthRef, pageHeightRef]);
      page.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: pageWidthRef,
        height: pageHeightRef,
      });
    } else {
      const [pageWidth, pageHeight] = PAGE_SIZES[pageMode] || PAGE_SIZES.a4;
      const margin = 24;
      const maxW = pageWidth - margin * 2;
      const maxH = pageHeight - margin * 2;

      const scale = Math.min(maxW / pageWidthRef, maxH / pageHeightRef);
      const drawWidth = pageWidthRef * scale;
      const drawHeight = pageHeightRef * scale;

      const x = (pageWidth - drawWidth) / 2;
      const y = (pageHeight - drawHeight) / 2;

      const page = pdfDoc.addPage([pageWidth, pageHeight]);
      page.drawImage(embeddedImage, { x, y, width: drawWidth, height: drawHeight });
    }
  }

  async function buildImagesPdf(snapshot, pageMode, tier, onProgress, isCancelled) {
    if (!window.PDFLib) {
      throw new Error("PDF library failed to load. Refresh while online.");
    }
    const { PDFDocument } = window.PDFLib;
    const utils = window.DocuConUtils;

    const presets = {
      best: { maxDim: 3840, quality: 0.94 },
      balanced: { maxDim: 1800, quality: 0.78 },
      smallest: { maxDim: 1280, quality: 0.5 },
    };
    const cfg = presets[tier];

    const pdfDoc = await PDFDocument.create();

    for (let i = 0; i < snapshot.length; i++) {
      if (isCancelled && isCancelled()) return null;
      if (onProgress) {
        onProgress(
          Math.round((i / snapshot.length) * 90),
          `Image ${i + 1}/${snapshot.length}`
        );
      }

      const item = snapshot[i];
      const isJpg =
        item.type === "image/jpeg" ||
        item.type === "image/jpg" ||
        /\.jpe?g$/i.test(item.name);
      const isPng = item.type === "image/png" || /\.png$/i.test(item.name);

      let embeddedImage = null;
      let refW;
      let refH;

      if (tier === "best" && isJpg) {
        const origBytes = new Uint8Array(await item.file.arrayBuffer());
        embeddedImage = await pdfDoc.embedJpg(origBytes);
        refW = embeddedImage.width;
        refH = embeddedImage.height;
      } else if (tier === "best" && isPng && item.file.size < SAFE_RAW_PNG_LIMIT) {
        try {
          const origBytes = new Uint8Array(await item.file.arrayBuffer());
          embeddedImage = await pdfDoc.embedPng(origBytes);
          refW = embeddedImage.width;
          refH = embeddedImage.height;
        } catch (pngErr) {
          console.warn("Falling back to Canvas JPEG for PNG:", item.name, pngErr);
          embeddedImage = null;
        }
      }

      if (!embeddedImage) {
        const img = await utils.loadImageFromBlob(item.file);
        refW = img.naturalWidth;
        refH = img.naturalHeight;

        const jpgBytes = await utils.encodeImageToBytes(img, {
          maxDim: cfg.maxDim,
          quality: cfg.quality,
          mime: "image/jpeg",
        });

        if (isJpg && jpgBytes.length >= item.file.size) {
          const origBytes = new Uint8Array(await item.file.arrayBuffer());
          embeddedImage = await pdfDoc.embedJpg(origBytes);
        } else if (isPng && item.file.size < SAFE_RAW_PNG_LIMIT && jpgBytes.length >= item.file.size) {
          try {
            const origBytes = new Uint8Array(await item.file.arrayBuffer());
            embeddedImage = await pdfDoc.embedPng(origBytes);
          } catch {
            embeddedImage = await pdfDoc.embedJpg(jpgBytes);
          }
        } else {
          embeddedImage = await pdfDoc.embedJpg(jpgBytes);
        }
      }

      addImagePage(pdfDoc, embeddedImage, refW, refH, pageMode);
      await utils.yieldToUI(20);
    }

    if (isCancelled && isCancelled()) return null;
    if (onProgress) onProgress(95, "Packing PDF...");

    const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
    if (onProgress) onProgress(100, "Ready");
    return pdfBytes;
  }

  submitBtn.addEventListener("click", () => {
    const utils = window.DocuConUtils;
    if (!utils || typeof utils.openDownloadOptionsModal !== "function") {
      alert("Please hard-refresh the page (Ctrl + Shift + R) to load the latest update.");
      return;
    }

    if (imageQueue.length === 0) {
      utils.showToast("Please add at least one image.", "error");
      return;
    }

    const snapshot = imageQueue.slice();
    const pageMode = pageSizeSelect.value;
    const timestamp = new Date().toISOString().slice(0, 10);

    utils.openDownloadOptionsModal({
      title: "Choose PDF Quality & Size",
      subtitle: `${snapshot.length} ${snapshot.length === 1 ? "image" : "images"} ready — compare exact sizes below before downloading.`,
      note: "All sizes are calculated locally in your browser. Large PNG photos are fast-encoded at high quality so your device never freezes.",
      variants: [
        {
          id: "best",
          label: "Best Quality",
          shortLabel: "Best Quality",
          description: "High-detail output (original JPEGs / up to 4K sharp PNGs).",
          filename: `DocuCon-Images-Best-${timestamp}.pdf`,
          autoRun: true,
          build: ({ onProgress, isCancelled }) =>
            buildImagesPdf(snapshot, pageMode, "best", onProgress, isCancelled),
        },
        {
          id: "balanced",
          label: "Balanced (Recommended)",
          shortLabel: "Balanced",
          description: "Crisp for reading & printing (max 1800px, smart JPEG).",
          recommended: true,
          filename: `DocuCon-Images-Balanced-${timestamp}.pdf`,
          autoRun: true,
          build: ({ onProgress, isCancelled }) =>
            buildImagesPdf(snapshot, pageMode, "balanced", onProgress, isCancelled),
        },
        {
          id: "smallest",
          label: "Compressed (Smallest)",
          shortLabel: "Compressed",
          description: "Compact size for email & portals (max 1280px, lighter JPEG).",
          filename: `DocuCon-Images-Compressed-${timestamp}.pdf`,
          autoRun: true,
          build: ({ onProgress, isCancelled }) =>
            buildImagesPdf(snapshot, pageMode, "smallest", onProgress, isCancelled),
        },
      ],
    });
  });

  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleImagesAdded);
});