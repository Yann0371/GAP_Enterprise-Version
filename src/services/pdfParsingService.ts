import fs from "fs";
import path from "path";
import { logger } from "../config/logger";

/**
 * parsePDFs
 * Parcourt les pièces jointes PDF (sourceData.attachments)
 * et enrichit sourceData.pdfExtracts
 */
export async function parsePDFs(sourceData: any): Promise<void> {
  if (!Array.isArray(sourceData.attachments)) return;

  sourceData.pdfExtracts = sourceData.pdfExtracts || [];

  for (const att of sourceData.attachments) {
    if (!att.toLowerCase().endsWith(".pdf")) continue;
    try {
      const pdfPath = path.resolve(att);
      if (!fs.existsSync(pdfPath)) {
        logger.warn(`PDF introuvable: ${pdfPath}`);
        continue;
      }
      const text = await extractPdfText(pdfPath);
      sourceData.pdfExtracts.push({ file: att, content: text });
    } catch (err) {
      logger.error(`Erreur parsePDF pour ${att}: ${(err as Error).message}`);
    }
  }
}

/**
 * extractPdfText
 * Lit le PDF via un import ESM dynamique sur pdfjs-dist v3+.
 */
async function extractPdfText(pdfPath: string): Promise<string> {
  // import ESM dynamique
  const pdfjs: any = await import("pdfjs-dist/build/pdf");
  // Config worker
  pdfjs.GlobalWorkerOptions.workerSrc = "pdfjs-dist/build/pdf.worker.min.js";

  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const loadingTask = pdfjs.getDocument({ data });
  const pdfDoc = await loadingTask.promise;

  let combined = "";

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const content = await page.getTextContent();
    // content.items : tableau de chunks
    const lines = content.items.map((item: any) => item.str);
    combined += lines.join(" ") + "\n";
  }

  return combined.trim();
}
