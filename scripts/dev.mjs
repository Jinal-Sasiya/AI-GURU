import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const frontendDir = path.join(rootDir, "frontend");
const backendDir = path.join(rootDir, "backend");

const isWindows = process.platform === "win32";

const COLORS = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
};

function colorize(text, color) {
  if (!process.stdout.isTTY) {
    return text;
  }
  return `${color}${text}${COLORS.reset}`;
}

function resolveBackendPython() {
  const candidates = isWindows
    ? [
        path.join(backendDir, ".venv", "Scripts", "python.exe"),
        "python",
      ]
    : [
        path.join(backendDir, ".venv", "bin", "python"),
        "python3",
        "python",
      ];

  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate) || existsSync(candidate)) {
      return candidate;
    }
  }

  return isWindows ? "python" : "python3";
}

function resolveNpmLaunch() {
  if (!isWindows) {
    return { command: "npm", args: ["run", "dev", "--", "--port", "3000"] };
  }

  const npmCliJs = path.join(
    path.dirname(process.execPath),
    "node_modules",
    "npm",
    "bin",
    "npm-cli.js",
  );

  if (existsSync(npmCliJs)) {
    return {
      command: process.execPath,
      args: [npmCliJs, "run", "dev", "--", "--port", "3000"],
    };
  }

  const adjacentNpm = path.join(path.dirname(process.execPath), "npm.cmd");
  const npmCmd = existsSync(adjacentNpm) ? adjacentNpm : "npm.cmd";
  return {
    command: "cmd.exe",
    args: ["/d", "/c", `"${npmCmd}" run dev -- --port 3000`],
    windowsVerbatimArguments: true,
  };
}

function attachPrefixedOutput(stream, prefix, color, writer) {
  if (!stream) {
    return;
  }

  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const tag = colorize(`[${prefix}]`, color);
    writer(`${tag} ${line}\n`);
  });
}

function killProcessTree(child, signal = "SIGTERM") {
  if (!child || child.exitCode !== null || child.pid == null) {
    return;
  }

  if (isWindows) {
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } catch {
      // Process may have already exited before taskkill ran.
    }
    return;
  }

  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Process already exited.
    }
  }
}

function validateEnvironment() {
  if (!existsSync(frontendDir) || !existsSync(path.join(frontendDir, "package.json"))) {
    console.error(
      colorize("Error: frontend/package.json was not found.", COLORS.red),
    );
    process.exit(1);
  }

  if (!existsSync(path.join(frontendDir, "node_modules"))) {
    console.error(
      colorize(
        "Error: frontend/node_modules is missing. Run 'npm install' inside frontend/ first.",
        COLORS.red,
      ),
    );
    process.exit(1);
  }

  if (!existsSync(backendDir) || !existsSync(path.join(backendDir, "app", "main.py"))) {
    console.error(
      colorize("Error: backend/app/main.py was not found.", COLORS.red),
    );
    process.exit(1);
  }
}

function printStartupBanner() {
  const divider = colorize("==================================================", COLORS.dim);
  console.log("");
  console.log(divider);
  console.log(colorize("  AI Guru - Development Environment", COLORS.bold));
  console.log(divider);
  console.log(`  ${colorize("Frontend (Next.js):", COLORS.magenta)} http://localhost:3000`);
  console.log(`  ${colorize("Backend  (FastAPI):", COLORS.cyan)} http://127.0.0.1:8000`);
  console.log(`  ${colorize("Health   (FastAPI):", COLORS.cyan)} http://127.0.0.1:8000/health`);
  console.log(divider);
  console.log(colorize("  Starting both servers... Press Ctrl+C to stop.", COLORS.yellow));
  console.log("");
}

validateEnvironment();
printStartupBanner();

const pythonBin = resolveBackendPython();
const npmLaunch = resolveNpmLaunch();

const backendChild = spawn(
  pythonBin,
  [
    "-m",
    "uvicorn",
    "app.main:app",
    "--reload",
    "--host",
    "127.0.0.1",
    "--port",
    "8000",
  ],
  {
    cwd: backendDir,
    detached: !isWindows,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PYTHONUNBUFFERED: "1",
    },
  },
);

const frontendChild = spawn(
  npmLaunch.command,
  npmLaunch.args,
  {
    cwd: frontendDir,
    detached: !isWindows,
    windowsVerbatimArguments: Boolean(npmLaunch.windowsVerbatimArguments),
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: "3000",
    },
  },
);

const children = [
  { name: "backend", process: backendChild, color: COLORS.cyan },
  { name: "frontend", process: frontendChild, color: COLORS.magenta },
];

for (const entry of children) {
  attachPrefixedOutput(
    entry.process.stdout,
    entry.name,
    entry.color,
    (msg) => process.stdout.write(msg),
  );
  attachPrefixedOutput(
    entry.process.stderr,
    entry.name,
    entry.color,
    (msg) => process.stderr.write(msg),
  );
}

let isShuttingDown = false;
let shutdownExitCode = 0;

function stopAll(reason, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  shutdownExitCode = exitCode;

  console.log("");
  console.log(
    colorize(`Stopping AI Guru servers (${reason})...`, COLORS.yellow),
  );

  for (const entry of children) {
    killProcessTree(entry.process, "SIGTERM");
  }

  const forceTimer = setTimeout(() => {
    for (const entry of children) {
      killProcessTree(entry.process, "SIGKILL");
    }
    console.log(colorize("All development servers stopped.", COLORS.green));
    process.exit(shutdownExitCode);
  }, 2000);

  forceTimer.unref();

  const checkExit = setInterval(() => {
    const allExited = children.every(
      (entry) => entry.process.exitCode !== null || entry.process.killed,
    );
    if (allExited) {
      clearInterval(checkExit);
      clearTimeout(forceTimer);
      console.log(colorize("All development servers stopped.", COLORS.green));
      process.exit(shutdownExitCode);
    }
  }, 100);
}

for (const entry of children) {
  entry.process.on("error", (err) => {
    console.error(
      colorize(
        `[${entry.name}] Failed to start: ${err.message}`,
        COLORS.red,
      ),
    );
    stopAll(`${entry.name} failed to start`, 1);
  });

  entry.process.on("exit", (code, signal) => {
    if (!isShuttingDown) {
      const detail = signal ? `signal ${signal}` : `code ${code ?? 0}`;
      console.error(
        colorize(
          `[${entry.name}] Exited unexpectedly (${detail}).`,
          COLORS.red,
        ),
      );
      stopAll(`${entry.name} exited`, code && code !== 0 ? code : 1);
    }
  });
}

process.on("SIGINT", () => stopAll("SIGINT", 0));
process.on("SIGTERM", () => stopAll("SIGTERM", 0));
process.on("SIGBREAK", () => stopAll("SIGBREAK", 0));
process.on("SIGHUP", () => stopAll("SIGHUP", 0));
