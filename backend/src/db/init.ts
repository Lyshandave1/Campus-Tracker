import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./index.js";
import { hashPassword } from "../lib/auth.js";

export async function initializeSchema(): Promise<void> {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const schemaPath = path.join(__dirname, "schema.sql");
  const schemaSql = await fs.readFile(schemaPath, "utf8");

  await pool.query(schemaSql);

  const adminEmail =
    process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase() ||
    "lyshandavet@gmail.com";
  const adminPassword =
    process.env.INITIAL_ADMIN_PASSWORD?.trim() || "BAYOCBOC06212005T";

  const legacyAdmin = await pool.query<{ id: number }>(
    "SELECT id FROM users WHERE role = 'admin' AND LOWER(email) = 'admin@campustrack.local' LIMIT 1"
  );
  if ((legacyAdmin.rowCount ?? 0) > 0) {
    await pool.query(
      `
      UPDATE users
      SET email = $1, password_hash = $2, updated_at = NOW()
      WHERE id = $3
      `,
      [adminEmail, hashPassword(adminPassword), legacyAdmin.rows[0].id]
    );
  }

  const existingAdmin = await pool.query<{ id: number }>(
    "SELECT id FROM users WHERE role = 'admin' LIMIT 1"
  );
  if ((existingAdmin.rowCount ?? 0) === 0) {
    await pool.query(
      `
      INSERT INTO users (email, password_hash, full_name, role, department, account_status)
      VALUES ($1, $2, $3, 'admin', $4, 'active')
      ON CONFLICT (email) DO NOTHING
      `,
      [adminEmail, hashPassword(adminPassword), "System Administrator", "Administration"]
    );
    console.log(
      `[CampusTrack] Seeded initial Admin account (${adminEmail}).`
    );
  }

  const rawCooldown = process.env.COOLDOWN_SECONDS?.trim();
  const parsedCooldown = rawCooldown ? Number(rawCooldown) : 60;
  const initialCooldown =
    Number.isFinite(parsedCooldown) && parsedCooldown >= 0
      ? String(parsedCooldown)
      : "60";

  await pool.query(
    `
    INSERT INTO system_settings (key, value)
    VALUES ('cooldown_seconds', $1)
    ON CONFLICT (key) DO NOTHING
    `,
    [initialCooldown]
  );
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  initializeSchema()
    .then(async () => {
      console.log("[CampusTrack] PostgreSQL schema initialized.");
      await pool.end();
      process.exit(0);
    })
    .catch(async (error) => {
      console.error("[CampusTrack] Failed to initialize schema:", error);
      await pool.end();
      process.exit(1);
    });
}
