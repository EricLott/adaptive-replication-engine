import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const dist = process.argv.includes("--pages") ? "../.build/pages-dist" : "../web/dist";
await mkdir(dist, { recursive: true });
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["web/start.tsx"],
  bundle: true,
  outfile: dist + "/app.js",
  jsx: "automatic",
  minify: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  legalComments: "external",
  define: {
    "process.env.NODE_ENV": '"production"',
    __ARE_STATIC__: process.argv.includes("--pages") ? "true" : "false",
  },
});
await copyFile("web/index.html", dist + "/index.html");
await copyFile("../branding/adaptive.svg", dist + "/adaptive.svg");
console.log("Built browser app.");
