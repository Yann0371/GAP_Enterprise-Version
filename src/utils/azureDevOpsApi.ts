/********************************************************************
 * File: src/utils/azureDevOpsApi.ts
 * Description: Fonctions pour appeler l'API Azure DevOps (TFS).
 *              -> Rendu compatible avec tfsPlanService.ts
 ********************************************************************/

import fetch from "node-fetch";
import fs from "fs";
import path from "path";
import { logger } from "../config/logger";

const AZDO_ORG_URL = process.env.AZDO_ORG_URL || "";
const AZDO_PAT = process.env.AZDO_PAT || "";
const API_VERSION = "7.0";

/** Autorisation : Basic <base64> */
function getAuthHeaders(): Record<string, string> {
  const b64 = Buffer.from(`:${AZDO_PAT}`).toString("base64");
  return {
    Authorization: `Basic ${b64}`,
    Accept: "application/json",
    "X-TFS-FedAuthRedirect": "Suppress"
  };
}

/**
 * Récupère un Work Item (ex. TestCase) avec ?$expand=All
 */
export async function getWorkItemById(id: number): Promise<any> {
  const url = `${AZDO_ORG_URL}/_apis/wit/workitems/${id}?api-version=${API_VERSION}&$expand=All`;
  logger.info(`getWorkItemById => GET ${url}`);

  const resp = await fetch(url, { headers: getAuthHeaders() });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Erreur getWorkItemById [${resp.status}]: ${txt}`);
  }
  return resp.json();
}

/**
 * Télécharge un attachment (ex. .png) depuis son URL AzureDevOps
 */
export async function downloadTfsAttachment(attachmentUrl: string): Promise<Buffer> {
  logger.info(`downloadTfsAttachment => GET ${attachmentUrl}`);
  const b64 = Buffer.from(`:${AZDO_PAT}`).toString("base64");
  const resp = await fetch(attachmentUrl, {
    headers: {
      Authorization: `Basic ${b64}`,
      Accept: "application/octet-stream"
    }
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec download attachment [${resp.status}]: ${txt}`);
  }
  return resp.buffer();
}

/**
 * Crée un Test Plan
 */
export async function createTestPlan(params: {
  projectName: string;
  planName: string;
}): Promise<number> {
  const { projectName, planName } = params;
  const url = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/testplan/plans?api-version=${API_VERSION}`;

  logger.info(`Création TestPlan => POST ${url}`);
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      ...getAuthHeaders(),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ name: planName })
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec creation Test Plan [${resp.status}]: ${txt}`);
  }
  const data = await resp.json();
  logger.info(`Test Plan créé => ID=${data.id}, name="${data.name}"`);
  return data.id;
}

/**
 * getTestSuitesForPlan => liste les suites d'un plan
 */
export async function getTestSuitesForPlan(params: {
  projectName: string;
  planId: number;
}): Promise<Array<{ id: number; name: string; suiteType: string }>> {
  const { projectName, planId } = params;
  const url = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/testplan/plans/${planId}/suites?api-version=${API_VERSION}`;

  logger.info(`Liste suites du plan => GET ${url}`);
  const resp = await fetch(url, { headers: getAuthHeaders() });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec getTestSuitesForPlan [${resp.status}]: ${txt}`);
  }
  const data = await resp.json();
  const suites = data?.value || [];
  return suites.map((s: any) => ({
    id: s.id,
    name: s.name,
    suiteType: s.suiteType
  }));
}

/**
 * Crée un TestCase
 */
