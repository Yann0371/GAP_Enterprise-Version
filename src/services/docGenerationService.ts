/********************************************************************
 * File: src/services/docGenerationService.ts
 ********************************************************************/
import fs from "fs";
import os from "os";
import path from "path";
import { logger } from "../config/logger";
import { callOpenAI } from "../utils/gptConfig";

import { produceFinalDoc, InsertedScreenshot } from "./docProductionService";
import { storeVersion } from "./versionService";
import { SourceData } from "./docModes/docTypes";
import { gatherAllStepScreenshots } from "./screenshotsGatherService";

import { getWorkItemById } from "../utils/azureDevOpsApi";
import { parseTcmXmlSteps } from "../utils/parseTcmXmlSteps";
import { downloadTfsAttachment } from "../utils/tfsAttachmentApi";

/* -------------------- Helpers: path template + nettoyage -------------------- */
function findTemplatePath(templateFile: string): { foundPath: string | null; tried: string[] } {
  const tried: string[] = [];
  const candidates = [
    path.resolve(__dirname, "../templates", templateFile),
    path.resolve(__dirname, "../../templates", templateFile),
    path.resolve(process.cwd(), "dist", "templates", templateFile),
    path.resolve(process.cwd(), "src", "templates", templateFile),
    path.resolve(process.cwd(), "templates", "src", "templates", templateFile),
  ];
  for (const p of candidates) {
    tried.push(p);
    if (fs.existsSync(p)) return { foundPath: p, tried };
  }
  return { foundPath: null, tried };
}

const DEFAULT_UAT_TEMPLATE = [
  "Guide UAT - {{FEATURE_NAME}}",
  "",
  "## 1. Description",
  "{{GPT_DESCRIPTION}}",
  "",
  "## 2. Règles métier clés",
  "{{GPT_REGLES}}",
  "",
  "## 3. Couverture de la fonctionnalité",
  "### 3.1 Par critère d’acceptance",
  "{{COVERAGE_BY_AC}}",
  "",
  "### 3.2 Par type de test UAT (liste exhaustive)",
  "{{COVERAGE_BY_UAT_TYPES}}",
  "",
  "## 4. Plan de tests UAT (T1..Tn)",
  "{{TEST_PLAN}}",
  "",
  "## 5. Tableau de synthèse (GO / NO GO)",
  "{{GPT_TABLEAU}}",
  "",
  "## 6. Conclusion",
  "{{GPT_CONCLUSION}}"
].join("\n");

/* --- Nettoyage texte --- */
function stripHtml(input?: string): string {
  if (!input) return "";
  let s = input;
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|li|tr|td|h[1-6]|ul|ol|table|tbody|thead|tfoot|th|span)>/gi, "\n");
  for (let i = 0; i < 3; i++) s = s.replace(/<[^>]+>/gi, "");
  s = s.replace(/&nbsp;/gi, " ");
  s = s.replace(/\u00A0/g, " ");
  s = s.replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
  s = s.replace(/[ \t]+/g, " ");
  s = s.replace(/\s*\n\s*/g, "\n");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}
function normalizeMultiline(text: string): string {
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
function removeLeadingNumbering(t: string): string {
  return t.replace(/^\s*(?:[-•*]\s*)?(\d+(\.\d+)*[.)]?)\s*/g, "").trim();
}
function sanitizeStep(t: string): string {
  return removeLeadingNumbering(stripHtml(t));
}

/* --- Canonisation (pour comparer de façon robuste) --- */
function canon(s?: string): string {
  return stripHtml(String(s || ""))
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, "'")
    .replace(/[^\S\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*[:;.,!?]+$/g, "")
    .trim();
}
function uniq<T>(arr: T[]): T[] { return Array.from(new Set(arr)); }

/* ——— Types UAT finaux ——— */
const UAT_TEST_TYPES = [
  "Rôles et permissions",
  "Gestion de la création de données métier",
  "Gestion de la modification des données métier",
  "Gestion de la suppression de données métier",
  "Intégrations fonctionnnelles et échanges applicatifs",
  "Non régression",
  "Performance perçue sur étapes clés ≤ 3 s",
] as const;

/* ------------------------------ Contrats ------------------------------ */
type TfsTest = {
  id: string;            // "TFS-31"
  tfsId: number;         // 31
  title: string;
  steps: string[];
  expected: string[];
  objective?: string;
  attachments?: string[]; // "CAPTURE_TC31_ATT0", ...
};

type AdditiveTest = {
  id: string;
  title: string;
  objective: string;
  expected: string[];
  typeTags: string[];
  justification?: string;
  covers?: { criteria?: string[]; types?: string[] };
};

type MapCriterionEntry = { criterion: string; tests: string[]; notes?: string; evidence?: Record<string, string[]> };
type MapTypeEntry = { type: string; tests: string[]; notes?: string; evidence?: Record<string, string[]> };

type CoverageAnalysis = {
  criteria: string[];
  mapCriterionToTests: MapCriterionEntry[];
  mapTypeToTests: MapTypeEntry[];
  additiveTests: AdditiveTest[];
};

/* ---- Classement UAT (présentiel) ---- */
type RankCategory = "BUSINESS_CORE" | "BUSINESS_EDGE" | "TECHNICAL" | "EXOTIC";
type TfsRank = { id: string; category: RankCategory; priority: number; rationale?: string };

/* ------------------------------ Extraction AC ------------------------------ */
function extractAcceptanceCriteriaLines(raw?: string): string[] {
  const txt = stripHtml(String(raw || ""));
  const lines = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (const line of lines) {
    if (/[：:]\s*$/.test(line)) continue;
    const cleaned = line.replace(/^\s*(?:[-•*]\s*)?(\d+(\.\d+)*[.)]?)?\s*/, "").trim();
    if (cleaned) out.push(cleaned);
  }
  return out;
}

/* ------------------------------ Lexique ------------------------------ */
function buildLexicon(sourceData: SourceData, tfsTests: TfsTest[], acList: string[]): string {
  const parts: string[] = [];
  parts.push(stripHtml(sourceData.title || ""));
  parts.push(stripHtml(sourceData.description || ""));
  parts.push(acList.join("\n"));
  for (const t of tfsTests) {
    parts.push(stripHtml(t.title || ""));
    if (t.objective) parts.push(stripHtml(t.objective));
    parts.push(...(t.steps || []).map(stripHtml));
    parts.push(...(t.expected || []).map(stripHtml));
  }
  return normalizeMultiline(parts.join("\n"));
}

