// File: src/services/doubleCheckService.ts
import { logger } from "../config/logger";

/**
 * doubleCheckDraft
 * => Par exemple, on vérifie la cohérence des scénarios...
 *    Ici, on se contente de renvoyer docFinal identique.
 */
export async function doubleCheckDraft(stepsBruts: any[], docDraft: string): Promise<{ docFinal: string }> {
  logger.info("=== doubleCheckDraft - docDraft (initial) ===");
  // log docDraft si besoin
  // on pourrait faire des ajustements, etc.
  const docFinal = docDraft.trim();
  logger.info("=== doubleCheckDraft - docDraft (final) ===");
  return { docFinal };
}
