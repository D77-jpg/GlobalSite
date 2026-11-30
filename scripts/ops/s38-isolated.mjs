#!/usr/bin/env node
// S38 fixture only. No root Compose/.env, no real services, no destructive cleanup.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  mkdtempSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
const composeFile = fileURLToPath(
  new URL("s38-isolated.compose.yaml", import.meta.url),
);
const project = "globalsite-s38-e2e";
const image = `${project}:local`;
const baseURL = "http://127.0.0.1:5188";
const ownerLabel = "org.globalsite.s38.owner";
const owner = createHash("sha256").update(root).digest("hex").slice(0, 24);
const rootDockerContext = /^(?:npipe:\/\/\/\/\.\/pipe\/|unix:\/\/\/)/;

// An allowlist on purpose: no inherited COMPOSE_*, DOCKER_HOST/CONTEXT,
// app credentials, proxy URLs, DEBUG/NODE_OPTIONS or J1_CRM_URL. Docker still
// uses the user's normal local CLI installation and active desktop context.
const hostNames = new Set([
  "APPDATA",
  "COMMONPROGRAMFILES",
  "COMMONPROGRAMFILES(X86)",
  "COMMONPROGRAMW6432",
  "COMSPEC",
  "HOME",
  "HOMEDRIVE",
  "HOMEPATH",
  "LANG",
  "LC_ALL",
  "LOCALAPPDATA",
  "PATH",
  "PATHEXT",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "SYSTEMDRIVE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "USERPROFILE",
  "WINDIR",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "CI",
]);
const hostEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    hostNames.has(name.toUpperCase()),
  ),
);
const dockerEnv = { ...hostEnv, COMPOSE_DISABLE_ENV_FILE: "1" };
const usage = `Usage: node scripts/ops/s38-isolated.mjs COMMAND
  check       Validate the isolated Compose configuration without starting it
  mongo       Start only the isolated Mongo replica set (no app build)
  build       Build the repo Dockerfile as ${image} (coordinate with other builds)
  up          Start API + Worker + Mongo using the already built image
  ps          Show only the isolated project's services
  logs        Show only the isolated project's recent service logs
  test [--all] [--grep PATTERN] [--grep-invert PATTERN] [--list]
              Run isolated canvas/workspace specs (or all local specs with --all)
  seed        Seed a new private sample with standalone S38_DEMO_EMAIL / S38_DEMO_PASSWORD
  down        Remove only this stack's containers/network; keep all data and images
Playwright origin: ${baseURL} (Mongo uses project DNS, no host Mongo port)
Production Compose/env are never loaded. The runtime network has no external route.
`;

function run(
  executable,
  args,
  { capture = false, env = dockerEnv, input } = {},
) {
  const result = spawnSync(executable, args, {
    cwd: root,
    env,
    encoding: "utf8",
    input,
    stdio:
      input !== undefined
        ? ["pipe", "pipe", "inherit"]
        : capture
          ? ["ignore", "pipe", "inherit"]
          : "inherit",
  });
  if (result.error) throw new Error(`${executable}: ${result.error.message}`);
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    throw new Error(
      `${executable} ${args[0]} failed (${result.signal ?? result.status})`,
    );
  }
  return capture ? result.stdout.trim() : "";
}
const docker = (args) => run("docker", args, { capture: true });

function assertLocalDocker() {
  const [context] = JSON.parse(docker(["context", "inspect"]));
  if (!rootDockerContext.test(context?.Endpoints?.docker?.Host ?? "")) {
    throw new Error(
      "S38 requires a local Docker socket or Docker Desktop named pipe.",
    );
  }
}

const lines = (text) => (text ? text.split(/\r?\n/) : []);
function assertOwner(kind, id) {
  const [resource] = JSON.parse(docker([kind, "inspect", id]));
  if ((resource.Config?.Labels ?? resource.Labels)?.[ownerLabel] !== owner) {
    throw new Error(
      `Refusing to use an unowned S38 ${kind}. Nothing was changed.`,
    );
  }
}

function assertOwnership() {
  for (const id of lines(
    docker([
      "container",
      "ls",
      "-aq",
      "--filter",
      `label=com.docker.compose.project=${project}`,
    ]),
  )) {
    assertOwner("container", id);
  }
  for (const service of ["api", "worker", "mongo", "ingress"]) {
    const name = `${project}-${service}-1`;
    for (const found of lines(
      docker([
        "container",
        "ls",
        "-a",
        "--filter",
        `name=^/${name}$`,
        "--format",
        "{{.Names}}",
      ]),
    )) {
      assertOwner("container", found);
    }
  }
  const devices = [
    ["network", `${project}_default`],
    ["network", `${project}_ingress`],
    ["volume", `${project}_mongo`],
    ["volume", `${project}_storage`],
  ];
  for (const [kind, name] of devices) {
    if (
      lines(
        docker([
          kind,
          "ls",
          "--filter",
          `name=^${name}$`,
          "--format",
          "{{.Name}}",
        ]),
      ).includes(name)
    ) {
      assertOwner(kind, name);
    }
  }
  const hasImage = lines(
    docker([
      "image",
      "ls",
      "--filter",
      `reference=${image}`,
      "--format",
      "{{.Repository}}:{{.Tag}}",
    ]),
  ).includes(image);
  if (hasImage) assertOwner("image", image);
  return hasImage;
}