/* ------------------------------ TFS corpus ------------------------------ */
function tfsTextCorpus(t: TfsTest): string {
  return canon([t.title, (t.objective || ""), ...(t.steps || []), ...(t.expected || [])].join("\n"));
}
function buildTfsIndex(tfsTests: TfsTest[]): Map<string, { test: TfsTest; corpus: string }> {
  const map = new Map<string, { test: TfsTest; corpus: string }>();
  for (const t of tfsTests) map.set(t.id, { test: t, corpus: tfsTextCorpus(t) });
  return map;
}

/* ------------------------------ Service principal ------------------------------ */
export async function generateUatGuide(
  sourceData: SourceData,
  formatWanted: string,
  versionComment: string
): Promise<{ filePath: string; scenariosTextFile: string; warnings: string[] }> {
  logger.info("=== Début de la génération du Guide UAT ===");

  const warnings: string[] = [];

  const tmpRoot = process.env.TMP || process.env.TEMP || os.tmpdir();
  const capturesDir = path.join(tmpRoot, `captures_${Date.now()}_${Math.floor(Math.random()*1e6)}`);
  if (!fs.existsSync(capturesDir)) {
    fs.mkdirSync(capturesDir, { recursive: true });
    logger.info(`[DocGen] Dossier captures créé => ${capturesDir}`);
  }

  // 1) Template
  const templateFile = sourceData.isEpic ? "epicUatTemplate.txt" : "uatTemplate.txt";
  const { foundPath, tried } = findTemplatePath(templateFile);
  let templateContent: string;
  if (foundPath) {
    logger.info(`[DocGen] Template trouvé => ${foundPath}`);
    templateContent = fs.readFileSync(foundPath, "utf-8");
  } else {
    logger.warn(
      `[DocGen] Template '${templateFile}' introuvable. Chemins testés:\n - ${tried.join("\n - ")}\n` +
      `[DocGen] Utilisation du template par défaut embarqué.`
    );
    templateContent = DEFAULT_UAT_TEMPLATE;
  }

  // [UAT-EXEC] — API optionnelle
  let testResultsApi: any;
  try { /* eslint-disable @typescript-eslint/no-var-requires */
    testResultsApi = require("../utils/azureDevOpsTestResultsApi");
  } catch { testResultsApi = undefined; }
  const execAttachmentMap: Record<string, string> = {}; // token -> URL

  // 2) Récup TFS (si des IDs sont fournis)
  if (Array.isArray(sourceData.testCaseIds) && sourceData.testCaseIds.length > 0) {
    logger.info(`[DocGen] testCaseIds => ${sourceData.testCaseIds.join(", ")}`);
    const tfsTestCases: any[] = [];

    for (const tcId of sourceData.testCaseIds) {
      // Dernière exécution (optionnel)
      let lastOutcome: string | null = null;
      const stepExecUrlByIndex: Record<number, string> = {};
      if (testResultsApi?.getLastTestExecutionForTestCase) {
        try {
          const info = await testResultsApi.getLastTestExecutionForTestCase(tcId);
          if (info && typeof info === "object") {
            lastOutcome = String(info.outcome || "").trim();
            const atts: Array<{ stepIndex: number; url: string }> = Array.isArray(info.stepAttachments) ? info.stepAttachments : [];
            for (const a of atts) {
              const idx = Number(a.stepIndex);
              if (Number.isFinite(idx) && a.url) stepExecUrlByIndex[idx] = a.url;
            }
          }
        } catch (e: any) {
          logger.warn(`[DocGen] Résultats exécution indisponibles (TC${tcId}) : ${e?.message || e}`);
        }
      }

      // Filtrer "Failed" (facultatif)
      if ((lastOutcome || "").toLowerCase() === "failed") {
        logger.info(`[DocGen] TC${tcId} ignoré (dernière exécution = Failed)`);
        continue;
      }

      const wi = await getWorkItemById(tcId);

      const title = stripHtml(wi?.fields?.["System.Title"] || `TC#${tcId}`);
      const stepsXml = wi?.fields?.["Microsoft.VSTS.TCM.Steps"] || "";
      const parsed = parseTcmXmlSteps(stepsXml);

      const steps: string[] = [];
      const expected: string[] = [];
      parsed.forEach((p) => {
        const a = sanitizeStep(p.action || "");
        const e = sanitizeStep(p.expected || "");
        if (a || e) {
          steps.push(a || "");
          expected.push(e || "");
        }
      });

      const tfsObjective = stripHtml(
        wi?.fields?.["System.Description"] ||
        wi?.fields?.["Microsoft.VSTS.Common.Description"] ||
        ""
      );

      const workItemFiles = (wi?.relations || []).filter((r: any) => r.rel === "AttachedFile");

      const attachments: string[] = [];
      for (let i = 0; i < steps.length; i++) {
        const token = `CAPTURE_TC${tcId}_ATT${i}`;
        const execUrl = stepExecUrlByIndex[i];
        const wiUrl = workItemFiles[i]?.url;
        if (execUrl) {
          attachments.push(token);
          execAttachmentMap[token.toUpperCase()] = execUrl;
        } else if (wiUrl) {
          attachments.push(token);
        } else {
          attachments.push("");
        }
      }

      tfsTestCases.push({ testCaseId: tcId, title, steps, expected, objective: tfsObjective, attachments });

      sourceData.screenshotsPaths ||= {};

      for (let i = 0; i < steps.length; i++) {
        const stepRef = `CAPTURE_TC${tcId}_ATT${i}`.toUpperCase();

        if (attachments[i] !== `CAPTURE_TC${tcId}_ATT${i}`) continue;

        const localFile = path.join(capturesDir, `TC${tcId}-ATT${i}.png`);

        const execUrl = execAttachmentMap[stepRef];
        if (execUrl) {
          try {
            logger.info(`[DocGen] DL capture exécution => ${execUrl}`);
            const fileBuf = await downloadTfsAttachment(execUrl);
            fs.writeFileSync(localFile, fileBuf);
            (sourceData.screenshotsPaths as Record<string,string>)[stepRef] = localFile;
          } catch (err: any) {
            logger.warn(`[DocGen] Échec DL capture exécution (TC${tcId}-ATT${i}) : ${err?.message}`);
          }
          continue;
        }

        try {
          const att = workItemFiles[i];
          if (att?.url) {
            logger.info(`[DocGen] Téléchargement => ${att.url}`);
            const fileBuf = await downloadTfsAttachment(att.url);
            fs.writeFileSync(localFile, fileBuf);
            (sourceData.screenshotsPaths as Record<string,string>)[stepRef] = localFile;
          }
        } catch (err: any) {
          logger.warn(`[DocGen] Échec téléchargement (TC${tcId}-ATT${i}) : ${err?.message}`);
        }
      }
    }

    (sourceData as any).testCases = tfsTestCases;
  }

  // 3) Normalisation TFS
  let tfsTests: TfsTest[] = ((sourceData as any).testCases || []).map((tc: any) => ({
    id: `TFS-${tc.testCaseId}`,
    tfsId: Number(tc.testCaseId),
    title: stripHtml(tc.title || `TC#${tc.testCaseId}`),
    steps: (tc.steps || []).map(sanitizeStep),
    expected: (tc.expected || []).map(sanitizeStep),
    objective: stripHtml(tc.objective || ""),
    attachments: (tc.attachments || []).map((a: string) => String(a || "").toUpperCase())
  }));
  const tfsIdx = buildTfsIndex(tfsTests);

  // 4) Description (GPT) + Règles (extraction locale)
  let descDraft = "";
  try {
    descDraft = normalizeMultiline(
      stripHtml(
        await callOpenAI(
          `
Reprends uniquement la description de la fonctionnalité sous la forme :
"En tant que... Je veux... Afin de..."
Ne rajoute rien. Pas de HTML.

Base JSON:
${JSON.stringify({ ...sourceData, description: stripHtml(sourceData.description) }, null, 2)}
          `.trim()
        )
      )
    );
  } catch (e: any) {
    logger.warn(`[DocGen] Description GPT indisponible : ${String(e)}`);
    descDraft = stripHtml(sourceData.description || "");
  }

  const acList = extractAcceptanceCriteriaLines((sourceData as any).acceptanceCriteria);
  const regDraft = acList.map(l => `- ${l}`).join("\n");
  const lexicon = buildLexicon(sourceData, tfsTests, acList);

  // 5) Analyse de couverture (JSON) — si échec: **PAS d'arrêt** -> fallback TFS-only
  let analysis: CoverageAnalysis | null = null;
  let analysisFromGpt = true;

  try {
    const analysisRaw = await callOpenAI(
      buildPromptCoverageAnalysis(acList.join("\n"), tfsTests, Array.from(UAT_TEST_TYPES), lexicon)
    );
    analysis = JSON.parse(analysisRaw) as CoverageAnalysis;
  } catch (e) {
    analysisFromGpt = false;
    logger.warn(`[DocGen] Analyse couverture JSON indisponible : ${String(e)}`);
    warnings.push("Analyse automatique indisponible : génération sans contribution GPT (plan basé sur les tests TFS uniquement).");
    analysis = { criteria: [...acList], mapCriterionToTests: [], mapTypeToTests: [], additiveTests: [] };
  }

  // 6) Normaliser/valider par preuves locales
  analysis = normalizeValidateAndCleanAnalysis(analysis!, acList, Array.from(UAT_TEST_TYPES), tfsTests, tfsIdx);

  // 7) Compléter trous par GPT (ADD) — non bloquant
  try {
    analysis = await coerceAndEnrichAnalysisWithGPT({
      acList,
      tfsTests,
      testTypes: Array.from(UAT_TEST_TYPES),
      analysisIn: analysis,
      featureName: sourceData.title || "Fonctionnalité",
      lexicon
    });
  } catch {
    /* déjà protégé à l'intérieur, ne rien faire */
  }

  // 8) Sélection TFS (jamais bloquante si GPT KO)
  let eligibleTfs = tfsTests;

  // Si l’analyse a produit des références, on filtre; sinon on garde tous les TFS.
  const referencedTfsIds = new Set<string>();
  for (const m of (analysis.mapCriterionToTests || [])) for (const id of (m.tests || [])) if (id.startsWith("TFS-")) referencedTfsIds.add(id);
  for (const m of (analysis.mapTypeToTests || [])) for (const id of (m.tests || [])) if (id.startsWith("TFS-")) referencedTfsIds.add(id);

  if (referencedTfsIds.size > 0) {
    eligibleTfs = eligibleTfs.filter(t => referencedTfsIds.has(t.id));
  }

  const rankings = await rankTfsForUat(acList, eligibleTfs, lexicon);
  let selectedTfs = selectUatFriendlyTests({ analysis, tfsTests: eligibleTfs, rankings });
  if (selectedTfs.length === 0 && eligibleTfs.length > 0) {
    // Fallback ultime : tout prendre (ordre naturel) si rien n’a été sélectionné
    selectedTfs = eligibleTfs.slice();
  }

  // 10) Plan & Couverture
  const { planText, idToNum } = buildPlanSection(analysis, selectedTfs, { preserveOrder: true });
  const coverageByCriterion = renderCoverageByCriterion(analysis, selectedTfs, idToNum);
  const coverageByType = renderCoverageByType(analysis, selectedTfs, Array.from(UAT_TEST_TYPES), idToNum);
  const synthesisTable = renderSynthesisFromPlan(planText);

  // 11) Assemblage final
  let finalContent = (foundPath ? templateContent : DEFAULT_UAT_TEMPLATE)
    .replace(/{{FEATURE_NAME}}/g, sourceData.title || "Fonctionnalité X")
    .replace("{{GPT_DESCRIPTION}}", descDraft)
    .replace("{{GPT_REGLES}}", regDraft)
    .replace("{{COVERAGE_BY_AC}}", coverageByCriterion)
    .replace("{{COVERAGE_BY_UAT_TYPES}}", coverageByType)
    .replace("{{COVERAGE_BY_CRITERION}}", coverageByCriterion)
    .replace("{{COVERAGE_BY_TYPE}}", coverageByType)
    .replace("{{TEST_PLAN}}", planText)
    .replace("{{TEST_PLAN_SECTION}}", planText)
    .replace("{{GPT_TABLEAU}}", synthesisTable)
    .replace("{{SYNTHESIS_TABLE}}", synthesisTable)
    .replace("{{GPT_CONCLUSION}}", "");

  finalContent = normalizeMultiline(stripHtml(finalContent));

  // 12) Captures
  const screenshots: InsertedScreenshot[] = await gatherAllStepScreenshots({ sourceData });

  // 13) Doc final
  const filePath = await produceFinalDoc(
    { type: "uat", title: sourceData.title || "Fonctionnalité X", fullText: finalContent },
    formatWanted,
    screenshots
  );
  logger.info(`[DocGen] Guide UAT généré => ${filePath}`);

  // 14) Historisation
  await storeVersion({
    epicId: (sourceData as any).isEpic ? (sourceData as any).workItemId : null,
    userStoryId: !(sourceData as any).isEpic ? (sourceData as any).workItemId : null,
    filePath,
    versionComment,
    date: new Date().toISOString()
  });

  // 15) Export scénarios
  const scenFileName = `scenarios_${Date.now()}.txt`;
  const scenFilePath = path.join(tmpRoot, scenFileName);
  fs.writeFileSync(scenFilePath, planText, "utf-8");

  logger.info("=== Fin de la génération du Guide UAT ===");
  return { filePath, scenariosTextFile: scenFilePath, warnings };
}

