import { decode, hex } from "./src/decoder.js";

const EXAMPLES = {
  null: `CFSR=0x00008200
HFSR=0x40000000
BFAR=0x00000010
EXC_RETURN=0xFFFFFFF9
0x2001ffd8: 0x00000000 0x00000001 0x20000400 0x00000000
0x2001ffe8: 0x00000000 0x080012a5 0x08001234 0x21000000`,
  imprecise: `CFSR=0x00000400
HFSR=0x40000000
BFAR=0xE000ED38
EXC_RETURN=0xFFFFFFFD
R0=0x40013800 R1=0x00000041 R2=0x00000000 R3=0x00000001
R12=0x00000000 LR=0x08000E9B PC=0x08000F16 xPSR=0x21000000`,
  nocp: `CFSR=0x00080000
HFSR=0x40000000
EXC_RETURN=0xFFFFFFF9
R0=0x3F800000 R1=0x00000000 R2=0x20000010 R3=0x00000000
R12=0x00000000 LR=0x08000331 PC=0x080003A0 xPSR=0x01000000`,
  thumb: `CFSR=0x00020000
HFSR=0x40000000
EXC_RETURN=0xFFFFFFF9
R0=0x20020000 R1=0x08008000 R2=0x00000000 R3=0x08008000
R12=0x00000000 LR=0x080001F7 PC=0x08008000 xPSR=0x00000000`,
  stkof: `CFSR=0x00100000
HFSR=0x40000000
EXC_RETURN=0xFFFFFFBC
R0=0x20003F10 R1=0x00000400 R2=0x00000000 R3=0x00000000
R12=0x00000000 LR=0x0800A1F3 PC=0x0800A204 xPSR=0x01000000`,
  semihost: `CFSR=0x00000000
HFSR=0x80000000
EXC_RETURN=0xFFFFFFF9
R0=0x00000005 R1=0x2001FF70 R2=0x00000000 R3=0x00000000
R12=0x00000000 LR=0x08001D2B PC=0x08001E40 xPSR=0x01000000`,
  default: `CFSR=0x00000000
HFSR=0x00000000`,
};

const $ = (s) => document.querySelector(s);
const src = $("#src"), out = $("#out");

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}

function render() {
  const text = src.value.trim();
  out.replaceChildren();
  if (!text) { out.append(el("p", { class: "dim" }, "Paste something or pick an example.")); return; }
  const d = decode(text);
  out.append(el("p", { class: "sum" }, d.summary));
  for (const w of d.warnings) out.append(el("p", { class: "warn" }, w));

  if (d.faults.length) {
    const ul = el("ul", { class: "bits" });
    for (const f of d.faults) ul.append(el("li", {}, el("span", { class: "k" + (f.flag ? " flag" : "") }, `${f.reg}.${f.name} `, el("small", {}, `bit ${f.bit}`)), el("span", {}, f.text)));
    out.append(el("section", {}, el("h2", {}, "fault bits"), ul));
  }
  if (d.addresses.length) {
    const ul = el("ul", { class: "bits addr" });
    for (const a of d.addresses) ul.append(el("li", {}, el("span", { class: "k" + (a.valid ? "" : " bad") }, `${a.reg} ${hex(a.value)}`), el("span", {}, a.valid ? a.where.text : "not valid for this fault: ignore it")));
    out.append(el("section", {}, el("h2", {}, "addresses"), ul));
  }
  if (d.context.length) out.append(el("section", {}, el("h2", {}, "context"), el("ul", { class: "ctx" }, ...d.context.map((c) => el("li", {}, c)))));
  if (d.causes.length) {
    const ol = el("ol", { class: "causes" });
    for (const c of d.causes) ol.append(el("li", {}, el("b", {}, c.title), el("p", {}, c.why), el("ul", {}, ...c.check.map((k) => el("li", {}, k)))));
    out.append(el("section", {}, el("h2", {}, "likely causes"), ol));
  }
  if (d.next.length) {
    const pre = el("pre");
    for (const n of d.next) {
      const [cmd, comment] = n.split("   # ");
      pre.append(cmd, comment ? el("span", { class: "c" }, "   # " + comment) : "", "\n");
    }
    out.append(el("section", {}, el("h2", {}, "next"), pre));
  }
}

// Share: the input travels in the URL fragment only (never sent to a server).
const enc = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const dec = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

function fromHash() {
  const m = location.hash.match(/^#d=(.+)$/);
  if (m) { try { src.value = dec(m[1]); } catch { /* ignore a broken link */ } }
}

let t;
src.addEventListener("input", () => { clearTimeout(t); t = setTimeout(render, 120); });
document.querySelectorAll("[data-ex]").forEach((b) => b.addEventListener("click", () => { src.value = EXAMPLES[b.dataset.ex]; render(); }));
$("#share").addEventListener("click", async () => {
  const url = location.href.split("#")[0] + "#d=" + enc(src.value.trim());
  history.replaceState(null, "", url);
  const b = $("#share");
  try { await navigator.clipboard.writeText(url); b.textContent = "link copied"; } catch { b.textContent = "link in address bar"; }
  setTimeout(() => { b.textContent = "copy link"; }, 1800);
});
window.addEventListener("hashchange", () => { fromHash(); render(); });

fromHash();
if (!src.value) src.value = EXAMPLES.null;
render();
