// src/services/docTypes.ts

// -----------------------------------------------
// 1) Définition de la structure de document "training" (chapitres) ou "uat" (scénarios)

export interface Chapter {
  id: string;
  title: string;
  content?: string;
  subChapters?: Chapter[];
}

export interface BaseDocStructure {
  type: "training" | "uat";   // "training" => guide formation ; "uat" => guide de recette
  title: string;
  conclusion?: string;        // Un champ pour la conclusion
}

/**
 * Document "training" : liste de chapitres
 */
export interface TrainingDocStructure extends BaseDocStructure {
  type: "training";
  chapters: Chapter[];
}

/**
 * Structure d’un scénario pour un doc UAT
 */
export interface UatScenario {
  id: string;
  title: string;
  steps?: Array<{
    action: string;
    expected?: string;
  }>;
  additionalContent?: string; // Ex: remarques, captures, etc.
}

/**
 * Document "UAT" : liste de scénarios
 */
export interface UatDocStructure extends BaseDocStructure {
  type: "uat";
  scenarios: UatScenario[];
}

/**
 * DocStructure : c’est l’union de "training" ou "uat"
 */
export type DocStructure = TrainingDocStructure | UatDocStructure;


// -----------------------------------------------
// 2) Définition de SourceData : données brutes à partir desquelles on génère le doc final.

export interface SourceData {
  // Indique si c’est une Epic ou non (pour builder le doc "Epic" ou "US")
  isEpic?: boolean;

  // docMode => "training" (guide formation) ou "uat" (recette)
  docMode?: "training" | "uat";

  // Identifiants divers
  epicId?: string | null;
  userStoryId?: string | null;

  // Si on est en mode "epic" => liste de userStories
  userStories?: any[];
  // Si on est en mode "us" => liste de criterias
  criterias?: any[];

  // Pièces jointes (PDF, images), extraits OCR
  attachments?: string[];
  pdfExtracts?: Array<{ file: string; content: string }>;

  // Recommandations Chat, steps bruts, tests auto, etc.
  chatRecs?: string[];
  stepsBruts?: any[];
  autoTests?: {
    cypressScripts?: string[];
    seleniumScripts?: string[];
    toscaScripts?: Array<{ fileName: string; fileContent: string }>;
  };

  // Champs "métiers" : titre, acceptanceCriteria, ...
  title?: string;
  acceptanceCriteria?: string;
  description?: string;

  // testCases => si on veut parser des tests manuels
  testCases?: any[];
}


// -----------------------------------------------
// 3) Définition du type DocumentVersion
// pour stocker l’historique de chaque doc généré dans docVersions.json
export interface DocumentVersion {
  id?: number;
  epicId?: string | null;
  userStoryId?: string | null;
  filePath: string;       // Où le doc final se trouve
  versionComment: string; // ex: "Nouvelle version" ou "v1.2"
  date: string;           // ISO date
}
