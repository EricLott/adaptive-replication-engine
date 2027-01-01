// This loader can only retrieve one pinned edition and the associated program as text.
// Headers and row count are from the deposit. No participant rows enter the prompt.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import study from "./study.json" with { type: "json" };
export { study };

async function document(url, hash, directory, signal, fetchImpl) {
  let bytes;
  if (directory) {
    bytes = await readFile(join(directory, new URL(url).pathname.split("/").pop()), { signal });
  } else {
    const res = await fetchImpl(url, { redirect: "error", signal });
    if (!res.ok || !res.body) throw Error("Archive unavailable");
    const chunks = [];
    let n = 0;
    for await (const chunk of res.body) {
      n += chunk.length;
      if (n > 400000) throw Error("Oversized document");
      chunks.push(chunk);
    }
    bytes = Buffer.concat(chunks);
  }
  if (createHash("sha256").update(bytes).digest("hex") !== hash) throw Error("Source mismatch");
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

// Only called on the checksum-verified JATS edition. Keep the abstract, full body,
// captions and table cells in their original order. Never resolve DTDs or links.
export function extractArticle(xml) {
  const parts = ["article-title", "abstract", "body"].map(tag => {
    const found = xml.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">"));
    if (!found) throw Error("Missing article section");
    return found[1];
  });
  const entities = { lt:"<", gt:">", quot:'"', apos:"'", amp:"&" };
  return parts.map(part => part
    .replace(/<!--[\s\S]*?-->/g,"")
    .replace(/<\/(?:title|p|tr|label|sec|caption|fig|list-item)>/g,"\n")
    .replace(/<\/(?:th|td)>/g," | ")
    .replace(/<[^>]+>/g,"")
    .replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, name) =>
      name.startsWith("#") ? String.fromCodePoint(Number(name.slice(1).replace(/^x/,"0x"))) : entities[name])
    .split("\n").map(s=>s.replace(/\s+/g," ").trim()).filter(Boolean).join("\n")
  ).join("\n\n");
}

export async function loadSource({directory,signal,fetchImpl=fetch}={}) {
  const timeout = AbortSignal.timeout(18000);
  const deadline = signal ? AbortSignal.any([timeout,signal]) : timeout;
  const [xml, code] = await Promise.all([
    document(study.xml,study.hash,directory,deadline,fetchImpl),
    document(study.code,study.codeHash,directory,deadline,fetchImpl)
  ]);
  return {paper:extractArticle(xml),code:code.replace(/\r\n/g,"\n"),columns:[...study.columns],rows:study.rows};
}
