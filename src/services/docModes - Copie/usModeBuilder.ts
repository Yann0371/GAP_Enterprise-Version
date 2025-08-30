// src/services/docModes/usModeBuilder.ts

import { DocStructure, TrainingDocStructure, Chapter } from "../docTypes";

/**
 * buildUSStructure
 * On construit un doc "training" (chapitres), 
 * par ex un chapitre = 1 critère, ou tout en un...
 */
export function buildUSStructure(sourceData: any, docDraft: string): DocStructure {
  // Simple : 1 chapitre principal
  const chapters: Chapter[] = [
    {
      id: "noCriteria",
      title: "Fonctionnalité Principale",
      content: docDraft,
      subChapters: []
    }
  ];

  const trainingDoc: TrainingDocStructure = {
    type: "training",
    title: sourceData.title || "Guide Formation (US)",
    chapters,
    conclusion: "Conclusion IA"
  };
  return trainingDoc;
}
