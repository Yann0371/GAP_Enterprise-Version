// src/services/docModes/epicModeBuilder.ts

import { DocStructure, TrainingDocStructure, Chapter } from "../docTypes";

export function buildEpicStructure(
  sourceData: any,
  docDraft: string
): DocStructure {
  // Suppose qu’on a un array userStories => on crée 1 chapitre par US
  const chapters: Chapter[] = [];

  if (Array.isArray(sourceData.userStories)) {
    sourceData.userStories.forEach((us: any, idx: number) => {
      chapters.push({
        id: `us_chap_${idx + 1}`,
        title: us.title || `US #${idx + 1}`,
        content: docDraft, // On met le docDraft si vous voulez ; ou un excerpt
        subChapters: []
      });
    });
  } else {
    // fallback => un seul chapitre
    chapters.push({
      id: "fallback",
      title: "Épopée sans userStories",
      content: docDraft,
      subChapters: []
    });
  }

  const trainingDoc: TrainingDocStructure = {
    type: "training",
    title: sourceData.title || "Guide Formation (Epic)",
    chapters,
    conclusion: "Conclusion pour l'épopée"
  };

  return trainingDoc;
}
