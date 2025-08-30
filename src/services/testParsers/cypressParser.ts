/**
 * cypressParser.ts
 * ----------------------------------------------------------------------
 * Parse des scripts Cypress en y détectant "describe/it" + "cy." commands.
 */

export interface CypressTestScript {
  fileName: string;      // ex. "login.spec.ts"
  scriptContent: string; // code cypress
}

interface ParsedScenario {
  label: string;
  steps: Array<{ action: string; expected: string }>;
}

/**
 * parseCypressTests
 */
export function parseCypressTests(scripts: CypressTestScript[]): ParsedScenario[] {
  const scenarios: ParsedScenario[] = [];

  for (const scriptObj of scripts) {
    const { fileName, scriptContent } = scriptObj;
    // extraire blocs "it(...)"
    const testBlocks = extractTestBlocks(scriptContent);

    testBlocks.forEach((tb, idx) => {
      const label = tb.testName || `Cypress test #${idx + 1} (${fileName})`;
      const steps = extractCypressCommands(tb.blockContent);
      scenarios.push({ label, steps });
    });
  }

  return scenarios;
}

function extractTestBlocks(fullText: string): Array<{ testName: string; blockContent: string }> {
  const results: Array<{ testName: string; blockContent: string }> = [];
  const itRegex = /(it|test)\(\s*['"]([^'"]+)['"]\s*,\s*\(\s*\)\s*=>\s*\{\s*([\s\S]*?)\}\s*\)/gm;

  let match: RegExpExecArray | null;
  while ((match = itRegex.exec(fullText)) !== null) {
    const [ , , testName, blockContent ] = match;
    results.push({ testName, blockContent });
  }

  return results;
}

function extractCypressCommands(blockContent: string): Array<{ action: string; expected: string }> {
  const steps: Array<{ action: string; expected: string }> = [];
  const lines = blockContent.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("cy.")) continue;

    const getMatch = trimmed.match(/cy\.(get|contains)\(\s*['"]([^'"]+)['"]\s*\)/);
    if (getMatch) {
      const method = getMatch[1];
      const selectorOrText = getMatch[2];

      // repérer .click(), .type("..."), etc.
      const actions = parseChainedCommands(trimmed);
      actions.forEach(act => {
        steps.push({
          action: buildActionDescription(method, selectorOrText, act.command, act.param),
          expected: guessExpected(act.command),
        });
      });
    }
  }
  return steps;
}

function parseChainedCommands(line: string): Array<{ command: string; param: string | null }> {
  const chainRegex = /\.(\w+)\(\s*(?:['"]([^'"]+)['"])?\s*\)/g;
  const results: Array<{ command: string; param: string | null }> = [];
  let match: RegExpExecArray | null;
  while ((match = chainRegex.exec(line)) !== null) {
    const command = match[1];
    const param = match[2] || null;
    results.push({ command, param });
  }
  return results;
}

function buildActionDescription(
  method: string,
  selector: string,
  command: string,
  param: string | null
): string {
  if (command === "click") {
    return `Cliquer sur ${method === "get" ? "l'élément" : "le texte"} "${selector}"`;
  } else if (command === "type") {
    return `Taper "${param}" dans ${selector}`;
  } else if (command === "should") {
    return `Vérifier ${param} pour ${selector}`;
  }
  return `Action Cypress: ${command} sur [${selector}]${param ? " param=" + param : ""}`;
}

function guessExpected(command: string): string {
  switch (command) {
    case "click":
      return "L'élément réagit (ou la page change)";
    case "type":
      return "Le champ se remplit avec la valeur saisie";
    case "should":
      return "Condition validée (ex. visibilité, contenu)";
    default:
      return "Résultat attendu à préciser";
  }
}
