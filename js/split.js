/**
 * DocuCon Feature Module: Split / Extract PDF Pages
 * Parses page ranges (e.g., "1-3, 5, 7-9") and builds a new PDF locally in browser memory.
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

  // Holds the currently loaded single PDF state
  // Format: { name: string, size: number, pageCount: number, bytes: Uint8Array } | null
  let currentPdf = null;

  /**
   * Escapes HTML special characters in file names
   */
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  /**
   * Loads a single PDF file into memory and displays the split workspace
   */
  async function handleFileSelected(files) {
    const { PDFDocument } = window.PDFLib;
    const { showToast, formatBytes } = window.DocuConUtils;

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

      currentPdf = {
        name: file.name,
        size: file.size,
        pageCount,
        bytes,
      };

      // Render file summary card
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

      // Toggle UI from dropzone to workspace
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

  /**
   * Parses a user-entered page string (e.g., "1-3, 5, 8") into 0-based page indices.
   * Throws descriptive Error messages for invalid syntax or out-of-bounds numbers.
   */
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

      // Range format: "start-end"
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
        // Single page format: "5"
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

  /**
   * Resets split workspace back to file selection dropzone
   */
  function resetSplitWorkspace() {
    currentPdf = null;
    rangeInputEl.value = "";
    fileInfoEl.innerHTML = "";
    workspaceEl.classList.add("hidden");
    dropzoneEl.classList.remove("hidden");
  }

  resetBtn.addEventListener("click", resetSplitWorkspace);

  // Allow pressing Enter inside the range input to trigger extraction
  rangeInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitBtn.click();
    }
  });

  /**
   * Extracts requested pages and triggers browser download
   */
  submitBtn.addEventListener("click", async () => {
    const { showToast, downloadBlob } = window.DocuConUtils;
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

      const outBytes = await extractedPdf.save();
      const baseName = currentPdf.name.replace(/\.pdf$/i, "");
      downloadBlob(outBytes, `${baseName}-extracted.pdf`);

      showToast(
        `Extracted ${pageIndices.length} ${pageIndices.length === 1 ? "page" : "pages"}! Download started.`,
        "success"
      );
    } catch (err) {
      console.error("Split failed:", err);
      showToast("An error occurred while extracting pages.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });

  // Bind dropzone & file input
  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFileSelected);
});