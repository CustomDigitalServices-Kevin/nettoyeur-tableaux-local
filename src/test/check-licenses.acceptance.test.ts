import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { classify, inspectLicenses, missingNotices } from "../../scripts/check-licenses.mjs";

it.each([
  "MPL-1.1",
  "MPL-2.0",
  "(MIT OR MPL-2.0)",
  "LGPL-2.1-only",
  "GPL-3.0",
  "AGPL-3.0",
  "SSPL-1.0",
  "EUPL-1.2",
  "CC-BY-SA-4.0",
  "CC-BY-NC-4.0",
  undefined,
])("A-LIC-1 blocks production license %s even for a nested dependency", (license) => {
  const nested = "node_modules/parent/node_modules/child";
  const report = classify({
    "node_modules/parent": { version: "1", license: "MIT" },
    [nested]: { version: "2", license },
    "node_modules/tool": { version: "3", license, dev: true },
  });
  expect(report.violations).toHaveLength(1);
  expect(report.violations[0]).toContain(nested);
  expect(report.development[0]).toContain("node_modules/tool");
});

it("checks installed production packages against the lockfile", () => {
  const report = inspectLicenses(process.cwd());
  expect(report.violations).toEqual([]);
  expect(report.production).toContain("node_modules/xlsx@0.20.3 (Apache-2.0)");
  expect(report.development.some((path) => path.startsWith("node_modules/vitest@"))).toBe(true);
  expect(() => classify({})).toThrow("No production dependencies");
});

it("A-LIC-1 requires a notice with the name and version of each production package", () => {
  const packages = {
    "node_modules/a": { version: "1.0.0" },
    "node_modules/a/node_modules/b": { version: "2.0.0" },
    "node_modules/tool": { version: "3.0.0", dev: true },
  };
  expect(missingNotices(packages, "a 1.0.0\nb 1.9.9")).toEqual(["b 2.0.0"]);
  expect(missingNotices(packages, "a 1.0.0\nb 2.0.0")).toEqual([]);
});

it("A-LIC-1 executes the license CLI in a separate process", () => {
  const cli = spawnSync(process.execPath, ["scripts/check-licenses.mjs"], { encoding: "utf8" });
  expect(cli.status).toBe(0);
  expect(cli.stdout).toContain("Production dependencies");
  expect(cli.stdout).toContain("node_modules/xlsx@0.20.3");
});
