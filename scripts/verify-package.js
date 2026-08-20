const fs = require("node:fs");
const path = require("node:path");

const roots = [
  path.join(__dirname, "..", "out"),
  path.join(__dirname, "..", "out", "make"),
  path.join(__dirname, "..", "out", "package"),
];
const packageDirs = roots.flatMap((root) => {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("router-launcher-"))
    .map((entry) => path.join(root, entry.name));
});

if (packageDirs.length === 0) {
  console.log("No inspectable Forge directory artifact found; package command completed without a directory output.");
  process.exit(0);
}

for (const packageRoot of packageDirs) {
  const rendererPaths = [
    path.join(packageRoot, "resources", "app", "app"),
    path.join(packageRoot, "resources", "app"),
  ];
  const rendererRoot = rendererPaths.find((candidate) => fs.existsSync(path.join(candidate, "index.html")));
  if (!rendererRoot) throw new Error(`Missing packaged renderer entrypoint in ${packageRoot}`);
  for (const asset of ["index.html", "base.css", "docker_manager.css"]) {
    if (!fs.existsSync(path.join(rendererRoot, asset))) {
      throw new Error(`Missing packaged renderer asset: ${asset}`);
    }
  }
}

console.log(`Verified renderer assets in ${packageDirs.length} packaged application(s).`);
