import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

function collectSafeBreakPoints(
  root: HTMLElement,
  canvasHeight: number
): number[] {
  const rootRect = root.getBoundingClientRect();
  if (rootRect.height <= 0) {
    return [canvasHeight];
  }

  const scaleY = canvasHeight / rootRect.height;
  const blocks = root.querySelectorAll<HTMLElement>('[data-pdf-block]');
  const points = new Set<number>();

  blocks.forEach((el) => {
    const rect = el.getBoundingClientRect();
    const bottomPx = Math.round((rect.bottom - rootRect.top) * scaleY);
    if (bottomPx > 0 && bottomPx < canvasHeight) {
      points.add(bottomPx);
    }
  });

  points.add(canvasHeight);
  return Array.from(points).sort((a, b) => a - b);
}

export async function exportElementToPdf(
  element: HTMLElement,
  filename: string,
  suffix = 'summary'
): Promise<void> {
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const marginMm = 10;
  const contentWidthMm = pageWidthMm - marginMm * 2;
  const contentHeightMm = pageHeightMm - marginMm * 2;

  const maxSlicePx = Math.floor((contentHeightMm / contentWidthMm) * canvas.width);
  const breakPoints = collectSafeBreakPoints(element, canvas.height);

  let y = 0;
  let pageIndex = 0;

  while (y < canvas.height) {
    const limitY = y + maxSlicePx;
    let nextY: number;

    if (limitY >= canvas.height) {
      nextY = canvas.height;
    } else {
      // Pick the largest safe DOM block boundary that fits on this page
      let bestBreak = -1;
      for (const b of breakPoints) {
        if (b > y && b <= limitY) {
          bestBreak = b;
        } else if (b > limitY) {
          break;
        }
      }
      nextY = bestBreak > y ? bestBreak : limitY;
    }

    const sliceHeightPx = Math.max(1, nextY - y);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;

    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        y,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );

      const sliceHeightMm = (sliceHeightPx * contentWidthMm) / canvas.width;
      if (pageIndex > 0) {
        pdf.addPage();
      }
      pdf.addImage(
        sliceCanvas.toDataURL('image/png'),
        'PNG',
        marginMm,
        marginMm,
        contentWidthMm,
        sliceHeightMm
      );
    }

    y = nextY;
    pageIndex += 1;
  }

  const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-|-$/g, '');
  pdf.save(`${safeName || 'trip'}-${suffix}.pdf`);
}