async function withCompose(callback) {
  // Create only a private temporary env file, from fictional test values. The
  // fixed per-checkout key keeps previous fixture data decryptable on restarts.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "globalsite-s38-e2e-")));
  const envFile = join(dir, "fixture.env");
  const key = createHash("sha256")
    .update(`S38 test-only key:${root}`)
    .digest("base64");
  try {
    writeFileSync(
      envFile,
      `S38_ISOLATED_OWNER=${owner}\nS38_ISOLATED_KEY=${key}\n`,
      { flag: "wx", mode: 0o600 },
    );
    const compose = (args, capture = false) =>
      run(
        "docker",
        [
          "compose",
          "--project-name",
          project,
          "--env-file",
          envFile,
          "--file",
          composeFile,
          ...args,
        ],
        { capture },
      );
    return await callback(compose);
  } finally {
    // Exact generated path only. Never remove a volume, checkout path or project directory.
    unlinkSync(envFile);
    rmdirSync(dir);
  }
}

function playwrightArgs(raw) {
  let all = false;
  const filters = [];
  for (let i = 0; i < raw.length; i++) {
    const arg = raw[i];
    if (arg === "--all") all = true;
    else if (arg === "--list") filters.push(arg);
    else if (["--grep", "--grep-invert"].includes(arg) && raw[i + 1]) {
      filters.push(`${arg}=${raw[++i]}`);
    } else
      throw new Error(
        "Supported test options: --all, --grep PATTERN, --grep-invert PATTERN, --list.",
      );
  }
  return [...(all ? [] : ["s(?:3[89]|4[23])-.*\\.spec\\.ts$"]), ...filters];
}

async function checkApi(compose) {
  const api = compose(["ps", "--status", "running", "-q", "api"], true);
  const worker = compose(["ps", "--status", "running", "-q", "worker"], true);
  const ingress = compose(["ps", "--status", "running", "-q", "ingress"], true);
  if (
    !api ||
    !worker ||
    !ingress ||
    compose(["port", "ingress", "5001"], true) !== "127.0.0.1:5188"
  ) {
    throw new Error(
      "The S38 app and ingress are not running on the reserved loopback port. Run 'up' first.",
    );
  }
  if (
    !(
      await fetch(`${baseURL}/api/v1/health/ready`, {
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      })
    ).ok
  ) {
    throw new Error("The isolated API is not ready.");
  }
}

function assertSeedTopology(compose) {
  const apiId = compose(["ps", "--status", "running", "-q", "api"], true);
  const mongoId = compose(["ps", "--status", "running", "-q", "mongo"], true);
  const ingressId = compose(
    ["ps", "--status", "running", "-q", "ingress"],
    true,
  );
  const workerId = compose(["ps", "--status", "running", "-q", "worker"], true);
  const ids = [apiId, mongoId, ingressId, workerId];
  if (
    !ids.every((id) => /^[a-f0-9]{12,64}$/.test(id)) ||
    new Set(ids).size !== ids.length
  )
    throw new Error("S38 isolation verification failed");
  for (const id of ids) assertOwner("container", id);
  for (const [kind, name] of [
    ["image", image],
    ["network", `${project}_default`],
    ["volume", `${project}_storage`],
    ["volume", `${project}_mongo`],
  ])
    assertOwner(kind, name);
  const [api, mongo] = JSON.parse(
    docker(["container", "inspect", apiId, mongoId]),
  );
  const [network] = JSON.parse(
    docker(["network", "inspect", `${project}_default`]),
  );
  const [builtImage] = JSON.parse(docker(["image", "inspect", image]));
  const matches = (container, service, volume, target) => {
    const labels = container.Config.Labels;
    const names = Object.keys(container.NetworkSettings.Networks);
    const mounts = container.Mounts.filter((m) => m.Type !== "tmpfs");
    return (
      labels["com.docker.compose.project"] === project &&
      labels["com.docker.compose.service"] === service &&
      names.length === 1 &&
      names[0] === `${project}_default` &&
      mounts.length === 1 &&
      mounts[0].Type === "volume" &&
      mounts[0].Name === `${project}_${volume}` &&
      mounts[0].Destination === target &&
      mounts[0].RW
    );
  };
  if (
    api.Image !== builtImage.Id ||
    !matches(api, "api", "storage", "/app/storage") ||
    !matches(mongo, "mongo", "mongo", "/data/db") ||
    network.Internal !== true ||
    !Object.keys(network.Containers ?? {}).every((id) =>
      ids.some((short) => id.startsWith(short)),
    ) ||
    !mongo.NetworkSettings.Networks[`${project}_default`].Aliases?.includes(
      "s38-mongo",
    ) ||
    Object.values(mongo.NetworkSettings.Ports ?? {}).some(
      (mapping) => Array.isArray(mapping) && mapping.length,
    )
  )
    throw new Error("Refusing to seed: S38 runtime topology changed.");
  return apiId;
}

