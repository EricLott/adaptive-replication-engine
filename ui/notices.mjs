// Collect license texts for JavaScript modules present in the output, excluding build-only dependencies.
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
const meta = JSON.parse(await readFile("../.build/bundle.json", "utf8"));
const packages = new Map();
for (const out of Object.values(meta.outputs)) {
  for (const [name, details] of Object.entries(out.inputs)) {
    if (!details.bytesInOutput || !name.includes("node_modules/")) continue;
    const prefix = name.slice(0, name.lastIndexOf("node_modules/") + 13);
    const relative = name.slice(prefix.length).split("/");
    const directory = prefix + relative.slice(0, relative[0].startsWith("@") ? 2 : 1).join("/");
    packages.set(directory, null);
  }
}
const blocks = new Map();
const missing = [];
for (const folder of [...packages.keys()].sort()) {
  const p = JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"));
  const label = p.name + " " + p.version + " (" + p.license + ")";
  const files = (await readdir(folder)).filter((f) => /^(LICEN[CS]E|NOTICE|COPYING)([-_\.].*)?$/i.test(f));
  let text = "";
  for (const name of files) text += (await readFile(path.join(folder, name), "utf8")).trim() + "\n";
  if (!text) {
    const supplemental = "../LICENSES/npm-" + p.name.replace("/", "-") + ".txt";
    try {
      text = (await readFile(supplemental, "utf8")).trim() + "\n";
    } catch {
      missing.push({ folder, label, repository: p.repository });
      continue;
    }
  }
  if (!blocks.has(text)) blocks.set(text, []);
  blocks.get(text).push(label);
}
if (missing.length) {
  console.error(missing);
  process.exitCode = 1;
} else {
  await mkdir("../LICENSES", { recursive: true });
  const sections = [...blocks].map(([body, labels]) => labels.join("\n") + "\n\n" + body);
  await writeFile("../LICENSES/Desktop-JavaScript.txt", sections.join("\n" + "=".repeat(72) + "\n\n"));
  console.log("Collected notices for " + packages.size + " JavaScript packages.");
}
