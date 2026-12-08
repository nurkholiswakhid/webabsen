import { pino, type LevelWithSilent, type Logger } from "pino";

const redactedPaths = [
  "req.headers.cookie",
  "req.headers.authorization",
  "*.pin",
  "*.password",
  "*.newPin",
  "*.oldPin",
  "*.totpCode",
  "*.recoveryCode",
  "*.token",
  "*.pepper",
];

export function createLogger(level: LevelWithSilent): Logger {
  return pino({
    level,
    redact: {
      paths: redactedPaths,
      censor: "[REDACTED]",
    },
  });
}