export async function createTestCase(params: {
  projectName: string;
  title: string;
  description: string;
  steps: string[];
  expected: string | string[];
}): Promise<number> {
  const { projectName, title, description, steps } = params;

  let expected = params.expected;
  if (Array.isArray(expected)) {
    // si c'est un tableau => on join
    expected = expected.join("\n");
  } else {
    expected = expected || "";
  }

  // Steps => TCM StepsXml
  let stepsXml = `<steps id="0">`;
  let stepId = 1;
  for (const s of steps) {
    stepsXml += `
      <step id="${stepId}" type="ActionStep">
        <parameterizedString>${escapeXml(s)}</parameterizedString>
        <expectedResult>${escapeXml(String(expected))}</expectedResult>
      </step>`;
    stepId++;
  }
  stepsXml += `</steps>`;

  // Patch Body
  const patchBody = [
    { op: "add", path: "/fields/System.Title", value: title },
    { op: "add", path: "/fields/System.Description", value: description },
    { op: "add", path: "/fields/Microsoft.VSTS.TCM.Steps", value: stepsXml }
  ];

  const url = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/wit/workitems/$Test%20Case?api-version=${API_VERSION}`;
  logger.info(`Création TestCase => POST ${url}`);

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      ...getAuthHeaders(),
      "Content-Type": "application/json-patch+json"
    },
    body: JSON.stringify(patchBody)
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec création Test Case [${resp.status}]: ${txt}`);
  }
  const data = await resp.json();
  logger.info(`TestCase créé => ID=${data.id}, Title="${title}"`);
  return data.id;
}

/**
 * Ajoute un testCase à une suite existante
 */
export async function addTestCaseToSuite(params: {
  projectName: string;
  planId: number;
  suiteId: number;
  testCaseId: number;
}): Promise<void> {
  const { projectName, planId, suiteId, testCaseId } = params;
  const url = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/test/plans/${planId}/suites/${suiteId}/testcases/${testCaseId}?api-version=${API_VERSION}`;

  logger.info(`Ajout testCase => POST ${url}`);
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      ...getAuthHeaders(),
      "Content-Type": "application/json"
    }
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec addTestCaseToSuite [${resp.status}]: ${txt}`);
  }
  logger.info(`TestCase #${testCaseId} ajouté dans la suite #${suiteId}`);
}

/**
 * Attache un fichier local .png, etc. au WorkItem
 */
export async function attachFileToWorkItem(params: {
  projectName: string;
  workItemId: number;
  localFilePath: string;
  comment?: string;
}): Promise<void> {
  const { projectName, workItemId, localFilePath, comment } = params;

  if (!fs.existsSync(localFilePath)) {
    logger.warn(`Fichier introuvable => ${localFilePath}`);
    return;
  }
  const fileName = path.basename(localFilePath);

  // 1) Upload en tant qu'attachment
  const uploadUrl = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/wit/attachments?fileName=${encodeURIComponent(fileName)}&api-version=${API_VERSION}`;
  logger.info(`Upload attachment => POST ${uploadUrl}`);

  const fileBuf = fs.readFileSync(localFilePath);
  const resp = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      ...getAuthHeaders(),
      "Content-Type": "application/octet-stream"
    },
    body: fileBuf
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec upload attachment [${resp.status}]: ${txt}`);
  }
  const attachData = await resp.json();
  const attachUrl = attachData.url; // ex. vstfs:///blabla

  // 2) Patch Work Item => relations
  const patchUrl = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/wit/workitems/${workItemId}?api-version=${API_VERSION}`;
  logger.info(`Patch WorkItem => PATCH ${patchUrl}`);

  const patchBody = [
    {
      op: "add",
      path: "/relations/-",
      value: {
        rel: "AttachedFile",
        url: attachUrl,
        attributes: {
          name: fileName,
          comment: comment || ""
        }
      }
    }
  ];

  const resp2 = await fetch(patchUrl, {
    method: "PATCH",
    headers: {
      ...getAuthHeaders(),
      "Content-Type": "application/json-patch+json"
    },
    body: JSON.stringify(patchBody)
  });
  if (!resp2.ok) {
    const txt = await resp2.text();
    throw new Error(`Échec patch WI relations [${resp2.status}]: ${txt}`);
  }
  logger.info(`Fichier attaché => #${workItemId} : ${fileName}`);
}

// Petit util pour XML
function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ------------------------------------------------------------------
   EXEMPLE : Récupérer la dernière exécution PASSED d'un testCase,
   puis récupérer ses attachments (images) pour usage dans doc.
------------------------------------------------------------------ */

/**
 * getTestRuns
 * => Récupère la liste des Test Runs, triés par date de complétion (completedDate desc)
 */