/* ------------------------------ Prompts (inchangés sauf typo mineure) ------------------------------ */
function buildPromptCoverageAnalysis(
  reglesText: string,
  tfsTests: TfsTest[],
  testTypes: string[],
  lexicon: string
): string {
  const TYPES_DEFS = `
"Rôles et permissions": "chaque rôle ne voit/fait que ce qui lui est autorisé",
"Gestion de la création de données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
"Gestion de la modification des données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
"Gestion de la suppression de données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
"Intégrations fonctionnnelles et échanges applicatifs": "la fonctionnalité testée (la US) doit être correctement intégrée au niveau des flux métiers, avec TOUTES les autres applications ou modules intégrés de l’écosystème  (connectivités, accès, redirections, fonctionnalités, données, ...) ; messages utiles en cas d’échec.",
"Non régression": "Assurer que le déploiement en production des nouvelles fonctionnalités de la US, ne va pas casser d'autres fonctions déja opérationnelles en production avant cette implémentation",
"Performance perçue sur étapes clés ≤ 3 s": "Retour visible à l’écran en ≤ 3 s sur les étapes clés.",
`.trim();

  return `
Tu es GuideAssistPro.

Objectif: produire une ANALYSE **JSON strict** pour:
- Couverture par critère d’acceptance (AC) — **liste donnée mot pour mot**
- Couverture par type UAT (sur la **liste complète** fournie)
- Proposer des tests ADDITIFS uniquement si un trou subsiste

Règles INDISCUTABLES:
- **AUCUN texte hors JSON.** **PAS de HTML.**
- **VOCABULAIRE STRICTEMENT LIMITÉ** au LEXIQUE fourni (si un terme d’UI manque, utiliser des mots génériques: "page", "écran", "service", "fonctionnalité").
- **MAPPING EVIDENCE-BASED**: relier un AC à un TFS **uniquement** si une preuve **textuelle explicite** existe dans ses steps/expected (mêmes mots/expressions). Fournir ces extraits dans "evidence".
- Ne pas inventer de comportements non présents dans le lexique.
- Les tests **TFS** sont référencés "TFS-<id>" (tu ne réécris pas leurs steps).
- Les tests **ADDITIFS** ont des steps vides, mais des **expected concrets et mesurables** (ex: "retour en ≤ 3 s"). 
- Les tests **ADDITIFS** sont rédigés à la première personne du singulier, orientés métiers et contextualisés.
- Les **typeTags** des additifs appartiennent **exclusivement** à: ${JSON.stringify(testTypes)}.
- **Une entrée** dans "mapTypeToTests" pour **CHAQUE type** fourni, même si "tests": [].
- **Une entrée** dans "mapCriterionToTests" pour **CHAQUE AC** fourni.
- **Éviter les doublons**: n'introduis pas dans un ADD un attendu déjà explicitement validé ailleurs.
- **Interdiction d'utiliser "En tant que ..."** dans titres/objectifs.

Définitions des types UAT (au mot près) :
${TYPES_DEFS}

Schéma JSON:

{
  "criteria": ["<AC 1>", "..."],
  "mapCriterionToTests": [
    { "criterion": "<AC 1>", "tests": ["TFS-<id>", "ADD-1"], "notes": "", "evidence": { "TFS-<id>": ["<extrait step/expected>"] } }
  ],
  "mapTypeToTests": [
    { "type": "<type UAT>", "tests": ["TFS-<id>", "ADD-2"], "notes": "", "evidence": { "TFS-<id>": ["<extrait>"] } }
  ],
  "additiveTests": [
    {
      "id": "ADD-1",
      "title": "<verbe d’action + contexte métier>",
      "objective": "<objectif métier contextualisé en utilisant la première personne du singulier (sans répéter la feature inutilement)>",
      "expected": ["<attendu mesurable>", "<attendu mesurable>"],
      "typeTags": ["<type UAT>"],
      "justification": "<pourquoi>",
      "covers": { "criteria": ["<AC mot pour mot>"], "types": ["<type UAT>"] }
    }
  ]
}

LEXIQUE (vocabulaire autorisé) :
${lexicon}

Entrées:
- AC (une par ligne, mot pour mot):
${reglesText}

- Tests TFS (disponibles, steps/expected inclus):
${JSON.stringify(tfsTests, null, 2)}
`.trim();
}

