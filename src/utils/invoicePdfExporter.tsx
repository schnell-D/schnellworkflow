import React from 'react';
import { createRoot } from 'react-dom/client';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  InvoicePrintableSheet,
  InvoicePrintableSheetProps,
  PrintableInvoiceRow,
} from '../components/InvoicePrintableSheet';
import { sanitizeInvoicePdfFilename } from './invoicePrintHelpers';

// Dimensi A4 pada 96 CSS DPI (210mm x 297mm) dan margin yang sama dengan @media print (12mm T/B, 14mm L/R)
const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
const MARGIN_Y_PX = 45; // ~12mm
const MARGIN_X_PX = 53; // ~14mm
const SAFE_USABLE_HEIGHT_PX = A4_HEIGHT_PX - MARGIN_Y_PX * 2 - 10; // 1023px (sisakan buffer aman 10px)

const EXPLICIT_COLOR_PROPS = [
  'color',
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline-color',
  'text-decoration-color',
  '-webkit-text-stroke-color',
  '-webkit-text-fill-color',
  'column-rule-color',
  'caret-color',
  'accent-color',
  'fill',
  'stroke',
  'stop-color',
  'flood-color',
  'lighting-color',
] as const;

const SHADOW_OR_EFFECT_PROPS = new Set([
  'background-image',
  'box-shadow',
  'text-shadow',
  'filter',
  'backdrop-filter',
]);

