'use client';

const MAX_PAGES = 100;
const MAX_PDF_BYTES = 50 * 1024 * 1024;

/** Convert PDF pages locally in the browser; no PDF is uploaded to a server. */
export async function expandVisualFiles(
  files: File[],
  onProgress?: (message: string) => void,
): Promise<File[]> {
  const result: File[] = [];
  for (const file of files) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) && !/^video\/(mp4|quicktime|webm)$/.test(file.type)) {
        throw new Error(`Unsupported file: ${file.name}`);
      }
      result.push(file);
      continue;
    }
    if (file.size > MAX_PDF_BYTES) throw new Error(`PDF exceeds 50 MB: ${file.name}`);
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    const data = new Uint8Array(await file.arrayBuffer());
    const pdfDocument = await pdfjs.getDocument({ data }).promise;
    try {
      if (pdfDocument.numPages > MAX_PAGES) throw new Error(`PDF has more than ${MAX_PAGES} pages: ${file.name}`);
      for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber++) {
        onProgress?.(`Rendering ${file.name}: page ${pageNumber}/${pdfDocument.numPages}`);
        const page = await pdfDocument.getPage(pageNumber);
        const initial = page.getViewport({ scale: 1 });
        const scale = Math.min(2.5, 1920 / Math.max(initial.width, 1), 1920 / Math.max(initial.height, 1));
        const viewport = page.getViewport({ scale: Math.max(1, scale) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Canvas is unavailable');
        await page.render({ canvasContext: context, canvas, viewport }).promise;
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((value) => value ? resolve(value) : reject(new Error('PDF page image conversion failed')), 'image/png'),
        );
        result.push(new File([blob], `${file.name.replace(/\.pdf$/i, '')}-page-${String(pageNumber).padStart(3, '0')}.png`, { type: 'image/png' }));
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    } finally {
      await pdfDocument.destroy();
    }
  }
  return result;
}
