import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { checkBuild, checkSlug } from "../../scripts/check-build.mjs";

const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`;
const script = '<script type="module" src="./assets/index.js"></script>';

function distribution() {
  return new Map([
    ["index.html", csp + script],
    ["assets/index.js", "export default 1"],
    ["THIRD-PARTY-LICENSES.txt", "MIT"],
  ]);
}

it("A-SLUG-1 checks the authored repository and distribution", () => {
  checkSlug(process.cwd());
  const files = distribution();
  checkBuild(files, "MIT");
  files.set("assets/index.js", ["excel", "cleaner"].join("-"));
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow("contains");
});

it.each(["sw.js", "registerSW", "manifest.webmanifest", "serviceWorker", "\u2013", "\u2014"])(
  "blocks a forbidden file name or bundle fragment %s",
  (token) => {
    const files = distribution();
    files.set("assets/index.js", token);
    expect(() => {
      checkBuild(files, "MIT");
    }).toThrow("contains");
    files.set("assets/index.js", "export default 1");
    files.set("assets/" + token, "");
    expect(() => {
      checkBuild(files, "MIT");
    }).toThrow("contains");
  },
);

it("requires a complete distribution with identical notices", () => {
  const files = distribution();
  expect(() => {
    checkBuild(files, "Apache-2.0");
  }).toThrow("stale");
  files.delete("THIRD-PARTY-LICENSES.txt");
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow("Missing");
});

it("ES17 rejects an empty shell or a missing CSP", () => {
  const files = distribution();
  files.delete("assets/index.js");
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow("JavaScript");
  files.set("assets/index.js", "export default 1");
  files.set("index.html", "<html></html>");
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow("CSP");
});

it.each(["\\u2014", "\\u2013", "\\x73erviceWorker"])("ES17 decodes %s in assets", (text) => {
  const files = distribution();
  files.set("assets/index.js", text);
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow("contains");
});

it("ES17 executes the CLI on a distribution with an escaped dash", () => {
  mkdirSync("acceptance-out", { recursive: true });
  const cwd = mkdtempSync(resolve("acceptance-out/build-"));
  try {
    mkdirSync(join(cwd, "dist/assets"), { recursive: true });
    const files = distribution();
    files.set("assets/index.js", "\\u2014");
    for (const [file, text] of files) writeFileSync(join(cwd, "dist", file), text);
    writeFileSync(join(cwd, "THIRD-PARTY-LICENSES.txt"), "MIT");
    const cli = spawnSync(process.execPath, [resolve("scripts/check-build.mjs")], {
      cwd,
      encoding: "utf8",
    });
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain("assets/index.js contains");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

it.each([
  ["<!-- " + csp + " -->" + script, "app()", "CSP"],
  [csp + script, " \t\n", "JavaScript"],
  [csp + script, "\u202f\ufeff", "JavaScript"],
  [csp, "app()", "JavaScript"],
  [csp + "<!-- " + script + " -->", "app()", "JavaScript"],
  [csp + script.replace("index", "missing"), "app()", "JavaScript"],
])("R11 rejects commented CSP and unusable entry scripts in %s", (html, js, diagnostic) => {
  const files = distribution();
  files.set("index.html", html);
  files.set("assets/index.js", js);
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow(diagnostic);
});

it("R11 rejects an escaped Unicode code point in braces", () => {
  const files = distribution();
  files.set("assets/index.js", 'export const label = "\\u{2014}";');
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow("contains");
  files.set("assets/index.js", 'export const label = "\\u{0002014}";');
  expect(() => {
    checkBuild(files, "MIT");
  }).toThrow("contains");
});

const reversal = '"\\\\u2013":"\\\\x96","\\\\u2014":"\\\\x97"';
const alphabet = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ\u2018\u2019\u201c\u201d•\\u2013\\u2014˜™š›œžŸ";
const decoder = 'new TextDecoder("latin1").decode(e).replace(/[' + alphabet + "]/g,fn)";
const library = 's.version="0.20.3";var m={' + reversal + "};" + decoder + ";";

it("N9 allows exactly four code page dashes per SheetJS copy", () => {
  const files = distribution();
  for (const copies of [1, 2]) {
    files.set("assets/index.js", library.repeat(copies));
    checkBuild(files, "MIT");
  }
  for (const extra of ['"a\\u2014b"', reversal, decoder, 's.version="0.20.3";']) {
    files.set("assets/index.js", library + extra);
    expect(() => {
      checkBuild(files, "MIT");
    }).toThrow();
  }
});

it("N9 rejects unrelated reversal tables and altered character classes", () => {
  const files = distribution();
  for (const text of [library.replace("x96", "x95"), library.replace("€", "A"), reversal]) {
    files.set("assets/index.js", text);
    expect(() => {
      checkBuild(files, "MIT");
    }).toThrow();
  }
});
