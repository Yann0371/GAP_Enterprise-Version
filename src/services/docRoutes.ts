/********************************************************************
 * File: src/services/docRoutes.ts
 ********************************************************************/
import { Router, Request, Response } from "express";
import fs from "fs";
import { logger } from "../config/logger";
import { generateUatGuide, generateUatPlan } from "./docGenerationService";
import { createUatTestPlan } from "./tfsPlanService";
import { produceUatSupportFromLog } from "./docPostProcessing";

const router = Router();

/** Sanity check */
router.get("/_ping", (_req: Request, res: Response) => {
  logger.info("[docRoutes] /_ping");
  res.status(200).json({ ok: true, scope: "docRoutes" });
});

/** Helpers (local) */
function readBody<T = any>(req: Request): T {
  if (req.body && typeof req.body === "object") return req.body as T;
  try { return JSON.parse(String(req.body || "{}")) as T; } catch { return {} as T; }
}
function stripHtml(input?: string): string {
  if (!input) return "";
  let s = String(input);
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|li|tr|td|h[1-6]|ul|ol|table|tbody|thead|tfoot|th|span)>/gi, "\n");
  for (let i = 0; i < 3; i++) s = s.replace(/<[^>]+>/gi, "");
  s = s.replace(/&nbsp;/gi, " ").replace(/\u00A0/g, " ");
  s = s.replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
  s = s.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{3,}/g, "\n\n");
  return s.trim();
}
function extractAcceptanceCriteriaLines(raw?: string): string[] {
  const txt = stripHtml(String(raw || ""));
  return txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    .filter(l => !/[：:]\s*$/.test(l))
    .map(l => l.replace(/^\s*(?:[-•*]\s*)?(\d+(\.\d+)*[.)]?)?\s*/, "").trim())
    .filter(Boolean);
}

/** POST /generate-uatguide */
router.post("/generate-uatguide", async (req: Request, res: Response) => {
  try {
    const body = readBody<{
      sourceData?: any;
      formatWanted?: string;
      versionComment?: string;
    }>(req);

    logger.info(`[docRoutes] /generate-uatguide CT=${req.headers["content-type"]} keys=${Object.keys(body)}`);

    if (!body.sourceData) return res.status(400).json({ error: "Missing sourceData" });

    // Normalisation minimale
    const sourceData = {
      isEpic: !!body.sourceData.isEpic,
      workItemId: body.sourceData.workItemId ?? null,
      title: body.sourceData.title ?? "",
      description: body.sourceData.description ?? "",
      acceptanceCriteria: body.sourceData.acceptanceCriteria ?? "",
      testCaseIds: Array.isArray(body.sourceData.testCaseIds) ? body.sourceData.testCaseIds : [],
      testCases: Array.isArray(body.sourceData.testCases) ? body.sourceData.testCases : undefined,
      userStories: Array.isArray(body.sourceData.userStories) ? body.sourceData.userStories : undefined,
      screenshotsPaths: body.sourceData.screenshotsPaths ?? undefined
    };

    const formatWanted = body.formatWanted || "word";
    const versionComment = body.versionComment || "Nouvelle version";

    // 1) Guide UAT (log) avec 3 tentatives côté service (et durcissements internes)
    const { filePath, scenariosTextFile, warnings } = await generateUatGuide(sourceData, formatWanted, versionComment);
    logger.info(`[docRoutes] Guide UAT (log) généré => ${filePath}`);

    // 2) Support présentiel (DOCX) à partir du log + plan
    let supportFilePath: string | undefined;
    try {
      const support = await produceUatSupportFromLog({
        workItemId: sourceData.workItemId || undefined,
        featureName: sourceData.title || "Feature",
        description: stripHtml(sourceData.description || ""),
        rules: extractAcceptanceCriteriaLines(sourceData.acceptanceCriteria || ""),
        scenariosTextFile
      });
      supportFilePath = support.filePath;
      logger.info(`[docRoutes] Support UAT présentiel généré => ${supportFilePath}`);
    } catch (e: any) {
      logger.warn(`[docRoutes] Post‑prod support UAT échouée: ${e?.message || e}`);
    }

    return res.json({
      message: "Guide UAT généré",
      filePath,
      scenariosTextFile,
      supportFilePath,
      warnings: warnings && warnings.length ? warnings : undefined
    });
  } catch (err: any) {
    logger.error(`[docRoutes] Erreur generate-uatguide : ${err?.stack || err?.message || err}`);
    return res.status(500).json({ error: err?.message || "Erreur interne" });
  }
});

/** POST /generate-uatplan */
router.post("/generate-uatplan", async (req: Request, res: Response) => {
  try {
    const body = readBody<{
      scenariosTextFile?: string;
      project?: string;
      epicOrUserStoryId?: number;
      featureName?: string;
    }>(req);

    logger.info(`[docRoutes] /generate-uatplan CT=${req.headers["content-type"]} keys=${Object.keys(body)}`);

    const { scenariosTextFile, project, epicOrUserStoryId, featureName } = body;
    if (!scenariosTextFile) return res.status(400).json({ error: "Missing scenariosTextFile" });
    if (!featureName) return res.status(400).json({ error: "Missing featureName" });
    if (!epicOrUserStoryId) return res.status(400).json({ error: "Missing epicOrUserStoryId" });

    const { planFilePath } = await generateUatPlan(scenariosTextFile);

    // Lecture robuste du plan JSON
    let parsedScenarios: any[] = [];
    try {
      const raw = fs.readFileSync(planFilePath, "utf-8").trim();
      const json = JSON.parse(raw);
      if (Array.isArray(json)) parsedScenarios = json;
      else if (Array.isArray(json?.scenarios)) parsedScenarios = json.scenarios;
      else if (json && typeof json === "object") parsedScenarios = [json];
    } catch (parseErr: any) {
      logger.warn(`[docRoutes] Impossible de lire/parse le plan => ${parseErr?.message || parseErr}`);
    }
    if (!parsedScenarios.length) return res.status(400).json({ error: "Aucun scénario détecté" });

    const result = await createUatTestPlan({
      featureName: featureName!,
      project,
      epicOrUserStoryId: epicOrUserStoryId!,
      scenarios: parsedScenarios
    });

    return res.json({
      message: "Plan de recette UAT créé",
      testPlanId: result.testPlanId,
      testCasesCreated: result.testCasesCreated
    });
  } catch (err: any) {
    logger.error(`[docRoutes] Erreur generate-uatplan : ${err?.stack || err?.message || err}`);
    return res.status(500).json({ error: err?.message || "Erreur interne" });
  }
});

export default router;
