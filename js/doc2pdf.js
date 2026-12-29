/**
 * DocuCon Feature Module: Word (.docx), TXT & Markdown to PDF Converter
 * - Converts .docx locally via Mammoth.js (+ native safe parser for .txt/.md)
 * - Isolated sanitized HTML preview supporting English & Bangla/Unicode fonts
 * - Smart whitespace-row page slicing so lines are not cut mid-row
 * - Offers both instant 1-click PDF (+ 3-tier size picker) and Vector Print PDF
 */

document.addEventListener("DOMContentLoaded", () => {
  const dropzoneEl = document.getElementById("doc2pdf-dropzone");
  const inputEl = document.getElementById("doc2pdf-input");
  const workspaceEl = document.getElementById("doc2pdf-workspace");
  const fileInfoEl = document.getElementById("doc2pdf-file-info");

  const pageSizeEl = document.getElementById("doc2pdf-page-size");
  const marginEl = document.getElementById("doc2pdf-margin");
  const fontEl = document.getElementById("doc2pdf-font");
  const fontSizeEl = document.getElementById("doc2pdf-font-size");

  const warningsEl = document.getElementById("doc2pdf-warnings");
  const previewFrameEl = document.getElementById("doc2pdf-preview-frame");

  const progressWrapEl = document.getElementById("doc2pdf-progress-wrap");
  const progressLabelEl = document.getElementById("doc2pdf-progress-label");
  const progressPercentEl = document.getElementById("doc2pdf-progress-percent");
  const progressBarEl = document.getElementById("doc2pdf-progress-bar");

  const resetBtn = document.getElementById("doc2pdf-reset-btn");
  const printBtn = document.getElementById("doc2pdf-print-btn");
  const submitBtn = document.getElementById("doc2pdf-submit-btn");

  if (!dropzoneEl || !inputEl || !previewFrameEl) return;

  const PAGE_SIZES = {
    a4: { label: "A4", cssSize: "A4", widthPt: 595.28, heightPt: 841.89, widthPx: 794, heightPx: 1123 },
    letter: { label: "US Letter", cssSize: "letter", widthPt: 612, heightPt: 792, widthPx: 816, heightPx: 1056 },
  };

  const MARGINS = {
    narrow: { label: "Narrow", mm: 12, px: 45 },
    normal: { label: "Normal", mm: 20, px: 76 },
    wide: { label: "Wide", mm: 28, px: 106 },
  };

  const FONT_STACKS = {
    sans: '"Segoe UI", Calibri, "Noto Sans Bengali", "Nirmala UI", "Hind Siliguri", Arial, Helvetica, sans-serif',
    serif: 'Georgia, "Times New Roman", "Noto Serif Bengali", Vrinda, SolaimanLipi, serif',
    mono: 'Consolas, "Courier New", "Noto Sans Bengali", "Nirmala UI", monospace',
  };

  let currentFile = null; // { name, size, ext }
  let sanitizedBodyHtml = "";
  let isConverting = false;

  function setProgress(pct, label) {
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    progressBarEl.style.width = `${safePct}\%`; progressPercentEl.textContent = `${safePct}%`;
    if (label) progressLabelEl.textContent = label;
  }

  function getLayoutConfig() {
    const page = PAGE_SIZES[pageSizeEl.value] || PAGE_SIZES.a4;
    const margin = MARGINS[marginEl.value] || MARGINS.normal;
    const fontFamily = FONT_STACKS[fontEl.value] || FONT_STACKS.sans;
    const fontSizePt = Math.max(8, Math.min(18, parseFloat(fontSizeEl.value) || 11));
    return { page, margin, fontFamily, fontSizePt };
  }

  /**
   * Strips executable tags, event handlers, and unsafe URLs from converted HTML
   */
  function sanitizeHtml(rawHtml) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml || "", "text/html");

    const blockedTags = doc.querySelectorAll(
      "script, style, iframe, object, embed, link, meta, form, input, button, textarea, select"
    );
    blockedTags.forEach((node) => node.remove());

    const allEls = doc.body.querySelectorAll("*");
    allEls.forEach((el) => {
      Array.from(el.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const val = (attr.value || "").trim().toLowerCase();

        if (name.startsWith("on") || name === "srcdoc") {
          el.removeAttribute(attr.name);
          return;
        }

        if (name === "href") {
          if (val.startsWith("javascript:") || val.startsWith("vbscript:") || val.startsWith("data:")) {
            el.removeAttribute(attr.name);
          } else if (val.startsWith("http://") || val.startsWith("https://")) {
            el.setAttribute("target", "_blank");
            el.setAttribute("rel", "noopener noreferrer");
          }
        }

        if (name === "src") {
          const isSafeImage =
            val.startsWith("data:image/") ||
            val.startsWith("https://") ||
            val.startsWith("http://");
          if (!isSafeImage) el.removeAttribute(attr.name);
        }

        if (name === "loading") {
          el.removeAttribute(attr.name);
        }
      });
    });

    return doc.body.innerHTML;
  }

  function applyInlineMarkdown(escapedLine) {
    return escapedLine
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  }

  function textToHtml(rawText, isMarkdown) {
    const utils = window.DocuConUtils;
    const normalized = (rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    if (!normalized.trim()) {
      return "<p><em>(This file appears to be empty.)</em></p>";
    }

    if (!isMarkdown) {
      const escaped = utils.escapeHtml(normalized);
      const blocks = escaped.split(/\n{2,}/);
      return blocks
        .map((blk) => `<p>${blk.replace(/\n/g, "<br />")}</p>`)
        .join("\n");
    }

    // Safe lightweight Markdown conversion (HTML escaped before formatting)
    const lines = normalized.split("\n");
    const out = [];
    let inUl = false;
    let inOl = false;
    let inCode = false;
    let codeLines = [];

    function closeLists() {
      if (inUl) {
        out.push("</ul>");
        inUl = false;
      }
      if (inOl) {
        out.push("</ol>");
        inOl = false;
      }
    }

    for (const line of lines) {
      if (/^```/.test(line.trim())) {
        closeLists();
        if (inCode) {
          out.push(`<pre><code>${utils.escapeHtml(codeLines.join("\n"))}</code></pre>`);
          codeLines = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }

      if (inCode) {
        codeLines.push(line);
        continue;
      }

      const trimmed = line.trim();
      if (!trimmed) {
        closeLists();
        continue;
      }

      if (/^---+$/.test(trimmed)) {
        closeLists();
        out.push("<hr />");
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        closeLists();
        const level = headingMatch[1].length;
        out.push(`<h${level}>${applyInlineMarkdown(utils.escapeHtml(headingMatch[2]))}</h${level}>`);
        continue;
      }

      const ulMatch = trimmed.match(/^[-*+]\s+(.*)$/);
      if (ulMatch) {
        if (inOl) {
          out.push("</ol>");
          inOl = false;
        }
        if (!inUl) {
          out.push("<ul>");
          inUl = true;
        }
        out.push(`<li>${applyInlineMarkdown(utils.escapeHtml(ulMatch[1]))}</li>`);
        continue;
      }

      const olMatch = trimmed.match(/^\d+\.\s+(.*)$/);
      if (olMatch) {
        if (inUl) {
          out.push("</ul>");
          inUl = false;
        }
        if (!inOl) {
          out.push("<ol>");
          inOl = true;
        }
        out.push(`<li>${applyInlineMarkdown(utils.escapeHtml(olMatch[1]))}</li>`);
        continue;
      }

      const bqMatch = trimmed.match(/^>\s?(.*)$/);
      if (bqMatch) {
        closeLists();
        out.push(`<blockquote><p>${applyInlineMarkdown(utils.escapeHtml(bqMatch[1]))}</p></blockquote>`);
        continue;
      }

      closeLists();
      out.push(`<p>${applyInlineMarkdown(utils.escapeHtml(line))}</p>`);
    }

    if (inCode) {
      out.push(`<pre><code>${utils.escapeHtml(codeLines.join("\n"))}</code></pre>`);
    }
    closeLists();
    return out.join("\n");
  }

  /**
   * Builds standalone styled HTML document for preview, canvas capture, or print PDF
   */
  function buildDocumentHtml(mode) {
    const { page, margin, fontFamily, fontSizePt } = getLayoutConfig();
    const contentWidthPx = page.widthPx - margin.px * 2;
    const titleSafe = window.DocuConUtils.escapeHtml(
      (currentFile?.name || "document").replace(/\.(docx|txt|md)$/i, "")
    );

    const sharedDocCss = `
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        color: #1e293b;
        font-family: ${fontFamily};
        font-size: ${fontSizePt}pt;
        line-height: 1.55;
        word-wrap: break-word;
        overflow-wrap: break-word;
      }
      #doc-root h1, #doc-root h2, #doc-root h3, #doc-root h4, #doc-root h5, #doc-root h6 {
        color: #0f172a;
        font-weight: 700;
        line-height: 1.3;
        margin: 1.05em 0 0.45em;
      }
      #doc-root h1 { font-size: 1.85em; }
      #doc-root h2 { font-size: 1.45em; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.2em; }
      #doc-root h3 { font-size: 1.2em; }
      #doc-root h4 { font-size: 1.08em; }
      #doc-root p { margin: 0 0 0.7em; }
      #doc-root ul, #doc-root ol { margin: 0.4em 0 0.8em; padding-left: 1.6em; }
      #doc-root li { margin-bottom: 0.28em; }
      #doc-root table {
        width: 100%;
        border-collapse: collapse;
        margin: 0.85em 0;
        font-size: 0.94em;
      }
      #doc-root th, #doc-root td {
        border: 1px solid #cbd5e1;
        padding: 6px 8px;
        text-align: left;
        vertical-align: top;
      }
      #doc-root th {
        background-color: #f1f5f9;
        font-weight: 700;
      }
      #doc-root blockquote {
        margin: 0.8em 0;
        padding: 0.4em 0.9em;
        border-left: 3px solid #6366f1;
        background-color: #f8fafc;
        color: #334155;
      }
      #doc-root pre {
        background-color: #f1f5f9;
        border: 1px solid #e2e8f0;
        border-radius: 6px;
        padding: 10px 12px;
        white-space: pre-wrap;
        word-break: break-word;
        font-family: Consolas, "Courier New", monospace;
        font-size: 0.9em;
      }
      #doc-root code {
        background-color: #f1f5f9;
        padding: 1px 4px;
        border-radius: 3px;
        font-family: Consolas, "Courier New", monospace;
        font-size: 0.92em;
      }
      #doc-root pre code { background: none; padding: 0; }
      #doc-root img {
        max-width: 100%;
        height: auto;
        display: block;
        margin: 0.65em 0;
      }
      #doc-root a { color: #4f46e5; text-decoration: underline; }
      #doc-root hr { border: none; border-top: 1px solid #cbd5e1; margin: 1.1em 0; }
      #doc-root > :first-child { margin-top: 0; }
      #doc-root > :last-child { margin-bottom: 0; }
    `;

    if (mode === "preview") {
      return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${titleSafe}</title>
  <style>
    ${sharedDocCss}
    body {
      background-color: #e2e8f0;
      padding: 16px;
    }
    #doc-root {
      background-color: #ffffff;
      max-width: ${page.widthPx}px;
      min-height: 360px;
      margin: 0 auto;
      padding: ${Math.max(18, Math.round(margin.px * 0.85))}px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.12);
      border-radius: 4px;
    }
  </style>
</head>
<body>
  <div id="doc-root">${sanitizedBodyHtml}</div>
</body>
</html>`;
    }

    if (mode === "print") {
      return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${titleSafe}</title>
  <style>
    @page { size: ${page.cssSize}; margin: ${margin.mm}mm; }
    ${sharedDocCss}
    body { background-color: #ffffff; }
    #doc-root { width: 100%; padding: 0; margin: 0; }
    #doc-root tr, #doc-root img, #doc-root blockquote, #doc-root pre { break-inside: avoid; }
    #doc-root h1, #doc-root h2, #doc-root h3 { break-after: avoid; }
  </style>
</head>
<body>
  <div id="doc-root">${sanitizedBodyHtml}</div>
</body>
</html>`;
    }

    // "capture" mode for exact 1:1 html2canvas slicing with white PDF margins applied per page
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${titleSafe}</title>
  <style>
    ${sharedDocCss}
    body { background-color: #ffffff; margin: 0; padding: 0; }
    #doc-root {
      width: ${contentWidthPx}px;
      background-color: #ffffff;
      padding: 4px 0;
      margin: 0;
    }
  </style>
</head>
<body>
  <div id="doc-root">${sanitizedBodyHtml}</div>
</body>
</html>`;
  }

  function refreshPreview() {
    if (!currentFile) return;
    previewFrameEl.srcdoc = buildDocumentHtml("preview");
  }

  /**
   * Scans upward from idealEndY to find a clean horizontal white gap so text isn't sliced mid-line
   */
  function findSafeBreakY(ctx, canvasWidth, canvasHeight, startY, maxSliceH, scale) {
    const idealEnd = startY + maxSliceH;
    if (idealEnd >= canvasHeight) return canvasHeight;

    const searchRange = Math.min(Math.floor(maxSliceH * 0.16), Math.round(160 * scale));
    const scanTop = Math.max(startY + Math.round(maxSliceH * 0.4), idealEnd - searchRange);
    const scanHeight = idealEnd - scanTop;

    if (scanHeight < 8) return idealEnd;

    const imgData = ctx.getImageData(0, scanTop, canvasWidth, scanHeight).data;
    const stepX = Math.max(1, Math.floor(canvasWidth / 240));
    const minBlankRun = Math.max(3, Math.round(scale * 2));
    let blankRun = 0;

    for (let y = scanHeight - 1; y >= 0; y--) {
      let rowIsBlank = true;
      const rowOffset = y * canvasWidth * 4;

      for (let x = 0; x < canvasWidth; x += stepX) {
        const idx = rowOffset + x * 4;
        if (imgData[idx] < 244 || imgData[idx + 1] < 244 || imgData[idx + 2] < 244) {
          rowIsBlank = false;
          break;
        }
      }

      if (rowIsBlank) {
        blankRun++;
        if (blankRun >= minBlankRun) {
          return scanTop + y + Math.floor(blankRun / 2);
        }
      } else {
        blankRun = 0;
      }
    }

    return idealEnd;
  }

  async function waitForImages(doc) {
    const imgs = Array.from(doc.querySelectorAll("img"));
    if (imgs.length === 0) return;

    await Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          const timer = setTimeout(resolve, 4000);
          img.addEventListener("load", () => { clearTimeout(timer); resolve(); }, { once: true });
          img.addEventListener("error", () => { clearTimeout(timer); resolve(); }, { once: true });
        });
      })
    );
  }

  async function handleFileSelected(files) {
    const utils = window.DocuConUtils;
    if (!files || files.length === 0) return;

    const file = files[0];
    const extMatch = file.name.toLowerCase().match(/\.([a-z0-9]+)$/);
    const ext = extMatch ? extMatch[1] : "";

    if (ext === "doc") {
      utils.showToast(
        "Old binary .doc format isn't supported in-browser. Save as .docx in Word/Google Docs first.",
        "error"
      );
      return;
    }

    if (!["docx", "txt", "md"].includes(ext)) {
      utils.showToast("Please select a .docx (Word), .txt, or .md file.", "error");
      return;
    }

    if (files.length > 1) {
      utils.showToast("Loaded the first file. Convert one document at a time.", "info");
    }

    try {
      let rawHtml = "";
      let noticeMessages = [];

      if (ext === "docx") {
        if (!window.mammoth) {
          utils.showToast("DOCX engine failed to load. Check internet connection and refresh.", "error");
          return;
        }
        const arrayBuffer = await file.arrayBuffer();
        const result = await window.mammoth.convertToHtml(
          { arrayBuffer },
          {
            styleMap: [
              "u => u",
              "strike => s",
            ],
          }
        );
        rawHtml = result.value || "<p><em>(This document appears to be empty.)</em></p>";

        if (Array.isArray(result.messages)) {
          const seen = new Set();
          noticeMessages = result.messages
            .filter((m) => m && m.type === "warning" && m.message && !/unrecognised paragraph style/i.test(m.message))
            .map((m) => m.message)
            .filter((msg) => {
              if (seen.has(msg)) return false;
              seen.add(msg);
              return true;
            })
            .slice(0, 3);
        }
      } else {
        const text = await file.text();
        rawHtml = textToHtml(text, ext === "md");
      }

      sanitizedBodyHtml = sanitizeHtml(rawHtml);
      currentFile = { name: file.name, size: file.size, ext };

      fileInfoEl.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-[11px] uppercase shrink-0">
            ${utils.escapeHtml(ext)}
          </div>
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 truncate" title="${utils.escapeHtml(file.name)}">
              ${utils.escapeHtml(file.name)}
            </p>
            <p class="text-xs text-slate-500">
              ${utils.formatBytes(file.size)} &bull; <span class="font-semibold text-indigo-600">Preview ready — adjust layout below</span>
            </p>
          </div>
        </div>
        <span class="text-xs font-medium bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full shrink-0">
          Ready
        </span>
      `;

      if (noticeMessages.length > 0) {
        warningsEl.innerHTML = `<strong>Formatting note:</strong> ${noticeMessages
          .map((m) => utils.escapeHtml(m))
          .join(" • ")}`;
        warningsEl.classList.remove("hidden");
      } else {
        warningsEl.classList.add("hidden");
        warningsEl.textContent = "";
      }

      progressWrapEl.classList.add("hidden");
      dropzoneEl.classList.add("hidden");
      workspaceEl.classList.remove("hidden");
      refreshPreview();
      utils.showToast(`Loaded "${file.name}". Ready to convert to PDF!`, "success");
    } catch (err) {
      console.error("Failed to parse document:", err);
      utils.showToast(
        `Could not open "${file.name}". Make sure it is a valid, unencrypted .${ext} file.`,
        "error"
      );
    }
  }

  async function buildPdfFromDocument() {
    const utils = window.DocuConUtils;
    const { PDFDocument } = window.PDFLib;
    const { page, margin } = getLayoutConfig();
    const contentWidthPx = page.widthPx - margin.px * 2;
    const contentHeightPx = page.heightPx - margin.px * 2;

    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.left = "-12000px";
    iframe.style.top = "0";
    iframe.style.width = `${contentWidthPx}px`;
    iframe.style.height = "1200px";
    iframe.style.border = "0";
    iframe.style.background = "#ffffff";
    iframe.style.pointerEvents = "none";
    document.body.appendChild(iframe);

    let bigCanvas = null;

    try {
      setProgress(10, "Preparing document layout...");
      await utils.yieldToUI(20);

      const iframeDoc = iframe.contentDocument;
      iframeDoc.open();
      iframeDoc.write(buildDocumentHtml("capture"));
      iframeDoc.close();

      await waitForImages(iframeDoc);
      if (iframeDoc.fonts && iframeDoc.fonts.ready) {
        await Promise.race([
          iframeDoc.fonts.ready,
          new Promise((r) => setTimeout(r, 1500)),
        ]);
      }

      const docRoot = iframeDoc.getElementById("doc-root");
      const totalHeightPx = Math.max(200, Math.ceil(docRoot.scrollHeight));
      iframe.style.height = `${totalHeightPx + 40}px`;
      await utils.yieldToUI(40);

      // Keep canvas safely inside mobile/desktop RAM and max-dimension limits
      let renderScale = 2.0;
      const maxEdge = 13500;
      const maxArea = 28000000;
      if (Math.max(contentWidthPx, totalHeightPx) * renderScale > maxEdge) {
        renderScale = maxEdge / Math.max(contentWidthPx, totalHeightPx);
      }
      if (contentWidthPx * totalHeightPx * renderScale * renderScale > maxArea) {
        renderScale = Math.sqrt(maxArea / (contentWidthPx * totalHeightPx));
      }
      renderScale = Math.max(0.85, Math.min(2.0, renderScale));

      const clampedLongDoc = renderScale < 1.25;
      setProgress(30, "Rendering document pages...");
      await utils.yieldToUI(25);

      bigCanvas = await window.html2canvas(docRoot, {
        scale: renderScale,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
        width: contentWidthPx,
        windowWidth: contentWidthPx,
      });

      const bigCtx = bigCanvas.getContext("2d");
      const actualScale = bigCanvas.width / contentWidthPx;
      const maxSliceH = Math.max(50, Math.round(contentHeightPx * actualScale));
      const marginPxScaled = Math.round(margin.px * actualScale);
      const pageCanvasW = Math.round(page.widthPx * actualScale);
      const pageCanvasH = Math.round(page.heightPx * actualScale);

      // Pre-compute smart break slices
      const slices = [];
      let cursorY = 0;
      while (cursorY < bigCanvas.height) {
        const endY = findSafeBreakY(
          bigCtx,
          bigCanvas.width,
          bigCanvas.height,
          cursorY,
          maxSliceH,
          actualScale
        );
        const safeEnd = Math.max(cursorY + 1, endY);
        slices.push({ y: cursorY, h: safeEnd - cursorY });
        cursorY = safeEnd;
      }

      const pdfDoc = await PDFDocument.create();

      for (let i = 0; i < slices.length; i++) {
        const slice = slices[i];
        setProgress(
          45 + ((i + 1) / slices.length) * 48,
          `Creating page ${i + 1} of ${slices.length}...`
        );

        const pageCanvas = document.createElement("canvas");
        pageCanvas.width = pageCanvasW;
        pageCanvas.height = pageCanvasH;
        const pCtx = pageCanvas.getContext("2d");

        pCtx.fillStyle = "#ffffff";
        pCtx.fillRect(0, 0, pageCanvasW, pageCanvasH);

        const drawW = Math.min(bigCanvas.width, pageCanvasW - marginPxScaled * 2);
        const drawH = Math.min(slice.h, pageCanvasH - marginPxScaled * 2);

        pCtx.drawImage(
          bigCanvas,
          0,
          slice.y,
          drawW,
          drawH,
          marginPxScaled,
          marginPxScaled,
          drawW,
          drawH
        );

        const jpgBlob = await utils.canvasToBlob(pageCanvas, "image/jpeg", 0.9);
        const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
        const embeddedImg = await pdfDoc.embedJpg(jpgBytes);

        const pdfPage = pdfDoc.addPage([page.widthPt, page.heightPt]);
        pdfPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: page.widthPt,
          height: page.heightPt,
        });

        pageCanvas.width = 0;
        pageCanvas.height = 0;
        await utils.yieldToUI(15);
      }

      setProgress(98, "Finalizing PDF...");
      const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
      return { pdfBytes, pageCount: slices.length, clampedLongDoc };
    } finally {
      if (bigCanvas) {
        bigCanvas.width = 0;
        bigCanvas.height = 0;
      }
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }
  }

  // Live preview updates on any layout option change
  [pageSizeEl, marginEl, fontEl, fontSizeEl].forEach((el) => {
    el.addEventListener("change", refreshPreview);
  });

  // Reset workspace
  resetBtn.addEventListener("click", () => {
    currentFile = null;
    sanitizedBodyHtml = "";
    previewFrameEl.srcdoc = "";
    fileInfoEl.innerHTML = "";
    warningsEl.classList.add("hidden");
    warningsEl.textContent = "";
    progressWrapEl.classList.add("hidden");
    workspaceEl.classList.add("hidden");
    dropzoneEl.classList.remove("hidden");
  });

  // Secondary export: Native Crisp Vector Print-to-PDF
  printBtn.addEventListener("click", async () => {
    const utils = window.DocuConUtils;
    if (!currentFile) return;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    try {
      const doc = iframe.contentDocument;
      doc.open();
      doc.write(buildDocumentHtml("print"));
      doc.close();

      await waitForImages(doc);
      if (doc.fonts && doc.fonts.ready) {
        await Promise.race([
          doc.fonts.ready,
          new Promise((r) => setTimeout(r, 1200)),
        ]);
      }

      utils.showToast('In the print dialog, choose Destination: "Save as PDF" for selectable vector text.', "info");
      iframe.contentWindow.focus();
      iframe.contentWindow.print();

      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 60000);
    } catch (err) {
      console.error("Print-to-PDF failed:", err);
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      utils.showToast("Could not open print dialog. Try the Convert to PDF button instead.", "error");
    }
  });

  // Primary export: Instant 1-click PDF + 3-Tier Quality/Size Picker
  submitBtn.addEventListener("click", async () => {
    const utils = window.DocuConUtils;
    if (!currentFile) {
      utils.showToast("Please select a .docx, .txt, or .md file first.", "error");
      return;
    }
    if (!window.html2canvas || !window.PDFLib) {
      utils.showToast("PDF renderer failed to load. Check internet connection and refresh.", "error");
      return;
    }
    if (isConverting) return;

    const originalText = submitBtn.textContent;
    isConverting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "Converting...";
    progressWrapEl.classList.remove("hidden");
    setProgress(5, "Starting conversion...");

    try {
      const { pdfBytes, pageCount, clampedLongDoc } = await buildPdfFromDocument();
      const baseName = currentFile.name.replace(/\.(docx|txt|md)$/i, "");
      const autoCompress = pageCount <= 12 && Boolean(window.pdfjsLib);

      setProgress(100, "Done!");
      if (clampedLongDoc) {
        utils.showToast('Very long document — for ultra-sharp selectable text, try "Crisp Vector / Print PDF".', "info");
      }

      utils.openDownloadOptionsModal({
        title: "Choose PDF Quality & Size",
        subtitle: `${pageCount} ${pageCount === 1 ? "page" : "pages"} converted from "${currentFile.name}".`,
        note: 'Need 100% selectable vector text? Cancel and click "Crisp Vector / Print PDF" -> Save as PDF.',
        variants: [
          {
            id: "best",
            label: "Best Quality (HD)",
            shortLabel: "Best Quality",
            description: "High-resolution layout with crisp tables & Bangla/Unicode rendering.",
            filename: `${baseName}.pdf`,
            autoRun: true,
            build: async () => pdfBytes,
          },
          {
            id: "balanced",
            label: "Balanced",
            shortLabel: "Balanced",
            description: "Great readability with smaller file size for sharing.",
            recommended: true,
            filename: `${baseName}-balanced.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                pdfBytes,
                { scale: 1.3, quality: 0.62, maxEdge: 2000 },
                onProgress,
                isCancelled
              ),
          },
          {
            id: "smallest",
            label: "Compressed (Smallest)",
            shortLabel: "Compressed",
            description: "Compact PDF for email & online portal limits.",
            filename: `${baseName}-compressed.pdf`,
            autoRun: autoCompress,
            build: ({ onProgress, isCancelled }) =>
              utils.compressPdfBytes(
                pdfBytes,
                { scale: 0.95, quality: 0.4, maxEdge: 1500 },
                onProgress,
                isCancelled
              ),
          },
        ],
      });
    } catch (err) {
      console.error("DOCX to PDF conversion failed:", err);
      utils.showToast(err?.message || "Failed to convert document to PDF.", "error");
    } finally {
      isConverting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
      setTimeout(() => {
        progressWrapEl.classList.add("hidden");
      }, 600);
    }
  });

  window.DocuConUtils.setupDropzone(dropzoneEl, inputEl, handleFileSelected);
});