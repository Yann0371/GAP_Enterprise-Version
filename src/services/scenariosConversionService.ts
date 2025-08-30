import { logger } from "../config/logger";
import { callOpenAI } from "../utils/gptConfig";

/**
 * convertScenariosToJson
 * Convertit les scénarios littéraux en un format structuré JSON
 */
export async function convertScenariosToJson(textScenarios: string): Promise<any[]> {
  const prompt = `
Tu es GPT.
On te donne ci-dessous des scénarios UAT en mode littéraire (sans bloc JSON).
Convertis-les en un bloc EXACT nommé "scenariosExtract = [ ... ]"
au format strict suivant :

scenariosExtract = [
  {
    "title": "...",
    "objectif": "...",
    "etapes": ["...","..."],
    "attendu": "...",
    "criteresUat": ["...","..."]
  },
  ...
]

Voici le texte des scénarios :

${textScenarios}
  `.trim();

  const gptResponse = await callOpenAI(prompt);

  const regex = /scenariosExtract\s*=\s*(\[[\s\S]+?\])/;
  const match = gptResponse.match(regex);
  if (!match) {
    logger.warn("Aucun scenariosExtract trouvé");
    return [];
  }
  try {
    return JSON.parse(match[1]);
  } catch (err) {
    logger.error("Erreur parse scenariosExtract =>", err);
    return [];
  }
}
