# cortex-m-fault-decoder

[![CI](https://github.com/carresed/cortex-m-fault-decoder/actions/workflows/ci.yml/badge.svg)](https://github.com/carresed/cortex-m-fault-decoder/actions/workflows/ci.yml)

Your Cortex-M just landed in `HardFault_Handler`. Paste the fault registers and the stacked frame,
get the cause in plain words: which fault bits are set, what the addresses point to, where the code
was running, and the usual reasons behind that exact combination.

**Use it in the browser: https://carresed.github.io/cortex-m-fault-decoder/** — runs locally,
nothing is uploaded.

How it works, how it was tested on a real STM32F401 and how to fork it and add your own rules:
[the write-up on Embedded Notes](https://carrese.eu/blog/articles/2026-12-03-cortex-m-fault-decoder-hardfault-tool/).

Covers ARMv7-M (Cortex-M3, M4, M7) and ARMv8-M Mainline (Cortex-M33, M35P, M55, M85), including
`STKOF`, SecureFault (`SFSR`) and the ARMv8-M additional state context. Cortex-M0/M0+/M23 have no
`CFSR`: only the stacked frame part applies there.

Tested on hardware: STM32F401 (Black Pill, Cortex-M4) with an ST-LINK V2, faults triggered on
purpose (`UNDEFINSTR`, `INVSTATE`, `PRECISERR` with `BFAR`, `DIVBYZERO`), read with `gdb/fault.gdb`
and decoded correctly.

```text
$ fault-decoder CFSR=0x00008200 HFSR=0x40000000 BFAR=0x40023830 EXC_RETURN=0xFFFFFFFD PC=0x08000F12 LR=0x08000E9B xPSR=0x21000000
== Data access to an invalid address (PRECISERR)

-- addresses
BFAR 0x40023830: the Peripheral region (0x40000000–0x5FFFFFFF)
...
-- likely causes
1. Data access to an invalid address
   BFSR.PRECISERR: the instruction at the stacked PC did a load or store the bus rejected. BFAR 0x40023830 is in the Peripheral region.
   - Peripheral address: check its bus clock is enabled in RCC (or equivalent) and the address exists on this part number
   - Disassemble the instruction at the stacked PC and look at its base register in R0–R3/R12

-- next
arm-none-eabi-addr2line -e firmware.elf -f -C -i 0x08000F12   # function and line of the faulting instruction
```

## Getting the values

**From GDB** (OpenOCD, ST-LINK GDB server, J-Link, pyOCD):

```text
(gdb) source gdb/fault.gdb
(gdb) break HardFault_Handler
(gdb) continue
(gdb) fault          # prints CFSR, HFSR, MMFAR, BFAR, EXC_RETURN and the 8-word frame
```

**From the firmware**, without a debugger: add [`firmware/fault_dump.c`](firmware/fault_dump.c) to
your build and remove the existing `HardFault_Handler`. On a fault it prints everything through
`printf` (or your own `FAULT_PRINTF`), ready to paste. It picks MSP or PSP from `EXC_RETURN`, so
faults inside RTOS tasks give the right frame.

**By hand**: `CFSR` 0xE000ED28, `HFSR` 0xE000ED2C, `MMFAR` 0xE000ED34, `BFAR` 0xE000ED38,
`SFSR` 0xE000EDE4 / `SFAR` 0xE000EDE8 (ARMv8-M Secure), `LR` on handler entry (EXC_RETURN), and the
8 words at MSP or PSP (EXC_RETURN bit 2).

The parser accepts `NAME=value`, `NAME: value`, GDB `x/8wx` output and OpenOCD `mdw` output, mixed
in any order. An `LR` that starts with `0xFF` is taken as EXC_RETURN, any other `LR` as the stacked one.

## What it knows

Besides decoding every bit, it checks for the combinations that cost the most hours:

- `PRECISERR` with `BFAR` near 0: a member access through a NULL pointer;
- `IMPRECISERR`: how to make it precise on M3/M4 (`ACTLR.DISDEFWBUF`) and why the PC is off;
- `NOCP`: FPU instructions before `CPACR` enables CP10/CP11 (custom startup, bootloader skipping `SystemInit`);
- `INVSTATE`: branch without the Thumb bit, typically a bootloader jump or a NULL function pointer;
- `STKERR` / `MSTKERR` / `STKOF`: stack overflow, and why the stacked frame is not trustworthy then;
- `VECTTBL`: `VTOR` not set after a bootloader jump;
- `DEBUGEVT`: semihosting `printf` or `BKPT` with no debugger attached;
- all flags zero: you are probably in `Default_Handler` (an IRQ with a misspelled or C++-mangled handler name);
- `PC`/`LR`/address equal to fill patterns (`0xA5A5A5A5` FreeRTOS stack fill, erased flash `0xFFFFFFFF`, ...);
- ARMv8-M: integrity signature in the dump, `DCRS=0`, Secure/Non-secure stacks from EXC_RETURN.

## CLI

Needs Node.js 18 or newer, no dependencies.

```sh
git clone https://github.com/carresed/cortex-m-fault-decoder && cd cortex-m-fault-decoder
node cli/fault-decoder.mjs CFSR=0x00020000 HFSR=0x40000000 PC=0x00000000
node cli/fault-decoder.mjs < uart-log.txt      # output of fault_dump.c
node cli/fault-decoder.mjs --json < dump.txt
npm test
```

Exit code is 1 when a fault bit is set, so it can gate a HIL test.

## Layout

| Path | What |
|---|---|
| `src/decoder.js` | parser and decoder, pure functions, shared by web page and CLI |
| `index.html`, `app.js`, `style.css` | the web page (GitHub Pages) |
| `cli/fault-decoder.mjs` | command line |
| `firmware/fault_dump.c` | drop-in fault handler that prints the values |
| `gdb/fault.gdb` | GDB `fault` command |
| `test/` | test cases (`npm test`) |

References: ARMv7-M Architecture Reference Manual (B3.2.15–B3.2.18), ARMv8-M Architecture Reference
Manual (D1.2), Cortex-M4/M7 Technical Reference Manuals (ACTLR).

Found a fault it explains badly? Open an issue with the dump: that is how the list above grew.

---

MIT · Davide Carrese · [carrese.eu](https://carrese.eu) · notes on bugs like these at [carrese.eu/blog](https://carrese.eu/blog/)
