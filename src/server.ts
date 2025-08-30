/**
 * File: src/server.ts
 */
import path from "path";
import dotenv from "dotenv";

// .env à la racine du monorepo
dotenv.config({ path: path.join(__dirname, "../../../.env") });

import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import morgan from "morgan";
import helmet from "helmet";

import docRoutes from "./services/docRoutes";
import { logger } from "./config/logger";

const PORT = process.env.DOCGEN_PORT || 3003;
const app = express();

// 1) CORS
app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  })
);

// 2) Preflight
app.use((req: Request, res: Response, next: NextFunction) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// 3) Helmet
app.use(
  helmet({
    crossOriginResourcePolicy: false,
    contentSecurityPolicy: false,
  })
);

// 4) Logs HTTP
app.use(morgan("combined"));

// 5) Body parser JSON (limite augmentée)
app.use(express.json({ limit: "10mb" }));

// 6) Routes doc-gen
logger.info("[server] mounting /api/docgen routes");
app.use("/api/docgen", docRoutes);

// Health check (du service)
app.get("/api/docgen/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "doc-gen-service OK" });
});

// 404
app.use((req: Request, res: Response) => {
  res.status(404).json({ error: "Route non trouvée" });
});

// 500
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  logger.error(`[server] Erreur: ${err?.stack || err?.message || err}`);
  res.status(500).json({ error: "Erreur interne du serveur" });
});

// Start
app.listen(PORT, () => {
  logger.info(`[doc-gen-service] 🚀 lancé sur http://localhost:${PORT}`);
});
