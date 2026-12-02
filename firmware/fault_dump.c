/*
 * fault_dump.c — print every register cortex-m-fault-decoder needs, in a format you can paste
 * as it is into https://carresed.github.io/cortex-m-fault-decoder/ or `fault-decoder`.
 *
 * Cortex-M3/M4/M7/M33/M55 (ARMv7-M, ARMv8-M Mainline). Add this file to the build and remove
 * the HardFault_Handler (and MemManage/BusFault/UsageFault handlers) from your startup or
 * stm32xxxx_it.c. Output goes through FAULT_PRINTF (default: printf), so retarget it to a UART
 * that still works without interrupts or DMA.
 *
 * Keep it simple on purpose: the system is in an unknown state. If the fault happened inside
 * printf or malloc, define FAULT_PRINTF as a polled UART function of your own.
 *
 * MIT License — Davide Carrese (https://carrese.eu)
 */
#include <stdint.h>
#include <stdio.h>

#ifndef FAULT_PRINTF
#define FAULT_PRINTF printf
#endif
#ifndef FAULT_HAS_SFSR          /* 1 on ARMv8-M with TrustZone, Secure side (e.g. STM32L5/U5/H5 secure) */
#define FAULT_HAS_SFSR 0
#endif

#define REG(addr) (*(volatile uint32_t *)(addr))
#define HEX(v)    ((unsigned long)(v))

void fault_dump(uint32_t *frame, uint32_t exc_return) __attribute__((used, noreturn));

void fault_dump(uint32_t *frame, uint32_t exc_return)
{
    /* Read the status registers first: nothing else must touch them. */
    uint32_t cfsr = REG(0xE000ED28u), hfsr = REG(0xE000ED2Cu);
    uint32_t mmfar = REG(0xE000ED34u), bfar = REG(0xE000ED38u);

    /* ARMv8-M: DCRS=0 means R4-R11 and the integrity signature were stacked first. */
    if ((exc_return & 0x20u) == 0u)
        frame += 10;

    FAULT_PRINTF("\r\n--- cortex-m fault ---\r\n");
    FAULT_PRINTF("CFSR=0x%08lX\r\nHFSR=0x%08lX\r\n", HEX(cfsr), HEX(hfsr));
    FAULT_PRINTF("MMFAR=0x%08lX\r\nBFAR=0x%08lX\r\n", HEX(mmfar), HEX(bfar));
#if FAULT_HAS_SFSR
    FAULT_PRINTF("SFSR=0x%08lX\r\nSFAR=0x%08lX\r\n", HEX(REG(0xE000EDE4u)), HEX(REG(0xE000EDE8u)));
#endif
    FAULT_PRINTF("EXC_RETURN=0x%08lX\r\n", HEX(exc_return));
    FAULT_PRINTF("R0=0x%08lX R1=0x%08lX R2=0x%08lX R3=0x%08lX\r\n", HEX(frame[0]), HEX(frame[1]), HEX(frame[2]), HEX(frame[3]));
    FAULT_PRINTF("R12=0x%08lX LR=0x%08lX PC=0x%08lX xPSR=0x%08lX\r\n", HEX(frame[4]), HEX(frame[5]), HEX(frame[6]), HEX(frame[7]));
    FAULT_PRINTF("--- end ---\r\n");

    /* Stop here if a debugger is attached, otherwise wait (or reset: NVIC_SystemReset()). */
    if (REG(0xE000EDF0u) & 1u)          /* CoreDebug->DHCSR.C_DEBUGEN */
        __asm volatile("bkpt #0");
    for (;;) {
    }
}

/* Pick the stack that holds the frame (EXC_RETURN bit 2: 0 = MSP, 1 = PSP) and pass LR along. */
__attribute__((naked)) void HardFault_Handler(void)
{
    __asm volatile(
        "tst   lr, #4      \n"
        "ite   eq          \n"
        "mrseq r0, msp     \n"
        "mrsne r0, psp     \n"
        "mov   r1, lr      \n"
        "b     fault_dump  \n");
}

/* Same dump for the configurable faults, if you enable them in SCB->SHCSR. */
void MemManage_Handler(void) __attribute__((naked, alias("HardFault_Handler")));
void BusFault_Handler(void) __attribute__((naked, alias("HardFault_Handler")));
void UsageFault_Handler(void) __attribute__((naked, alias("HardFault_Handler")));
