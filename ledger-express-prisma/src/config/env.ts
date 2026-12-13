import "dotenv/config";

const nodeEnv = process.env.NODE_ENV || "development";
const jwtSecret =
  process.env.JWT_SECRET ||
  (nodeEnv === "production"
    ? ""
    : "dev_only_ledger_jwt_secret_min_32_chars_change_in_prod");

if (nodeEnv === "production" && jwtSecret.length < 32) {
  throw new Error(
    "JWT_SECRET wajib diisi minimal 32 karakter di production"
  );
}

export const ENV = {
  NODE_ENV: nodeEnv,
  PORT: Number(process.env.PORT || 5100),
  DATABASE_URL:
    process.env.DATABASE_URL ||
    "postgresql://adam_dev:adamwahyukur@127.0.0.1:5453/swe_ledger_db",
  CORS_ORIGIN: process.env.CORS_ORIGIN || "http://localhost:3000,http://localhost:4000",
  JWT_SECRET: jwtSecret,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "1d",
};
