// doc-gen-service/src/config/auth.ts

import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import ms from "ms"; // Assurez-vous que "ms" et ses types sont installés :
// npm install ms && npm install --save-dev @types/ms
import { logger } from "./logger";

// On lit la clé secrète JWT depuis la variable d'environnement "JWT_SECRET".
// Si elle n'est pas définie, on utilise une valeur par défaut (peu recommandé en production).
const JWT_SECRET = process.env.JWT_SECRET || "docgen_default_secret";

/**
 * authMiddleware
 * --------------------------------------------------------------------
 * Middleware Express qui vérifie la présence d'un header Authorization: Bearer <token>.
 * Décode le token JWT et attache la payload à req.user.
 * En cas d'erreur, renvoie une 401 Unauthorized.
 */
export function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization || "";
  const token = header.replace("Bearer ", "");

  if (!token) {
    logger.warn("Aucun token JWT fourni.");
    return res.status(401).json({ error: "No token provided." });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;
    (req as any).user = decoded;
    return next();
  } catch (err: any) {
    logger.warn(`Token invalide: ${err.message}`);
    return res.status(401).json({ error: "Invalid token." });
  }
}

/**
 * signToken
 * --------------------------------------------------------------------
 * Méthode utilitaire pour signer un payload et retourner un token JWT.
 *
 * @param payload    Objet à signer.
 * @param expiresIn  Durée d'expiration (peut être une chaîne style "2h" ou un nombre de secondes). Par défaut "2h".
 * @returns          Le token JWT signé.
 */
export function signToken(payload: object, expiresIn: string | number = "2h"): string {
  let expInSeconds: number;

  if (typeof expiresIn === "string") {
    // Pour forcer la surcharge de ms qui prend une string, nous castons ms à une fonction prenant une string.
    const msConverter = ms as unknown as (value: string) => number | undefined;
    const msValue = msConverter(expiresIn);

    if (typeof msValue !== "number") {
      throw new Error(
        `Durée d'expiration invalide: "${expiresIn}". Utilisez un format valide (ex: "2h", "30m", "1d").`
      );
    }
    expInSeconds = Math.floor(msValue / 1000);
  } else {
    // On suppose que c'est déjà un nombre de secondes
    expInSeconds = expiresIn;
  }

  return jwt.sign(payload, JWT_SECRET, { expiresIn: expInSeconds });
}
