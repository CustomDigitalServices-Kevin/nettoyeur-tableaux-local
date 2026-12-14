import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const allowed = new Set(["MIT", "Apache-2.0", "ISC", "0BSD", "BSD-2-Clause", "BSD-3-Clause"]);

// Reject unknown licenses and compound expressions until explicitly reviewed.
export function classify(packages) {
  const production = [];
  const development = [];
  const violations = [];
  for (const [path, metadata] of Object.entries(packages)) {
    if (!path) continue;
    const { license, version, dev } = metadata;
    const label = path + "@" + version + " (" + (license ?? "UNKNOWN") + ")";
    if (dev) development.push(label);
    else {
      production.push(label);
      if (!allowed.has(license)) violations.push(label);
    }
  }
  if (!production.length) throw Error("No production dependencies in lockfile");
  return { production, development, violations };
}

export function missingNotices(packages, notices) {
  const labels = new Set(notices.split("\n").map((line) => line.replace(/\r$/, "")));
  const missing = [];
  for (const [path, metadata] of Object.entries(packages)) {
    if (!path || metadata.dev) continue;
    const name = path.split("node_modules/").at(-1);
    const label = name + " " + metadata.version;
    if (!labels.has(label)) missing.push(label);
  }
  return missing;
}

export function inspectLicenses(root) {
  const read = (file) => JSON.parse(readFileSync(join(root, file), "utf8"));
  const { packages } = read("package-lock.json");
  const report = classify(packages);
  const notices = readFileSync(join(root, "THIRD-PARTY-LICENSES.txt"), "utf8");
  for (const name of missingNotices(packages, notices)) {
    report.violations.push("Missing third-party notice for " + name);
  }
  for (const [path, metadata] of Object.entries(packages)) {
    if (!path || metadata.dev) continue;
    const manifest = read(join(path, "package.json"));
    if (manifest.license !== metadata.license || manifest.version !== metadata.version) {
      report.violations.push("Installed metadata differs from lockfile for " + path);
    }
  }
  return report;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const root = process.env.LICENSE_CHECK_ROOT ?? fileURLToPath(new URL("../", import.meta.url));
  const { production, development, violations } = inspectLicenses(root);
  console.log("Development dependencies (report only)\n" + development.join("\n"));
  console.log("Production dependencies\n" + production.join("\n"));
  if (violations.length) {
    console.error("Disallowed production dependencies\n" + violations.join("\n"));
    process.exitCode = 1;
  }
}
