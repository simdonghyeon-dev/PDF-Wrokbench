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
  downloadPdf,
  LoadedPdf,
  loadPdfFile,
  mergePdfPages,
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
}: {
  page: PdfPageItem;
  index: number;
  onDelete: (id: string) => void;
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
      ? `${selectedSourcePages.length}페이지 선택됨`
      : `범위 미입력: 전체 ${selectedDocument.pageCount}페이지 선택`
    : "PDF를 먼저 업로드하세요";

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
      setMessages(["먼저 PDF를 업로드하세요."]);
      return null;
    }

    if (rangeResult.error) {
      setMessages([rangeResult.error]);
      return null;
    }

    if (selectedSourcePages.length === 0) {
      setMessages(["결과물에 넣을 페이지가 없습니다."]);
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
    setIsProcessing(true);
    setMessages([]);

    try {
      const bytes = await mergePdfPages(workspacePages);
      downloadPdf(bytes, makeOutputName(workspacePages));
    } catch (error) {
      setMessages([error instanceof Error ? error.message : "Unable to create the PDF."]);
    } finally {
      setIsProcessing(false);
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
              PDF 페이지 작업대
            </h1>
            <p className="mt-2 max-w-2xl text-base text-stone-600">
              PDF를 올리고 필요한 페이지만 남긴 뒤 순서를 바꿔 하나의 PDF로 저장합니다.
              모든 처리는 이 브라우저 안에서만 진행됩니다.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm font-semibold text-stone-700">
            <span className="rounded-full border border-stone-300 bg-white px-3 py-1.5">
              업로드 {documents.length}개
            </span>
            <span className="rounded-full border border-stone-300 bg-white px-3 py-1.5">
              원본 {uploadedPageCount}페이지
            </span>
            <span className="rounded-full border border-stone-300 bg-white px-3 py-1.5">
              결과 {workspacePages.length}페이지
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
                <h2 className="text-lg font-bold text-stone-950">PDF 업로드</h2>
                <p className="mt-1 text-sm text-stone-600">
                  PDF 파일을 끌어다 놓거나, 내 기기에서 선택하세요.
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
                PDF 선택
              </button>
              {documents.length > 0 && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-stone-700 transition hover:bg-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-400 focus:ring-offset-2"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  전체 비우기
                </button>
              )}
            </div>
          </div>
          {isLoadingFiles && (
            <div className="mt-4 flex items-center gap-2 rounded-lg bg-stone-100 px-3 py-2 text-sm font-semibold text-stone-700">
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
              PDF를 읽고 페이지를 준비하는 중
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
                <h2 className="text-xl font-bold text-stone-950">결과 PDF 페이지</h2>
                <p className="mt-1 text-sm text-stone-600">
                  카드 전체를 잡고 끌어서 순서를 바꾸고, 필요 없는 페이지는 삭제하세요.
                </p>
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
                PDF 다운로드
              </button>
            </div>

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
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            ) : (
              <EmptyState
                icon={<FileText className="h-7 w-7" aria-hidden="true" />}
                title="결과 페이지가 없습니다"
                body="PDF를 업로드하면 페이지가 여기에 표시됩니다. 특정 페이지만 필요하면 오른쪽에서 범위를 지정해 교체하세요."
              />
            )}
          </section>

          <aside className="h-fit rounded-lg border border-stone-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-bold text-stone-950">페이지 가져오기</h2>
            <p className="mt-1 text-sm text-stone-600">
              선택한 PDF에서 전체 또는 특정 범위의 페이지만 결과물에 넣습니다.
            </p>

            <label className="mt-5 block text-sm font-bold text-stone-800" htmlFor="source-document">
              가져올 PDF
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
                <option value="">PDF를 업로드하세요</option>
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
                  원본 {selectedDocument.pageCount}페이지 / {formatBytes(selectedDocument.bytes.byteLength)}
                </p>
              </div>
            )}

            <label className="mt-5 block text-sm font-bold text-stone-800" htmlFor="page-range">
              페이지 범위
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
              <p className="mt-2 text-sm text-stone-500">
                {selectionSummary}
              </p>
            )}

            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={replaceOutputWithSourcePages}
                disabled={!selectedDocument || Boolean(rangeResult.error)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:bg-stone-400"
              >
                <Replace className="h-4 w-4" aria-hidden="true" />
                결과를 선택 페이지로 교체
              </button>
              <button
                type="button"
                onClick={appendSourcePagesToOutput}
                disabled={!selectedDocument || Boolean(rangeResult.error)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold text-stone-700 transition hover:bg-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-400 disabled:cursor-not-allowed disabled:text-stone-400"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                선택 페이지를 결과 뒤에 추가
              </button>
            </div>

            <div className="mt-5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-600">
              <p>
                범위를 비워두면 선택한 PDF 전체를 사용합니다. 예를 들어 2-4, 7을 입력하면
                2, 3, 4, 7페이지만 가져옵니다.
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
