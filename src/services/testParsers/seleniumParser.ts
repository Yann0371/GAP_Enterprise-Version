/**
 * seleniumParser.ts
 * ----------------------------------------------------------------------
 * Parse des scripts Selenium (Java/Python) afin d'extraire les scénarios de test.
 * Utilise des expressions régulières pour repérer les blocs de tests et les commandes.
 *
 * Pour une utilisation professionnelle, cette version :
 *  - Déclare une interface SeleniumTestScript unifiée
 *  - Gère à la fois les formats Java (@Test) et Python (def test_...)
 *  - Extrait des commandes (ex. click, sendKeys) et génère des descriptions d'actions
 */

export interface SeleniumTestScript {
  fileName: string;
  scriptContent: string;
}

export interface ParsedScenario {
  label: string;
  steps: Array<{ action: string; expected: string }>;
}

/**
 * parseSeleniumTests
 * Convertit un tableau de SeleniumTestScript en un tableau de scénarios de test.
 *
 * @param scripts - Tableau de scripts Selenium à analyser.
 * @returns ParsedScenario[] - Tableau de scénarios extraits.
 */
export function parseSeleniumTests(scripts: SeleniumTestScript[]): ParsedScenario[] {
  const scenarios: ParsedScenario[] = [];

  scripts.forEach(({ fileName, scriptContent }) => {
    const testBlocks = extractSeleniumTestBlocks(scriptContent);
    testBlocks.forEach((tb, idx) => {
      const label = tb.testName || `Selenium test #${idx + 1} (${fileName})`;
      const steps = extractSeleniumCommands(tb.blockContent);
      scenarios.push({ label, steps });
    });
  });

  return scenarios;
}

/**
 * extractSeleniumTestBlocks
 * Extrait les blocs de tests des scripts en cherchant les patterns Java et Python.
 *
 * @param fullText - Contenu complet du script.
 * @returns Un tableau d'objets { testName, blockContent }.
 */
function extractSeleniumTestBlocks(fullText: string): Array<{ testName: string; blockContent: string }> {
  const results: Array<{ testName: string; blockContent: string }> = [];

  // Pattern pour les tests Java : @Test public void testLogin() { ... }
  const javaTestRegex = /@Test\s+public\s+void\s+(\w+)\s*\([^)]*\)\s*\{\s*([\s\S]*?)\}\s*/gm;
  let match: RegExpExecArray | null;
  while ((match = javaTestRegex.exec(fullText)) !== null) {
    const testName = match[1];
    const blockContent = match[2];
    results.push({ testName, blockContent });
  }

  // Pattern pour les tests Python : def test_login(...): ...
  const pyTestRegex = /def\s+(test_\w+)\s*\([^)]*\):\s*([\s\S]*?)(?=\ndef|$)/gm;
  while ((match = pyTestRegex.exec(fullText)) !== null) {
    const testName = match[1];
    const blockContent = match[2];
    results.push({ testName, blockContent });
  }

  return results;
}

/**
 * extractSeleniumCommands
 * Extrait les commandes de test à partir d'un bloc de texte.
 *
 * @param block - Contenu d'un bloc de test.
 * @returns Un tableau d'objets contenant action et expected.
 */
function extractSeleniumCommands(block: string): Array<{ action: string; expected: string }> {
  const steps: Array<{ action: string; expected: string }> = [];
  const lines = block.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("driver.findElement")) {
      const commandData = extractCommandFromLine(trimmed);
      if (commandData) {
        const { selector, command, param } = commandData;
        steps.push({
          action: buildSeleniumAction(selector, command, param),
          expected: guessSeleniumExpected(command)
        });
      }
    }

    // Gérer les assertions, par exemple : Assert.assertTrue(...) ou Assertions.assertEquals(...)
    const assertMatch = trimmed.match(/Assert\.\w+\(([^)]+)\)/);
    if (assertMatch) {
      steps.push({
        action: "Vérification",
        expected: `Condition: ${assertMatch[1]}`
      });
    }
  }
  return steps;
}

/**
 * extractCommandFromLine
 * Extrait les informations d'une ligne contenant une commande Selenium.
 *
 * @param line - Ligne de code à analyser.
 * @returns Un objet { selector, command, param } ou null si non trouvé.
 */
function extractCommandFromLine(line: string): { selector: string; command: string; param: string } | null {
  // Exemple : driver.findElement(By.id("login")).click();
  const findRegex = /driver\.findElement\(By\.\w+\("([^"]+)"\)\)(\.\w+\("?([^"]*)"?\))?;/;
  const match = line.match(findRegex);
  if (!match) return null;

  const selector = match[1];
  const chainPart = match[2] || "";
  const commandRegex = /\.(\w+)\("?([^"]*)"?\)/;
  const cmdMatch = chainPart.match(commandRegex);
  if (!cmdMatch) return null;

  return {
    selector,
    command: cmdMatch[1],
    param: cmdMatch[2] || ""
  };
}

/**
 * buildSeleniumAction
 * Construit une description textuelle de l'action Selenium.
 *
 * @param selector - Sélecteur ou identifiant de l'élément.
 * @param command - La commande Selenium (click, sendKeys, etc.).
 * @param param - Paramètre associé (ex. la valeur à taper).
 * @returns Une chaîne décrivant l'action.
 */
function buildSeleniumAction(selector: string, command: string, param: string): string {
  switch (command) {
    case "click":
      return `Cliquer sur l'élément [${selector}]`;
    case "sendKeys":
      return `Taper "${param}" dans l'élément [${selector}]`;
    default:
      return `Action Selenium: ${command} sur [${selector}]${param ? " avec paramètre: " + param : ""}`;
  }
}

/**
 * guessSeleniumExpected
 * Fournit une suggestion de résultat attendu en fonction de la commande.
 *
 * @param command - La commande Selenium.
 * @returns Une description du résultat attendu.
 */
function guessSeleniumExpected(command: string): string {
  switch (command) {
    case "click":
      return "L'élément réagit ou la page change";
    case "sendKeys":
      return "Le champ se remplit avec la valeur saisie";
    default:
      return "Résultat attendu à préciser";
  }
}
