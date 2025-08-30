/**
 * chatInstructionsService.ts
 * Applique des instructions de personnalisation sur le docStructure
 */
import { logger } from "../config/logger";
import { DocStructure } from "./docTypes";

export async function applyChatInstructions(
  docStructure: DocStructure,
  instructions: string[]
): Promise<DocStructure> {
  if (!instructions || instructions.length === 0) return docStructure;

  for (const instr of instructions) {
    const lower = instr.toLowerCase();

    if (lower.startsWith("supprimer chapitre")) {
      const chapNum = parseChapNumber(instr);
      removeChapter(docStructure, chapNum);
    } else if (lower.startsWith("renommer chapitre")) {
      const { chapNum, newTitle } = parseRename(instr);
      renameChapter(docStructure, chapNum, newTitle);
    } else if (lower.includes("adapter style technique")) {
      docStructure = await adaptStyleTechnique(docStructure);
    } else {
      logger.info("Instruction non gérée: " + instr);
    }
  }
  return docStructure;
}

function parseChapNumber(text: string): number {
  const reg = /chapitre\s+(\d+)/i;
  const match = text.match(reg);
  if (match) return parseInt(match[1], 10);
  return -1;
}

function parseRename(text: string): { chapNum: number; newTitle: string } {
  const reg = /renommer chapitre\s+(\d+)\s*:\s*(.*)/i;
  const match = text.match(reg);
  if (match) {
    return { chapNum: parseInt(match[1], 10), newTitle: match[2] };
  }
  return { chapNum: -1, newTitle: "" };
}

function removeChapter(docStructure: DocStructure, chapNum: number): void {
  if (chapNum < 1) return;

  if (docStructure.type === "training") {
    if (docStructure.chapters && chapNum <= docStructure.chapters.length) {
      docStructure.chapters.splice(chapNum - 1, 1);
    }
  } else {
    // docStructure.type === "uat"
    if (docStructure.scenarios && chapNum <= docStructure.scenarios.length) {
      docStructure.scenarios.splice(chapNum - 1, 1);
    }
  }
}

function renameChapter(
  docStructure: DocStructure,
  chapNum: number,
  newTitle: string
): void {
  if (!newTitle || chapNum < 1) return;

  if (docStructure.type === "training" && docStructure.chapters) {
    if (chapNum <= docStructure.chapters.length) {
      docStructure.chapters[chapNum - 1].title = newTitle;
    }
  } else if (docStructure.type === "uat" && docStructure.scenarios) {
    if (chapNum <= docStructure.scenarios.length) {
      docStructure.scenarios[chapNum - 1].title = newTitle;
    }
  }
}

async function adaptStyleTechnique(docStructure: DocStructure): Promise<DocStructure> {
  // Ex: injection d'une mention "(Style technique)" 
  // Ce n'est qu'un exemple
  if (docStructure.type === "training" && docStructure.chapters) {
    docStructure.chapters.forEach((ch) => {
      ch.content = (ch.content || "") + "\n(Style plus technique)";
      ch.subChapters?.forEach((sub) => {
        sub.content = (sub.content || "") + "\n(Style plus technique)";
      });
    });
  } else if (docStructure.type === "uat" && docStructure.scenarios) {
    docStructure.scenarios.forEach((sc) => {
      sc.additionalContent = (sc.additionalContent || "") + "\n(Style plus technique)";
    });
  }
  return docStructure;
}
