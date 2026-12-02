# cortex-m-fault-decoder

> **Status: in progress** (topic `in-progress`, removed when the first release is out)

Paste the fault status registers (CFSR, HFSR, MMFAR, BFAR, SFSR) and the stacked exception frame
from a Cortex-M3/M4/M7/M33 HardFault, get the cause in plain words: which fault, at which
address, and the most likely bug behind it.

Planned:

- a static web page, nothing leaves your browser;
- a small CLI for logs and CI;
- examples of real faults: unaligned access, imprecise bus fault, stack overflow into a guard
  region, FPU lazy stacking, calling a function pointer that is NULL.

Background: [Embedded Notes](https://blog.carrese.eu) · [carrese.eu](https://carrese.eu)
