#!/usr/bin/env node
// Usage:
//   fault-decoder CFSR=0x00008200 HFSR=0x40000000 BFAR=0x00000010
//   fault-decoder < dump.txt            (GDB / OpenOCD output, or the output of firmware/fault_dump.c)
//   fault-decoder --json < dump.txt
import { readFileSync } from "node:fs";
import { decode, report } from "../src/decoder.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const rest = args.filter((a) => a !== "--json");
if (rest.includes("-h") || rest.includes("--help")) {
  console.log(readFileSync(new URL(import.meta.url)).toString().split("\n").slice(1, 5).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(0);
}
const text = rest.length ? rest.join("\n") : readFileSync(0, "utf8");
const d = decode(text);
if (json) {
  const { input, ...out } = d;
  console.log(JSON.stringify({ ...out, input }, (k, v) => (typeof v === "number" && k !== "bit" ? "0x" + (v >>> 0).toString(16).padStart(8, "0") : v), 2));
} else {
  console.log(report(d));
}
process.exit(d.faults.some((f) => !f.flag) ? 1 : 0);
