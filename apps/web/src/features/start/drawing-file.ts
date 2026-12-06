/**
 * A drawing chosen by the user, ready to upload as a picture. Images pass through (the API
 * re-encodes them); a PDF's first page is rendered here with pdf.js, loaded only when needed,
 * so no PDF parsing ever happens on the server.
 */

export const DRAWING_TYPES = 'image/jpeg,image/png,image/webp,image/heic,application/pdf';
export const MAX_DRAWING_BYTES = 16 * 1024 * 1024;
/** Long side of a rendered PDF page, in pixels (enough for thin lines, under the API limit). */
const PDF_LONG_SIDE = 2400;

export class DrawingFileError extends Error {
  constructor(readonly code: 'too-big' | 'type' | 'pdf') {
    super(code);
  }
}

export function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

async function renderPdf(file: File): Promise<File> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: PDF_LONG_SIDE / Math.max(base.width, base.height),
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: '#ffffff' }).promise;
    const blob = await new Promise<Blob | null>((r) => {
      canvas.toBlob(r, 'image/png');
    });
    if (!blob) throw new DrawingFileError('pdf');
    return new File([blob], file.name.replace(/\.pdf$/i, '') + '.png', { type: 'image/png' });
  } finally {
    void task.destroy();
  }
}

export async function drawingPicture(
  file: File,
  render: (f: File) => Promise<File> = renderPdf,
): Promise<File> {
  if (file.size > MAX_DRAWING_BYTES) throw new DrawingFileError('too-big');
  if (isPdf(file)) {
    try {
      return await render(file);
    } catch (err) {
      throw err instanceof DrawingFileError ? err : new DrawingFileError('pdf');
    }
  }
  if (!file.type.startsWith('image/')) throw new DrawingFileError('type');
  return file;
}
