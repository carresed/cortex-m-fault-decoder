# cortex-m-fault-decoder — GDB helper
#   (gdb) source gdb/fault.gdb
#   (gdb) break HardFault_Handler
#   (gdb) continue            ... when it stops at the first instruction of the handler:
#   (gdb) fault
# Paste the output into the decoder. Run it before the handler changes LR.

define fault
  printf "CFSR=0x%08X\n", *(unsigned int *)0xE000ED28
  printf "HFSR=0x%08X\n", *(unsigned int *)0xE000ED2C
  printf "MMFAR=0x%08X\n", *(unsigned int *)0xE000ED34
  printf "BFAR=0x%08X\n", *(unsigned int *)0xE000ED38
  printf "EXC_RETURN=0x%08X\n", $lr
  if ($lr & 4)
    x/8wx $psp
  else
    x/8wx $msp
  end
end
document fault
Print CFSR, HFSR, MMFAR, BFAR, EXC_RETURN and the stacked frame for cortex-m-fault-decoder.
end
