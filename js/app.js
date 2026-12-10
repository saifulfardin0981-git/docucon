/**
 * DocuCon Core UI & Shared Utilities
 * Provides tab switching, drag-and-drop binding, toast alerts, and file download helpers.
 */

document.addEventListener("DOMContentLoaded", () => {
  // Set current year in footer
  const yearEl = document.getElementById("current-year");
  if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
  }

  // Tab Switching Logic
  const tabButtons = document.querySelectorAll(".tab-btn");
  const toolPanels = document.querySelectorAll(".tool-panel");

  function switchTab(targetTab) {
    tabButtons.forEach((btn) => {
      if (btn.dataset.tab === targetTab) {
        btn.classList.add("active");
      } else {
        btn.classList.remove("active");
      }
    });

    toolPanels.forEach((panel) => {
      if (panel.id === `panel-${targetTab}`) {
        panel.classList.remove("hidden");
      } else {
        panel.classList.add("hidden");
      }
    });
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab);
    });
  });
});

/**
 * Shared Helper Namespace for Modular Feature Scripts (merge.js, split.js, img2pdf.js)
 */
window.DocuConUtils = {
  /**
   * Formats byte size into human-readable KB / MB
   */
  formatBytes(bytes, decimals = 2) {
    if (!+bytes) return "0 Bytes";
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
  },

  /**
   * Displays a clean floating toast notification
   */
  showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const colors = {
      success: "bg-emerald-600 text-white",
      error: "bg-rose-600 text-white",
      info: "bg-slate-800 text-white",
    };

    const toast = document.createElement("div");
    toast.className = `${colors[type] || colors.info} pointer-events-auto px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center justify-between gap-3 transition-all duration-300 opacity-0 translate-y-2`;
    toast.innerHTML = `
      <span>${message}</span>
      <button type="button" class="text-white/80 hover:text-white text-xs font-bold cursor-pointer">&times;</button>
    `;

    container.appendChild(toast);

    // Animate in
    requestAnimationFrame(() => {
      toast.classList.remove("opacity-0", "translate-y-2");
    });

    const removeToast = () => {
      toast.classList.add("opacity-0", "translate-y-2");
      setTimeout(() => toast.remove(), 300);
    };

    toast.querySelector("button").addEventListener("click", removeToast);
    setTimeout(removeToast, 3500);
  },

  /**
   * Triggers browser download from a Uint8Array or Blob
   */
  downloadBlob(dataBytes, filename, mimeType = "application/pdf") {
    const blob = new Blob([dataBytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /**
   * Binds click and drag-and-drop events to a dropzone element
   */
  setupDropzone(dropzoneEl, inputEl, onFilesSelected) {
    if (!dropzoneEl || !inputEl) return;

    dropzoneEl.addEventListener("click", () => inputEl.click());

    inputEl.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        onFilesSelected(Array.from(e.target.files));
        inputEl.value = ""; // Reset so same file can be selected again if needed
      }
    });

    ["dragenter", "dragover"].forEach((eventName) => {
      dropzoneEl.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.add("drag-active");
      });
    });

    ["dragleave", "drop"].forEach((eventName) => {
      dropzoneEl.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzoneEl.classList.remove("drag-active");
      });
    });

    dropzoneEl.addEventListener("drop", (e) => {
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        onFilesSelected(Array.from(files));
      }
    });
  },
};