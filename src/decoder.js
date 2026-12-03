// cortex-m-fault-decoder — decode Cortex-M fault status registers and the stacked exception frame.
// Pure functions, no dependencies: used by the web page (index.html) and the CLI (cli/).
//
// Covers ARMv7-M (Cortex-M3/M4/M7) and ARMv8-M Mainline (Cortex-M23*/M33/M35P/M55/M85).
// (*) ARMv6-M / ARMv8-M Baseline cores (M0, M0+, M23) have no CFSR: only the stacked frame applies.

const hex = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");
export { hex };

// ---------------------------------------------------------------------------------------------
// Register bit definitions (ARMv7-M ARM B3.2.15-B3.2.18, ARMv8-M ARM D1.2)
// ---------------------------------------------------------------------------------------------

export const CFSR_BITS = [
  // MMFSR, CFSR[7:0]
  { bit: 0, reg: "MMFSR", name: "IACCVIOL", text: "MemManage: instruction fetch from a region the MPU (or the default memory map) marks as no-access or execute-never. MMFAR is not written for this fault; the stacked PC is the address that could not be executed." },
  { bit: 1, reg: "MMFSR", name: "DACCVIOL", text: "MemManage: data access violation. A load or store hit an MPU region that forbids it (no-access, read-only, privileged-only). The stacked PC is the faulting instruction." },
  { bit: 3, reg: "MMFSR", name: "MUNSTKERR", text: "MemManage on exception return: unstacking the frame touched an MPU-protected area. The SP of the interrupted context was corrupted." },
  { bit: 4, reg: "MMFSR", name: "MSTKERR", text: "MemManage on exception entry: stacking the frame touched an MPU-protected area. Typically a stack overflow into an MPU guard region." },
  { bit: 5, reg: "MMFSR", name: "MLSPERR", text: "MemManage during lazy floating-point state preservation: the reserved FP area on the stack (FPCAR) is in a protected region." },
  { bit: 7, reg: "MMFSR", name: "MMARVALID", text: "MMFAR holds the faulting data address.", flag: true },
  // BFSR, CFSR[15:8]
  { bit: 8, reg: "BFSR", name: "IBUSERR", text: "BusFault on instruction fetch: the bus returned an error when fetching the instruction at the stacked PC (unmapped address, or a corrupted function pointer / return address)." },
  { bit: 9, reg: "BFSR", name: "PRECISERR", text: "Precise data bus error: the instruction at the stacked PC did a load/store that the bus rejected. BFAR has the address if BFARVALID is set." },
  { bit: 10, reg: "BFSR", name: "IMPRECISERR", text: "Imprecise data bus error: a buffered write failed some instructions after it was issued. The stacked PC is AFTER the culprit and BFAR is not valid." },
  { bit: 11, reg: "BFSR", name: "UNSTKERR", text: "BusFault on exception return: unstacking the frame failed. The SP of the interrupted context points to invalid memory (stack corruption)." },
  { bit: 12, reg: "BFSR", name: "STKERR", text: "BusFault on exception entry: stacking the frame failed because SP points outside valid RAM. Almost always a stack overflow past the start of RAM." },
  { bit: 13, reg: "BFSR", name: "LSPERR", text: "BusFault during lazy floating-point state preservation: FPCAR points to invalid memory." },
  { bit: 15, reg: "BFSR", name: "BFARVALID", text: "BFAR holds the faulting data address.", flag: true },
  // UFSR, CFSR[31:16]
  { bit: 16, reg: "UFSR", name: "UNDEFINSTR", text: "UsageFault: the core tried to execute an undefined instruction at the stacked PC. Usually the PC landed in data or erased flash, or the code was built for a different core." },
  { bit: 17, reg: "UFSR", name: "INVSTATE", text: "UsageFault: invalid state. The EPSR T-bit was 0, so the core tried to execute in ARM state, which Cortex-M does not have. A branch went to an address with bit 0 clear." },
  { bit: 18, reg: "UFSR", name: "INVPC", text: "UsageFault: invalid EXC_RETURN or illegal exception return. LR held a bad value when the handler returned, or the frame was corrupted." },
  { bit: 19, reg: "UFSR", name: "NOCP", text: "UsageFault: coprocessor access while it is disabled or absent. On Cortex-M4F/M7/M33 this is an FPU instruction executed before CP10/CP11 were enabled in CPACR." },
  { bit: 20, reg: "UFSR", name: "STKOF", text: "UsageFault (ARMv8-M): stack overflow detected by the stack limit register (MSPLIM/PSPLIM)." },
  { bit: 24, reg: "UFSR", name: "UNALIGNED", text: "UsageFault: unaligned access. Either CCR.UNALIGN_TRP is set, or an LDM/STM/LDRD/STRD (which always need word alignment) used an unaligned address." },
  { bit: 25, reg: "UFSR", name: "DIVBYZERO", text: "UsageFault: SDIV/UDIV with a zero divisor while CCR.DIV_0_TRP is set." },
];

