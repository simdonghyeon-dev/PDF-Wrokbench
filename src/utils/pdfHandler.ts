import { PDFDocument } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import JSZip from "jszip";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export type LoadedPdf = {
  id: string;
  name: string;
  bytes: ArrayBuffer;
  pageCount: number;
};

export type PdfPageItem = {
  id: string;
  documentId: string;
  fileName: string;
  pageIndex: number;
  pageNumber: number;
  bytes: ArrayBuffer;
};

export type PageRangeResult = {
  pages: number[];
  error?: string;
};

export type ExportFormat = "pdf" | "png" | "jpg";

export async function loadPdfFile(file: File): Promise<LoadedPdf> {
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

  if (!isPdf) {
    throw new Error(`${file.name} is not a PDF file.`);
  }

  const bytes = await file.arrayBuffer();

  try {
    const pdf = await PDFDocument.load(bytes, {
      ignoreEncryption: false,
      updateMetadata: false,
    });

    return {
      id: crypto.randomUUID(),
      name: file.name,
      bytes,
      pageCount: pdf.getPageCount(),
    };
  } catch {
    throw new Error(`${file.name} could not be opened. It may be encrypted or corrupted.`);
  }
}

export function createPageItems(document: LoadedPdf): PdfPageItem[] {
  return Array.from({ length: document.pageCount }, (_, pageIndex) => ({
    id: `${document.id}-${pageIndex}`,
    documentId: document.id,
    fileName: document.name,
    pageIndex,
    pageNumber: pageIndex + 1,
    bytes: document.bytes,
  }));
}

export async function mergePdfPages(pages: PdfPageItem[]): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error("Add at least one page before merging.");
  }

  const outputPdf = await PDFDocument.create();
  const sourceCache = new Map<string, PDFDocument>();

  for (const page of pages) {
    let sourcePdf = sourceCache.get(page.documentId);

    if (!sourcePdf) {
      sourcePdf = await PDFDocument.load(page.bytes, {
        ignoreEncryption: false,
        updateMetadata: false,
      });
      sourceCache.set(page.documentId, sourcePdf);
    }

    const [copiedPage] = await outputPdf.copyPages(sourcePdf, [page.pageIndex]);
    outputPdf.addPage(copiedPage);
  }

  return outputPdf.save();
}

export async function extractPdfPages(
  document: LoadedPdf,
  pageIndexes: number[],
): Promise<Uint8Array> {
  if (pageIndexes.length === 0) {
    throw new Error("Select at least one page to extract.");
  }

  const sourcePdf = await PDFDocument.load(document.bytes, {
    ignoreEncryption: false,
    updateMetadata: false,
  });
  const outputPdf = await PDFDocument.create();
  const sortedUniqueIndexes = [...new Set(pageIndexes)].sort((a, b) => a - b);
  const copiedPages = await outputPdf.copyPages(sourcePdf, sortedUniqueIndexes);

  copiedPages.forEach((page) => outputPdf.addPage(page));

  return outputPdf.save();
}

export function parsePageRange(input: string, pageCount: number): PageRangeResult {
  const trimmed = input.trim();

  if (!trimmed) {
    return { pages: [] };
  }

  const selectedPages = new Set<number>();
  const parts = trimmed.split(",").map((part) => part.trim());

  for (const part of parts) {
    if (!part) {
      return { pages: [], error: "Remove empty range entries." };
    }

    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    const singleMatch = part.match(/^\d+$/);

    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);

      if (!isPageInBounds(start, pageCount) || !isPageInBounds(end, pageCount)) {
        return {
          pages: [],
          error: `Pages must be between 1 and ${pageCount}.`,
        };
      }

      if (start > end) {
        return { pages: [], error: "Ranges must go from low to high page numbers." };
      }

      for (let page = start; page <= end; page += 1) {
        selectedPages.add(page - 1);
      }
    } else if (singleMatch) {
      const page = Number(part);

      if (!isPageInBounds(page, pageCount)) {
        return {
          pages: [],
          error: `Pages must be between 1 and ${pageCount}.`,
        };
      }

      selectedPages.add(page - 1);
    } else {
      return {
        pages: [],
        error: 'Use a range like "1-3, 5, 7-10".',
      };
    }
  }

  return { pages: [...selectedPages].sort((a, b) => a - b) };
}

export function downloadPdf(bytes: Uint8Array, fileName: string): void {
  const downloadBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(downloadBuffer).set(bytes);
  const blob = new Blob([downloadBuffer], { type: "application/pdf" });
  downloadFileBlob(blob, fileName);
}

export function downloadFileBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export async function renderPageToImageBlob(
  pageItem: PdfPageItem,
  format: "png" | "jpg",
  scale: number = 2.0,
): Promise<Blob> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pageItem.bytes.slice(0)),
    useWorkerFetch: false,
  });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(pageItem.pageIndex + 1);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const context = canvas.getContext("2d");

  if (!context) {
    await pdf.destroy();
    throw new Error("Could not create canvas context for image export.");
  }

  if (format === "jpg") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  await page.render({ canvas, canvasContext: context, viewport }).promise;
  await pdf.destroy();

  const mimeType = format === "jpg" ? "image/jpeg" : "image/png";
  const quality = format === "jpg" ? 0.92 : undefined;

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Failed to convert page to image."));
        }
      },
      mimeType,
      quality,
    );
  });
}

export async function exportOutputFiles(
  pages: PdfPageItem[],
  format: ExportFormat,
  baseFileName: string,
  onProgress?: (current: number, total: number) => void,
): Promise<void> {
  if (pages.length === 0) {
    throw new Error("Add at least one page before downloading.");
  }

  const cleanBaseName = baseFileName.replace(/\.pdf$/i, "");

  if (format === "pdf") {
    onProgress?.(0, 1);
    const bytes = await mergePdfPages(pages);
    onProgress?.(1, 1);
    downloadPdf(bytes, `${cleanBaseName}.pdf`);
    return;
  }

  if (pages.length === 1) {
    onProgress?.(0, 1);
    const blob = await renderPageToImageBlob(pages[0], format);
    onProgress?.(1, 1);
    downloadFileBlob(blob, `${cleanBaseName}.${format}`);
    return;
  }

  const zip = new JSZip();

  for (let i = 0; i < pages.length; i += 1) {
    onProgress?.(i, pages.length);
    const blob = await renderPageToImageBlob(pages[i], format);
    const pageNumStr = String(i + 1).padStart(2, "0");
    const fileName = `${cleanBaseName}-page-${pageNumStr}.${format}`;
    zip.file(fileName, blob);
  }

  onProgress?.(pages.length, pages.length);
  const zipBlob = await zip.generateAsync({ type: "blob" });
  downloadFileBlob(zipBlob, `${cleanBaseName}-images.zip`);
}

export async function exportSinglePage(
  pageItem: PdfPageItem,
  format: ExportFormat,
): Promise<void> {
  const cleanName = pageItem.fileName.replace(/\.pdf$/i, "");
  const baseName = `${cleanName}-page-${pageItem.pageNumber}`;

  if (format === "pdf") {
    const bytes = await extractPdfPages(
      { id: pageItem.documentId, name: pageItem.fileName, bytes: pageItem.bytes, pageCount: 0 },
      [pageItem.pageIndex],
    );
    downloadPdf(bytes, `${baseName}.pdf`);
  } else {
    const blob = await renderPageToImageBlob(pageItem, format);
    downloadFileBlob(blob, `${baseName}.${format}`);
  }
}

function isPageInBounds(page: number, pageCount: number): boolean {
  return Number.isInteger(page) && page >= 1 && page <= pageCount;
}
