// Generate a small archived receipt only after the run and independent replay pass.
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import { runStudy } from "../verify-study.mjs";
import { hashText } from "./common.mjs";

if (!process.argv[2]) throw new Error("Supply the path to the Adaptive CLI.");
const { report, ...receipt } = await runStudy({ cli: resolve(process.argv[2]) });
await writeFile(new URL("./receipt.json", import.meta.url), JSON.stringify(receipt, null, 2) + "\n");
console.log("Pin this receipt digest in static.mjs after independent review.");
console.log(await hashText(JSON.stringify(receipt)));
