/**
 * contradictoryArbiter.ts (MODIFIÉ)
 * On autorise "supprimer chapitre X", sauf si "tous" ou "0" => radical
 */
export function checkRecommendation(content: string): { allowed: boolean; message: string } {
  const lower = content.toLowerCase();
  if (lower.includes("supprimer tous les chapitres")) {
    return {
      allowed: false,
      message: "Demande de suppression TOTALE des chapitres => contradiction"
    };
  }
  // On autorise "supprimer chapitre X"
  // On autorise "adapter style technique"
  // On autorise "renommer chapitre x"
  // => plus de restrictions
  return {
    allowed: true,
    message: ""
  };
}
