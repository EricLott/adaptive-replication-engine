import { build } from "esbuild";
import { readFile, mkdir, cp, writeFile, copyFile } from "node:fs/promises";
import { Resvg } from "@resvg/resvg-js";
import pngToIco from "png-to-ico";

await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
await copyFile("../branding/adaptive.svg", "dist/adaptive.svg");
const mark = await readFile("../branding/adaptive.svg");
const pngs = [16, 24, 32, 48, 64, 128, 256].map((width) =>
  new Resvg(mark, { fitTo: { mode: "width", value: width } }).render().asPng(),
);
await writeFile("../branding/adaptive.ico", await pngToIco(pngs));
const result = await build({
  entryPoints: ["src/app.tsx"],
  outfile: "dist/app.js",
  format: "esm",
  target: "chrome118",
  platform: "browser",
  bundle: true,
  jsx: "automatic",
  minify: true,
  legalComments: "external",
  metafile: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
await mkdir("../.build", { recursive: true });
await writeFile("../.build/bundle.json", JSON.stringify(result.metafile));
console.log("Built local desktop assets.");