export const HFSR_BITS = [
  { bit: 1, name: "VECTTBL", text: "HardFault: a vector table read failed during exception entry. VTOR points to the wrong place, or the vector table is not where the core expects it." },
  { bit: 30, name: "FORCED", text: "HardFault escalated from a configurable fault (MemManage, BusFault, UsageFault, SecureFault). The real cause is in CFSR/SFSR. Escalation happens when that fault handler is disabled in SHCSR, or the fault happened at a priority that cannot preempt." },
  { bit: 31, name: "DEBUGEVT", text: "HardFault caused by a debug event while halting debug is not enabled: typically a BKPT instruction (semihosting call, __BKPT, assert) executed with no debugger attached." },
];

export const SFSR_BITS = [
  { bit: 0, name: "INVEP", text: "SecureFault: Non-secure code jumped to a Secure address that is not a valid entry point (no SG instruction in an NSC region)." },
  { bit: 1, name: "INVIS", text: "SecureFault: invalid integrity signature found when unstacking a Secure frame." },
  { bit: 2, name: "INVER", text: "SecureFault: invalid exception return (EXC_RETURN security bits do not match the stacked context)." },
  { bit: 3, name: "AUVIOL", text: "SecureFault: attribution unit violation. Non-secure code accessed a Secure address (SAU/IDAU)." },
  { bit: 4, name: "INVTRAN", text: "SecureFault: invalid transition. A branch from Secure to Non-secure code was not flagged as a domain crossing (use BXNS/BLXNS)." },
  { bit: 5, name: "LSPERR", text: "SecureFault during lazy FP state preservation." },
  { bit: 6, name: "SFARVALID", text: "SFAR holds the faulting address.", flag: true },
  { bit: 7, name: "LSERR", text: "SecureFault: lazy state error (FP state activation or preservation)." },
];

const EXC_NAMES = { 0: "Thread mode", 1: "Reset", 2: "NMI", 3: "HardFault", 4: "MemManage", 5: "BusFault", 6: "UsageFault", 7: "SecureFault", 11: "SVCall", 12: "DebugMonitor", 14: "PendSV", 15: "SysTick" };

export function exceptionName(n) {
  if (n >= 16) return `IRQ ${n - 16} (exception ${n})`;
  return EXC_NAMES[n] || `reserved exception ${n}`;
}

// ---------------------------------------------------------------------------------------------
// Parsing: accept whatever people have at hand.
//   CFSR=0x00008200 · "CFSR: 00008200" · GDB "p/x" output · GDB "x/8wx $sp" · OpenOCD "mdw"
// ---------------------------------------------------------------------------------------------

const NAMES = ["CFSR", "HFSR", "MMFAR", "BFAR", "SFSR", "SFAR", "MMFSR", "BFSR", "UFSR",
  "EXC_RETURN", "EXCRETURN", "R0", "R1", "R2", "R3", "R12", "LR", "PC", "XPSR", "PSR", "MSP", "PSP", "SP"];
const NAMED = new RegExp(
  "(?:^|[^A-Za-z0-9_])\\$?(" + NAMES.join("|") + ")\\b\\s*(?:\\([^)]*\\))?\\s*[:=]?\\s*(0x[0-9a-f]+|[0-9a-f]{8}\\b|\\d+\\b)", "gi");
const DUMP = /^(?:0x)?([0-9a-f]{8})\s*(?:<[^>]*>)?\s*:\s*(.*)$/i;
export const INTEGRITY_SIGNATURES = [0xFEFA125B, 0xFEFA125A];

function num(s) {
  if (/^0x/i.test(s)) return parseInt(s.slice(2), 16) >>> 0;
  if (/^[0-9a-f]{8}$/i.test(s)) return parseInt(s, 16) >>> 0; // 8 digits: a register dump, always hex
  return parseInt(s, 10) >>> 0;
}

