/**
 * DocuCon Feature Module: Split / Extract PDF Pages
 * Extracts requested pages locally and opens a 3-tier quality & size picker before download.
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("split-dropzone");
  const inputEl = document.getElementById("split-input");
  const workspaceEl = document.getElementById("split-workspace");
  const fileInfoEl = document.getElementById("split-file-info");
  const rangeInputEl = document.getElementById("split-range");
  const resetBtn = document.getElementById("split-reset-btn");
  const submitBtn = document.getElementById("split-submit-btn");

  if (!dropzoneEl || !inputEl) return;

  // Update button label cleanly without editing index.html
  submitBtn.textContent = "Extract PDF & Choose Size";

  let currentPdf = null;

  async function handleFileSelected(files) {
    const { PDFDocument } = window.PDFLib;
    const { showToast, formatBytes, escapeHtml } = window.DocuConUtils;

    const pdfFiles = files.filter(
      (file) =>
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
    );

    if (pdfFiles.length === 0) {
      showToast("Please select a valid PDF (.pdf) file.", "error");
      return;
    }

    if (pdfFiles.length > 1) {
      showToast("Split mode works on one PDF at a time. Loaded the first file.", "info");
    }

    const file = pdfFiles[0];

    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const pdfDoc = await PDFDocument.load(bytes);
      const pageCount = pdfDoc.getPageCount();

      if (pageCount === 0) {
        showToast("This PDF has 0 pages.", "error");
        return;
      }

      currentPdf = { name: file.name, size: file.size, pageCount, bytes };

      fileInfoEl.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-xs shrink-0">
            PDF
          </div>
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate" title="${escapeHtml(file.name)}">
              ${escapeHtml(file.name)}
            </p>
            <p class="text-xs text-slate-500">
              ${formatBytes(file.size)} &bull; <span class="font-semibold text-indigo-600">${pageCount} ${pageCount === 1 ? "Page" : "Pages"} Available</span>
            </p>
          </div>
        </div>
        <span class="text-xs font-medium bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full shrink-0">
          Ready
        </span>
      `;

      dropzoneEl.classList.add("hidden");
      workspaceEl.classList.remove("hidden");
      rangeInputEl.value = pageCount === 1 ? "1" : "";
      rangeInputEl.focus();

      showToast(`Loaded "${file.name}" (${pageCount} pages).`, "success");
    } catch (err) {
      console.error("Failed to load PDF for splitting:", err);
      showToast(
        `Could not read "${file.name}". It may be password-protected or corrupted.`,
        "error"
      );
    }
  }

  function parsePageRanges(inputStr, maxPages) {
    const cleaned = inputStr.trim();
    if (!cleaned) {
      throw new Error("Please enter page numbers or ranges (e.g., 1-3, 5).");
    }

    const parts = cleaned.split(",");
    const zeroBasedIndices = [];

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
          zeroBasedIndices.push(p - 1);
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

        zeroBasedIndices.push(pageNum - 1);
      }
    }

    if (zeroBasedIndices.length === 0) {
      throw new Error("Please enter at least one valid page number.");
    }

    return zeroBasedIndices;
  }

  function resetSplitWorkspace() {
    currentPdf = null;
    rangeInputEl.value = "";
    fileInfoEl.innerHTML = "";
    workspaceEl.classList.add("hidden");
    dropzoneEl.classList.remove("hidden");
  }

  resetBtn.addEventListener("click", resetSplitWorkspace);

  rangeInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitBtn.click();
    }
  });

  submitBtn.addEventListener("click", async () => {
    const { showToast, compressPdfBytes, openDownloadOptionsModal } = window.DocuConUtils;
    const { PDFDocument } = window.PDFLib;

    if (!currentPdf) {
      showToast("Please select a PDF file first.", "error");
      return;
    }

    let pageIndices;
    try {
      pageIndices = parsePageRanges(rangeInputEl.value, currentPdf.pageCount);
    } catch (validationErr) {
      showToast(validationErr.message, "error");
      rangeInputEl.focus();
      return;
    }

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Extracting Pages...";

    try {
      const srcPdf = await PDFDocument.load(currentPdf.bytes);
      const extractedPdf = await PDFDocument.create();

      const copiedPages = await extractedPdf.copyPages(srcPdf, pageIndices);
      copiedPages.forEach((page) => extractedPdf.addPage(page));

      const bestBytes = await extractedPdf.save({ useObjectStreams: true });
      const baseName = currentPdf.name.replace(/\.pdf$/i, "");
      const pageTotal = pageIndices.length;
      const autoCompress = pageTotal <= 25 && Boolean(window.pdfjsLib);

      openDownloadOptionsModal({
        title: "Choose Extracted PDF Quality & Size",
        subtitle: `Extracted ${pageTotal} ${pageTotal === 1 ? "page" : "pages"} — select the version you want to download.`,
        note: autoCompress
          ? "Best Quality preserves selectable text & vector clarity. Balanced and Compressed flatten pages to optimized images for smaller file size."
          : `You extracted ${pageTotal} pages. Click "Calculate Size" on Balanced or Compressed only if you need a smaller image-flattened PDF.`,
        variants: [
          {
            id: "best",
            label: "Best Quality (Original)",
            shortLabel: "Best Quality",
            description: "Original sharpness & selectable text kept intact.",
            filename: `${baseName}-extracted.pdf`,
            autoRun: true,
            build: async () => bestBytes,
          },
          {
            id: "balanced",
            label: "Balanced",
            shortLabel: "Balanced",
            description: "Sharp visual quality for sharing (flattens text).",
            recommended: true,
            filename: `${baseName}-extracted-balanced.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              compressPdfBytes(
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
            filename: `${baseName}-extracted-compressed.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              compressPdfBytes(
                bestBytes,
                { scale: 1.0, quality: 0.42, maxEdge: 1600 },
                onProgress,
                isCancelled
              ),
          },
        ],
      });
    } catch (err) {
      console.error("Split failed:", err);
      showToast("An error occurred while extracting pages.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });

  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFileSelected);
});