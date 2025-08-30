/******************************************************************** 
 * File: src/services/planParsing.ts
 * But : transformer le plan texte (planText) en objets scénarios
 ********************************************************************/
import fs from "fs";
import { UatScenario, UatStep } from "../types/uatSupport";

/* --- helpers --- */
function stripHtml(input?: string): string {
  if (!input) return "";
  let s = String(input);
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|li|tr|td|h[1-6]|ul|ol|table|tbody|thead|tfoot|th|span)>/gi, "\n");
  for (let i = 0; i < 3; i++) s = s.replace(/<[^>]+>/gi, "");
  s = s.replace(/&nbsp;/gi, " ").replace(/\u00A0/g, " ");
  s = s.replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
  s = s.replace(/[ \t]+/g, " ");
  s = s.replace(/\s*\n\s*/g, "\n");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}
function sanitizeLine(t: string): string {
  return stripHtml(t).replace(/^\s*(?:[-•*]\s*)?(\d+(\.\d+)*[.)]?)\s*/g, "").trim();
}

/** parsePlanText : lit le texte généré par buildPlanSection(...) */
export function parsePlanText(planText: string): UatScenario[] {
  const blocks = planText
    .split(/\n-{5,}\n/)
    .map(b => b.trim())
    .filter(Boolean);

  const scenarios: UatScenario[] = [];
  for (const block of blocks) {
    // "Test N — [ID] Title"
    const m = block.match(/^Test\s+(\d+)\s+—\s+\[([^\]]+)\]\s+(.+?)\s*$/m);
    if (!m) continue;
    const index = Number(m[1]);
    const id = m[2].trim();
    const title = sanitizeLine(m[3] || "");

    // Objectif:
    let objective = "";
    const objM = block.match(/^Objectif\s*:\s*(.*)$/m);
    if (objM) objective = sanitizeLine(objM[1] || "");

    // Étapes
    const steps: UatStep[] = [];
    const stepsStart = block.indexOf("\nÉtapes:\n");
    if (stepsStart !== -1) {
      let stepsSlice = block.slice(stepsStart + "\nÉtapes:\n".length);
      const cut = stepsSlice.search(/\nStatut du test\s*:/);
      if (cut !== -1) stepsSlice = stepsSlice.slice(0, cut);

      const lines = stepsSlice.split(/\n/);
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];

        // "  1. Foo"
        const stepNum = ln.match(/^\s*\d+\.\s+(.*)$/);
        if (stepNum) {
          const s: UatStep = { text: sanitizeLine(stepNum[1] || "") };
          const next = lines[i + 1] || "";
          const expM = next.match(/^\s*Résultat attendu\s*:\s*(.*)$/i);
          if (expM) {
            s.expected = sanitizeLine(expM[1] || "");
            i++;
          }
          const after = lines[i + 1] || "";
          const capM = after.match(/^\s*Capture écran\s*:\s*(.+)$/i);
          if (capM) {
            s.capture = sanitizeLine(capM[1] || "");
            i++;
          }
          steps.push(s);
          continue;
        }

        // "Résultat(s) attendu(s) :" + puces
        if (/^\s*Résultat\(s\)\s+attendu\(s\)\s*:\s*$/i.test(ln)) {
          let j = i + 1;
          while (j < lines.length) {
            const pm = lines[j].match(/^\s*-\s+(.*)$/);
            if (!pm) break;
            steps.push({ text: "", expected: sanitizeLine(pm[1] || "") });
            j++;
          }
          i = j - 1;
          continue;
        }
      }
    }

    scenarios.push({
      index,
      id,
      title,
      objective: objective || undefined,
      steps
    });
  }
  scenarios.sort((a, b) => a.index - b.index);
  return scenarios;
}

/** parsePlanFile: lit le fichier scenarios_*.txt */
export function parsePlanFile(filePath: string): UatScenario[] {
  const txt = fs.readFileSync(filePath, "utf-8");
  return parsePlanText(txt);
}