export function parse(text) {
  const named = {};
  const lrs = [];
  const words = [];
  let dumpAddr = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)(\/\/|#|;).*$/, "").trim();
    if (!line) continue;
    const d = line.match(DUMP);
    if (d) {
      if (dumpAddr === null) dumpAddr = parseInt(d[1], 16) >>> 0;
      for (const w of d[2].match(/\b(?:0x)?[0-9a-f]{1,8}\b/gi) || []) words.push(parseInt(w.replace(/^0x/i, ""), 16) >>> 0);
      continue;
    }
    NAMED.lastIndex = 0;
    let m;
    while ((m = NAMED.exec(line))) {
      const name = m[1].toUpperCase().replace("EXCRETURN", "EXC_RETURN").replace(/^PSR$/, "XPSR");
      const v = num(m[2]);
      if (name === "LR") lrs.push(v);
      else if (!(name in named)) named[name] = v;
    }
  }
  // LR: a value with the 0xFF prefix is EXC_RETURN (LR inside the handler), anything else is the stacked LR.
  for (const v of lrs) {
    if ((v & 0xFF000000) >>> 0 === 0xFF000000 && !("EXC_RETURN" in named)) named.EXC_RETURN = v;
    else if (!("LR" in named)) named.LR = v;
  }
  // CFSR from its sub-registers, if only those were given.
  if (!("CFSR" in named) && ("MMFSR" in named || "BFSR" in named || "UFSR" in named)) {
    const mm = named.MMFSR ?? 0, bf = named.BFSR ?? 0, uf = named.UFSR ?? 0;
    named.CFSR = ((mm & 0xFF) | (bf > 0xFF ? bf & 0xFF00 : (bf & 0xFF) << 8) | (uf > 0xFFFF ? uf & 0xFFFF0000 : (uf & 0xFFFF) << 16)) >>> 0;
  }
  // Stacked frame from a memory dump, unless the frame registers were given by name.
  const frame = {};
  let frameAddr = null, skipped = 0;
  if (words.length >= 8 && !("PC" in named)) {
    let w = words;
    if (INTEGRITY_SIGNATURES.includes(w[0]) && w.length >= 18) { w = w.slice(10); skipped = 10; }
    ["R0", "R1", "R2", "R3", "R12", "LR", "PC", "XPSR"].forEach((k, i) => { frame[k] = w[i]; });
    if (dumpAddr !== null) frameAddr = (dumpAddr + skipped * 4) >>> 0;
  } else {
    for (const k of ["R0", "R1", "R2", "R3", "R12", "LR", "PC", "XPSR"]) if (k in named) frame[k] = named[k];
  }
  const regs = {};
  for (const k of ["CFSR", "HFSR", "MMFAR", "BFAR", "SFSR", "SFAR", "EXC_RETURN", "MSP", "PSP", "SP"]) if (k in named) regs[k] = named[k];
  return { regs, frame, frameAddr, additionalContextSkipped: skipped > 0, dumpWords: words.length };
}

// ---------------------------------------------------------------------------------------------
// Address classification (ARMv7-M / ARMv8-M default memory map + common fill patterns)
// ---------------------------------------------------------------------------------------------

const PATTERNS = {
  0xA5A5A5A5: "the FreeRTOS stack fill pattern (tskSTACK_FILL_BYTE): a value read from stack memory that was never written",
  0xDEADBEEF: "a classic poison value (0xDEADBEEF): memory deliberately filled to catch use of uninitialised or freed data",
  0xFFFFFFFF: "erased flash (0xFFFFFFFF): a pointer or vector read from flash that was never programmed",
  0xCCCCCCCC: "a debug fill pattern (0xCCCCCCCC): uninitialised stack memory",
  0xCDCDCDCD: "a heap fill pattern (0xCDCDCDCD): uninitialised heap memory",
  0xEFEFEFEF: "a fill pattern (0xEFEFEFEF): uninitialised memory",
};

