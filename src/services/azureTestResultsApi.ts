/********************************************************************
 * File: src/utils/azureTestResultsApi.ts
 * Rôle: Exposer une API *optionnelle* pour récupérer
 *       - l'issue outcome de la dernière exécution d'un TC
 *       - les captures par step de cette exécution
 *
 * Implémentation "no-op" par défaut (pas de régression).
 * Branchez ici vos appels REST Azure DevOps Tests si nécessaire.
 ********************************************************************/

export type StepAttachment = { stepIndex: number; url: string };
export type LastExecInfo = { outcome: string; stepAttachments: StepAttachment[] };

/**
 * getLastTestExecutionForTestCase
 * @returns null si non configuré / non trouvé (aucune incidence côté appelant)
 */
export async function getLastTestExecutionForTestCase(
  _testCaseId: number | string
): Promise<LastExecInfo | null> {
  // Par défaut: pas d'info → l'appelant garde le comportement existant (PJ de work item)
  return null;
}
