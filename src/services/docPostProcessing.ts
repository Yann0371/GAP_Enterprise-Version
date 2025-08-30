/********************************************************************
 * File: src/services/docPostProcessing.ts
 * Rôle : Post‑production du Support UAT présentiel à partir du log
 *        (scenarios_*.txt) – AUCUNE régression fonctionnelle.
 ********************************************************************/
import { logger } from "../config/logger";
import { parsePlanFile } from "./planParsing";
import { renderUatSupportDocx } from "./uatSupportRenderer";

export async function produceUatSupportFromLog(input: {
  workItemId?: number | string;
  featureName: string;
  description: string;
  rules: string[];
  scenariosTextFile: string;
}): Promise<{ filePath: string }> {
  logger.info("[docPostProcessing] Début post‑prod Support UAT présentiel");

  // 1) Parser le plan texte (aucun changement de format)
  const scenarios = parsePlanFile(input.scenariosTextFile);

  // 2) Cast robuste vers number (attendu par UatSupportInput)
  const workItemIdNum: number | undefined =
    typeof input.workItemId === "number"
      ? input.workItemId
      : typeof input.workItemId === "string"
      ? (Number.isFinite(Number(input.workItemId)) ? Number(input.workItemId) : undefined)
      : undefined;

  // 3) Rendu DOCX du support présentiel (l’insertion d’images est gérée côté renderer)
  const produced = await renderUatSupportDocx({
    workItemId: workItemIdNum,
    featureName: input.featureName,
    description: input.description,
    rules: input.rules,
    scenarios,
  });

  logger.info(`[docPostProcessing] Support UAT présentiel => ${produced.filePath}`);
  return { filePath: produced.filePath };
}
