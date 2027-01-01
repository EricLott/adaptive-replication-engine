import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const paperUrl = "https://carmenreinhart.com/wp-content/uploads/2020/02/growth_in_time_debt_aer.pdf";
export const paperHash = "1462ea26946840de720142025a3d9a5b71e74d25341b606e1204a12c270312c9";
export const tableHash = "dcfe4d28bff930090e55435d0f47e1bcb7aa80605689b691a86340623c46cb62";
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

// The browser cannot supply a URL or a pathname. Accept only this published edition.
export async function readPaper({ file, signal, fetchImpl = fetch } = {}) {
  let bytes;
  if (file) {
    bytes = await readFile(file, { signal });
  } else {
    const timeout = AbortSignal.timeout(18000);
    const response = await fetchImpl(paperUrl, {
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { Accept: "application/pdf" },
    });
    if (!response.ok || !response.body) throw new Error("Paper unavailable");
    let size = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 266143) throw new Error("Unexpected paper size");
      chunks.push(chunk);
    }
    bytes = Buffer.concat(chunks);
  }
  if (sha(bytes) !== paperHash) throw new Error("Paper digest does not match the published edition");
  return bytes;
}

export async function readTable(cli) {
  const assets = join(dirname(cli), "examples", "debt", "files");
  const bytes = await readFile(join(assets, "countries.csv"));
  if (
    sha(bytes) !== tableHash ||
    sha(await readFile(join(assets, "range.csv"))) !==
      "34c0f1cd2cfcf60499b0a9ef2f908d8ae4ba6528f4e03fd5225f0730d914c147" ||
    sha(await readFile(join(assets, "check_range.py"))) !==
      "87d2d7c2aca45e80fe8729ea2d98824583e17406ea8bf5871f9c32a5acb16a68"
  )
    throw new Error("The installed debt case differs from the reviewed 0.1.1 package.");
  const table = bytes.toString("utf8");
  const rows = table
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const [index, country, count, mean] = line.split(",");
      return { row: Number(index), country, years: Number(count), mean };
    });
  return { table, rows };
}
