import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionDirectory = path.join(projectRoot, "dist", "chrome");
const releaseDirectory = path.join(projectRoot, "release");
const manifest = JSON.parse(
  await fs.readFile(path.join(extensionDirectory, "manifest.json"), "utf8"),
);
const archivePath = path.join(
  releaseDirectory,
  `lakotone-eq-${manifest.version}.zip`,
);

await fs.mkdir(releaseDirectory, { recursive: true });
await fs.rm(archivePath, { force: true });

if (process.platform === "win32") {
  const quote = (value) => `'${value.replaceAll("'", "''")}'`;
  const command = [
    `$source = ${quote(path.join(extensionDirectory, "*"))}`,
    `$destination = ${quote(archivePath)}`,
    "Compress-Archive -Path $source -DestinationPath $destination -CompressionLevel Optimal",
  ].join("; ");
  run("powershell.exe", ["-NoProfile", "-Command", command]);
} else {
  run("zip", ["-q", "-r", archivePath, "."], extensionDirectory);
}

console.log(`Chrome Web Store package created: ${archivePath}`);

function run(command, args, cwd = projectRoot) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`);
  }
}