const UNSUPPORTED_COLOR_FN_RE = /\b(?:oklch|oklab|color-mix|color)\(/i;

function createColorNormalizer() {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cache = new Map<string, string>();

  return (rawValue: string): string => {
    const trimmed = rawValue.trim();
    if (!trimmed || !UNSUPPORTED_COLOR_FN_RE.test(trimmed)) {
      return rawValue;
    }
    const cached = cache.get(trimmed);
    if (cached !== undefined) return cached;

    if (!ctx) return '#0f172a';
    try {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#010203';
      ctx.fillStyle = trimmed;
      if (ctx.fillStyle === '#010203' && trimmed.toLowerCase() !== '#010203' && trimmed !== 'rgb(1, 2, 3)') {
        return 'rgba(0, 0, 0, 0)';
      }
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      const normalized =
        a === 0
          ? 'rgba(0, 0, 0, 0)'
          : a === 255
          ? `rgb(${r}, ${g}, ${b})`
          : `rgba(${r}, ${g}, ${b}, ${Number((a / 255).toFixed(3))})`;
      cache.set(trimmed, normalized);
      return normalized;
    } catch {
      return 'rgba(0, 0, 0, 0)';
    }
  };
}

function replaceUnsupportedColorFunctions(
  input: string,
  normalizeColor: (raw: string) => string,
  skipIfContainsVar = false
): string {
  if (!UNSUPPORTED_COLOR_FN_RE.test(input)) return input;

  const fnStartRe = /\b(?:oklch|oklab|color-mix|color)\(/gi;
  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fnStartRe.exec(input)) !== null) {
    const start = match.index;
    const openParenIdx = start + match[0].length - 1;
    let depth = 1;
    let end = openParenIdx + 1;

    while (end < input.length && depth > 0) {
      const ch = input[end];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      end += 1;
    }

    if (depth !== 0) {
      continue;
    }

    const fnExpr = input.slice(start, end);
    result += input.slice(lastIndex, start);

    if (skipIfContainsVar && /\bvar\(/i.test(fnExpr)) {
      result += fnExpr;
    } else {
      result += normalizeColor(fnExpr);
    }

    lastIndex = end;
    fnStartRe.lastIndex = end;
  }

  result += input.slice(lastIndex);
  return result;
}

/**
 * Tailwind v4 menghasilkan fungsi warna oklch/oklab/color-mix pada stylesheet & computed style
 * (termasuk properti terwariskan seperti -webkit-text-stroke-color pada SVG).
 * html2canvas 1.4.1 belum mendukung oklch/oklab, sehingga warna pada DOM & stylesheet clone
 * dikonversi ke rgb/rgba standar terlebih dahulu.
 */
function sanitizeClonedDocumentForHtml2Canvas(
  clonedDoc: Document,
  clonedElement: HTMLElement
): void {
  const normalizeColor = createColorNormalizer();

  // 1. Konversi literal oklch/oklab/color-mix tanpa var() di <style> clone (mis. token :root Tailwind v4)
  const styleElements = Array.from(clonedDoc.querySelectorAll('style'));
  for (const styleEl of styleElements) {
    const cssText = styleEl.textContent;
    if (cssText && UNSUPPORTED_COLOR_FN_RE.test(cssText)) {
      styleEl.textContent = replaceUnsupportedColorFunctions(cssText, normalizeColor, true);
    }
  }

  // 2. Pastikan probe <img> internal html2canvas tidak di-block oleh Tailwind preflight (img { display: block })
  const imgFixStyle = clonedDoc.createElement('style');
  imgFixStyle.textContent = 'body > div > img[src^="data:image/gif"] { display: inline !important; }';
  clonedDoc.head.appendChild(imgFixStyle);

  clonedDoc.documentElement.classList.remove('dark');
  clonedDoc.documentElement.style.setProperty('background-color', '#ffffff', 'important');
  clonedDoc.documentElement.style.setProperty('background-image', 'none', 'important');
  clonedDoc.documentElement.style.setProperty('color', '#0f172a', 'important');
  clonedDoc.documentElement.style.setProperty('color-scheme', 'light', 'important');

  clonedDoc.body.style.setProperty('background-color', '#ffffff', 'important');
  clonedDoc.body.style.setProperty('background-image', 'none', 'important');
  clonedDoc.body.style.setProperty('color', '#0f172a', 'important');

  const view = clonedDoc.defaultView || window;
  const seen = new Set<Element>();
  const candidates: Element[] = [];
  const pushUnique = (el: Element | null) => {
    if (el && !seen.has(el)) {
      seen.add(el);
      candidates.push(el);
    }
  };

  pushUnique(clonedDoc.documentElement);
  pushUnique(clonedDoc.body);
  pushUnique(clonedElement.parentElement);
  pushUnique(clonedElement);
  for (const descendant of Array.from(clonedElement.querySelectorAll('*'))) {
    pushUnique(descendant);
  }

  for (const el of candidates) {
    const cs = view.getComputedStyle(el);
    const styleTarget = (el as HTMLElement | SVGElement).style;
    if (!styleTarget) continue;

    const patches: Array<[string, string]> = [];
    const seenProps = new Set<string>();

    // Pastikan seluruh properti warna eksplisit (termasuk vendor-prefixed seperti -webkit-text-stroke-color) dinormalisasi
    for (const prop of EXPLICIT_COLOR_PROPS) {
      const val = cs.getPropertyValue(prop);
      if (val && UNSUPPORTED_COLOR_FN_RE.test(val)) {
        patches.push([prop, normalizeColor(val)]);
        seenProps.add(prop);
      }
    }

    // Sapu juga seluruh properti CSS non-custom lain pada elemen bila masih mengandung oklch/oklab/color-mix
    for (let i = 0; i < cs.length; i += 1) {
      const prop = cs[i];
      if (!prop || prop.startsWith('--') || seenProps.has(prop)) continue;
      const val = cs.getPropertyValue(prop);
      if (!val || !UNSUPPORTED_COLOR_FN_RE.test(val)) continue;

      if (SHADOW_OR_EFFECT_PROPS.has(prop)) {
        patches.push([prop, 'none']);
      } else {
        patches.push([prop, replaceUnsupportedColorFunctions(val, normalizeColor, false)]);
      }
    }

    for (const [prop, value] of patches) {
      styleTarget.setProperty(prop, value, 'important');
    }
  }
}

async function waitForRenderReady(container: HTMLElement): Promise<void> {
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Abaikan jika browser gagal resolve fonts.ready
    }
  }

  const images = Array.from(container.querySelectorAll('img'));
  if (images.length > 0) {
    await Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              resolve();
              return;
            }
            const timer = window.setTimeout(resolve, 3000);
            const done = () => {
              window.clearTimeout(timer);
              img.removeEventListener('load', done);
              img.removeEventListener('error', done);
              resolve();
            };
            img.addEventListener('load', done);
            img.addEventListener('error', done);
          })
      )
    );
  }

  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

interface PaginatedInvoicePage {
  rows: PrintableInvoiceRow[];
  startRowNumber: number;
  showHeader: boolean;
  showTable: boolean;
  showFooter: boolean;
}

