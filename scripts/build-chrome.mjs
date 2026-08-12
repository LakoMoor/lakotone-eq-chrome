import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { minify as minifyHtml } from "html-minifier-terser";
import { minify as minifyJavaScript } from "terser";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDirectory = path.join(projectRoot, "src");
const outputDirectory = path.join(projectRoot, "dist", "chrome");

await createCleanOutputDirectory();
await buildJavaScript();
await buildStylesheet();
await buildHtmlFiles();
await buildManifest();
await copyStaticAssets();
await copyLegalDocuments();
await verifyProductionBuild();

async function createCleanOutputDirectory() {
  const expectedParent = `${path.join(projectRoot, "dist")}${path.sep}`;
  if (!outputDirectory.startsWith(expectedParent)) {
    throw new Error(`Unsafe output directory: ${outputDirectory}`);
  }
  await fs.rm(outputDirectory, { recursive: true, force: true });
  await fs.mkdir(outputDirectory, { recursive: true });
}

async function buildJavaScript() {
  const entryPoints = ["popup.js", "bg.js", "offscreen.js", "smart-tune-model.js"].map((file) =>
    path.join(sourceDirectory, file),
  );

  await esbuild.build({
    entryPoints,
    outdir: outputDirectory,
    bundle: true,
    minify: true,
    sourcemap: false,
    legalComments: "none",
    target: "chrome116",
    format: "iife",
    entryNames: "[name]",
    logLevel: "silent",
  });

  for (const fileName of ["popup.js", "bg.js", "offscreen.js", "smart-tune-model.js"]) {
    const filePath = path.join(outputDirectory, fileName);
    const bundledCode = await fs.readFile(filePath, "utf8");
    const result = await minifyJavaScript(bundledCode, {
      compress: {
        passes: 3,
        drop_console: true,
        drop_debugger: true,
      },
      mangle: {
        toplevel: true,
      },
      format: {
        comments: false,
        ascii_only: true,
        beautify: false,
        semicolons: false,
      },
      sourceMap: false,
    });
    if (!result.code) throw new Error(`Terser produced no output for ${fileName}`);
    await fs.writeFile(filePath, result.code);
  }
}

async function buildStylesheet() {
  const source = await fs.readFile(path.join(sourceDirectory, "popup.css"), "utf8");
  const result = await esbuild.transform(source, {
    loader: "css",
    minify: true,
    legalComments: "none",
  });
  await fs.writeFile(path.join(outputDirectory, "popup.css"), result.code);
}

async function buildHtmlFiles() {
  for (const fileName of ["popup.html", "offscreen.html"]) {
    const source = await fs.readFile(path.join(sourceDirectory, fileName), "utf8");
    const output = await minifyHtml(source, {
      collapseWhitespace: true,
      conservativeCollapse: false,
      removeComments: true,
      removeRedundantAttributes: true,
      removeScriptTypeAttributes: true,
      removeStyleLinkTypeAttributes: true,
      sortAttributes: true,
      sortClassName: true,
      useShortDoctype: true,
    });
    await fs.writeFile(path.join(outputDirectory, fileName), output);
  }
}

async function buildManifest() {
  const manifest = JSON.parse(
    await fs.readFile(path.join(sourceDirectory, "manifest.json"), "utf8"),
  );
  await fs.writeFile(
    path.join(outputDirectory, "manifest.json"),
    JSON.stringify(manifest),
  );
}

async function copyStaticAssets() {
  const entries = await fs.readdir(sourceDirectory, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !/\.(png|svg)$/i.test(entry.name)) continue;
    await fs.copyFile(
      path.join(sourceDirectory, entry.name),
      path.join(outputDirectory, entry.name),
    );
  }
}

async function copyLegalDocuments() {
  for (const fileName of ["LICENSE", "NOTICE.md"]) {
    await fs.copyFile(
      path.join(projectRoot, fileName),
      path.join(outputDirectory, fileName),
    );
  }
}

async function verifyProductionBuild() {
  const manifest = JSON.parse(
    await fs.readFile(path.join(outputDirectory, "manifest.json"), "utf8"),
  );
  const requiredFiles = new Set([
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    "offscreen.html",
    "offscreen.js",
    "smart-tune-model.js",
    "popup.css",
    "LICENSE",
    "NOTICE.md",
  ]);

  for (const relativePath of requiredFiles) {
    await fs.access(path.join(outputDirectory, relativePath));
  }

  const forbiddenReadableNames = [
    "initializePopup",
    "renderEqualizer",
    "createAudioEngine",
    "ensureOffscreenDocument",
    "startCurrentTabCapture",
  ];
  const sizes = [];

  for (const fileName of ["popup.js", "bg.js", "offscreen.js", "smart-tune-model.js"]) {
    const filePath = path.join(outputDirectory, fileName);
    const code = await fs.readFile(filePath, "utf8");
    new Function(code);
    for (const readableName of forbiddenReadableNames) {
      if (code.includes(readableName)) {
        throw new Error(`${fileName} still contains readable symbol: ${readableName}`);
      }
    }
    sizes.push(`${fileName}: ${(Buffer.byteLength(code) / 1024).toFixed(1)} KiB`);
  }

  const outputFiles = await fs.readdir(outputDirectory);
  if (outputFiles.some((file) => file.endsWith(".map"))) {
    throw new Error("Production build must not contain source maps.");
  }

  console.log(`Production Chrome extension created: ${outputDirectory}`);
  console.log(sizes.join("\n"));
}
