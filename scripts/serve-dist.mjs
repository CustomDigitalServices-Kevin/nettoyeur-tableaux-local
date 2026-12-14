import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const base = "/outils/nettoyeur-tableaux/app/";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

function resource(url) {
  const path = new URL(url, "http://127.0.0.1").pathname;
  if (!path.startsWith(base)) throw Error("Wrong base");
  const file = path.slice(base.length) || "index.html";
  if (!file.split("/").every((part) => /^[a-z0-9_-][a-z0-9._-]*$/i.test(part))) {
    throw Error("Invalid file path");
  }
  return join(root, file);
}

const server = createServer((request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405).end();
    return;
  }
  void (async () => {
    try {
      const file = resource(request.url);
      const data = await readFile(file);
      response
        .writeHead(200, {
          "Content-Type": mime[extname(file)] ?? "application/octet-stream",
          "Content-Length": data.length,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        })
        .end(request.method === "HEAD" ? undefined : data);
    } catch {
      response.writeHead(404).end("Not found");
    }
  })();
});

server.listen(4173, "127.0.0.1");
