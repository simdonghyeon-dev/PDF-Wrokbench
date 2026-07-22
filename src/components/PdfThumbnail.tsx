import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

type PdfThumbnailProps = {
  bytes: ArrayBuffer;
  pageIndex: number;
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
};

export default function PdfThumbnail({
  bytes,
  pageIndex,
  label,
  selected = false,
  disabled = false,
  onClick,
}: PdfThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const currentCanvas = canvasRef.current;

    async function renderPage() {
      if (!currentCanvas) {
        return;
      }

      setStatus("loading");

      try {
        renderTaskRef.current?.cancel();

        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(bytes.slice(0)),
          useWorkerFetch: false,
        });
        const pdf = await loadingTask.promise;
        const page = await pdf.getPage(pageIndex + 1);
        const viewport = page.getViewport({ scale: 0.28 });
        const context = currentCanvas.getContext("2d");

        if (!context || cancelled) {
          await pdf.destroy();
          return;
        }

        const ratio = window.devicePixelRatio || 1;
        currentCanvas.width = Math.floor(viewport.width * ratio);
        currentCanvas.height = Math.floor(viewport.height * ratio);
        currentCanvas.style.width = `${Math.floor(viewport.width)}px`;
        currentCanvas.style.height = `${Math.floor(viewport.height)}px`;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, viewport.width, viewport.height);

        const renderTask = page.render({ canvas: currentCanvas, canvasContext: context, viewport });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        await pdf.destroy();

        if (!cancelled) {
          setStatus("ready");
        }
      } catch (error) {
        if (!cancelled && (error as { name?: string }).name !== "RenderingCancelledException") {
          setStatus("error");
        }
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [bytes, pageIndex]);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || !onClick}
      aria-pressed={selected}
      className={`group relative flex w-full flex-col overflow-hidden rounded-lg border bg-white text-left shadow-sm transition ${
        selected
          ? "border-emerald-600 ring-2 ring-emerald-500/30"
          : "border-stone-200 hover:border-stone-300"
      } ${disabled || !onClick ? "cursor-default" : "cursor-pointer"}`}
    >
      <div className="flex h-40 w-full items-center justify-center bg-stone-100">
        {status === "loading" && (
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-stone-300 border-t-emerald-600" />
        )}
        {status === "error" && (
          <span className="px-3 text-center text-sm font-medium text-red-700">
            Preview unavailable
          </span>
        )}
        <canvas
          ref={canvasRef}
          className={status === "ready" ? "max-h-40 max-w-full" : "hidden"}
          aria-hidden="true"
        />
      </div>
      <div className="flex min-h-12 w-full items-center justify-between gap-2 border-t border-stone-200 px-3 py-2">
        <span className="truncate text-sm font-semibold text-stone-800">{label}</span>
        {selected && (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
            Selected
          </span>
        )}
      </div>
    </button>
  );
}