function paginateMeasuredRows(
  rows: PrintableInvoiceRow[],
  headerHeight: number,
  theadHeight: number,
  rowHeights: number[],
  footerHeight: number
): PaginatedInvoicePage[] {
  if (rows.length === 0) {
    return [
      {
        rows: [],
        startRowNumber: 1,
        showHeader: true,
        showTable: true,
        showFooter: true,
      },
    ];
  }

  const totalRowsHeight = rowHeights.reduce((sum, h) => sum + h, 0);
  if (headerHeight + theadHeight + totalRowsHeight + footerHeight <= SAFE_USABLE_HEIGHT_PX) {
    return [
      {
        rows,
        startRowNumber: 1,
        showHeader: true,
        showTable: true,
        showFooter: true,
      },
    ];
  }

  const pages: PaginatedInvoicePage[] = [];
  let currentRows: PrintableInvoiceRow[] = [];
  let currentRowHeights: number[] = [];
  let currentStartNumber = 1;
  let isFirstPage = true;
  let usedHeight = headerHeight + theadHeight;

  for (let i = 0; i < rows.length; i += 1) {
    const rowH = rowHeights[i] || 56;
    if (currentRows.length > 0 && usedHeight + rowH > SAFE_USABLE_HEIGHT_PX) {
      pages.push({
        rows: currentRows,
        startRowNumber: currentStartNumber,
        showHeader: isFirstPage,
        showTable: true,
        showFooter: false,
      });
      isFirstPage = false;
      currentRows = [];
      currentRowHeights = [];
      currentStartNumber = i + 1;
      usedHeight = theadHeight;
    }

    currentRows.push(rows[i]);
    currentRowHeights.push(rowH);
    usedHeight += rowH;
  }

  if (usedHeight + footerHeight <= SAFE_USABLE_HEIGHT_PX) {
    pages.push({
      rows: currentRows,
      startRowNumber: currentStartNumber,
      showHeader: isFirstPage,
      showTable: true,
      showFooter: true,
    });
    return pages;
  }

  // Footer tidak muat di halaman terakhir: pindahkan 1 baris terakhir bila memungkinkan agar Total tetap berdampingan dengan baris buku
  if (currentRows.length > 1) {
    const movedRow = currentRows.pop()!;
    const movedRowH = currentRowHeights.pop() || 56;
    pages.push({
      rows: currentRows,
      startRowNumber: currentStartNumber,
      showHeader: isFirstPage,
      showTable: true,
      showFooter: false,
    });

    if (theadHeight + movedRowH + footerHeight <= SAFE_USABLE_HEIGHT_PX) {
      pages.push({
        rows: [movedRow],
        startRowNumber: rows.length,
        showHeader: false,
        showTable: true,
        showFooter: true,
      });
      return pages;
    }

    // Jika 1 baris ekstra-panjang + footer tetap melebihi 1 halaman
    pages.push({
      rows: [movedRow],
      startRowNumber: rows.length,
      showHeader: false,
      showTable: true,
      showFooter: false,
    });
    pages.push({
      rows: [],
      startRowNumber: rows.length + 1,
      showHeader: false,
      showTable: false,
      showFooter: true,
    });
    return pages;
  }

  pages.push({
    rows: currentRows,
    startRowNumber: currentStartNumber,
    showHeader: isFirstPage,
    showTable: true,
    showFooter: false,
  });
  pages.push({
    rows: [],
    startRowNumber: rows.length + 1,
    showHeader: false,
    showTable: false,
    showFooter: true,
  });
  return pages;
}

/**
 * Merender komponen InvoicePrintableSheet ke wadah off-screen berukuran tetap A4 (794px),
 * membagi halaman tepat di batas baris buku dengan header tabel berulang dan total sekali di akhir,
 * lalu mengunduh file PDF via html2canvas + jsPDF tanpa membuka dialog cetak.
 */