function seedWithCredentials(compose, email, password) {
  if (
    !/^s38-demo-[a-f0-9]{32}@example\.invalid$/.test(email ?? "") ||
    typeof password !== "string" ||
    password.length < 12 ||
    Buffer.byteLength(password) > 128 ||
    /[\p{Cc}\p{Cf}]/u.test(password)
  )
    throw new Error(
      "Set a new synthetic S38_DEMO_EMAIL (s38-demo-<32 lowercase hex>@example.invalid) and separate S38_DEMO_PASSWORD before seeding.",
    );
  const api = assertSeedTopology(compose);
  const output = run(
    "docker",
    [
      "exec",
      "-i",
      "--env",
      "S38_DEMO_FIXTURE=1",
      api,
      "node",
      "server/dist/scripts/s38-demo.js",
      "seed",
    ],
    {
      capture: true,
      input: JSON.stringify({ email, password }),
    },
  );
  const receipt = JSON.parse(output);
  if (!/^[a-f0-9]{24}$/.test(receipt.siteId ?? ""))
    throw new Error("S38 fixture receipt invalid");
  return receipt;
}

async function main() {
  const [command = "--help", ...args] = process.argv.slice(2);
  if (["--help", "help", "-h"].includes(command)) return console.log(usage);
  if (
    ![
      "check",
      "mongo",
      "build",
      "up",
      "ps",
      "logs",
      "test",
      "seed",
      "down",
    ].includes(command) ||
    (command !== "test" && args.length)
  ) {
    throw new Error(usage);
  }
  const testArgs = command === "test" ? playwrightArgs(args) : [];
  function runPlaywright(extraEnv = {}) {
    run(
      process.execPath,
      [
        join(root, "node_modules", "@playwright", "test", "cli.js"),
        "test",
        ...testArgs,
      ],
      {
        env: {
          ...hostEnv,
          E2E_BASE_URL: baseURL,
          S38_E2E_ISOLATED: "1",
          ...extraEnv,
        },
      },
    );
  }
  if (testArgs.includes("--list")) return runPlaywright();
  assertLocalDocker();
  const hasImage = assertOwnership();
  await withCompose(async (compose) => {
    switch (command) {
      case "check":
        compose(["config", "--quiet"]);
        console.log(`${project} config valid; API ${baseURL}; image ${image}.`);
        break;
      case "mongo":
        compose([
          "up",
          "--no-build",
          "--wait",
          "--wait-timeout",
          "120",
          "mongo",
        ]);
        break;
      case "build":
        compose(["build", "api"]);
        assertOwner("image", image);
        break;
      case "up":
        if (!hasImage)
          throw new Error(
            "No isolated app image. Run 'build' first (or 'mongo' for Mongo only).",
          );
        compose(["up", "--no-build", "--wait", "--wait-timeout", "150"]);
        await checkApi(compose);
        console.log(`S38 API ready: ${baseURL}`);
        break;
      case "ps":
        compose(["ps", "--all"]);
        break;
      case "logs":
        compose(["logs", "--tail", "50"]);
        break;
      case "test": {
        await checkApi(compose);
        const email = `s38-demo-${randomBytes(16).toString("hex")}@example.invalid`;
        const password = randomBytes(32).toString("base64url");
        const fixture = seedWithCredentials(compose, email, password);
        // Child-only synthetic credentials; never echoed or written to disk.
        runPlaywright({
          S38_DEMO_EMAIL: email,
          S38_DEMO_PASSWORD: password,
          S38_DEMO_RECEIPT: JSON.stringify(fixture),
        });
        break;
      }
      case "seed": {
        await checkApi(compose);
        const result = seedWithCredentials(
          compose,
          process.env.S38_DEMO_EMAIL,
          process.env.S38_DEMO_PASSWORD,
        );
        console.log(`${baseURL}/sites/${result.siteId}/canvas`);
        break;
      }
      case "down":
        compose(["down"]); // No --volumes, --rmi, --remove-orphans or prune.
        break;
    }
  });
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode ||= 1;
}
