/********************************************************************
 * src/services/docModes/docTypes.ts
 ********************************************************************/

export type DocStructure = UatDocStructure | TrainingDocStructure;

/**
 * Structure d'un document de type UAT (recette utilisateur).
 */
export interface UatDocStructure {
  type: "uat";
  title: string;

  // La liste des scénarios n’est plus optionnelle
  scenarios: UatScenario[];

  conclusion?: string;

  finalValidation?: Array<{
    label: string;
    globalStatus: string;
    observations?: string;
  }>;

  fullText?: string;
}

export interface UatScenario {
  id?: string;
  title: string;
  steps?: Array<{
    action: string;
    expected?: string;
  }>;
  criteriaValidation?: { [critId: string]: string };
  additionalContent?: string;
}

/**
 * Structure d'un document de type formation/pédagogique.
 */
export interface TrainingDocStructure {
  type: "training";
  title: string;
  chapters: Chapter[];
  conclusion?: string;
  fullText?: string;
}

export interface Chapter {
  id: string;
  title: string;
  content?: string;
  subChapters?: Chapter[];
}

export interface SourceData {
  docMode?: "uat" | "training";
  title?: string;
  attachments?: string[];
  stepsBruts?: any[];
  testCases?: any[];
  criterias?: any[];
  pdfExtracts?: Array<{ file: string; content: string }>;
  chatRecs?: Array<any>;
  epicId?: string | null;
  userStoryId?: string | null;

  [key: string]: any; // Champs additionnels libre
}

/**
 * Historique de version (pour audit).
 */
export interface DocumentVersion {
  id?: number;
  epicId?: string | null;
  userStoryId?: string | null;
  filePath: string;
  versionComment?: string;
  date: string;
}