export function region(a) {
  a >>>= 0;
  const pat = PATTERNS[a] || PATTERNS[(a | 1) >>> 0]; // a PC has bit 0 cleared by the core
  if (pat) return { kind: "pattern", text: pat };
  if ((a & 0xFF000000) >>> 0 === 0xFF000000 && a >= 0xFFFFFF00) return { kind: "excreturn", text: "an EXC_RETURN value, not a real address" };
  if (a < 0x400) return { kind: "null", text: `near address 0: a NULL pointer plus offset 0x${a.toString(16).toUpperCase()} (a struct member or array element through a NULL pointer)` };
  if (a < 0x20000000) return { kind: "code", text: "the Code region (0x00000000–0x1FFFFFFF: flash, boot ROM, ITCM)" };
  if (a < 0x40000000) return { kind: "sram", text: "the SRAM region (0x20000000–0x3FFFFFFF)" };
  if (a < 0x60000000) return { kind: "periph", text: "the Peripheral region (0x40000000–0x5FFFFFFF)" };
  if (a < 0xA0000000) return { kind: "extram", text: "the External RAM region (0x60000000–0x9FFFFFFF: FMC/FSMC, OCTOSPI/QSPI memory-mapped)" };
  if (a < 0xE0000000) return { kind: "extdev", text: "the External Device region (0xA0000000–0xDFFFFFFF)" };
  if (a < 0xE0100000) return { kind: "ppb", text: "the Private Peripheral Bus (0xE0000000–0xE00FFFFF: NVIC, SCB, SysTick, MPU, debug)" };
  return { kind: "vendor", text: "the Vendor system region (0xE0100000–0xFFFFFFFF)" };
}

// ---------------------------------------------------------------------------------------------
// Decode
// ---------------------------------------------------------------------------------------------

function bitsOf(value, defs) {
  return defs.filter((d) => (value >>> d.bit) & 1).map((d) => ({ ...d }));
}

export function decodeExcReturn(v) {
  v >>>= 0;
  if ((v & 0xFF000000) >>> 0 !== 0xFF000000) return null;
  const r = {
    value: v,
    mode: (v & 8) ? "Thread" : "Handler",
    stack: (v & 4) ? "PSP" : "MSP",
    fpFrame: !(v & 0x10),
    v8: { es: !!(v & 1), dcrs: !!(v & 0x20), s: !!(v & 0x40) },
    problems: [],
  };
  const v7valid = [0xFFFFFFE1, 0xFFFFFFE9, 0xFFFFFFED, 0xFFFFFFF1, 0xFFFFFFF9, 0xFFFFFFFD];
  r.isV7 = v7valid.includes(v);
  if (!(v & 8) && (v & 4)) r.problems.push("Handler mode with PSP is not a valid combination: EXC_RETURN is corrupted.");
  if (v & 2) r.problems.push("Bit 1 is set, which is reserved (must be 0): EXC_RETURN is corrupted.");
  return r;
}

