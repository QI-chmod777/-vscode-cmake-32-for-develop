#include "uart.h"

#include <stddef.h>

#include "stm32f10x_gpio.h"
#include "stm32f10x_rcc.h"
#include "stm32f10x_usart.h"

static void UART_WaitTxComplete(void)
{
    while (USART_GetFlagStatus(UART_USART, USART_FLAG_TC) == RESET) {
    }
}

void UART_Init(uint32_t baudrate)
{
    GPIO_InitTypeDef gpio;
    USART_InitTypeDef usart;

    if (baudrate == 0U) {
        return;
    }

    UART_GPIO_CLK_CMD(UART_GPIO_CLK, ENABLE);
    UART_USART_CLK_CMD(UART_USART_CLK, ENABLE);

    /* PA9：复用推挽输出，由 USART1 驱动 TX。 */
    gpio.GPIO_Pin = UART_TX_PIN;
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_Init(UART_GPIO_PORT, &gpio);

    /* PA10：浮空输入，接收 CH340G 发来的数据。 */
    gpio.GPIO_Pin = UART_RX_PIN;
    gpio.GPIO_Mode = GPIO_Mode_IN_FLOATING;
    GPIO_Init(UART_GPIO_PORT, &gpio);

    usart.USART_BaudRate = baudrate;
    usart.USART_WordLength = USART_WordLength_8b;
    usart.USART_StopBits = USART_StopBits_1;
    usart.USART_Parity = USART_Parity_No;
    usart.USART_HardwareFlowControl = USART_HardwareFlowControl_None;
    usart.USART_Mode = USART_Mode_Tx | USART_Mode_Rx;

    USART_Init(UART_USART, &usart);
    USART_Cmd(UART_USART, ENABLE);
}

void UART_SendByte(uint8_t data)
{
    while (USART_GetFlagStatus(UART_USART, USART_FLAG_TXE) == RESET) {
    }
    USART_SendData(UART_USART, data);
}

void UART_SendBuffer(const uint8_t *data, uint16_t length)
{
    uint16_t index;

    if (data == NULL || length == 0U) {
        return;
    }

    for (index = 0U; index < length; ++index) {
        UART_SendByte(data[index]);
    }

    UART_WaitTxComplete();
}

void UART_SendString(const char *text)
{
    if (text == NULL) {
        return;
    }

    while (*text != '\0') {
        UART_SendByte((uint8_t)*text);
        ++text;
    }

    UART_WaitTxComplete();
}

uint8_t UART_ReadByte(uint8_t *data)
{
    if (data == NULL) {
        return 0U;
    }

    /* 清除溢出错误，避免接收标志一直异常。 */
    if (USART_GetFlagStatus(UART_USART, USART_FLAG_ORE) != RESET) {
        (void)USART_ReceiveData(UART_USART);
    }

    if (USART_GetFlagStatus(UART_USART, USART_FLAG_RXNE) == RESET) {
        return 0U;
    }

    *data = (uint8_t)USART_ReceiveData(UART_USART);
    return 1U;
}

uint16_t UART_ReadBuffer(uint8_t *buffer, uint16_t capacity)
{
    uint16_t count = 0U;

    if (buffer == NULL) {
        return 0U;
    }

    while (count < capacity && UART_ReadByte(&buffer[count]) != 0U) {
        ++count;
    }

    return count;
}