function buildPromptRankAndFilter(acList: string[], tfsTests: TfsTest[], lexicon: string): string {
  return `
Tu es GuideAssistPro.

But: **classer** chaque test TFS pour une séance UAT **présentiel** par des key users métier.

Règles:
- JSON strict, pas de HTML, pas de texte hors JSON.
- Vocabulaire limité au LEXIQUE.
- Catégories:
  - BUSINESS_CORE: flux nominal, compréhensible par un utilisateur métier, valeur directe.
  - BUSINESS_EDGE: cas bord métier utile (erreurs courantes, champs manquants, droits).
  - TECHNICAL: orienté infra/API/logs, SQL, headers, valeurs sentinelles purement techniques.
  - EXOTIC: cas extrême sans valeur UAT en présentiel.
- "priority": entier 1..5 (1 = plus prioritaire).

Schéma JSON:
{ "rankings": [ { "id": "TFS-<id>", "category": "BUSINESS_CORE|BUSINESS_EDGE|TECHNICAL|EXOTIC", "priority": 1, "rationale": "..." } ] }

LEXIQUE:
${lexicon}

AC (référence):
${acList.map(a => "- " + a).join("\n")}

Tests à classer:
${JSON.stringify(tfsTests, null, 2)}
`.trim();
}

async function rankTfsForUat(acList: string[], tfsTests: TfsTest[], lexicon: string): Promise<TfsRank[]> {
  if (!tfsTests.length) return [];
  try {
    const raw = await callOpenAI(buildPromptRankAndFilter(acList, tfsTests, lexicon));
    const parsed = JSON.parse(raw) as { rankings: TfsRank[] };
    const arr = Array.isArray(parsed?.rankings) ? parsed.rankings : [];
    const known = new Set(arr.map(r => r.id));
    for (const t of tfsTests) {
      if (!known.has(t.id)) arr.push({ id: t.id, category: "BUSINESS_CORE", priority: 3 });
    }
    return arr;
  } catch (e) {
    logger.warn(`[DocGen] Classement UAT indisponible : ${String(e)}`);
    return tfsTests.map(t => ({ id: t.id, category: "BUSINESS_CORE", priority: 3 }));
  }
}

