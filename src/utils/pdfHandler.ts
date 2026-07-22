import { PDFDocument } from "pdf-lib";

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
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

function isPageInBounds(page: number, pageCount: number): boolean {
  return Number.isInteger(page) && page >= 1 && page <= pageCount;
}
