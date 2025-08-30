/**
 * manualTestParser.ts
 * Convertit les testCases manuels en "stepsBruts" standard
 */

interface TestCase {
  id?: number;
  title?: string;
  criterionId?: number;     // si vous associez à un critère
  userStoryId?: number;     // si vous associez à une US
  steps?: Array<{ action: string; expected?: string }>;
  attachments?: Array<{ name: string; contentBase64: string }>;
}

/**
 * parseManualTestCases
 * Transforme un array de testCases manuels en
 * un array "scenarios" => { title, criterionId, steps, ... }
 */
export function parseManualTestCases(testCases: TestCase[]): any[] {
  const scenarios: any[] = [];

  for (const tc of testCases) {
    const sc: any = {
      title: tc.title || `TestCase #${tc.id}`,
      criterionId: tc.criterionId || null,
      userStoryId: tc.userStoryId || null,
      steps: [],
    };

    if (Array.isArray(tc.steps)) {
      for (const st of tc.steps) {
        sc.steps.push({
          action: st.action,
          expected: st.expected || "",
        });
      }
    }

    // Gérer les attachments => insertion d’un "step" mentionnant l’image
    if (Array.isArray(tc.attachments)) {
      for (const att of tc.attachments) {
        sc.steps.push({
          action: `[Attachment: ${att.name}]`,
          expected: "Voir capture ci-jointe (base64)."
        });
      }
    }

    scenarios.push(sc);
  }
  return scenarios;
}
