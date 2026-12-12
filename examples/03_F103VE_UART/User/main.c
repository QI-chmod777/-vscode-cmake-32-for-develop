#include "stm32f10x.h"
#include "uart.h"

static void delay(volatile uint32_t count)
{
    while (count-- > 0U) {
    }
}

int main(void)
{
    SystemCoreClockUpdate();
    UART_Init(115200U);

    for (;;) {
        UART_SendString("STM32F103VE UART example\r\n");
        delay(SystemCoreClock / 2U);
    }
}
