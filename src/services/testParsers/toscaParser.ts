/**
 * toscaParser.ts
 * ----------------------------------------------------------------------
 * Parseur "professionnel" pour TOSCA en XML (ou pseudo-texte).
 * On utilise xml2js pour parser si possible.
 */

import { parseStringPromise } from "xml2js";

export interface ToscaTestScript {
  fileName: string;
  fileContent: string;
}

interface ParsedScenario {
  label: string;
  steps: Array<{ action: string; expected: string }>;
}

export async function parseToscaTests(
  scripts: ToscaTestScript[]
): Promise<ParsedScenario[]> {
  const results: ParsedScenario[] = [];

  for (const { fileName, fileContent } of scripts) {
    try {
      const parsedXml = await parseStringPromise(fileContent);
      // ex: <TestCase name="LoginTest"><Step ...>...</Step></TestCase>
      if (parsedXml.TestCase) {
        const tc = parsedXml.TestCase;
        const label = tc.$?.name || `TOSCA #??? (${fileName})`;

        const steps = extractToscaSteps(tc.Step || []);
        results.push({ label, steps });
      } else {
        const alt = parseLineByLine(fileContent, fileName);
        results.push(...alt);
      }
    } catch (err) {
      const alt = parseLineByLine(fileContent, fileName);
      results.push(...alt);
    }
  }

  return results;
}

function extractToscaSteps(stepsArray: any[]): Array<{ action: string; expected: string }> {
  const steps: Array<{ action: string; expected: string }> = [];

  for (const st of stepsArray) {
    const attr = st.$ || {};
    const actionMode = attr.Action || attr.ActionMode || "NoAction";
    const control = attr.Control || "NoControl";
    const verification = attr.Verify || attr.VerificationMode || "";
    const inputVal = attr.Input || "";

    let actionDesc = "";
    if (actionMode.toLowerCase().includes("click")) {
      actionDesc = `Cliquer sur [${control}]`;
    } else if (actionMode.toLowerCase().includes("enter")) {
      actionDesc = `Entrer la valeur "${inputVal}" dans [${control}]`;
    } else {
      actionDesc = `Action TOSCA: ${actionMode} sur [${control}] (input="${inputVal}")`;
    }

    let expectedDesc = "";
    if (verification) {
      expectedDesc = `Vérifier: ${verification}`;
    } else {
      expectedDesc = "Résultat à vérifier";
    }

    steps.push({ action: actionDesc, expected: expectedDesc });
  }
  return steps;
}

function parseLineByLine(
  fileContent: string,
  fileName: string
): ParsedScenario[] {
  const lines = fileContent.split("\n");
  const scenarioLabel = `TOSCA fallback parse: ${fileName}`;
  const steps: Array<{ action: string; expected: string }> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    // ex: Action=Click;Control=ButtonLogin;Verify=Visible;
    const actionMatch = trimmed.match(/Action\s*=\s*([^;]+)/i);
    const controlMatch = trimmed.match(/Control\s*=\s*([^;]+)/i);
    const verifyMatch = trimmed.match(/Verify\s*=\s*([^;]+)/i);

    let actionDesc = "";
    let expectedDesc = "";

    if (actionMatch) {
      if (actionMatch[1].toLowerCase().includes("click")) {
        actionDesc = `Cliquer sur [${controlMatch ? controlMatch[1] : "??"}]`;
      } else {
        actionDesc = `Action TOSCA: ${actionMatch[1]} sur [${controlMatch ? controlMatch[1] : "?"}]`;
      }
    }

    expectedDesc = verifyMatch ? `Vérifier: ${verifyMatch[1]}` : "Résultat à valider";

    if (actionDesc) {
      steps.push({ action: actionDesc, expected: expectedDesc });
    }
  }

  return [{ label: scenarioLabel, steps }];
}
