import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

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

  const imgWidthMm = contentWidthMm;
  const imgHeightMm = (canvas.height * imgWidthMm) / canvas.width;
  const imgData = canvas.toDataURL('image/png');

  let heightLeftMm = imgHeightMm;
  let positionY = marginMm;

  pdf.addImage(imgData, 'PNG', marginMm, positionY, imgWidthMm, imgHeightMm);
  heightLeftMm -= contentHeightMm;

  while (heightLeftMm > 0) {
    positionY = marginMm - (imgHeightMm - heightLeftMm);
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', marginMm, positionY, imgWidthMm, imgHeightMm);
    heightLeftMm -= contentHeightMm;
  }

  const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-|-$/g, '');
  pdf.save(`${safeName || 'trip'}-${suffix}.pdf`);
}
