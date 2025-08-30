/********************************************************************
 * File: src/types/uatSupport.ts
 ********************************************************************/
export type UatStep = {
  text: string;
  expected?: string;
  capture?: string;
};

export type UatScenario = {
  index: number;
  id?: string;          // ex: TFS-123, ADD-1
  title: string;
  objective?: string;
  steps: UatStep[];
};

export type UatSupportInput = {
  workItemId?: number;
  featureName: string;
  description: string;  // déjà nettoyée (sans HTML)
  rules: string[];      // AC mot pour mot
  scenarios: UatScenario[];
};

export type ProducedDoc = {
  filePath: string;
};