export async function exportInvoiceToPdf(
  sheetProps: InvoicePrintableSheetProps
): Promise<string> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.position = 'fixed';
  host.style.left = '-12000px';
  host.style.top = '0';
  host.style.width = `${A4_WIDTH_PX}px`;
  host.style.backgroundColor = '#ffffff';
  host.style.color = '#0f172a';
  host.style.colorScheme = 'light';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  host.style.opacity = '1';
  document.body.appendChild(host);

  // html2canvas FontMetrics menghitung baseline dengan menyisipkan <img> 1x1 ke document.body.
  // Tailwind CSS v4 preflight mengatur `img { display: block }`, yang membuat <img> turun ke baris baru
  // dan menggeser seluruh teks ke bawah terhadap background/badge. Pulihkan `display: inline` khusus probe gif.
  const fontMetricsFixStyle = document.createElement('style');
  fontMetricsFixStyle.setAttribute('data-html2canvas-metrics-fix', 'true');
  fontMetricsFixStyle.textContent =
    'body > div > img[src^="data:image/gif"] { display: inline !important; }';
  document.head.appendChild(fontMetricsFixStyle);

  const root = createRoot(host);

  try {
    // Pass 1: Render seluruh lembar di wadah A4 794px untuk mengukur tinggi aktual tiap bagian & baris
    root.render(
      <div
        style={{
          width: `${A4_WIDTH_PX}px`,
          padding: `${MARGIN_Y_PX}px ${MARGIN_X_PX}px`,
          boxSizing: 'border-box',
          backgroundColor: '#ffffff',
          color: '#0f172a',
        }}
      >
        <InvoicePrintableSheet
          {...sheetProps}
          forceDesktopLayout={true}
          isPdfCapture={true}
          showDocumentHeader={true}
          showTable={true}
          showDocumentFooter={true}
          startRowNumber={1}
        />
      </div>
    );

    await waitForRenderReady(host);

    const headerEl = host.querySelector<HTMLElement>('[data-pdf-header="true"]');
    const theadEl = host.querySelector<HTMLElement>('[data-pdf-thead="true"]');
    const footerEl = host.querySelector<HTMLElement>('[data-pdf-footer="true"]');

    const headerHeight = headerEl ? headerEl.getBoundingClientRect().height : 0;
    const theadHeight = theadEl ? theadEl.getBoundingClientRect().height : 0;
    const footerHeight = footerEl ? footerEl.getBoundingClientRect().height : 0;
    const rowHeights = sheetProps.rows.map((_, idx) => {
      const rowEl = host.querySelector<HTMLElement>(`[data-pdf-row-index="${idx}"]`);
      return rowEl ? rowEl.getBoundingClientRect().height : 56;
    });

    const pages = paginateMeasuredRows(
      sheetProps.rows,
      headerHeight,
      theadHeight,
      rowHeights,
      footerHeight
    );

    // Pass 2: Render & capture tiap halaman A4 ke jsPDF (JPEG kualitas 0.92, skala 2)
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    for (let pageIdx = 0; pageIdx < pages.length; pageIdx += 1) {
      const page = pages[pageIdx];

      root.render(
        <div
          id="invoice-pdf-page-capture"
          style={{
            width: `${A4_WIDTH_PX}px`,
            height: `${A4_HEIGHT_PX}px`,
            padding: `${MARGIN_Y_PX}px ${MARGIN_X_PX}px`,
            boxSizing: 'border-box',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          <InvoicePrintableSheet
            {...sheetProps}
            rows={page.rows}
            startRowNumber={page.startRowNumber}
            forceDesktopLayout={true}
            isPdfCapture={true}
            showDocumentHeader={page.showHeader}
            showTable={page.showTable}
            showDocumentFooter={page.showFooter}
          />
        </div>
      );

      await waitForRenderReady(host);

      const pageEl = host.querySelector<HTMLElement>('#invoice-pdf-page-capture');
      if (!pageEl) {
        throw new Error('Wadah halaman PDF tidak ditemukan.');
      }

      const canvas = await html2canvas(pageEl, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        width: A4_WIDTH_PX,
        height: A4_HEIGHT_PX,
        windowWidth: A4_WIDTH_PX,
        windowHeight: A4_HEIGHT_PX,
        scrollX: 0,
        scrollY: 0,
        logging: false,
        onclone: sanitizeClonedDocumentForHtml2Canvas,
      });

      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
      if (pageIdx > 0) {
        pdf.addPage('a4', 'portrait');
      }
      pdf.addImage(jpegDataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');

      // Bebaskan memori canvas agar aman untuk invoice banyak halaman di HP Android
      canvas.width = 0;
      canvas.height = 0;
    }

    const fileName = `${sanitizeInvoicePdfFilename(sheetProps.noInvoice)}.pdf`;
    pdf.save(fileName);
    return fileName;
  } finally {
    if (fontMetricsFixStyle.parentNode) {
      fontMetricsFixStyle.parentNode.removeChild(fontMetricsFixStyle);
    }
    try {
      root.unmount();
    } catch {
      // Abaikan error unmount
    }
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
}