export async function getTestRuns(projectName: string): Promise<any[]> {
  const url = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/test/runs?api-version=${API_VERSION}&$orderby=completedDate desc`;
  logger.info(`getTestRuns => GET ${url}`);

  const resp = await fetch(url, { headers: getAuthHeaders() });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec getTestRuns [${resp.status}]: ${txt}`);
  }
  const data = await resp.json();
  return data.value || [];
}

/**
 * getTestResultsForRun
 * => Récupère les TestResults d’un run (ex. test run #123 => liste de results)
 */
export async function getTestResultsForRun(
  projectName: string,
  runId: number
): Promise<any[]> {
  const url = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/test/Runs/${runId}/results?api-version=${API_VERSION}`;
  logger.info(`getTestResultsForRun => GET ${url}`);

  const resp = await fetch(url, { headers: getAuthHeaders() });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec getTestResultsForRun [${resp.status}]: ${txt}`);
  }
  const data = await resp.json();
  return data.value || [];
}

/**
 * getTestResultAttachments
 * => Récupère la liste d’attachments pour un TestResult
 */
export async function getTestResultAttachments(
  projectName: string,
  runId: number,
  resultId: number
): Promise<Array<{ name: string; url: string }>> {
  const url = `${AZDO_ORG_URL}/${encodeURIComponent(projectName)}/_apis/test/Runs/${runId}/Results/${resultId}/attachments?api-version=${API_VERSION}`;
  logger.info(`getTestResultAttachments => GET ${url}`);

  const resp = await fetch(url, { headers: getAuthHeaders() });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec getTestResultAttachments [${resp.status}]: ${txt}`);
  }
  const data = await resp.json();
  const arr = data.value || [];
  // On normalise
  return arr.map((att: any) => ({
    name: att.name || att.fileName || "capture",
    url: att.url
  }));
}

/**
 * getLatestPassedRunAttachmentsForTestCase
 * => Va lister les runs (tri desc), puis pour chacun:
 *    - getTestResultsForRun
 *    - cherche le testCaseId voulu & outcome = "Passed"
 *    => s’il existe, on prend le plus RÉCENT => on récupère ses attachments
 *    => on renvoie la liste { name, url }
 */
export async function getLatestPassedRunAttachmentsForTestCase(
  projectName: string,
  testCaseId: number
): Promise<Array<{ name: string; url: string }>> {
  // 1) Récup. la liste des testRuns
  const runs = await getTestRuns(projectName);
  if (!runs.length) {
    logger.info("Aucun test run n’a été trouvé");
    return [];
  }

  // 2) Parcours: pour chaque run => getTestResults => filtrer testCase & outcome=Passed
  for (const run of runs) {
    const runId = run.id;
    const results = await getTestResultsForRun(projectName, runId);
    // Chercher result sur testCaseId
    const matched = results.filter(r => {
      return (r.testCase.id === testCaseId || r.testCase.id == testCaseId)
             && r.outcome === "Passed";
    });
    if (matched.length) {
      // 3) On prend la 1re occurrence => c’est la + récente
      const lastResult = matched[0];
      logger.info(`Trouvé un TestResult PASSED => run #${runId}, result #${lastResult.id}`);
      // 4) On va chercher ses attachments
      return await getTestResultAttachments(projectName, runId, lastResult.id);
    }
  }

  // Rien trouvé
  logger.info(`Aucune exécution PASSED trouvée pour le testCase #${testCaseId}.`);
  return [];
}

/**
 * getTestCasesLinkedToWorkItem
 * => Récupère les IDs de tous les WorkItems de type "Test Case"
 *    liés via la relation "TestedBy" (ou similaire) à un Work Item (ex: US/Epic).
 */
export async function getTestCasesLinkedToWorkItem(workItemId: number): Promise<number[]> {
  const wi = await getWorkItemById(workItemId);
  if (!wi.relations || !Array.isArray(wi.relations)) {
    return [];
  }

  const testCaseIds: number[] = [];

  for (const rel of wi.relations) {
    if (rel.rel && rel.rel.toLowerCase().includes("testedby") && rel.url) {
      const match = rel.url.match(/workitems\/(\d+)$/i);
      if (match) {
        const tcId = parseInt(match[1], 10);
        if (!isNaN(tcId)) {
          testCaseIds.push(tcId);
        }
      }
    }
  }

  return testCaseIds;
}
