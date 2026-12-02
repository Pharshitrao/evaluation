import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const subcommand = process.argv[2] || "dev";
const extraArgs = process.argv.slice(3);

function canLoadNativeSwc() {
  if (process.platform !== "win32") return true;
  try {
    require("@next/swc-win32-x64-msvc");
    return true;
  } catch {
    return false;
  }
}

const nextBin = require.resolve("next/dist/bin/next");
const env = { ...process.env };
const args = [nextBin, subcommand, ...extraArgs];

if (!canLoadNativeSwc()) {
  const wasmDir = path.dirname(require.resolve("@next/swc-wasm-nodejs/package.json"));
  env.NEXT_TEST_WASM_DIR = wasmDir;
  if ((subcommand === "dev" || subcommand === "build") && !extraArgs.includes("--webpack")) {
    args.push("--webpack");
  }
} else if (process.platform === "win32" && subcommand === "build" && !extraArgs.includes("--webpack")) {
  args.push("--webpack");
}

const child = spawn(process.execPath, args, {
  stdio: "inherit",
  env,
});

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
