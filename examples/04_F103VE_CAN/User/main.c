#include "stm32f10x.h"
#include "can.h"

int main(void)
{
    uint32_t tick_per_ms;
    SystemCoreClockUpdate();

    lab_init_status = configure_can();
    if (lab_init_status != 3u) {
        for (; ; ) {

        }
    }

    tick_per_ms = SystemCoreClock / 1000u;
    SysTick->LOAD = tick_per_ms - 1u;
    SysTick->VAL  = 0u;
    SysTick->CTRL = SysTick_CTRL_CLKSOURCE_Msk | SysTick_CTRL_ENABLE_Msk;

    run_loopback_test();
    
    for (; ; ) {

    }
}
