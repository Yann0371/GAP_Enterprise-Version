/********************************************************************
 * File: src/utils/parseTcmXmlSteps.ts
 * Description: parse le XML TCM Steps (<step>...) en { action, expected }.
 ********************************************************************/

import { logger } from "../config/logger";
import { JSDOM } from "jsdom";

/**
 * parseTcmXmlSteps
 * => Transforme le XML TCM (<steps>...) en un tableau d'objets { action, expected }.
 *    Gère <expectedResult> ou second <parameterizedString>.
 */
export function parseTcmXmlSteps(xmlString: string): Array<{ action: string; expected: string }> {
  const out: Array<{ action: string; expected: string }> = [];
  if (!xmlString || !xmlString.trim()) {
    return out;
  }

  try {
    const dom = new JSDOM(`<root>${xmlString}</root>`, { contentType: "text/xml" });
    const doc = dom.window.document;

    const stepNodes = doc.querySelectorAll("step");
    stepNodes.forEach((stepNode: Element) => {
      let actionText = "";
      let expectedText = "";

      const paramStrings = stepNode.querySelectorAll("parameterizedString");
      if (paramStrings.length > 0) {
        actionText = (paramStrings[0].textContent || "").trim();
      }
      if (paramStrings.length > 1) {
        expectedText = (paramStrings[1].textContent || "").trim();
      }

      const expectedNode = stepNode.querySelector("expectedResult");
      if (expectedNode) {
        const altExpected = expectedNode.textContent?.trim() || "";
        if (altExpected.length > 0) {
          expectedText = altExpected;
        }
      }

      out.push({
        action: actionText,
        expected: expectedText
      });
    });
  } catch (err) {
    logger.warn(`Impossible de parser TCM Steps => ${err}`);
  }

  return out;
}