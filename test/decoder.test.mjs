import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, decode, decodeExcReturn, region, report } from "../src/decoder.js";

const names = (d) => d.faults.map((f) => f.name);

test("precise bus fault on a NULL struct member, GDB-style input", () => {
  const d = decode(`CFSR = 0x00008200
HFSR = 0x40000000
BFAR = 0x00000010
LR = 0xFFFFFFF9
0x2001ffd8:	0x00000000	0x00000001	0x20000400	0x00000000
0x2001ffe8:	0x00000000	0x080012a5	0x08001234	0x21000000`);
  assert.deepEqual(names(d), ["FORCED", "PRECISERR", "BFARVALID"]);
  assert.equal(d.causes[0].title, "Data access to an invalid address");
  assert.match(d.causes[0].check[0], /NULL/);
  assert.equal(d.input.frame.PC, 0x08001234);
  assert.match(d.context.join("\n"), /Thread mode/);
  assert.match(d.context.join("\n"), /0x2001FFF8 before the exception/);
  assert.match(d.next[0], /addr2line .* 0x08001234/);
  assert.match(d.next[1], /0x080012A4/); // caller, Thumb bit removed
});

test("imprecise bus error explains DISDEFWBUF and ignores BFAR", () => {
  const d = decode("CFSR=0x00000400 HFSR=0x40000000 BFAR=0xE000ED38");
  assert.deepEqual(names(d), ["FORCED", "IMPRECISERR"]);
  assert.match(d.causes[0].check[0], /DISDEFWBUF/);
  assert.equal(d.addresses.find((a) => a.reg === "BFAR").valid, false);
});

test("NOCP: FPU not enabled", () => {
  const d = decode("CFSR: 00080000\nHFSR: 40000000");
  assert.equal(d.causes[0].title, "FPU used before it was enabled");
  assert.match(d.causes[0].check[0], /CPACR/);
});

test("INVSTATE with PC 0: NULL function pointer", () => {
  const d = decode("CFSR=0x00020000 HFSR=0x40000000 R0=0 R1=0 R2=0 R3=0 R12=0 LR=0x08000425 PC=0x00000000 xPSR=0x00000000");
  assert.match(d.causes[0].title, /Thumb bit/);
  assert.match(d.causes[0].check[0], /NULL/);
  assert.match(d.context.join("\n"), /T-bit clear/);
});

test("stack overflow: STKERR", () => {
  const d = decode("CFSR=0x00001000 HFSR=0x40000000 MSP=0x1FFFFFE0");
  assert.match(d.causes[0].title, /Stack overflow/);
});

test("ARMv8-M STKOF from PSP, IRQ context", () => {
  const d = decode("CFSR=0x00100000\nHFSR=0x40000000\nEXC_RETURN=0xFFFFFFBC\nPC=0x0800a000\nLR=0x08009001\nxPSR=0x0100002A");
  assert.equal(d.causes[0].title, "Stack overflow (caught by the stack limit register)");
  const ctx = d.context.join("\n");
  assert.match(ctx, /Thread mode, frame on PSP/);
  assert.match(ctx, /Non-secure/);
  assert.match(ctx, /IRQ 26/);
});

test("ARMv8-M additional state context is skipped", () => {
  const p = parse(`0x30001000: 0xFEFA125B 0x00000000 0x11111111 0x22222222
0x30001010: 0x33333333 0x44444444 0x55555555 0x66666666
0x30001020: 0x77777777 0x88888888 0x000000AA 0x000000BB
0x30001030: 0x000000CC 0x000000DD 0x000000EE 0x0C000401 0x0C000500 0x01000000`);
  assert.equal(p.additionalContextSkipped, true);
  assert.equal(p.frame.R0, 0xAA);
  assert.equal(p.frame.PC, 0x0C000500);
  assert.equal(p.frameAddr, 0x30001028);
});

test("VECTTBL after bootloader jump", () => {
  const d = decode("HFSR=0x00000002 CFSR=0");
  assert.equal(d.causes[0].title, "Vector table read failed");
  assert.match(d.causes[0].check[0], /VTOR/);
});

test("DEBUGEVT: semihosting without debugger", () => {
  const d = decode("HFSR=0x80000000 CFSR=0x00000000");
  assert.match(d.causes[0].title, /semihosting/);
});

test("all zero: probably Default_Handler", () => {
  const d = decode("CFSR=0x00000000 HFSR=0x00000000");
  assert.equal(d.causes[0].title, "No fault flags at all");
  assert.match(d.causes[0].check[0], /Default_Handler/);
});

test("FORCED without CFSR bits warns", () => {
  const d = decode("CFSR=0 HFSR=0x40000000");
  assert.match(d.warnings.join("\n"), /CFSR has no fault bits/);
});

test("PC with FreeRTOS fill pattern", () => {
  const d = decode("CFSR=0x00010000 HFSR=0x40000000 PC=0xA5A5A5A4 LR=0xA5A5A5A5 xPSR=0x01000000");
  assert.match(d.causes.map((c) => c.title).join("|"), /fill pattern/);
  assert.match(region(0xA5A5A5A5).text, /FreeRTOS/);
});

test("DACCVIOL near zero with MPU", () => {
  const d = decode("CFSR=0x00000082 HFSR=0 MMFAR=0x00000008");
  assert.equal(d.causes[0].title, "MPU violation on a data access");
  assert.match(d.causes[0].check[0], /NULL pointer/);
});

test("sub-registers combine into CFSR", () => {
  assert.equal(parse("UFSR=0x0002 BFSR=0x82 MMFSR=0x00").regs.CFSR, 0x00028200);
});

test("OpenOCD mdw output and EXC_RETURN decoding", () => {
  const p = parse("0x20000fe0: 00000001 00000002 00000003 00000004 0000000c 08000101 08000200 61000000");
  assert.equal(p.frame.R12, 0xC);
  assert.equal(p.frame.XPSR, 0x61000000);
  const e = decodeExcReturn(0xFFFFFFED);
  assert.equal(e.stack, "PSP"); assert.equal(e.fpFrame, true); assert.equal(e.mode, "Thread");
  assert.deepEqual(decodeExcReturn(0xFFFFFFF5).problems.length, 1); // handler + PSP
});

test("reserved bits warning and report renders", () => {
  const d = decode("CFSR=0x00000044 HFSR=0");
  assert.match(d.warnings[0], /reserved bits/);
  assert.match(report(decode("CFSR=0x00008200 BFAR=0x40023800 HFSR=0x40000000")), /Peripheral address/);
});

test("INVSTATE at the start of flash (real STM32F401 dump): objdump does not start below 0x08000000", () => {
  const d = decode(`CFSR=0x00020000
HFSR=0x40000000
MMFAR=0xE000EDF8
BFAR=0xE000EDF8
EXC_RETURN=0xFFFFFFF9
0x2000ffb0:\t0x00000002\t0x00000000\t0x02800000\t0x08000000
0x2000ffc0:\t0x080018b6\t0x0800041d\t0x08000000\t0x60000000`);
  assert.deepEqual(names(d), ["FORCED", "INVSTATE"]);
  assert.match(d.next.join("\n"), /--start-address=0x08000000 --stop-address=0x08000010/);
  assert.match(d.next[1], /0x0800041C/); // the caller
});
