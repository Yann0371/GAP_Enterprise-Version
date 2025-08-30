// src/services/attachmentEnricherService.ts

import { callOpenAI } from "../utils/gptConfig";
import { logger } from "../config/logger";
import { DocStructure } from "./docTypes";

export interface AttachmentExtract {
  file: string;
  content: string;
}

export async function enrichDocWithAttachments(
  docStructure: DocStructure,
  attachmentsExtracts: AttachmentExtract[]
): Promise<void> {
  if (!attachmentsExtracts || attachmentsExtracts.length === 0) {
    return;
  }

  const plan = await getEnrichmentPlan(docStructure, attachmentsExtracts);
  applyEnrichmentPlan(docStructure, plan);
}

async function getEnrichmentPlan(
  docStructure: DocStructure,
  extracts: AttachmentExtract[]
): Promise<any> {
  try {
    const docJson = JSON.stringify(docStructure, null, 2);
    const attachJson = JSON.stringify(extracts, null, 2);

    const prompt = `
Nous avons un doc en JSON:
${docJson}

Et des extraits de pièces jointes:
${attachJson}

Propose un plan JSON pour insérer des bouts de contenu (textToAdd) dans les chapitres ou scenarios. 
Exemple:
{
  "injections": [
    { "chapterId": "chap_1", "textToAdd": "...", "imageFileName": "..." },
    ...
  ]
}
`.trim();

    const planTxt = await callOpenAI(prompt);
    logger.info("EnrichmentPlan from GPT:\n" + planTxt);

    const plan = JSON.parse(planTxt);
    return plan;
  } catch (err) {
    logger.warn("Erreur getEnrichmentPlan: " + (err as Error).message);
    return { injections: [] };
  }
}

function applyEnrichmentPlan(docStructure: DocStructure, plan: any): void {
  if (!plan || !Array.isArray(plan.injections)) return;

  if (docStructure.type === "training" && (docStructure as any).chapters) {
    const trainingDoc = docStructure as any;
    for (const inj of plan.injections) {
      const { chapterId, textToAdd, imageFileName } = inj;
      const chap = trainingDoc.chapters.find((c: any) => c.id === chapterId);
      if (chap) {
        if (!chap.content) chap.content = "";
        chap.content += "\n\n" + textToAdd;
        if (imageFileName) {
          chap.content += `\n[Image: ${imageFileName}]`;
        }
      }
    }
  } else if (docStructure.type === "uat" && (docStructure as any).scenarios) {
    const uatDoc = docStructure as any;
    for (const inj of plan.injections) {
      const { scenarioId, textToAdd, imageFileName } = inj;
      const sc = uatDoc.scenarios.find((s: any) => s.id === scenarioId);
      if (sc) {
        if (!sc.additionalContent) sc.additionalContent = "";
        sc.additionalContent += "\n\n" + textToAdd;
        if (imageFileName) {
          sc.additionalContent += `\n[Image: ${imageFileName}]`;
        }
      }
    }
  }
}