function effectivePriority(rank: TfsRank | undefined, coversCount: number): number {
  let p = Math.min(5, Math.max(1, Number(rank?.priority || 0) || 0));
  if (!p) {
    const cat = rank?.category || "BUSINESS_CORE";
    p = (cat === "BUSINESS_CORE") ? 2
      : (cat === "BUSINESS_EDGE") ? 3
      : (cat === "TECHNICAL") ? 4
      : 5;
  }
  if (coversCount >= 2) p = Math.max(1, p - 1);
  return p;
}

function countCoverageById(analysis: CoverageAnalysis): Map<string, number> {
  const m = new Map<string, number>();
  for (const link of (analysis.mapCriterionToTests || [])) {
    for (const id of (link.tests || [])) {
      m.set(id, (m.get(id) || 0) + 1);
    }
  }
  return m;
}

function selectUatFriendlyTests(params: {
  analysis: CoverageAnalysis;
  tfsTests: TfsTest[];
  rankings: TfsRank[];
}): TfsTest[] {
  const { analysis, tfsTests, rankings } = params;
  const tfsById = new Map(tfsTests.map(t => [t.id, t]));
  const rankById = new Map(rankings.map(r => [r.id, r]));
  const coverageCount = countCoverageById(analysis);

  const included = new Set<string>();
  const coveredExpected = new Set<string>();

  const cmp = (aId: string, bId: string) => {
    const ra = rankById.get(aId);
    const rb = rankById.get(bId);
    const pa = effectivePriority(ra, coverageCount.get(aId) || 0);
    const pb = effectivePriority(rb, coverageCount.get(bId) || 0);
    if (pa !== pb) return pa - pb;
    const aCap = (tfsById.get(aId)?.attachments?.length || 0) > 0 ? 1 : 0;
    const bCap = (tfsById.get(bId)?.attachments?.length || 0) > 0 ? 1 : 0;
    if (aCap !== bCap) return bCap - aCap;
    const aNum = tfsById.get(aId)?.tfsId || 0;
    const bNum = tfsById.get(bId)?.tfsId || 0;
    return aNum - bNum;
  };
  const isBusiness = (id: string) => {
    const c = rankById.get(id)?.category || "BUSINESS_CORE";
    return c === "BUSINESS_CORE" || c === "BUSINESS_EDGE";
  };

  for (const crit of (analysis.criteria || [])) {
    const link = (analysis.mapCriterionToTests || []).find(m => canon(m.criterion) === canon(crit));
    const candidatesAll = (link?.tests || []).filter(id => id.startsWith("TFS-") && tfsById.has(id));
    if (!candidatesAll.length) continue;

    const biz = candidatesAll.filter(isBusiness).sort(cmp);
    const others = candidatesAll.filter(id => !isBusiness(id)).sort(cmp);

    let pickedInAc = 0;

    const tryPick = (id: string) => {
      if (included.has(id)) { pickedInAc++; return; }
      const t = tfsById.get(id)!;
      const newExps = (t.expected || []).map(canon).filter(c => c && !coveredExpected.has(c));
      if (pickedInAc === 0 || newExps.length > 0) {
        included.add(id);
        for (const ne of newExps) coveredExpected.add(ne);
        pickedInAc++;
      }
    };

    for (const id of biz) tryPick(id);
    if (pickedInAc === 0) {
      for (const id of others) { tryPick(id); if (pickedInAc > 0) break; }
    }
    for (const id of biz) {
      if (!included.has(id)) tryPick(id);
    }
  }

  const orderedIds = Array.from(included).sort(cmp);
  return orderedIds.map(id => tfsById.get(id)!).filter(Boolean);
}

/* ------------------------------ ADD completion ------------------------------ */
async function coerceAndEnrichAnalysisWithGPT(params: {
  acList: string[];
  tfsTests: TfsTest[];
  testTypes: string[];
  analysisIn: CoverageAnalysis;
  featureName: string;
  lexicon: string;
}): Promise<CoverageAnalysis> {
  const { acList, tfsTests, testTypes, analysisIn, featureName, lexicon } = params;

  const out: CoverageAnalysis = {
    criteria: [...acList],
    mapCriterionToTests: Array.isArray(analysisIn.mapCriterionToTests) ? [...analysisIn.mapCriterionToTests] : [],
    mapTypeToTests: Array.isArray(analysisIn.mapTypeToTests) ? [...analysisIn.mapTypeToTests] : [],
    additiveTests: Array.isArray(analysisIn.additiveTests) ? [...analysisIn.additiveTests] : []
  };

  for (const c of acList) if (!out.mapCriterionToTests.find(m => canon(m.criterion) === canon(c))) out.mapCriterionToTests.push({ criterion: c, tests: [] });
  for (const t of testTypes) if (!out.mapTypeToTests.find(m => m.type === t)) out.mapTypeToTests.push({ type: t, tests: [] });

  const computeUncovered = () => {
    const uc = out.mapCriterionToTests.filter(m => !m.tests || m.tests.length === 0).map(m => m.criterion);
    const ut = out.mapTypeToTests.filter(m => !m.tests || m.tests.length === 0).map(m => m.type);
    return { uc, ut };
  };
  let { uc, ut } = computeUncovered();

  if (uc.length === 0 && ut.length === 0) return out;

  const tryConsumeAdditives = (adds: AdditiveTest[]) => {
    const allowedTypes = new Set(testTypes);
    for (const p of (adds || [])) {
      let id = p.id && /^ADD-\d+$/.test(p.id) ? p.id : `ADD-${out.additiveTests.length + 1}`;
      const ids = new Set(out.additiveTests.map(a => a.id));
      while (ids.has(id)) {
        const n = Number(id.replace("ADD-", "")) + 1 || (out.additiveTests.length + 1);
        id = `ADD-${n}`;
      }
      const add: AdditiveTest = {
        id,
        title: stripHtml(p.title || "Test complémentaire"),
        objective: stripHtml(p.objective || ""),
        expected: (p.expected || []).map(stripHtml).filter(Boolean),
        typeTags: (p.typeTags || []).filter(t => allowedTypes.has(t)),
        justification: p.justification ? stripHtml(p.justification) : undefined,
        covers: {
          criteria: (p.covers?.criteria || []).filter(c => acList.some(ac => canon(ac) === canon(c))),
          types: (p.covers?.types || []).filter(t => allowedTypes.has(t))
        }
      };

      if (add.typeTags.length && add.expected.length) {
        out.additiveTests.push(add);
        for (const c of add.covers?.criteria || []) {
          const m = out.mapCriterionToTests.find(x => canon(x.criterion) === canon(c));
          if (m && !m.tests.includes(add.id)) m.tests.push(add.id);
        }
        for (const t of add.covers?.types || add.typeTags) {
          const m = out.mapTypeToTests.find(x => x.type === t);
          if (m && !m.tests.includes(add.id)) m.tests.push(add.id);
        }
      }
    }
  };

  const startSeq = out.additiveTests.length + 1;
  try {
    const raw = await callOpenAI(
      buildPromptAdditivesFromGaps({
        featureName,
        lexicon,
        uncoveredCriteria: uc,
        uncoveredTypes: ut,
        allowedTypes: testTypes,
        startSeq
      })
    );
    const parsed = JSON.parse(raw) as { additiveTests: AdditiveTest[] };
    tryConsumeAdditives(Array.isArray(parsed?.additiveTests) ? parsed.additiveTests : []);
  } catch (e) {
    logger.warn(`[DocGen] Échec parse additifs GPT: ${String(e)}`);
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    ({ uc, ut } = computeUncovered());
    if (uc.length === 0 && ut.length === 0) break;

    try {
      const raw2 = await callOpenAI(
        buildPromptAdditivesFromGaps({
          featureName,
          lexicon,
          uncoveredCriteria: uc,
          uncoveredTypes: ut,
          allowedTypes: testTypes,
          startSeq: out.additiveTests.length + 1
        })
      );
      const parsed2 = JSON.parse(raw2) as { additiveTests: AdditiveTest[] };
      tryConsumeAdditives(Array.isArray(parsed2?.additiveTests) ? parsed2.additiveTests : []);
    } catch (e) {
      logger.warn(`[DocGen] Échec parse additifs GPT (itération): ${String(e)}`);
      break;
    }
  }

  return out;
}

