/**
 * DocuCon Feature Module: Images to PDF Converter
 * Converts JPG, PNG, and WebP images into PDF with 3-tier size & quality comparison.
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

  // Update button label cleanly without editing index.html
  submitBtn.textContent = "Create PDF & Choose Size";

  let imageQueue = [];

  function handleImagesAdded(files) {
    const { showToast } = window.DocuConUtils;
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

    const validImages = files.filter(
      (file) =>
        allowedTypes.includes(file.type.toLowerCase()) ||
        /\.(jpe?g|png|webp)$/i.test(file.name)
    );

    if (validImages.length === 0) {
      showToast("Please select JPG, PNG, or WebP images only.", "error");
      return;
    }

    if (validImages.length < files.length) {
      showToast("Skipped unsupported files. Only JPG, PNG, and WebP were added.", "info");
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
    showToast(
      `Added ${validImages.length} ${validImages.length === 1 ? "image" : "images"}.`,
      "success"
    );
  }

  function renderImageGrid() {
    const { formatBytes, escapeHtml } = window.DocuConUtils;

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
                alt="${escapeHtml(item.name)}"
                class="w-full h-full object-cover"
              />
            </div>

            <div class="p-2.5 flex items-center justify-between gap-1 bg-white border-t border-slate-100">
              <div class="min-w-0">
                <p class="text-xs font-semibold text-slate-800 truncate" title="${escapeHtml(item.name)}">
                  ${escapeHtml(item.name)}
                </p>
                <p class="text-[11px] text-slate-400">${formatBytes(item.size)}</p>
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

  /**
   * Draws an embedded image onto a PDF page honoring Fit / A4 / Letter layout
   */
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

  /**
   * Builds a PDF for a given quality tier: "best" | "balanced" | "smallest"
   */
  async function buildImagesPdf(snapshot, pageMode, tier, onProgress, isCancelled) {
    const { PDFDocument } = window.PDFLib;
    const { loadImageFromBlob, hasImageTransparency, encodeImageToBytes } = window.DocuConUtils;

    const presets = {
      balanced: { maxDim: 1800, quality: 0.78 },
      smallest: { maxDim: 1280, quality: 0.5 },
    };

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

      let embeddedImage;
      let refW;
      let refH;

      if (tier === "best") {
        if (isJpg) {
          const origBytes = new Uint8Array(await item.file.arrayBuffer());
          embeddedImage = await pdfDoc.embedJpg(origBytes);
        } else if (isPng) {
          const origBytes = new Uint8Array(await item.file.arrayBuffer());
          embeddedImage = await pdfDoc.embedPng(origBytes);
        } else {
          // WebP: keep PNG only if transparent so photos don't bloat massively
          const img = await loadImageFromBlob(item.file);
          const transparent = hasImageTransparency(img);
          const outMime = transparent ? "image/png" : "image/jpeg";
          const bytes = await encodeImageToBytes(img, {
            maxDim: 0,
            quality: 0.94,
            mime: outMime,
          });
          embeddedImage = transparent
            ? await pdfDoc.embedPng(bytes)
            : await pdfDoc.embedJpg(bytes);
        }
        refW = embeddedImage.width;
        refH = embeddedImage.height;
      } else {
        const cfg = presets[tier];
        const origBytes = new Uint8Array(await item.file.arrayBuffer());
        const img = await loadImageFromBlob(item.file);
        refW = img.naturalWidth;
        refH = img.naturalHeight;

        const compressedJpgBytes = await encodeImageToBytes(img, {
          maxDim: cfg.maxDim,
          quality: cfg.quality,
          mime: "image/jpeg",
        });

        // If original JPG/PNG is already smaller, keep original to avoid bloating
        if ((isJpg || isPng) && compressedJpgBytes.length >= origBytes.length) {
          embeddedImage = isJpg
            ? await pdfDoc.embedJpg(origBytes)
            : await pdfDoc.embedPng(origBytes);
        } else {
          embeddedImage = await pdfDoc.embedJpg(compressedJpgBytes);
        }
      }

      addImagePage(pdfDoc, embeddedImage, refW, refH, pageMode);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (isCancelled && isCancelled()) return null;
    if (onProgress) onProgress(95, "Packing PDF...");

    const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
    if (onProgress) onProgress(100, "Ready");
    return pdfBytes;
  }

  submitBtn.addEventListener("click", () => {
    const { showToast, openDownloadOptionsModal } = window.DocuConUtils;

    if (imageQueue.length === 0) {
      showToast("Please add at least one image.", "error");
      return;
    }

    const snapshot = imageQueue.slice();
    const pageMode = pageSizeSelect.value;
    const timestamp = new Date().toISOString().slice(0, 10);

    openDownloadOptionsModal({
      title: "Choose PDF Quality & Size",
      subtitle: `${snapshot.length} ${snapshot.length === 1 ? "image" : "images"} ready — compare exact sizes below before downloading.`,
      note: "All sizes are calculated locally inside your browser. Nothing is uploaded.",
      variants: [
        {
          id: "best",
          label: "Best Quality (Original)",
          shortLabel: "Best Quality",
          description: "Keeps full camera resolution & original image files.",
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
          description: "Compact size for email & uploads (max 1280px, lighter JPEG).",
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