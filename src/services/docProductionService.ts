/********************************************************************
 * File: src/services/docProductionService.ts
 * Description: Génération d’un fichier docx/pptx/txt + insertion images.
 ********************************************************************/

import fs from "fs";
import path from "path";
import pptxgen from "pptxgenjs";
import {
  Document,
  Packer,
  Paragraph,
  HeadingLevel,
  ImageRun,
  TextRun
} from "docx";
import { logger } from "../config/logger";

export interface DocStructure {
  type: "uat" | "training";
  title?: string;
  fullText?: string;
}

export interface InsertedScreenshot {
  stepRef: string;
  localPath: string;
}

/** Titres de chapitres => mise en gras auto */
const CHAPTER_TITLES = [
  "1. Objectif du guide",
  "2. Rappel des critères d’acceptation typiques en UAT",
  "3. Périmètre de la recette UAT",
  "3.1. Description fonctionnelle",
  "3.2. Description fonctionnelle",
  "3.1.1. Description fonctionnelle et rappel des règles métier clés",
  "3.1.2. Scénarios de validation UAT",
  "3.1.3. Tableau de synthèse (OK / KO)",
  "3.2.1. Description fonctionnelle et rappel des règles métier clés",
  "3.2.2. Scénarios de validation UAT",
  "3.2.3. Tableau de synthèse (OK / KO)",
  "3.2.2. Tableau de synthèse (GO / NO GO)",
  "4. Tableau de synthèse finale (OK / KO)",
  "4. Scénarios de validation UAT",
  "5. Conclusion (GO / NO GO) et signature",
  "5. Tableau de synthèse finale (OK / KO)",
  "6. Conclusion (GO / NO GO) et signature",
  "6. Conclusion et signature"
];

/**
 * produceFinalDoc
 * => Génère un fichier DOCX, PPTX, ou TXT selon le formatWanted,
 *    en insérant les captures (screenshots) si besoin.
 */
export async function produceFinalDoc(
  docStructure: DocStructure,
  formatWanted: string,
  screenshots: InsertedScreenshot[] = []
): Promise<string> {
  const outDir = "/tmp";
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  let ext = "txt";
  if (formatWanted === "word") {
    ext = "docx";
  } else if (formatWanted === "ppt") {
    ext = "pptx";
  }

  const fileName = `doc_${Date.now()}.${ext}`;
  const filePath = path.join(outDir, fileName);

  if (ext === "docx") {
    const doc = await buildDocxDocument(docStructure, screenshots);
    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(filePath, buffer);
    logger.info(`Document DOCX généré => ${filePath}`);
  } else if (ext === "pptx") {
    const ppt = new pptxgen();
    let mainTitle = docStructure.title || "Titre";
    if (docStructure.type === "uat") {
      mainTitle = `Guide UAT - ${mainTitle}`;
    } else if (docStructure.type === "training") {
      mainTitle = `Guide Pédagogique - ${mainTitle}`;
    }
    ppt.title = mainTitle;
    const slide = ppt.addSlide();
    slide.addText(mainTitle, { x: 1, y: 1, fontSize: 18 });
    await ppt.writeFile({ fileName: filePath });
    logger.info(`Document PPTX généré => ${filePath}`);
  } else {
    fs.writeFileSync(filePath, docStructure.fullText || "", "utf-8");
    logger.info(`Document TXT généré => ${filePath}`);
  }

  return filePath;
}

/**
 * buildDocxDocument
 * => Transforme docStructure.fullText en un document Word (docx),
 *    insère les images lorsque la ligne contient "Capture écran : CAPTURE_X".
 */
async function buildDocxDocument(
  docStructure: DocStructure,
  screenshots: InsertedScreenshot[]
): Promise<Document> {
  const children: Paragraph[] = [];

  // Titre principal
  let mainTitle = docStructure.title || "Titre";
  if (docStructure.type === "uat") {
    mainTitle = "Guide UAT - " + mainTitle;
  } else if (docStructure.type === "training") {
    mainTitle = "Guide Pédagogique - " + mainTitle;
  }

  // Premier paragraphe: Titre du document
  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: mainTitle,
          font: "Arial",
          size: 32,
          bold: true
        })
      ],
      heading: HeadingLevel.TITLE
    })
  );

  // Linter simple : suppression lignes vides consécutives
  const rawLines = (docStructure.fullText || "").split("\n");
  const lines: string[] = [];
  for (const ln of rawLines) {
    if (ln.trim() === "" && lines.at(-1)?.trim() === "") continue;
    lines.push(ln);
  }

  // Parcours des lignes
  for (const line of lines) {
    let insertedImage = false;

    for (const sc of screenshots) {
      if (line.toUpperCase().includes(sc.stepRef)) {
        const re = new RegExp(sc.stepRef, "gi");
        const lineSansRef = line.replace(re, "").trimEnd();

        children.push(createLineParagraph(lineSansRef));

        if (fs.existsSync(sc.localPath)) {
          const dataImg = fs.readFileSync(sc.localPath);
          children.push(
            new Paragraph({
              children: [
                new ImageRun({
                  data: dataImg,
                  transformation: { width: 550, height: 275 }
                })
              ]
            })
          );
        }
        insertedImage = true;
        break;
      }
    }

    if (!insertedImage) {
      children.push(createLineParagraph(line));
    }
  }

  return new Document({
    title: docStructure.title,
    sections: [
      {
        children
      }
    ]
  });
}

/**
 * createLineParagraph
 * => Renvoie un paragraphe Word.
 *    Si la ligne figure dans CHAPTER_TITLES **ou** commence par "3.", "3.1", etc.,
 *    on la met en gras (taille 24). Sinon texte normal (taille 22).
 */
function createLineParagraph(line: string): Paragraph {
  const trimmed = line.trim();
  const isFixedChapter = CHAPTER_TITLES.includes(trimmed);
  const isDynamicChapter =
    /^[0-9]+\.[0-9]+(\.[0-9]+)?\s/.test(trimmed) ||
    /^[0-9]+\.\s/.test(trimmed);

  const bold = isFixedChapter || isDynamicChapter;

  return new Paragraph({
    children: [
      new TextRun({
        text: line,
        font: "Arial",
        size: bold ? 24 : 22,
        bold
      })
    ]
  });
}
