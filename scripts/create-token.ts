// Mints a personal API token for an account and writes the plaintext only
// to --out (mode 600). Never prints the token. Needs DATABASE_URL (prod or
// .env.local). Usage:
//   pnpm token:create --email you@example.com --name "Claude Code" --out ./token
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { neon } from "@neondatabase/serverless";
import { config } from "dotenv";

import {
  MAX_API_TOKEN_NAME,
  MAX_API_TOKENS_PER_USER,
  createApiToken,
} from "@/lib/auth/api-token";

config({ path: ".env.local", quiet: true });

const log = (message: string) => {
  process.stdout.write(`${message}\n`);
};

const flag = (name: string): string | undefined => {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) {
    return undefined;
  }
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    return undefined;
  }
  return value;
};

const main = async () => {
  const email = flag("email")?.trim().toLowerCase();
  const name = flag("name")?.trim();
  const out = flag("out")?.trim();
  const url = process.env.DATABASE_URL;
  if (!(email && name && out)) {
    throw new Error(
      "Usage: pnpm token:create --email <email> --name <name> --out <path>"
    );
  }
  if (name.length > MAX_API_TOKEN_NAME) {
    throw new Error(`Name must be at most ${MAX_API_TOKEN_NAME} characters`);
  }
  if (!url) {
    throw new Error("DATABASE_URL is missing; add it to .env.local");
  }

  const sql = neon(url);
  const [user] = await sql`
    SELECT id, name FROM neon_auth."user" WHERE lower(email) = ${email} LIMIT 1
  `;
  if (!user) {
    throw new Error(`No Orcanva account for ${email}; sign up with it first`);
  }

  const [{ count }] = await sql`
    SELECT count(*)::int AS count
    FROM api_tokens
    WHERE user_id = ${user.id} AND revoked_at IS NULL
  `;
  if (count >= MAX_API_TOKENS_PER_USER) {
    throw new Error(
      `${email} already has ${MAX_API_TOKENS_PER_USER} active tokens`
    );
  }

  const minted = createApiToken();
  await sql`
    INSERT INTO api_tokens (user_id, token_hash, name, prefix)
    VALUES (${user.id}, ${minted.tokenHash}, ${name}, ${minted.prefix})
  `;

  const outPath = path.resolve(out);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, minted.token, { encoding: "utf-8", mode: 0o600 });
  await chmod(outPath, 0o600);
  log(`Wrote token for ${email} (${minted.prefix}…) to ${outPath}`);
};

try {
  await main();
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exitCode = 1;
}