/* ------------------------------ Normalisation / Validation / Dédup ------------------------------ */
// (inchangé – même logique que précédemment)
function normalizeValidateAndCleanAnalysis(
  input: CoverageAnalysis,
  acList: string[],
  testTypes: string[],
  tfsTests: TfsTest[],
  tfsIdx: Map<string, { test: TfsTest; corpus: string }>,
  opts?: { dedupeAdditives?: boolean }
): CoverageAnalysis {
  const out: CoverageAnalysis = {
    criteria: Array.isArray(input?.criteria) ? [...input.criteria] : [],
    mapCriterionToTests: Array.isArray(input?.mapCriterionToTests) ? [...input.mapCriterionToTests] : [],
    mapTypeToTests: Array.isArray(input?.mapTypeToTests) ? [...input.mapTypeToTests] : [],
    additiveTests: Array.isArray(input?.additiveTests) ? [...input.additiveTests] : []
  };

  out.criteria = [...acList];

  const acCanonToOrig = new Map<string, string>();
  for (const ac of acList) acCanonToOrig.set(canon(ac), ac);

  const allowedTypes = new Set(testTypes);
  const filteredAdds: AdditiveTest[] = [];
  for (const a of out.additiveTests || []) {
    const aa: AdditiveTest = {
      id: a.id,
      title: stripHtml(a.title || ""),
      objective: stripHtml(a.objective || ""),
      expected: (a.expected || []).map(stripHtml).filter(Boolean),
      typeTags: (a.typeTags || []).filter(t => allowedTypes.has(t)),
      justification: a.justification ? stripHtml(a.justification) : undefined,
      covers: {
        criteria: (a.covers?.criteria || []).map(c => acCanonToOrig.get(canon(c)) || "").filter(Boolean),
        types: (a.covers?.types || []).filter(t => allowedTypes.has(t))
      }
    };
    if (!aa.id || !aa.title || aa.typeTags.length === 0) continue;
    filteredAdds.push(aa);
  }
  out.additiveTests = filteredAdds;

  const addIndex = new Map(out.additiveTests.map(a => [a.id, a]));

  const mCrit = out.mapCriterionToTests || [];
  const canonSeenCrit = new Set(mCrit.map(m => canon(m.criterion)));
  for (const ac of acList) if (!canonSeenCrit.has(canon(ac))) mCrit.push({ criterion: ac, tests: [] });
  out.mapCriterionToTests = mCrit;

  const mType = out.mapTypeToTests || [];
  const seenTypes = new Set(mType.map(m => m.type));
  for (const t of testTypes) if (!seenTypes.has(t)) mType.push({ type: t, tests: [] });
  out.mapTypeToTests = mType;

  for (const m of out.mapCriterionToTests) {
    const critCanon = canon(m.criterion);
    const tests = Array.isArray(m.tests) ? [...m.tests] : [];
    const evidence = m.evidence || {};
    const kept: string[] = [];

    for (const id of tests) {
      if (id.startsWith("TFS-")) {
        const rec = tfsIdx.get(id);
        if (!rec) continue;
        const hay = rec.corpus;
        let ok = false;

        const evList = evidence[id] || [];
        for (const ev of evList) {
          if (ev && hay.includes(canon(ev))) { ok = true; break; }
        }
        if (!ok && hay.includes(critCanon)) ok = true;

        if (ok) kept.push(id);
      } else if (id.startsWith("ADD-")) {
        if (addIndex.has(id)) kept.push(id);
      }
    }
    m.tests = uniq(kept);
  }

  for (const m of out.mapTypeToTests) {
    const kept: string[] = [];
    for (const id of (m.tests || [])) {
      if (id.startsWith("TFS-")) {
        if (tfsIdx.has(id)) kept.push(id);
      } else if (id.startsWith("ADD-")) {
        if (addIndex.has(id)) kept.push(id);
      }
    }
    m.tests = uniq(kept);
  }

  if (opts?.dedupeAdditives) {
    const coveredExp = new Set<string>();
    for (const t of tfsTests) {
      for (const e of (t.expected || [])) {
        const c = canon(e);
        if (c) coveredExp.add(c);
      }
    }

    const addsSorted = out.additiveTests
      .slice()
      .sort((a, b) => (parseInt(a.id.replace(/\D+/g, ""), 10) || 0) - (parseInt(b.id.replace(/\D+/g, ""), 10) || 0));

    const keptAdds: AdditiveTest[] = [];
    for (const a of addsSorted) {
      const seenInThisAdd = new Set<string>();
      const keptExp = (a.expected || []).filter(e => {
        const c = canon(e);
        if (!c) return false;
        if (seenInThisAdd.has(c)) return false;
        if (coveredExp.has(c)) return false;
        seenInThisAdd.add(c);
        coveredExp.add(c);
        return true;
      });

      if (keptExp.length === 0) {
        for (const m of out.mapCriterionToTests) m.tests = m.tests.filter(id => id !== a.id);
        for (const m of out.mapTypeToTests) m.tests = m.tests.filter(id => id !== a.id);
      } else {
        keptAdds.push({ ...a, expected: keptExp });
      }
    }
    out.additiveTests = keptAdds;
  }

  const addIds = new Set(out.additiveTests.map(a => a.id));
  for (const a of out.additiveTests) {
    for (const c of (a.covers?.criteria || [])) {
      const m = out.mapCriterionToTests.find(x => canon(x.criterion) === canon(c));
      if (m && !m.tests.includes(a.id)) m.tests.push(a.id);
    }
    for (const t of (a.covers?.types || a.typeTags || [])) {
      const m = out.mapTypeToTests.find(x => x.type === t);
      if (m && !m.tests.includes(a.id)) m.tests.push(a.id);
    }
  }

  for (const m of out.mapCriterionToTests) m.tests = m.tests.filter(id => !id.startsWith("ADD-") || addIds.has(id));
  for (const m of out.mapTypeToTests) m.tests = m.tests.filter(id => !id.startsWith("ADD-") || addIds.has(id));

  return out;
}

