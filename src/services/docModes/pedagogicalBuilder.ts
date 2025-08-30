import { SourceData, Chapter, TrainingDocStructure } from "./docTypes";

/**
 * buildPedagogicalStructure
 * Construit un document "training" : un ou plusieurs chapitres, 
 * plus une éventuelle conclusion.
 */
export function buildPedagogicalStructure(
  sourceData: SourceData,
  docDraft: string
): TrainingDocStructure {
  const chapters: Chapter[] = [
    {
      id: "main",
      title: "Contenu Formation",
      content: docDraft,
      subChapters: [],
    },
  ];

  // On peut exploiter sourceData.criterias pour créer des chapitres secondaires
  if (Array.isArray(sourceData.criterias)) {
    let idx = 0;
    for (const crit of sourceData.criterias) {
      idx++;
      chapters.push({
        id: `crit_${idx}`,
        title: `Condition métier #${idx}: ${crit.title || "Sans Titre"}`,
        content: "Détails sur cette condition métier…",
        subChapters: [],
      });
    }
  }

  const trainingDoc: TrainingDocStructure = {
    type: "training",
    title: sourceData.title || "Guide Formation",
    chapters,
    conclusion: "Conclusion pédagogique",
  };

  return trainingDoc;
}
