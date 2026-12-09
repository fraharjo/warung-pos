export type ThermalPaperWidth = 58 | 80;

const PRINT_ROOT_ID = "warung-pos-thermal-print-root";
const PRINT_STYLE_ID = "warung-pos-thermal-print-style";

let activeCleanup: (() => void) | null = null;

export function clearThermalPrintRoot() {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
  if (typeof document === "undefined") return;
  document.getElementById(PRINT_ROOT_ID)?.remove();
  document.getElementById(PRINT_STYLE_ID)?.remove();
}

function buildScopedStyles(
  paperWidth: ThermalPaperWidth,
  heightMm: number,
  extraCss: string
): string {
  const fontSizePx = paperWidth === 58 ? 11 : 12;
  const padX = paperWidth === 58 ? "2.5mm" : "4mm";
  const padY = paperWidth === 58 ? "3mm" : "4mm";

  return `
    #${PRINT_ROOT_ID} {
      display: none;
      pointer-events: none;
    }
    #${PRINT_ROOT_ID}[data-measuring="true"] {
      display: block !important;
      position: fixed !important;
      left: -99999px !important;
      top: 0 !important;
      width: ${paperWidth}mm !important;
      visibility: hidden !important;
      pointer-events: none !important;
      z-index: -1 !important;
    }
    #${PRINT_ROOT_ID},
    #${PRINT_ROOT_ID} * {
      box-sizing: border-box;
    }
    #${PRINT_ROOT_ID} .tp-sheet {
      width: ${paperWidth}mm;
      padding: ${padY} ${padX};
      margin: 0;
      background: #ffffff;
      color: #000000;
      font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: ${fontSizePx}px;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    #${PRINT_ROOT_ID} .center { text-align: center; }
    #${PRINT_ROOT_ID} .bold { font-weight: 700; }
    #${PRINT_ROOT_ID} .muted { font-size: ${paperWidth === 58 ? 10 : 11}px; }
    #${PRINT_ROOT_ID} .divider {
      border-top: 1px dashed #000000;
      margin: 6px 0;
    }
    #${PRINT_ROOT_ID} .row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 6px;
      font-variant-numeric: tabular-nums;
    }
    #${PRINT_ROOT_ID} .row > span:last-child {
      text-align: right;
      white-space: nowrap;
    }
    ${extraCss}

    @media print {
      @page {
        size: ${paperWidth}mm ${heightMm}mm;
        margin: 0;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: ${paperWidth}mm !important;
        height: auto !important;
        background: #ffffff !important;
        overflow: visible !important;
      }
      body > *:not(#${PRINT_ROOT_ID}) {
        display: none !important;
      }
      #${PRINT_ROOT_ID} {
        display: block !important;
        position: static !important;
        left: auto !important;
        top: auto !important;
        width: ${paperWidth}mm !important;
        visibility: visible !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
      }
      #${PRINT_ROOT_ID} * {
        visibility: visible !important;
      }
    }
  `;
}

export interface ThermalPrintOptions {
  title: string;
  paperWidth: ThermalPaperWidth;
  bodyHtml: string;
  extraCss?: string;
  onAfterPrint?: () => void;
}

/**
 * Prints thermal content via the main window's native `@media print` instead of
 * an ephemeral hidden iframe. Avoids Chrome/macOS print-preview deadlocks where
 * tearing down an iframe while Print Preview closes freezes the parent page.
 */
export function printThermalHtml({
  title,
  paperWidth,
  bodyHtml,
  extraCss = "",
  onAfterPrint,
}: ThermalPrintOptions) {
  if (typeof window === "undefined" || typeof document === "undefined") {
    onAfterPrint?.();
    return;
  }

  clearThermalPrintRoot();

  const previousTitle = document.title;

  const styleEl = document.createElement("style");
  styleEl.id = PRINT_STYLE_ID;
  styleEl.textContent = buildScopedStyles(paperWidth, 200, extraCss);
  document.head.appendChild(styleEl);

  const rootEl = document.createElement("div");
  rootEl.id = PRINT_ROOT_ID;
  rootEl.setAttribute("aria-hidden", "true");
  rootEl.setAttribute("data-measuring", "true");
  rootEl.innerHTML = `<div class="tp-sheet">${bodyHtml}</div>`;
  document.body.appendChild(rootEl);

  // Synchronously measure rendered receipt height so thermal @page fits snugly.
  const sheetEl = rootEl.firstElementChild as HTMLElement | null;
  if (sheetEl) {
    const heightPx = sheetEl.getBoundingClientRect().height;
    if (heightPx > 0) {
      const heightMm = Math.max(60, Math.ceil((heightPx * 25.4) / 96) + 8);
      styleEl.textContent = buildScopedStyles(paperWidth, heightMm, extraCss);
    }
  }
  rootEl.removeAttribute("data-measuring");

  let notified = false;
  const notifyDone = () => {
    if (notified) return;
    notified = true;
    onAfterPrint?.();
  };

  let cleaned = false;
  const cleanupDom = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener("afterprint", onAfterPrintEvent);
    window.removeEventListener("focus", onWindowFocus);
    document.title = previousTitle;
    rootEl.remove();
    styleEl.remove();
    if (activeCleanup === cleanupDom) {
      activeCleanup = null;
    }
    notifyDone();
  };

  const onAfterPrintEvent = () => {
    cleanupDom();
  };

  const onWindowFocus = () => {
    // Fallback for browsers that return focus without firing `afterprint`.
    setTimeout(() => {
      notifyDone();
    }, 100);
  };

  activeCleanup = cleanupDom;
  window.addEventListener("afterprint", onAfterPrintEvent, { once: true });
  window.addEventListener("focus", onWindowFocus, { once: true });

  document.title = title;

  try {
    window.print();
  } catch {
    cleanupDom();
    return;
  }

  // On desktop browsers `window.print()` blocks until Save/Cancel, so once it
  // returns we can safely unlock UI state immediately even if `afterprint` is delayed.
  setTimeout(() => {
    notifyDone();
  }, 50);
}