/* ------------------------------ Rendu / Construction ------------------------------ */
// (inchangé)
function buildPlanSection(
  analysis: CoverageAnalysis,
  tfsTests: TfsTest[],
  opts?: { preserveOrder?: boolean }
): { planText: string; idToNum: Record<string, number> } {
  const finalList: Array<{ id: string; title: string; objective?: string; steps: string[]; expected: string[]; attachments?: string[]; }> = [];
  const pushed = new Set<string>();

  const tfsIterable = opts?.preserveOrder ? tfsTests.slice() : tfsTests.slice().sort((a, b) => a.tfsId - b.tfsId);

  tfsIterable.forEach((t) => {
    if (pushed.has(t.id)) return;
    pushed.add(t.id);
    finalList.push({
      id: t.id,
      title: t.title,
      objective: t.objective && t.objective.trim() ? t.objective.trim() : undefined,
      steps: t.steps.map(sanitizeStep),
      expected: t.expected.map(sanitizeStep),
      attachments: t.attachments
    });
  });

  for (const add of (analysis.additiveTests || [])) {
    if (pushed.has(add.id)) continue;
    pushed.add(add.id);
    finalList.push({
      id: add.id,
      title: add.title,
      objective: add.objective && add.objective.trim() ? add.objective.trim() : undefined,
      steps: [],
      expected: (add.expected || []).map(stripHtml)
    });
  }

  const idToNum: Record<string, number> = {};
  const out: string[] = [];
  let i = 1;
  for (const t of finalList) {
    idToNum[t.id] = i;

    out.push(`Test ${i} — [${t.id}] ${t.title}`);
    if (t.objective) out.push(`Objectif: ${t.objective}`);
    out.push(`Étapes:`);
    if (t.steps.length) {
      for (let s = 0; s < t.steps.length; s++) {
        const step = sanitizeStep(t.steps[s] || "");
        const exp = sanitizeStep(t.expected[s] || (t.expected.length === 1 ? t.expected[0] : ""));
        out.push(`  ${s + 1}. ${step}`);
        if (exp) out.push(`     Résultat attendu : ${exp}`);
        const cap = t.attachments && t.attachments[s];
        if (cap) out.push(`     Capture écran : ${cap}`);
      }
    } else {
      if (t.expected.length) {
        out.push(`  Résultat(s) attendu(s) :`);
        for (const exp of t.expected) out.push(`    - ${sanitizeStep(exp)}`);
      }
    }
    out.push(`Statut du test : Passed / Failed / Blocked / Not Applicable`);
    out.push(`Commentaire Testeur :`);
    out.push("");
    out.push("---------------------------------------------");
    out.push("");
    i++;
  }

  const planText = out.join("\n").trim();
  return { planText, idToNum };
}

function renderCoverageByCriterion(
  analysis: CoverageAnalysis,
  tfsTests: TfsTest[],
  idToNum: Record<string, number>
): string {
  const titleFor = (id: string) => {
    if (id.startsWith("TFS-")) {
      const n = Number(id.replace("TFS-", ""));
      const t = tfsTests.find(x => x.tfsId === n);
      return t ? t.title : id;
    }
    const ad = (analysis.additiveTests || []).find(ad => ad.id === id);
    return ad ? ad.title : id;
  };

  const lines: string[] = [];
  const criteria = analysis.criteria && analysis.criteria.length ? analysis.criteria : [];

  let idx = 1;
  for (const c of criteria) {
    const map = (analysis.mapCriterionToTests || []).find(m => canon(m.criterion) === canon(c));
    lines.push(`#### CA ${idx} — ${c}`);
    const ids = (map?.tests || []).filter(id => idToNum[id]);
    if (ids.length) {
      for (const id of ids) {
        const tNum = `T${idToNum[id]}`;
        lines.push(`- ${tNum} [${id}] ${titleFor(id)}`);
      }
      if (map?.notes) lines.push(`  Notes: ${stripHtml(map.notes)}`);
    } else {
      lines.push(`- (Non couvert dans le plan) → test recommandé`);
    }
    lines.push("");
    idx++;
  }
  return lines.join("\n").trim();
}

