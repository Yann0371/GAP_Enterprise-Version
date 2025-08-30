// File: src/config/logger.ts

import winston from "winston";

const SERVICE_NAME = process.env.SERVICE_NAME || "doc-gen-service";
const LOG_LEVEL = process.env.LOG_LEVEL || "info";

export const logger = winston.createLogger({
  level: LOG_LEVEL,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.colorize(),
    winston.format.printf(({ level, message, timestamp }) => {
      return `[${timestamp}] [${SERVICE_NAME}] ${level}: ${message}`;
    })
  ),
  transports: [new winston.transports.Console()]
});
