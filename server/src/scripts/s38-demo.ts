// Run only via the S38 ops launcher after it has inspected the *actual* Compose
// project, image, containers, network and mounted volumes. The launcher sets
// the marker only on this exec; there is no API, dev startup hook or migration.
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import { loadDemoMedia } from "./s38-demo-media";

export const isolatedMongo =
  "mongodb://s38-mongo:27138/globalsite?replicaSet=s38rs";
export const isolatedStorage = "/app/storage";
const isolatedOrigin = "http://127.0.0.1:5188";
const packagedMedia = "/app/server/demo/verona-media";
const maxCredentialsBytes = 1024;

export function assertS38Invocation(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
) {
  if (
    args.length !== 1 ||
    args[0] !== "seed" ||
    env.S38_DEMO_FIXTURE !== "1" ||
    env.NODE_ENV !== "development" ||
    env.MONGODB_URI !== isolatedMongo ||
    env.STORAGE_ROOT !== isolatedStorage ||
    env.STORAGE_DRIVER !== "local" ||
    env.PUBLIC_URL !== isolatedOrigin ||
    env.SMTP_HOST
  )
    throw new Error("S38_DEMO_ISOLATION_REQUIRED");
}

export async function assertS38Runtime() {
  assertS38Invocation(process.argv.slice(2), process.env);
  if (
    process.platform !== "linux" ||
    process.cwd() !== "/app" ||
    __dirname !== "/app/server/dist/scripts" ||
    !(await fs.lstat("/.dockerenv")).isFile() ||
    !(await fs.lstat(isolatedStorage)).isDirectory() ||
    (await fs.realpath(isolatedStorage)) !== isolatedStorage
  )
    throw new Error("S38_DEMO_ISOLATION_REQUIRED");
}

export type DemoCredentials = { email: string; password: string };
export function privateCredentials(
  input: string,
  envPassword?: string,
): DemoCredentials {
  let supplied: Record<string, unknown> = {};
  if (input.trim()) {
    try {
      const data: unknown = JSON.parse(input);
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw new Error();
      supplied = data as Record<string, unknown>;
      if (
        !Object.hasOwn(supplied, "email") ||
        Object.keys(supplied).some(
          (key) => key !== "email" && key !== "password",
        )
      )
        throw new Error();
    } catch {
      throw new Error("S38_DEMO_CREDENTIALS_INVALID");
    }
  }
  const hasPassword = Object.hasOwn(supplied, "password");
  const email =
    supplied.email ??
    `s38-demo-${randomBytes(16).toString("hex")}@example.invalid`;
  const password = hasPassword
    ? supplied.password
    : (envPassword ?? randomBytes(32).toString("base64url"));
  if (
    (hasPassword && envPassword !== undefined) ||
    (Object.hasOwn(supplied, "email") && supplied.email == null) ||
    typeof email !== "string" ||
    !/^s38-demo-[a-f0-9]{32}@example\.invalid$/.test(email) ||
    typeof password !== "string" ||
    password.length < 12 ||
    Buffer.byteLength(password) > 128 ||
    /[\p{Cc}\p{Cf}]/u.test(password)
  )
    throw new Error("S38_DEMO_CREDENTIALS_INVALID");
  return { email, password };
}

async function credentialInput() {
  if (process.stdin.isTTY) return ""; // Never prompt for a secret on an echoing terminal.
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += bytes.length;
    if (size > maxCredentialsBytes) {
      bytes.fill(0);
      for (const retained of parts) retained.fill(0);
      throw new Error("S38_DEMO_CREDENTIALS_INVALID");
    }
    parts.push(bytes);
  }
  const joined = Buffer.concat(parts);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(joined);
  } finally {
    for (const part of parts) part.fill(0);
    joined.fill(0);
  }
}

async function main() {
  let errorCode = "S38_DEMO_ISOLATION_REQUIRED";
  try {
    await assertS38Runtime();
    errorCode = "S38_DEMO_CREDENTIALS_INVALID";
    const fromShell = process.env.S38_DEMO_PASSWORD;
    delete process.env.S38_DEMO_PASSWORD;
    const credentials = privateCredentials(await credentialInput(), fromShell);
    errorCode = "S38_DEMO_MEDIA_INVALID";
    const media = await loadDemoMedia(packagedMedia);
    errorCode = "S38_DEMO_SEED_FAILED";
    const { seedFixture } = await import("./s38-demo-seed");
    const result = await seedFixture(credentials, media);
    process.stdout.write(JSON.stringify(result) + "\n");
  } catch {
    // Never send real configuration, raw DB errors, paths, credentials or traces to the launcher.
    process.stderr.write(`${errorCode}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
