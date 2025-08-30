/********************************************************************
 * File: src/services/screenshotsGatherService.ts
 * Description:
 *   - Gère la copie/écriture de captures d'écran 
 *   - Génère la liste InsertedScreenshot[] pour insertion dans le doc
 ********************************************************************/

import fs from "fs";
import os from "os";
import path from "path";
import { logger } from "../config/logger";

export interface InsertedScreenshot {
  stepRef: string;
  localPath: string;
}

export interface ScreenshotsGatherParams {
  sourceData?: any;
}

export async function gatherAllStepScreenshots(
  params?: ScreenshotsGatherParams
): Promise<InsertedScreenshot[]> {
  const results: InsertedScreenshot[] = [];

  // Dossier de sortie: /tmp/captures_<runTag> si fourni, sinon /tmp/captures
  const tmpRoot = process.env.TMP || process.env.TEMP || os.tmpdir();
  const runTag = params?.sourceData?.tmpRunTag ? String(params.sourceData.tmpRunTag) : "";
  const capturesDir = path.join(tmpRoot, runTag ? `captures_${runTag}` : "captures");

  if (!fs.existsSync(capturesDir)) {
    fs.mkdirSync(capturesDir, { recursive: true });
    logger.info(`[gatherAllStepScreenshots] Dossier créé => ${capturesDir}`);
  }

  const { sourceData } = params || {};
  if (!sourceData) {
    logger.info("[gatherAllStepScreenshots] Pas de sourceData (scan répertoire captures uniquement)");
  }

  // (A) base64
  if (sourceData?.screenshotsBase64 && typeof sourceData.screenshotsBase64 === "object") {
    for (const stepRef of Object.keys(sourceData.screenshotsBase64)) {
      const b64 = sourceData.screenshotsBase64[stepRef];
      if (!b64) continue;
      const fileName = `${stepRef.toLowerCase()}.png`;
      const destPath = path.join(capturesDir, fileName);
      try {
        const buf = Buffer.from(b64, "base64");
        fs.writeFileSync(destPath, buf);
        results.push({ stepRef: stepRef.toUpperCase(), localPath: destPath });
      } catch (err) {
        logger.warn(`Erreur base64 => ${err}`);
      }
    }
  }

  // (B) chemins (captures attachées aux TestCases)
  if (sourceData?.screenshotsPaths && typeof sourceData.screenshotsPaths === "object") {
    for (const stepRef of Object.keys(sourceData.screenshotsPaths)) {
      const src = sourceData.screenshotsPaths[stepRef];
      if (!src) continue;
      if (!fs.existsSync(src)) {
        logger.warn(`Fichier introuvable => ${src}`);
        continue;
      }
      const fileName = `${stepRef.toLowerCase()}.png`;
      const dest = path.join(capturesDir, fileName);
      try {
        fs.copyFileSync(src, dest);
        results.push({
          stepRef: stepRef.toUpperCase(),
          localPath: dest
        });
      } catch (err) {
        logger.warn(`Copie impossible => ${err}`);
      }
    }
  }

  // (B2) chemins (captures issues d'exécutions) — priorité à ces captures
  if (sourceData?.executionShotsPaths && typeof sourceData.executionShotsPaths === "object") {
    for (const stepRef of Object.keys(sourceData.executionShotsPaths)) {
      const src = sourceData.executionShotsPaths[stepRef];
      if (!src) continue;
      if (!fs.existsSync(src)) {
        logger.warn(`Fichier exécution introuvable => ${src}`);
        continue;
      }
      const fileName = `${stepRef.toLowerCase()}.png`;
      const dest = path.join(capturesDir, fileName);

      try {
        fs.copyFileSync(src, dest);
        logger.info(`[gatherAllStepScreenshots] Overwrite => stepRef=${stepRef}`);

        const idx = results.findIndex(r => r.stepRef === stepRef.toUpperCase());
        if (idx >= 0) results.splice(idx, 1);

        results.push({
          stepRef: stepRef.toUpperCase(),
          localPath: dest
        });
      } catch (err) {
        logger.warn(`Copie impossible => ${err}`);
      }
    }
  }

  // (C) Lister .png dans le dossier (détection opportuniste)
  const allPngs = fs.readdirSync(capturesDir).filter(f => f.toLowerCase().endsWith(".png"));
  for (const f of allPngs) {
    const full = path.join(capturesDir, f);
    const found = results.find(r => r.localPath === full);
    if (!found) {
      const baseName = path.parse(f).name.toUpperCase();
      results.push({ stepRef: baseName, localPath: full });
    }
  }

  logger.info(`[gatherAllStepScreenshots] Nombre total => ${results.length}`);
  return results;
}
