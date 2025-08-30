// src/services/docModes/uatModeBuilder.ts

import { DocStructure, UatDocStructure } from "../docTypes";

/**
 * buildUatStructure
 * Construit un doc type "uat", 
 * avec scenarios = (ex: 3 scénarios = "connexion standard", "erreur mot de passe"...)
 * docDraft = le contenu textuel renvoyé par GPT (intro, conclusion, etc.)
 */
export function buildUatStructure(sourceData: any, docDraft: string): DocStructure {
  // On va extraire et/ou deviner les scénarios. 
  // Ex: si sourceData.testCases existe, on convertit. 
  // Pour l’exemple, on se contente de "stepsBruts" :
  const scenarioList = (sourceData.stepsBruts || []).map((sc: any, idx: number) => {
    return {
      id: `scenario_${idx + 1}`,
      title: sc.title || `Scenario #${idx + 1}`,
      steps: sc.steps?.map((st: any) => ({
        action: st.action || st,
        expected: st.expected || "",
      })),
      additionalContent: "" // on peut y insérer docDraft, ou autre
    };
  });

  // Sinon, on peut tout simplement ranger docDraft dans la "conclusion" 
  // ou dans un scenario "global"

  // On considère docDraft comme un gros "texte" => on le range dans .conclusion
  const docUat: UatDocStructure = {
    type: "uat",
    title: sourceData.title || "UAT Document",
    scenarios: scenarioList,
    conclusion: docDraft,
   
  };

  return docUat;
}
