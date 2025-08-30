// File: src/utils/tfsAttachmentApi.ts

import fetch from "node-fetch";

/**
 * Télécharge le contenu d'un attachment TFS/Azure DevOps via son URL
 * Nécessite un PAT dans process.env.AZDO_PAT
 */
export async function downloadTfsAttachment(attachmentUrl: string): Promise<Buffer> {
  const AZDO_PAT = process.env.AZDO_PAT || "";
  const authB64 = Buffer.from(`:${AZDO_PAT}`).toString("base64");

  // On précise l'Accept = "application/octet-stream" pour avoir du binaire
  const resp = await fetch(attachmentUrl, {
    headers: {
      "Authorization": `Basic ${authB64}`,
      "Accept": "application/octet-stream"
    }
  });

  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Échec download TFS (HTTP ${resp.status}): ${txt}`);
  }

  // On renvoie directement en binaire
  return resp.buffer();
}
