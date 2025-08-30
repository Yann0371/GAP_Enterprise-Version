// File: src/services/versionService.ts

import { logger } from "../config/logger";
import { DocumentVersion } from "./docModes/docTypes";

// Dans un vrai projet, on stockerait cela en base ou en table versioning...
const versionsMemory: DocumentVersion[] = [];

export async function storeVersion(v: DocumentVersion): Promise<void> {
  versionsMemory.push(v);
  logger.info(`[DocGen] Historique version stocké => filePath=${v.filePath}`);
}