export function decode(input) {
  const p = typeof input === "string" ? parse(input) : input;
  const { regs, frame } = p;
  const out = { input: p, faults: [], context: [], addresses: [], causes: [], next: [], warnings: [] };

  const cfsr = regs.CFSR ?? null, hfsr = regs.HFSR ?? null, sfsr = regs.SFSR ?? null;
  const cf = cfsr !== null ? bitsOf(cfsr, CFSR_BITS) : [];
  const hf = hfsr !== null ? bitsOf(hfsr, HFSR_BITS) : [];
  const sf = sfsr !== null ? bitsOf(sfsr, SFSR_BITS) : [];
  const has = (n) => cf.some((b) => b.name === n) || hf.some((b) => b.name === n);
  const hasS = (n) => sf.some((b) => b.name === n);

  for (const b of hf) out.faults.push({ reg: "HFSR", ...b });
  for (const b of cf) out.faults.push({ reg: b.reg, ...b });
  for (const b of sf) out.faults.push({ reg: "SFSR", ...b });

  if (cfsr === null && hfsr === null && sfsr === null && !Object.keys(frame).length)
    out.warnings.push("Nothing to decode: paste at least CFSR and HFSR, or the stacked frame.");
  if (cfsr !== null && (cfsr & 0xFCE04044) >>> 0)
    out.warnings.push(`CFSR has reserved bits set (${hex(cfsr & 0xFCE04044)}): check that the value was read from 0xE000ED28.`);
  if (hfsr !== null && (hfsr & 0x3FFFFFFD) >>> 0)
    out.warnings.push(`HFSR has reserved bits set (${hex(hfsr & 0x3FFFFFFD)}): check that the value was read from 0xE000ED2C.`);

  // Fault addresses
  const mmValid = has("MMARVALID"), bfValid = has("BFARVALID"), sfValid = hasS("SFARVALID");
  if ("MMFAR" in regs) out.addresses.push({ reg: "MMFAR", value: regs.MMFAR, valid: mmValid, where: region(regs.MMFAR) });
  if ("BFAR" in regs) out.addresses.push({ reg: "BFAR", value: regs.BFAR, valid: bfValid, where: region(regs.BFAR) });
  if ("SFAR" in regs) out.addresses.push({ reg: "SFAR", value: regs.SFAR, valid: sfValid, where: region(regs.SFAR) });
  const faultAddr = mmValid && "MMFAR" in regs ? regs.MMFAR : bfValid && "BFAR" in regs ? regs.BFAR : sfValid && "SFAR" in regs ? regs.SFAR : null;
  const faultWhere = faultAddr !== null ? region(faultAddr) : null;

  // EXC_RETURN
  const er = "EXC_RETURN" in regs ? decodeExcReturn(regs.EXC_RETURN) : null;
  if (er) {
    let t = `EXC_RETURN ${hex(er.value)}: the fault interrupted ${er.mode} mode, frame on ${er.stack}, ${er.fpFrame ? "extended frame with FP registers (S0–S15, FPSCR)" : "basic 8-word frame (no FP state)"}.`;
    if (!er.isV7) t += ` ARMv8-M security: exception taken to ${er.v8.es ? "Secure" : "Non-secure"} state, stack is ${er.v8.s ? "Secure" : "Non-secure"}${er.v8.dcrs ? "" : ", callee registers R4–R11 also stacked (DCRS=0): the basic frame starts 40 bytes above SP"}.`;
    out.context.push(t);
    if (er.stack === "PSP") out.context.push("PSP is used: with an RTOS this means a task was running. Dump the frame from PSP, not MSP.");
    for (const pr of er.problems) out.warnings.push(pr);
  } else if ("EXC_RETURN" in regs) {
    out.warnings.push(`EXC_RETURN ${hex(regs.EXC_RETURN)} does not start with 0xFF: that is not an EXC_RETURN value (LR was probably read after the handler changed it).`);
  }

  // Stacked frame
  const pc = frame.PC, lr = frame.LR, xpsr = frame.XPSR;
  if (p.additionalContextSkipped) out.context.push("The dump starts with an ARMv8-M integrity signature: the 10 words of additional state context (signature, reserved, R4–R11) were skipped and the basic frame starts after them.");
  if (xpsr !== undefined) {
    const ipsr = xpsr & 0x1FF;
    out.context.push(ipsr === 0
      ? "Stacked xPSR: the fault happened in Thread mode (normal code or an RTOS task, not an interrupt handler)."
      : `Stacked xPSR: the fault happened inside the handler of ${exceptionName(ipsr)}.${ipsr >= 16 ? " Look up that IRQ number in your device's IRQn_Type." : ""}`);
    if (!((xpsr >>> 24) & 1)) out.context.push("Stacked xPSR has the T-bit clear: the interrupted code was about to run in ARM state, which matches an INVSTATE fault.");
    if (p.frameAddr !== null) {
      const size = (er && er.fpFrame ? 0x68 : 0x20) + ((xpsr >>> 9) & 1 ? 4 : 0);
      out.context.push(`Frame at ${hex(p.frameAddr)}: the SP of the interrupted code was ${hex(p.frameAddr + size)} before the exception${(xpsr >>> 9) & 1 ? " (xPSR bit 9: 4 bytes of alignment padding were added)" : ""}.`);
    }
  }
  if (pc !== undefined) {
    const w = region(pc);
    out.addresses.push({ reg: "PC (stacked)", value: pc, valid: true, where: w });
    if (lr !== undefined) out.addresses.push({ reg: "LR (stacked)", value: lr, valid: true, where: region(lr) });
  }

  // -------------------------------------------------------------------------------------------
  // Likely causes, most specific first.
  // -------------------------------------------------------------------------------------------
  const cause = (title, why, check) => out.causes.push({ title, why, check });
  const pcW = pc !== undefined ? region(pc) : null;

  if (hasS("AUVIOL")) cause("Non-secure code touched Secure memory", "SFSR.AUVIOL: the SAU/IDAU marks the address as Secure.", ["Check the SAU regions and the IDAU map of your device", "Make sure buffers shared with the Non-secure side are in Non-secure memory"]);
  if (hasS("INVEP")) cause("Call into Secure code through a non-entry point", "SFSR.INVEP: the target address is not an SG instruction in a Non-secure Callable region.", ["Call Secure functions only through their veneers (cmse_nonsecure_entry)", "Check that the NSC region in the SAU covers the veneer section"]);

  if (has("STKOF")) cause("Stack overflow (caught by the stack limit register)", "UFSR.STKOF: SP went below MSPLIM/PSPLIM.", ["Increase the stack of the task or of main/ISRs", "Look for large local arrays or deep recursion in the code at the stacked PC"]);
  if (has("STKERR") || has("MSTKERR")) cause("Stack overflow during exception entry",
    `${has("STKERR") ? "BFSR.STKERR" : "MMFSR.MSTKERR"}: the core could not even push the exception frame, so SP was already outside valid ${has("MSTKERR") ? "MPU-allowed " : ""}memory.`,
    ["The stacked frame is unreliable for this fault (it was never written)", "Check the stack size in the linker script / FreeRTOS task stacks (configCHECK_FOR_STACK_OVERFLOW=2)", "Check MSP/PSP: they will be at or below the bottom of the stack area"]);
  if (has("UNSTKERR") || has("MUNSTKERR")) cause("Corrupted stack pointer at exception return", "The frame could not be read back: SP was changed or the stack overwritten while the handler ran.", ["Look for a handler or context switch that writes PSP/MSP", "Look for buffer overflows on the stack of the interrupted task"]);
  if (has("LSPERR") || has("MLSPERR")) cause("Lazy FP stacking hit invalid memory", "The space reserved for FP registers on the stack (FPCAR) is not writable.", ["Usually a stack overflow in code that uses the FPU", "If you change stacks manually, update FPCCR/FPCAR or disable lazy stacking (FPCCR.LSPEN=0) while debugging"]);

  if (has("NOCP")) cause("FPU used before it was enabled", "UFSR.NOCP: a floating-point instruction ran while CP10/CP11 were disabled in CPACR (0xE000ED88), or the core has no FPU.",
    ["Enable the FPU at reset: SCB->CPACR |= (0xF << 20); then __DSB(); __ISB(); (SystemInit does this when __FPU_PRESENT and __FPU_USED are 1)", "A custom startup or bootloader that skips SystemInit is the usual reason", "Building with -mfloat-abi=hard / softfp for a core without FPU gives the same fault"]);
  if (has("INVSTATE")) {
    const lowPc = pc !== undefined && pc < 0x400;
    cause("Branch to an address with bit 0 clear (Thumb bit missing)", "UFSR.INVSTATE: Cortex-M only runs Thumb code, every branch target must have bit 0 set.",
      [lowPc ? `Stacked PC is ${hex(pc)}: a NULL or uninitialised function pointer was called` : "A function pointer built from an integer or read from data without |1",
        "Bootloader jumping to the application: load the reset handler from the app's vector table (it already has bit 0 set) instead of using the raw address",
        "Assembly code using BX/BLX to a label not declared as .thumb_func"]);
  }
  if (has("INVPC")) cause("Bad exception return", "UFSR.INVPC: the handler returned with an invalid EXC_RETURN in LR, or the stacked state did not match.",
    ["A handler written in C that clobbers LR (naked functions, inline asm)", "An RTOS port configured for the wrong core (e.g. M4F port on M4 without FPU, wrong configPRIO_BITS)", "Stack corruption overwriting the saved LR of the handler"]);
  if (has("UNDEFINSTR")) {
    const why = pcW && (pcW.kind === "pattern" || pcW.kind === "sram" || pcW.kind === "null") ? ` The stacked PC is in ${pcW.text}, so execution jumped somewhere it should not.` : "";
    cause("Undefined instruction", "UFSR.UNDEFINSTR: the core decoded something that is not a valid instruction." + why,
      ["Disassemble around the stacked PC: if it is not your code, a function pointer or return address was corrupted", "Code built for a newer core (e.g. -mcpu=cortex-m4 running on an M0+/M3)", pc !== undefined && pc >= 0x20000000 && pc < 0x40000000 ? "PC is in RAM: check RAM functions were actually copied there" : "Check that flash was programmed completely (0xFFFF is UNDEFINED as Thumb)"]);
  }
  if (has("UNALIGNED")) cause("Unaligned memory access", "UFSR.UNALIGNED: the instruction at the stacked PC accessed memory at an address not aligned to its size.",
    ["LDM/STM/LDRD/STRD always fault on unaligned addresses, even with UNALIGN_TRP clear: the compiler may emit them for 64-bit types or struct copies", "Casting a byte buffer (packet, flash) to uint32_t* or a struct pointer: use memcpy instead", "Check CCR.UNALIGN_TRP (bit 3) if every unaligned access faults"]);
  if (has("DIVBYZERO")) cause("Integer division by zero", "UFSR.DIVBYZERO with CCR.DIV_0_TRP set.", ["R0–R3 in the stacked frame usually hold the operands of the division at the stacked PC"]);

  if (has("IMPRECISERR")) cause("Imprecise bus error (a write that failed later)", "BFSR.IMPRECISERR: the faulting store was buffered, so the stacked PC points a few instructions AFTER it and BFAR is not valid.",
    ["To make it precise while debugging on Cortex-M3/M4: set ACTLR.DISDEFWBUF (SCnSCB->ACTLR |= 2), reproduce, and the fault becomes PRECISERR with a valid BFAR (slower, debug only)", "Look at the stores just before the stacked PC", "Typical: writing to a peripheral whose clock is not enabled, or to an address past the end of RAM"]);
  if (has("PRECISERR")) {
    const w = bfValid && "BFAR" in regs ? region(regs.BFAR) : null;
    const extra = w ? ` BFAR ${hex(regs.BFAR)} is in ${w.text}.` : "";
    const checks = ["Disassemble the instruction at the stacked PC and look at its base register in R0–R3/R12"];
    if (w && w.kind === "null") checks.unshift("Find which pointer is NULL: the offset in BFAR is the member being accessed");
    if (w && w.kind === "periph") checks.unshift("Peripheral address: check its bus clock is enabled in RCC (or equivalent) and the address exists on this part number");
    if (w && w.kind === "pattern") checks.unshift("The address itself is a fill pattern: the pointer was read from memory that was never initialised");
    if (w && (w.kind === "sram" || w.kind === "code")) checks.unshift("Check the address against the memory sizes of your exact part number (the linker script may assume a bigger RAM/flash)");
    if (w && w.kind === "extram") checks.unshift("External memory: check the FMC/OCTOSPI is initialised (and memory-mapped mode enabled) before this access");
    cause("Data access to an invalid address", "BFSR.PRECISERR: the instruction at the stacked PC did a load or store the bus rejected." + extra, checks);
  }
  if (has("IBUSERR")) cause("Instruction fetch from an invalid address", "BFSR.IBUSERR: the core jumped to an address where no executable memory responds.",
    [pcW ? `Stacked PC ${hex(pc)} is in ${pcW.text}` : "Check the stacked PC", "Corrupted function pointer, corrupted return address on the stack, or a jump to an application that is not there"]);
  if (has("DACCVIOL")) {
    const w = mmValid && "MMFAR" in regs ? region(regs.MMFAR) : null;
    const checks = ["Compare the address with your MPU regions (base, size, AP and XN bits)"];
    if (w && w.kind === "null") checks.unshift("Address near 0: if the MPU protects page 0 this is a NULL pointer dereference");
    if (w && w.kind === "sram") checks.unshift("An address just below a stack in SRAM usually means a stack overflow into an MPU guard region");
    cause("MPU violation on a data access", "MMFSR.DACCVIOL" + (w ? `: MMFAR ${hex(regs.MMFAR)} is in ${w.text}.` : "."), checks);
  }
  if (has("IACCVIOL")) cause("Execution from a non-executable region", "MMFSR.IACCVIOL: the PC went to memory marked execute-never (MPU XN, or the Peripheral/Device regions of the default map).",
    [pcW ? `Stacked PC ${hex(pc)} is in ${pcW.text}` : "Check the stacked PC", pcW && pcW.kind === "excreturn" ? "PC holds an EXC_RETURN value: something did BX LR with an EXC_RETURN in Thread mode, or returned from a handler with a corrupted stack" : "Corrupted function pointer or return address", "Code in RAM with an MPU region marked XN"]);

  if (has("VECTTBL")) cause("Vector table read failed", "HFSR.VECTTBL: the core could not fetch the handler address from the vector table.",
    ["After a bootloader jump: set SCB->VTOR to the application's vector table before enabling interrupts", "VTOR must be aligned to the table size rounded up to a power of two (at least 128 or 256 bytes depending on the core)", "The vector table is in memory that is not readable at that moment (external flash not mapped yet)"]);
  if (has("DEBUGEVT")) cause("Breakpoint or semihosting call without a debugger", "HFSR.DEBUGEVT: a BKPT instruction ran with no debugger attached.",
    ["printf via semihosting (--specs=rdimon.specs) with no debugger: use --specs=nosys.specs or retarget printf to a UART", "A __BKPT() or assert() that halts: guard it with a check of CoreDebug->DHCSR & C_DEBUGEN"]);
  if (has("FORCED") && !cf.some((b) => !b.flag) && !sf.some((b) => !b.flag))
    out.warnings.push("HFSR.FORCED is set but CFSR has no fault bits: CFSR was probably cleared or read after something else reset it. Read CFSR first thing in the handler.");
  if (has("FORCED") && cf.some((b) => !b.flag))
    out.context.push("The fault was escalated to HardFault. Enabling MemManage, BusFault and UsageFault in SHCSR (bits 16–18) gives each fault its own handler, so you can tell them apart in production.");

  // PC / LR heuristics when no specific cause covers them
  if (pcW && pcW.kind === "pattern") cause("PC is a fill pattern", `The stacked PC is ${pcW.text}.`, ["A function pointer or return address was read from uninitialised memory", "With FreeRTOS: a task stack overflow overwrote a saved return address"]);
  if (pcW && pcW.kind === "excreturn" && !has("IACCVIOL")) cause("PC holds an EXC_RETURN value", "EXC_RETURN was used as a jump target outside an exception handler.", ["Check context switch / naked handler assembly", "A handler called as a normal function"]);
  if (lr !== undefined && pc !== undefined && !(lr & 1) && (lr & 0xFF000000) >>> 0 !== 0xFF000000 && lr !== 0)
    out.context.push(`Stacked LR ${hex(lr)} has bit 0 clear: if the function returns there it will raise INVSTATE. LR was probably overwritten on the stack.`);

  if (cfsr === 0 && (hfsr === 0 || hfsr === null) && (sfsr === null || sfsr === 0))
    cause("No fault flags at all", "CFSR and HFSR are both zero, so the core does not report a fault.",
      ["You may be in Default_Handler, not a fault: an interrupt fired with no handler of its own. Check the handler name is spelled exactly like in the startup file, and declared extern \"C\" in C++", "Read the active exception number (IPSR, or SCB->ICSR & 0x1FF) inside the handler to see which one it is", "The flags were cleared before you read them (a previous handler wrote 1s to CFSR)"]);

  // Next steps
  if (pc !== undefined) {
    out.next.push(`arm-none-eabi-addr2line -e firmware.elf -f -C -i ${hex(pc)}   # function and line of the faulting instruction${has("IMPRECISERR") ? " (the culprit is a few instructions before)" : ""}`);
    if (lr !== undefined && (lr & 0xFF000000) >>> 0 !== 0xFF000000) out.next.push(`arm-none-eabi-addr2line -e firmware.elf -f -C -i ${hex(lr & ~1)}   # the caller (stacked LR)`);
    // don't start before the base of the memory (0x08000000 flash, 0x00000000, 0x20000000 SRAM)
    const start = (pc & 0x00FFFFFF) < 0x20 ? (pc & 0xFF000000) >>> 0 : (pc - 0x20) >>> 0;
    out.next.push(`arm-none-eabi-objdump -d firmware.elf --start-address=${hex(start)} --stop-address=${hex((pc + 0x10) >>> 0)}   # the instructions around it`);
  } else if (out.faults.length) {
    out.next.push("Add the stacked frame (8 words at MSP or PSP, see EXC_RETURN bit 2) to see where it happened: GDB `x/8wx $sp` from inside the handler.");
  }

  out.summary = summary(out, cf, hf, sf);
  return out;
}