function renderCoverageByType(
  analysis: CoverageAnalysis,
  tfsTests: TfsTest[],
  allTypes: string[],
  idToNum: Record<string, number>
): string {
  const titleFor = (id: string) => {
    if (id.startsWith("TFS-")) {
      const n = Number(id.replace("TFS-", ""));
      const t = tfsTests.find(x => x.tfsId === n);
      return t ? t.title : id;
    }
    const ad = (analysis.additiveTests || []).find(ad => ad.id === id);
    return ad ? ad.title : id;
  };

  const defaultNotes: Record<string, string> = {
    "Rôles et permissions": "chaque rôle ne voit/fait que ce qui est autorisé",
    "Gestion de la création de données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
    "Gestion de la modification des données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
    "Gestion de la suppression de données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
    "Intégrations fonctionnnelles et échanges applicatifs": "la fonctionnalité testée (la US) interagit correctement avec TOUTES les autres applications ou modules intégrés de l’écosystème  (connectivités, accès, redirections, fonctionnalités, données, ...) ; messages utiles en cas d’échec.",
    "Non régression": "Assurer que le déploiement en production des nouvelles fonctionnalités de la US, ne va pas casser d'autres fonctions déja opérationnelles en production avant cette implémentation",
    "Performance perçue sur étapes clés ≤ 3 s": "Retour visible à l’écran en ≤ 3 s sur les étapes clés.",
  };

  const maps = analysis.mapTypeToTests || [];
  const lines: string[] = [];

  for (const type of allTypes) {
    const m = maps.find(x => x.type === type);
    lines.push(`#### ${type}`);
    const tests = (m?.tests || []).filter(id => idToNum[id]);
    if (tests.length) {
      for (const id of tests) {
        const tNum = `T${idToNum[id]}`;
        lines.push(`- ${tNum} [${id}] ${titleFor(id)}`);
      }
      lines.push(`  Notes: ${stripHtml(m?.notes || defaultNotes[type] || "")}`);
    } else {
      lines.push(`- (Non couvert dans le plan) → test recommandé`);
      lines.push(`  Notes: ${defaultNotes[type] || ""}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

function renderSynthesisFromPlan(planText: string): string {
  const lines = planText.split(/\n/);
  const rows: string[] = [];
  for (const l of lines) {
    const m = l.match(/^Test\s+(\d+)\s+—\s+\[[^\]]+\]\s+(.+?)$/);
    if (m) {
      const idx = m[1];
      const title = m[2];
      rows.push(`${idx} | ${title}\n| OK | KO | Commentaire:\n`);
    }
  }
  return rows.join("\n").trim();
}

export async function generateUatPlan(
  scenariosTextFile: string
): Promise<{ planFilePath: string }> {
  logger.info("=== Début de la génération du Plan de Recette UAT (JSON) ===");
  if (!fs.existsSync(scenariosTextFile)) {
    throw new Error(`Fichier scénarios introuvable: ${scenariosTextFile}`);
  }
  const rawScenariosText = fs.readFileSync(scenariosTextFile, "utf-8");

  let planDraft = "[]";
  try {
    planDraft = await callOpenAI(buildPromptPlanTfs(rawScenariosText));
  } catch (e) {
    logger.warn(`[DocGen] Plan UAT GPT indisponible : ${String(e)} — export vide []`);
  }

  let planParsed: any;
  try {
    planParsed = JSON.parse(planDraft);
  } catch {
    logger.warn("Impossible de parser en JSON => stockage brut.");
    planParsed = planDraft;
  }

  const planFileName = `uatTestPlan_${Date.now()}.json`;
  const planFilePath = path.join(process.env.TMP || process.env.TEMP || os.tmpdir(), planFileName);

  if (typeof planParsed === "object") {
    fs.writeFileSync(planFilePath, JSON.stringify(planParsed, null, 2), "utf-8");
  } else {
    fs.writeFileSync(planFilePath, String(planParsed), "utf-8");
  }

  logger.info(`[DocGen] Plan UAT => ${planFilePath}`);
  logger.info("=== Fin de la génération du Plan de Recette UAT ===");
  return { planFilePath };
}

function buildPromptPlanTfs(rawScenarios: string): string {
  return `
Le texte ci-dessous décrit des scénarios UAT en langage métier.
Convertis-les en un tableau JSON TFS qui respecte EXACTEMENT le format suivant et sans aucun autre commentaire ajouté :

[
  {
    "title": "string",
    "objective": "string",
    "steps": [ "Step 1", "Step 2", "..." ],
    "expectedResult": [ "Expected 1", "Expected 2", "..." ],
    "uatCriteria": [ "Critère 1", "Critère 2", "..." ]
  }
]

Important :
- "steps" doit être un tableau de chaînes.
- "expectedResult" doit être un tableau de chaînes (ou une seule chaîne si un seul attendu).
- Aucune propriété du style "step1" n’est autorisée.
- Pas de HTML.
- Ne rajoute pas de texte hors JSON.

Scénarios (texte) :
${rawScenarios}
`.trim();
}

function buildPromptAdditivesFromGaps(params: {
  featureName: string;
  lexicon: string;
  uncoveredCriteria: string[];
  uncoveredTypes: string[];
  allowedTypes: string[];
  startSeq: number;
}): string {
  const { featureName, lexicon, uncoveredCriteria, uncoveredTypes, allowedTypes, startSeq } = params;

  const TYPES_DEFS = `
"Rôles et permissions": "chaque rôle ne voit/fait que ce qui est autorisé",
"Gestion de la création de données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
"Gestion de la modification des données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
"Gestion de la suppression de données métier" : "Afin de s'assurer de la cohérence et de l'intégrité des données",
"Intégrations fonctionnnelles et échanges applicatifs": "la fonctionnalité testée (la US) interagit correctement avec TOUTES les autres applications ou modules intégrés de l’écosystème (connectivités, accès, redirections, fonctionnalités, données, ...) ; messages utiles en cas d’échec.",
"Non régression": "Assurer que le déploiement en production des nouvelles fonctionnalités de la US, ne va pas casser d'autres fonctions déja opérationnelles en production avant cette implémentation",
"Performance perçue sur étapes clés ≤ 3 s": "Retour visible à l’écran en ≤ 3 s sur les étapes clés.",
`.trim();

  return `
Tu es GuideAssistPro. **Complète** l’analyse en générant des **tests additifs UAT** afin que **chaque AC non couvert** et **chaque type non couvert** soit pris en charge au moins une fois.

CONTRAINTES:
- **JSON strict uniquement** (pas de texte hors JSON, pas de HTML).
- **VOCABULAIRE LIMITÉ** au LEXIQUE fourni (sinon utiliser "page", "écran", "service", "fonctionnalité").
- Titres **métier contexte de la US** au **verbe d’action** (varie intelligemment).
- Objectifs **phrase métier adaptée au contexte fonctionnel de la US et du cas de test** à « ${featureName} » **en utilisant la première personne du singulier**.
- Steps **vides**.
- **Expected**: 1 attendu **mesurable**.
- **typeTags** ⊂ ${JSON.stringify(allowedTypes)}.
- IDs **uniques** à partir de **ADD-${startSeq}**.
- "covers.criteria" **doit** provenir **exactement** de la liste **AC non couverts** (pas d’autres valeurs).
- **Évite les doublons**: ne duplique pas des attendus déjà couverts dans d'autres tests (TFS **ou** ADD).

Définitions des types UAT (au mot près) :
${TYPES_DEFS}

LEXIQUE:
${lexicon}

A COUVRIR:
- AC non couverts (libellés exacts):
${JSON.stringify(uncoveredCriteria, null, 2)}

- Types non couverts (choisir uniquement parmi):
${JSON.stringify(uncoveredTypes, null, 2)}

FORMAT ATTENDU:
{
  "additiveTests": [
    {
      "id": "ADD-${startSeq}",
      "title": "verbe + contexte métier",
      "objective": "phrase métier adaptée au contexte fonctionnel de la US et du cas de test, en utilisant la première personne du singulier",
      "expected": ["attendu 1", "attendu 2"],
      "typeTags": ["<type UAT>"],
      "covers": { "criteria": ["<AC>"], "types": ["<type UAT>"] }
    }
  ]
}
`.trim();
}
