import { ChangeEvent, DragEvent, ReactNode, useMemo, useRef, useState } from "react";
import {
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Download,
  FileText,
  GripVertical,
  Layers,
  Plus,
  RefreshCw,
  Replace,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import PdfThumbnail from "./components/PdfThumbnail";
import {
  createPageItems,
  ExportFormat,
  exportOutputFiles,
  exportSinglePage,
  LoadedPdf,
  loadPdfFile,
  parsePageRange,
  PdfPageItem,
} from "./utils/pdfHandler";

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function makeOutputName(pages: PdfPageItem[]): string {
  const uniqueFiles = [...new Set(pages.map((page) => page.fileName))];

  if (uniqueFiles.length === 1) {
    return `${uniqueFiles[0].replace(/\.pdf$/i, "")}-edited.pdf`;
  }

  return "combined-pages.pdf";
}

function SortablePageCard({
  page,
  index,
  onDelete,
  onExportSingle,
}: {
  page: PdfPageItem;
  index: number;
  onDelete: (id: string) => void;
  onExportSingle: (page: PdfPageItem, format: ExportFormat) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: page.id });

  return (
    <article
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={`touch-none rounded-lg border bg-white shadow-sm transition ${
        isDragging
          ? "z-20 cursor-grabbing border-emerald-500 opacity-95 shadow-soft"
          : "cursor-grab border-stone-200 hover:border-stone-300"
      }`}
      {...attributes}
      {...listeners}
    >
      <div className="flex items-center justify-between gap-2 border-b border-stone-200 px-2 py-2">
        <div className="inline-flex min-w-0 items-center gap-2 text-stone-600">
          <GripVertical className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate text-xs font-bold text-stone-800">Output #{index + 1}</span>
        </div>
        <div className="flex items-center gap-1">
          <select
            aria-label={`Export page ${index + 1}`}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(e) => {
              if (e.target.value) {
                onExportSingle(page, e.target.value as ExportFormat);
                e.target.value = "";
              }
            }}
            defaultValue=""
            className="rounded border border-stone-200 bg-stone-50 px-1.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 focus:outline-none"
          >
            <option value="" disabled>
              Save as...
            </option>
            <option value="png">PNG (.png)</option>
            <option value="jpg">JPG (.jpg)</option>
            <option value="pdf">PDF (.pdf)</option>
          </select>
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onDelete(page.id)}
            aria-label={`Delete ${page.fileName} page ${page.pageNumber}`}
            className="rounded-md p-1.5 text-stone-500 transition hover:bg-red-50 hover:text-red-700 focus:outline-none focus:ring-2 focus:ring-red-500"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="p-2">
        <PdfThumbnail
          bytes={page.bytes}
          pageIndex={page.pageIndex}
          label={`Page ${page.pageNumber}`}
          disabled
        />
        <p className="mt-2 truncate text-xs font-medium text-stone-500" title={page.fileName}>
          {page.fileName}
        </p>
      </div>
    </article>
  );
}

