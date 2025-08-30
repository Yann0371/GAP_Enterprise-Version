/********************************************************************
 * File: src/services/tfsPlanService.ts
 * Description: Création d’un plan de test UAT et de ses test cases.
 ********************************************************************/

import { logger } from "../config/logger";
import {
  getWorkItemById,
  createTestPlan,
  createTestCase,
  getTestSuitesForPlan,
  addTestCaseToSuite,
  attachFileToWorkItem
} from "../utils/azureDevOpsApi";

/**
 * UatScenario => structure de base
 */
export interface UatScenario {
  title: string;
  objectif: string;
  etapes: string[];        // steps
  attendu: string | string[];
  criteresUat?: string[];  // pour info
  screenshotsLocalPaths?: string[]; // ex. /tmp/captures/step2.png, etc.
}

/**
 * createUatTestPlan
 */
export async function createUatTestPlan(params: {
  featureName: string;
  project?: string;            // GUID recommandé
  epicOrUserStoryId: number;
  scenarios: UatScenario[];
}): Promise<{ testPlanId: number; testCasesCreated: number[] }> {

  const { featureName, project, epicOrUserStoryId, scenarios } = params;

  // 1) si project absent => fallback
  const wi = await getWorkItemById(epicOrUserStoryId);
  const fields = wi?.fields || {};
  const finalProject = project?.trim()
    ? project.trim()
    : (fields["System.TeamProject"] || "");

  if (!finalProject) {
    throw new Error(`Impossible de déterminer le Project (#${epicOrUserStoryId}).`);
  }

  logger.info(`=== Création Test Plan UAT => "${featureName}" ===`);
  logger.info(`Project = ${finalProject}`);

  // 2) createTestPlan
  const planName = `Plan UAT - ${featureName}`;
  const testPlanId = await createTestPlan({
    projectName: finalProject,
    planName
  });
  logger.info(`Test Plan créé => ID: ${testPlanId}, name="${planName}"`);

  // 3) getTestSuitesForPlan => suite racine
  const suites = await getTestSuitesForPlan({
    projectName: finalProject,
    planId: testPlanId
  });
  if (!suites.length) {
    throw new Error(`Aucune suite dans le plan #${testPlanId}.`);
  }
  // On prend la suite racine => s.suiteType="Plan" ou la 1ère
  const rootSuite = suites.find(s => s.suiteType === "Plan") || suites[0];
  if (!rootSuite?.id) {
    throw new Error(`Impossible de déterminer la suite racine pour le plan #${testPlanId}.`);
  }
  const rootSuiteId = rootSuite.id;

  logger.info(`Suite racine = #${rootSuiteId} (type="${rootSuite.suiteType}")`);

  // 4) boucle => createTestCase + addTestCaseToSuite
  const testCasesCreated: number[] = [];

  for (const scenario of scenarios) {
    logger.info(`Création TestCase => "${scenario.title}"...`);
    const testCaseId = await createTestCase({
      projectName: finalProject,
      title: scenario.title,
      description: buildDescription(scenario.objectif, scenario.criteresUat),
      steps: scenario.etapes,
      expected: scenario.attendu
    });
    testCasesCreated.push(testCaseId);

    logger.info(`Association TestCase #${testCaseId} => suite #${rootSuiteId}`);
    await addTestCaseToSuite({
      projectName: finalProject,
      planId: testPlanId,
      suiteId: rootSuiteId,
      testCaseId
    });

    // Optionnel: si vous voulez attacher les screenshots dans TFS
    if (scenario.screenshotsLocalPaths?.length) {
      for (const localP of scenario.screenshotsLocalPaths) {
        await attachFileToWorkItem({
          projectName: finalProject,
          workItemId: testCaseId,
          localFilePath: localP,
          comment: `Capture for scenario "${scenario.title}" `
        });
      }
    }
  }

  logger.info(`[createUatTestPlan] TestCases créés: ${testCasesCreated.length}`);
  return { testPlanId, testCasesCreated };
}

function buildDescription(objectif: string, criteresUat?: string[]): string {
  return `**Objectif**: ${objectif}
**Critères UAT**: ${criteresUat?.join(", ") || ""}`;
}
