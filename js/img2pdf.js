/**
 * DocuCon Feature Module: Images to PDF Converter
 * Converts JPG, PNG, and WebP images into a multi-page PDF 100% locally in browser memory.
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

  // Stores queued images in user-defined page order
  // Format: { id: string, name: string, size: number, type: string, file: File, previewUrl: string }
  let imageQueue = [];

  /**
   * Escapes special HTML characters in file names
   */
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  /**
   * Adds selected/dropped image files to the queue and renders thumbnails
   */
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

  /**
   * Renders thumbnail preview cards with page numbers and reorder controls
   */
  function renderImageGrid() {
    const { formatBytes } = window.DocuConUtils;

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
            <!-- Page Badge -->
            <span class="absolute top-2 left-2 z-10 bg-slate-900/80 text-white text-[11px] font-bold px-2 py-0.5 rounded-md">
              Page ${index + 1}
            </span>

            <!-- Remove Button -->
            <button
              type="button"
              data-action="remove"
              data-index="${index}"
              title="Remove Image"
              class="absolute top-2 right-2 z-10 w-6 h-6 rounded-full bg-white/90 hover:bg-rose-600 text-slate-700 hover:text-white shadow-sm flex items-center justify-center text-xs font-bold transition cursor-pointer"
            >
              &times;
            </button>

            <!-- Thumbnail -->
            <div class="aspect-[4/3] bg-slate-200/60 overflow-hidden flex items-center justify-center">
              <img
                src="${item.previewUrl}"
                alt="${escapeHtml(item.name)}"
                class="w-full h-full object-cover"
              />
            </div>

            <!-- File Info & Reorder Controls -->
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

  /**
   * Handles Move Left, Move Right, and Remove actions on image cards
   */
  previewListEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;

    const action = btn.dataset.action;
    const index = parseInt(btn.dataset.index, 10);

    if (Number.isNaN(index) || index < 0 || index >= imageQueue.length) return;

    if (action === "left" && index > 0) {
      [imageQueue[index - 1], imageQueue[index]] = [
        imageQueue[index],
        imageQueue[index - 1],
      ];
      renderImageGrid();
    } else if (action === "right" && index < imageQueue.length - 1) {
      [imageQueue[index], imageQueue[index + 1]] = [
        imageQueue[index + 1],
        imageQueue[index],
      ];
      renderImageGrid();
    } else if (action === "remove") {
      URL.revokeObjectURL(imageQueue[index].previewUrl);
      imageQueue.splice(index, 1);
      renderImageGrid();
    }
  });

  /**
   * Clears all images and frees object URL memory
   */
  clearBtn.addEventListener("click", () => {
    imageQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    imageQueue = [];
    renderImageGrid();
    window.DocuConUtils.showToast("Removed all images.", "info");
  });

  /**
   * Converts WebP (or any browser-decodable image) into PNG Uint8Array via offscreen Canvas
   */
  function convertToPngBytes(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);

          canvas.toBlob((blob) => {
            URL.revokeObjectURL(url);
            if (!blob) {
              reject(new Error("Canvas conversion failed"));
              return;
            }
            blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
          }, "image/png");
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`Failed to decode image: ${file.name}`));
      };

      img.src = url;
    });
  }

  /**
   * Builds the PDF from queued images according to selected page dimensions
   */
  submitBtn.addEventListener("click", async () => {
    const { showToast, downloadBlob } = window.DocuConUtils;
    const { PDFDocument } = window.PDFLib;

    if (imageQueue.length === 0) {
      showToast("Please add at least one image.", "error");
      return;
    }

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Generating PDF...";

    try {
      const pdfDoc = await PDFDocument.create();
      const pageMode = pageSizeSelect.value; // "fit" | "a4" | "letter"

      // Standard PDF point dimensions (72 DPI)
      const PAGE_SIZES = {
        a4: [595.28, 841.89],
        letter: [612, 792],
      };

      for (const item of imageQueue) {
        let embeddedImage;
        const isJpg =
          item.type === "image/jpeg" ||
          item.type === "image/jpg" ||
          /\.jpe?g$/i.test(item.name);
        const isPng =
          item.type === "image/png" || /\.png$/i.test(item.name);

        if (isJpg) {
          const bytes = new Uint8Array(await item.file.arrayBuffer());
          embeddedImage = await pdfDoc.embedJpg(bytes);
        } else if (isPng) {
          const bytes = new Uint8Array(await item.file.arrayBuffer());
          embeddedImage = await pdfDoc.embedPng(bytes);
        } else {
          // Convert WebP or other formats to PNG bytes first
          const pngBytes = await convertToPngBytes(item.file);
          embeddedImage = await pdfDoc.embedPng(pngBytes);
        }

        const imgWidth = embeddedImage.width;
        const imgHeight = embeddedImage.height;

        if (pageMode === "fit") {
          const page = pdfDoc.addPage([imgWidth, imgHeight]);
          page.drawImage(embeddedImage, {
            x: 0,
            y: 0,
            width: imgWidth,
            height: imgHeight,
          });
        } else {
          const [pageWidth, pageHeight] = PAGE_SIZES[pageMode] || PAGE_SIZES.a4;
          const margin = 24; // 24pt clean white border
          const maxW = pageWidth - margin * 2;
          const maxH = pageHeight - margin * 2;

          const scale = Math.min(maxW / imgWidth, maxH / imgHeight);
          const drawWidth = imgWidth * scale;
          const drawHeight = imgHeight * scale;

          // Center image on the page
          const x = (pageWidth - drawWidth) / 2;
          const y = (pageHeight - drawHeight) / 2;

          const page = pdfDoc.addPage([pageWidth, pageHeight]);
          page.drawImage(embeddedImage, {
            x,
            y,
            width: drawWidth,
            height: drawHeight,
          });
        }
      }

      const pdfBytes = await pdfDoc.save();
      const timestamp = new Date().toISOString().slice(0, 10);
      downloadBlob(pdfBytes, `DocuCon-Images-${timestamp}.pdf`);

      showToast("PDF created from images! Download started.", "success");
    } catch (err) {
      console.error("Images to PDF failed:", err);
      showToast("Could not convert one or more images. Try valid JPG/PNG files.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });

  // Bind dropzone & file input
  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleImagesAdded);
});