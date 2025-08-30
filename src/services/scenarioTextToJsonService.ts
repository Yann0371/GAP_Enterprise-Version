// File: src/services/scenarioTextToJsonService.ts

import { callOpenAI } from "../utils/gptConfig";
import { logger } from "../config/logger";

/**
 * transformScenarioTextToJson
 * => Prend le texte brut des scénarios UAT (tel qu'apparus dans le guide),
 *    demande à GPT de le convertir en JSON strictement identique
 *    (on veut un tableau [{title, objectif, etapes, attendu, criteresUat}, ...]).
 */
export async function transformScenarioTextToJson(scenariosText: string): Promise<any[]> {
  logger.info("[transformScenarioTextToJson] Début conversion texte => JSON.");

  const prompt = buildPromptFromText(scenariosText);

  const rawJson = await callOpenAI(prompt);

  // On tente de parser
  let scenarioExtract: any[] = [];
  try {
    scenarioExtract = JSON.parse(rawJson);
  } catch (err) {
    logger.warn("Impossible de parser le JSON => " + err);
    scenarioExtract = [];
  }

  return scenarioExtract;
}

/**
 * buildPromptFromText
 * => Explique à GPT qu'on lui donne un "texte brut" (scénarios),
 *    et qu'on veut un tableau JSON EXACTEMENT identique.
 */
function buildPromptFromText(scenariosText: string): string {
  return `
Voici un texte brut de scénarios UAT :

""" 
${scenariosText}
"""

Convertis-les en un tableau JSON STRICTEMENT IDENTIQUE à ce texte
(les mêmes titres, les mêmes étapes, la même structure),
format :

[
  {
    "title": "...",
    "objectif": "...",
    "etapes": ["...", "..."],
    "attendu": "...",
    "criteresUat": ["...", "..."]
  },
  ...
]

Ne mets pas d'autres informations. Retourne UNIQUEMENT le JSON pur, sans texte autour.
`.trim();
}