export default function App() {
  const [documents, setDocuments] = useState<LoadedPdf[]>([]);
  const [workspacePages, setWorkspacePages] = useState<PdfPageItem[]>([]);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>("");
  const [pageRange, setPageRange] = useState("");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("pdf");
  const [progressText, setProgressText] = useState<string>("");
  const [messages, setMessages] = useState<string[]>([]);
  const [isDraggingUpload, setIsDraggingUpload] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedDocument = useMemo(
    () => documents.find((document) => document.id === selectedDocumentId) ?? documents[0],
    [documents, selectedDocumentId],
  );

  const rangeResult = selectedDocument
    ? parsePageRange(pageRange, selectedDocument.pageCount)
    : { pages: [] };
  const sourcePages = selectedDocument ? createPageItems(selectedDocument) : [];
  const selectedSourcePages = selectedDocument
    ? pageRange.trim()
      ? sourcePages.filter((page) => rangeResult.pages.includes(page.pageIndex))
      : sourcePages
    : [];
  const uploadedPageCount = documents.reduce((sum, document) => sum + document.pageCount, 0);
  const selectionSummary = selectedDocument
    ? pageRange.trim()
      ? `${selectedSourcePages.length} pages selected`
      : `No range entered: all ${selectedDocument.pageCount} pages selected`
    : "Upload a PDF first";

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);

    if (files.length === 0) {
      return;
    }

    setIsLoadingFiles(true);
    setMessages([]);

    const loadedDocuments: LoadedPdf[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        loadedDocuments.push(await loadPdfFile(file));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `${file.name} could not be loaded.`);
      }
    }

    if (loadedDocuments.length > 0) {
      setDocuments((current) => [...current, ...loadedDocuments]);
      setWorkspacePages((current) => [
        ...current,
        ...loadedDocuments.flatMap((document) => createPageItems(document)),
      ]);
      setSelectedDocumentId((current) => current || loadedDocuments[0].id);
    }

    setMessages(errors);
    setIsLoadingFiles(false);
  }

  function handleUploadChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) {
      handleFiles(event.target.files);
    }
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingUpload(false);
    handleFiles(event.dataTransfer.files);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingUpload(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDraggingUpload(false);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      return;
    }

    setWorkspacePages((pages) => {
      const oldIndex = pages.findIndex((page) => page.id === active.id);
      const newIndex = pages.findIndex((page) => page.id === over.id);

      if (oldIndex < 0 || newIndex < 0) {
        return pages;
      }

      return arrayMove(pages, oldIndex, newIndex);
    });
  }

  function removeWorkspacePage(pageId: string) {
    setWorkspacePages((pages) => pages.filter((page) => page.id !== pageId));
  }

  function clearAll() {
    setDocuments([]);
    setWorkspacePages([]);
    setSelectedDocumentId("");
    setPageRange("");
    setMessages([]);
  }

  function getPagesFromSelectedSource(): PdfPageItem[] | null {
    if (!selectedDocument) {
      setMessages(["Upload a PDF first."]);
      return null;
    }

    if (rangeResult.error) {
      setMessages([rangeResult.error]);
      return null;
    }

    if (selectedSourcePages.length === 0) {
      setMessages(["There are no pages to add to the output."]);
      return null;
    }

    setMessages([]);
    return selectedSourcePages.map((page) => ({
      ...page,
      id: crypto.randomUUID(),
    }));
  }

  function replaceOutputWithSourcePages() {
    const pages = getPagesFromSelectedSource();

    if (pages) {
      setWorkspacePages(pages);
    }
  }

  function appendSourcePagesToOutput() {
    const pages = getPagesFromSelectedSource();

    if (pages) {
      setWorkspacePages((current) => [...current, ...pages]);
    }
  }

  async function handleDownload() {
    if (workspacePages.length === 0) {
      return;
    }

    setIsProcessing(true);
    setMessages([]);
    setProgressText("Preparing...");

    try {
      await exportOutputFiles(
        workspacePages,
        exportFormat,
        makeOutputName(workspacePages),
        (current, total) => {
          if (exportFormat === "pdf") {
            setProgressText("Merging PDF...");
          } else if (total > 1) {
            setProgressText(`Converting image ${current}/${total}...`);
          } else {
            setProgressText("Converting image...");
          }
        },
      );
    } catch (error) {
      setMessages([error instanceof Error ? error.message : "Unable to export file."]);
    } finally {
      setIsProcessing(false);
      setProgressText("");
    }
  }

  async function handleExportSinglePage(page: PdfPageItem, format: ExportFormat) {
    setIsProcessing(true);
    setMessages([]);
    setProgressText(`Saving ${format.toUpperCase()}...`);

    try {
      await exportSinglePage(page, format);
    } catch (error) {
      setMessages([error instanceof Error ? error.message : "Unable to export page."]);
    } finally {
      setIsProcessing(false);
      setProgressText("");
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f5f1] text-stone-950">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <header className="flex flex-col gap-4 border-b border-stone-300 pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-sm">
              <Layers className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-3xl font-bold tracking-normal text-stone-950 sm:text-4xl">
              Client PDF Workbench
            </h1>
            <p className="mt-2 max-w-2xl text-base text-stone-600">
              Upload PDFs, keep only the pages you need, reorder them, then download as PDF or high-quality images (PNG/JPG). Everything stays in this browser.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm font-semibold text-stone-700">
            <span className="rounded-full border border-stone-300 bg-white px-3 py-1.5">
              Uploaded {documents.length}
            </span>
            <span className="rounded-full border border-stone-300 bg-white px-3 py-1.5">
              Source {uploadedPageCount} pages
            </span>
            <span className="rounded-full border border-stone-300 bg-white px-3 py-1.5">
              Output {workspacePages.length} pages
            </span>
          </div>
        </header>

        <section
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`rounded-lg border-2 border-dashed bg-white p-5 shadow-sm transition ${
            isDraggingUpload
              ? "border-emerald-600 bg-emerald-50"
              : "border-stone-300 hover:border-stone-400"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            onChange={handleUploadChange}
          />
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-white">
                <UploadCloud className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-stone-950">Upload PDFs</h2>
                <p className="mt-1 text-sm text-stone-600">
                  Drop one or more PDF files here, or choose them from your device.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
              >
                <UploadCloud className="h-4 w-4" aria-hidden="true" />
                Choose PDFs
              </button>
              {documents.length > 0 && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-stone-700 transition hover:bg-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-400 focus:ring-offset-2"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  Clear all
                </button>
              )}
            </div>
          </div>
          {isLoadingFiles && (
            <div className="mt-4 flex items-center gap-2 rounded-lg bg-stone-100 px-3 py-2 text-sm font-semibold text-stone-700">
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
              Reading PDFs and preparing pages
            </div>
          )}
          {messages.length > 0 && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {messages.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          )}
        </section>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xl font-bold text-stone-950">Output pages</h2>
                <p className="mt-1 text-sm text-stone-600">
                  Drag an entire card to reorder. Delete any pages you do not want in the output.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-stone-300 bg-stone-100 p-1 text-xs font-bold text-stone-700">
                  <button
                    type="button"
                    onClick={() => setExportFormat("pdf")}
                    className={`rounded-md px-3 py-1.5 transition ${
                      exportFormat === "pdf"
                        ? "bg-white text-stone-900 shadow-sm"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat("png")}
                    className={`rounded-md px-3 py-1.5 transition ${
                      exportFormat === "png"
                        ? "bg-white text-stone-900 shadow-sm"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat("jpg")}
                    className={`rounded-md px-3 py-1.5 transition ${
                      exportFormat === "jpg"
                        ? "bg-white text-stone-900 shadow-sm"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    JPG
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={workspacePages.length === 0 || isProcessing}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-stone-950 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-stone-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-stone-400"
                >
                  {isProcessing ? (
                    <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                  {isProcessing
                    ? (progressText || "Processing...")
                    : exportFormat === "pdf"
                    ? "Download PDF"
                    : workspacePages.length > 1
                    ? `Download ${exportFormat.toUpperCase()} (ZIP)`
                    : `Download ${exportFormat.toUpperCase()}`}
                </button>
              </div>
            </div>

            {exportFormat !== "pdf" && workspacePages.length > 1 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800">
                Multi-page image export selected: all {workspacePages.length} pages will be downloaded inside a single .zip file.
              </div>
            )}

            {workspacePages.length > 0 ? (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={workspacePages.map((page) => page.id)}
                  strategy={rectSortingStrategy}
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {workspacePages.map((page, index) => (
                      <SortablePageCard
                        key={page.id}
                        page={page}
                        index={index}
                        onDelete={removeWorkspacePage}
                        onExportSingle={handleExportSinglePage}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            ) : (
              <EmptyState
                icon={<FileText className="h-7 w-7" aria-hidden="true" />}
                title="No output pages yet"
                body="Upload PDFs to start. To split a PDF, choose a source PDF and replace the output with only the range you need."
              />
            )}
          </section>

          <aside className="h-fit rounded-lg border border-stone-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-bold text-stone-950">Add pages</h2>
            <p className="mt-1 text-sm text-stone-600">
              Use all pages from the selected PDF, or enter a range to use only specific pages.
            </p>

            <label className="mt-5 block text-sm font-bold text-stone-800" htmlFor="source-document">
              Source PDF
            </label>
            <select
              id="source-document"
              value={selectedDocument?.id ?? ""}
              onChange={(event) => {
                setSelectedDocumentId(event.target.value);
                setPageRange("");
                setMessages([]);
              }}
              disabled={documents.length === 0}
              className="mt-2 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {documents.length === 0 ? (
                <option value="">Upload a PDF</option>
              ) : (
                documents.map((document) => (
                  <option key={document.id} value={document.id}>
                    {document.name}
                  </option>
                ))
              )}
            </select>

            {selectedDocument && (
              <div className="mt-3 rounded-lg bg-stone-100 p-3 text-sm text-stone-700">
                <p className="truncate font-bold text-stone-900" title={selectedDocument.name}>
                  {selectedDocument.name}
                </p>
                <p className="mt-1">
                  Source {selectedDocument.pageCount} pages / {formatBytes(selectedDocument.bytes.byteLength)}
                </p>
              </div>
            )}

            <label className="mt-5 block text-sm font-bold text-stone-800" htmlFor="page-range">
              Page range
            </label>
            <input
              id="page-range"
              value={pageRange}
              onChange={(event) => {
                setPageRange(event.target.value);
                setMessages([]);
              }}
              placeholder="1-3, 5, 7-10"
              disabled={!selectedDocument}
              className="mt-2 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-stone-100"
            />
            {rangeResult.error ? (
              <p className="mt-2 text-sm font-medium text-red-700">{rangeResult.error}</p>
            ) : (
              <p className="mt-2 text-sm text-stone-500">{selectionSummary}</p>
            )}

            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={replaceOutputWithSourcePages}
                disabled={!selectedDocument || Boolean(rangeResult.error)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:bg-stone-400"
              >
                <Replace className="h-4 w-4" aria-hidden="true" />
                Replace output with selected pages
              </button>
              <button
                type="button"
                onClick={appendSourcePagesToOutput}
                disabled={!selectedDocument || Boolean(rangeResult.error)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold text-stone-700 transition hover:bg-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-400 disabled:cursor-not-allowed disabled:text-stone-400"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Append selected pages to output
              </button>
            </div>

            <div className="mt-5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-600">
              <p>
                Leave the range empty to use every page from the selected PDF. Enter
                2-4, 7 to use pages 2, 3, 4, and 7 only.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}

function EmptyState({
  icon,
  title,
  body,
}: {
  icon: ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="flex min-h-80 flex-col items-center justify-center rounded-lg border border-stone-200 bg-white px-6 py-10 text-center shadow-sm">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-lg bg-stone-100 text-stone-700">
        {icon}
      </div>
      <h3 className="text-lg font-bold text-stone-950">{title}</h3>
      <p className="mt-2 max-w-sm text-sm text-stone-600">{body}</p>
    </div>
  );
}
