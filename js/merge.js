/**
 * DocuCon Feature Module: Merge Multiple PDFs
 * Uses pdf-lib entirely in browser memory (zero server upload).
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("merge-dropzone");
  const inputEl = document.getElementById("merge-input");
  const fileListEl = document.getElementById("merge-file-list");
  const actionsEl = document.getElementById("merge-actions");
  const clearBtn = document.getElementById("merge-clear-btn");
  const submitBtn = document.getElementById("merge-submit-btn");

  if (!dropzoneEl || !inputEl) return;

  // Stores loaded PDF objects in user-defined order
  // Format: { id: string, name: string, size: number, pageCount: number, bytes: Uint8Array }
  let mergeQueue = [];

  /**
   * Escapes special HTML characters in file names to prevent UI breakage
   */
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  /**
   * Reads dropped/selected PDF files, validates them with pdf-lib, and adds to queue
   */
  async function handleFilesAdded(files) {
    const { PDFDocument } = window.PDFLib;
    const { showToast } = window.DocuConUtils;

    const pdfFiles = files.filter(
      (file) =>
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
    );

    if (pdfFiles.length === 0) {
      showToast("Please select valid PDF (.pdf) files only.", "error");
      return;
    }

    if (pdfFiles.length < files.length) {
      showToast("Skipped non-PDF files. Only PDFs were added.", "info");
    }

    let addedCount = 0;

    for (const file of pdfFiles) {
      try {
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);

        // Load PDF in memory to validate structure & read page count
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
      } catch (err) {
        console.error(`Failed to load ${file.name}:`, err);
        showToast(
          `Could not read "${file.name}". It may be password-protected or corrupted.`,
          "error"
        );
      }
    }

    if (addedCount > 0) {
      renderQueue();
      showToast(
        `Added ${addedCount} PDF ${addedCount === 1 ? "file" : "files"}.`,
        "success"
      );
    }
  }

  /**
   * Renders the sortable list of selected PDF files
   */
  function renderQueue() {
    const { formatBytes } = window.DocuConUtils;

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
                <p class="text-sm font-semibold text-slate-800 truncate" title="${escapeHtml(item.name)}">
                  ${escapeHtml(item.name)}
                </p>
                <p class="text-xs text-slate-500">
                  ${formatBytes(item.size)} &bull; <span class="font-medium text-slate-700">${item.pageCount} ${item.pageCount === 1 ? "page" : "pages"}</span>
                </p>
              </div>
            </div>

            <!-- Reorder & Remove Buttons -->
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

  /**
   * Handles Move Up, Move Down, and Remove button clicks via event delegation
   */
  fileListEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;

    const action = btn.dataset.action;
    const index = parseInt(btn.dataset.index, 10);

    if (Number.isNaN(index) || index < 0 || index >= mergeQueue.length) return;

    if (action === "up" && index > 0) {
      [mergeQueue[index - 1], mergeQueue[index]] = [
        mergeQueue[index],
        mergeQueue[index - 1],
      ];
      renderQueue();
    } else if (action === "down" && index < mergeQueue.length - 1) {
      [mergeQueue[index], mergeQueue[index + 1]] = [
        mergeQueue[index + 1],
        mergeQueue[index],
      ];
      renderQueue();
    } else if (action === "remove") {
      mergeQueue.splice(index, 1);
      renderQueue();
    }
  });

  /**
   * Clears all files from the merge queue
   */
  clearBtn.addEventListener("click", () => {
    mergeQueue = [];
    renderQueue();
    window.DocuConUtils.showToast("Cleared all files.", "info");
  });

  /**
   * Merges all queued PDFs in order and triggers local download
   */
  submitBtn.addEventListener("click", async () => {
    const { showToast, downloadBlob } = window.DocuConUtils;
    const { PDFDocument } = window.PDFLib;

    if (mergeQueue.length < 2) {
      showToast("Please add at least 2 PDF files to merge.", "error");
      return;
    }

    const originalHtml = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span>Merging PDFs...</span>`;

    try {
      const mergedPdf = await PDFDocument.create();

      for (const item of mergeQueue) {
        const srcPdf = await PDFDocument.load(item.bytes);
        const copiedPages = await mergedPdf.copyPages(
          srcPdf,
          srcPdf.getPageIndices()
        );
        copiedPages.forEach((page) => mergedPdf.addPage(page));
      }

      const mergedBytes = await mergedPdf.save();
      const timestamp = new Date().toISOString().slice(0, 10);
      downloadBlob(mergedBytes, `DocuCon-Merged-${timestamp}.pdf`);

      showToast("PDFs merged successfully! Download started.", "success");
    } catch (err) {
      console.error("Merge failed:", err);
      showToast("An error occurred while merging your PDFs.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalHtml;
    }
  });

  // Bind dropzone & file input
  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFilesAdded);
});