function summary(out, cf, hf, sf) {
  const real = [...hf, ...cf, ...sf].filter((b) => !b.flag && b.name !== "FORCED").map((b) => b.name);
  if (out.causes.length) return out.causes[0].title + (real.length ? ` (${real.join(", ")})` : "");
  if (real.length) return real.join(", ");
  return out.warnings[0] || "No fault flags decoded.";
}

// Plain-text report, shared by the CLI and the tests.
export function report(d) {
  const L = [];
  L.push(`== ${d.summary}`);
  if (d.warnings.length) { L.push(""); for (const w of d.warnings) L.push(`! ${w}`); }
  if (d.faults.length) {
    L.push("", "-- fault bits");
    for (const f of d.faults) L.push(`${f.reg}.${f.name} (bit ${f.bit}): ${f.text}`);
  }
  if (d.addresses.length) {
    L.push("", "-- addresses");
    for (const a of d.addresses) L.push(`${a.reg} ${hex(a.value)}${a.valid ? "" : " (NOT valid: ignore it)"}: ${a.where.text}`);
  }
  if (d.context.length) { L.push("", "-- context"); for (const c of d.context) L.push(c); }
  if (d.causes.length) {
    L.push("", "-- likely causes");
    d.causes.forEach((c, i) => { L.push(`${i + 1}. ${c.title}`, `   ${c.why}`); for (const k of c.check) L.push(`   - ${k}`); });
  }
  if (d.next.length) { L.push("", "-- next"); for (const n of d.next) L.push(n); }
  return L.join("\n");
}
