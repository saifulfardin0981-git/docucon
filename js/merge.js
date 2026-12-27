/**
 * DocuCon Feature Module: Merge Multiple PDFs
 * Merges PDFs locally with UI yields and fast saving, then opens the quality/size picker.
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("merge-dropzone");
  const inputEl = document.getElementById("merge-input");
  const fileListEl = document.getElementById("merge-file-list");
  const actionsEl = document.getElementById("merge-actions");
  const clearBtn = document.getElementById("merge-clear-btn");
  const submitBtn = document.getElementById("merge-submit-btn");

  if (!dropzoneEl || !inputEl) return;

  const submitLabelSpan = submitBtn.querySelector("span");
  if (submitLabelSpan) {
    submitLabelSpan.textContent = "Merge PDF & Choose Size";
  }

  let mergeQueue = [];

  async function handleFilesAdded(files) {
    const utils = window.DocuConUtils;
    const { PDFDocument } = window.PDFLib;

    const pdfFiles = files.filter(
      (file) =>
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
    );

    if (pdfFiles.length === 0) {
      utils.showToast("Please select valid PDF (.pdf) files only.", "error");
      return;
    }

    if (pdfFiles.length < files.length) {
      utils.showToast("Skipped non-PDF files. Only PDFs were added.", "info");
    }

    let addedCount = 0;

    for (const file of pdfFiles) {
      try {
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        const pdfDoc = await PDFDocument.load(bytes);
        const pageCount = pdfDoc.getPageCount();

        mergeQueue.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          size: file.size,
          pageCount,
          bytes,
        });

        addedCount++;
        await utils.yieldToUI(10);
      } catch (err) {
        console.error(`Failed to load ${file.name}:`, err);
        utils.showToast(
          `Could not read "${file.name}". It may be password-protected or corrupted.`,
          "error"
        );
      }
    }

    if (addedCount > 0) {
      renderQueue();
      utils.showToast(
        `Added ${addedCount} PDF ${addedCount === 1 ? "file" : "files"}.`,
        "success"
      );
    }
  }

  function renderQueue() {
    const utils = window.DocuConUtils;

    if (mergeQueue.length === 0) {
      fileListEl.innerHTML = "";
      fileListEl.classList.add("hidden");
      actionsEl.classList.add("hidden");
      return;
    }

    fileListEl.classList.remove("hidden");
    actionsEl.classList.remove("hidden");

    const totalPages = mergeQueue.reduce((sum, item) => sum + item.pageCount, 0);

    const summaryHeader = `
      <div class="flex items-center justify-between text-xs font-semibold text-slate-500 px-1 pb-1">
        <span>Selected Files (${mergeQueue.length}) — Arrange order from top to bottom</span>
        <span class="text-indigo-600">${totalPages} Total ${totalPages === 1 ? "Page" : "Pages"}</span>
      </div>
    `;

    const itemsHtml = mergeQueue
      .map((item, index) => {
        const isFirst = index === 0;
        const isLast = index === mergeQueue.length - 1;

        return `
          <div class="flex items-center justify-between gap-3 p-3 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl transition">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-6 h-6 rounded-md bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center shrink-0">
                ${index + 1}
              </span>
              <div class="min-w-0">
                <p class="text-sm font-semibold text-slate-800 truncate" title="${utils.escapeHtml(item.name)}">
                  ${utils.escapeHtml(item.name)}
                </p>
                <p class="text-xs text-slate-500">
                  ${utils.formatBytes(item.size)} &bull; <span class="font-medium text-slate-700">${item.pageCount} ${item.pageCount === 1 ? "page" : "pages"}</span>
                </p>
              </div>
            </div>

            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-action="up"
                data-index="${index}"
                ${isFirst ? "disabled" : ""}
                title="Move Up"
                class="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-indigo-600 hover:border-indigo-300 disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M5 15l7-7 7 7" />
                </svg>
              </button>

              <button
                type="button"
                data-action="down"
                data-index="${index}"
                ${isLast ? "disabled" : ""}
                title="Move Down"
                class="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-indigo-600 hover:border-indigo-300 disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              <button
                type="button"
                data-action="remove"
                data-index="${index}"
                title="Remove File"
                class="p-1.5 ml-1 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-300 transition cursor-pointer"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        `;
      })
      .join("");

    fileListEl.innerHTML = summaryHeader + itemsHtml;
  }

  fileListEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;

    const action = btn.dataset.action;
    const index = parseInt(btn.dataset.index, 10);
    if (Number.isNaN(index) || index < 0 || index >= mergeQueue.length) return;

    if (action === "up" && index > 0) {
      [mergeQueue[index - 1], mergeQueue[index]] = [mergeQueue[index], mergeQueue[index - 1]];
      renderQueue();
    } else if (action === "down" && index < mergeQueue.length - 1) {
      [mergeQueue[index], mergeQueue[index + 1]] = [mergeQueue[index + 1], mergeQueue[index]];
      renderQueue();
    } else if (action === "remove") {
      mergeQueue.splice(index, 1);
      renderQueue();
    }
  });

  clearBtn.addEventListener("click", () => {
    mergeQueue = [];
    renderQueue();
    window.DocuConUtils.showToast("Cleared all files.", "info");
  });

  submitBtn.addEventListener("click", async () => {
    const utils = window.DocuConUtils;
    const { PDFDocument } = window.PDFLib;

    if (mergeQueue.length < 2) {
      utils.showToast("Please add at least 2 PDF files to merge.", "error");
      return;
    }

    const originalHtml = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span>Merging PDFs...</span>`;
    await utils.yieldToUI(30);

    try {
      const mergedPdf = await PDFDocument.create();
      let totalPages = 0;

      for (const item of mergeQueue) {
        const srcPdf = await PDFDocument.load(item.bytes);
        const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
        copiedPages.forEach((page) => mergedPdf.addPage(page));
        totalPages += srcPdf.getPageCount();
        await utils.yieldToUI(10);
      }

      const bestBytes = await mergedPdf.save({ useObjectStreams: false });
      const timestamp = new Date().toISOString().slice(0, 10);
      const autoCompress = totalPages <= 15 && Boolean(window.pdfjsLib);

      utils.openDownloadOptionsModal({
        title: "Choose Merged PDF Quality & Size",
        subtitle: `${mergeQueue.length} files merged (${totalPages} ${totalPages === 1 ? "page" : "pages"}) — select your preferred file size.`,
        note: autoCompress
          ? "Best Quality preserves selectable text & vector clarity. Balanced and Compressed flatten pages to optimized images for smaller file size."
          : `This merged PDF has ${totalPages} pages. Click "Calculate Size" on Balanced or Compressed only if you need a smaller image-flattened PDF.`,
        variants: [
          {
            id: "best",
            label: "Best Quality (Original)",
            shortLabel: "Best Quality",
            description: "Original sharpness & selectable text kept intact.",
            filename: `DocuCon-Merged-${timestamp}.pdf`,
            autoRun: true,
            build: async () => bestBytes,
          },
          {
            id: "balanced",
            label: "Balanced",
            shortLabel: "Balanced",
            description: "Sharp visual quality for sharing (flattens text).",
            recommended: true,
            filename: `DocuCon-Merged-Balanced-${timestamp}.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                bestBytes,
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
            filename: `DocuCon-Merged-Compressed-${timestamp}.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                bestBytes,
                { scale: 1.0, quality: 0.42, maxEdge: 1600 },
                onProgress,
                isCancelled
              ),
          },
        ],
      });
    } catch (err) {
      console.error("Merge failed:", err);
      utils.showToast(err?.message || "An error occurred while merging your PDFs.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalHtml;
    }
  });

  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFilesAdded);
});