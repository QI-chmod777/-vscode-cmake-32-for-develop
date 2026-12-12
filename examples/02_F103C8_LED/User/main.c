#include "stm32f10x.h"

static void delay(volatile uint32_t count)
{
    while (count-- > 0U) {
    }
}

int main(void)
{
    GPIO_InitTypeDef gpio;

    SystemCoreClockUpdate();
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOC, ENABLE);

    gpio.GPIO_Pin = GPIO_Pin_13;
    gpio.GPIO_Speed = GPIO_Speed_2MHz;
    gpio.GPIO_Mode = GPIO_Mode_Out_PP;
    GPIO_Init(GPIOC, &gpio);

    for (;;) {
        GPIO_WriteBit(GPIOC, GPIO_Pin_13, Bit_SET);
        delay(SystemCoreClock / 20U);
        GPIO_WriteBit(GPIOC, GPIO_Pin_13, Bit_RESET);
        delay(SystemCoreClock / 20U);
    }
}
