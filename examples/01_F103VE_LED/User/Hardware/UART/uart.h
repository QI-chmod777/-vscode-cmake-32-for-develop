#ifndef UART_H
#define UART_H

#include <stdint.h>
#include "stm32f10x.h"

/* ==========================================================================
 * 串口驱动板级配置
 * --------------------------------------------------------------------------
 * 默认使用 USART1：
 *     PA9  (USART1_TX) ---> CH340G RXD
 *     PA10 (USART1_RX) <--- CH340G TXD
 * ========================================================================== */
#define UART_USART                  USART1
#define UART_USART_CLK              RCC_APB2Periph_USART1
#define UART_USART_CLK_CMD          RCC_APB2PeriphClockCmd

#define UART_GPIO_PORT              GPIOA
#define UART_GPIO_CLK               RCC_APB2Periph_GPIOA
#define UART_GPIO_CLK_CMD           RCC_APB2PeriphClockCmd
#define UART_TX_PIN                 GPIO_Pin_9
#define UART_RX_PIN                 GPIO_Pin_10

#define UART_DEFAULT_BAUDRATE       115200U

/* 初始化 USART1，参数为波特率，固定使用 8 位数据、无校验、1 位停止位。 */
void UART_Init(uint32_t baudrate);

/* 发送一个字节；TXE 有效即可写入，不等待最后一个停止位发送完成。 */
void UART_SendByte(uint8_t data);

/* 发送指定长度的数据，并等待最后一个字节完全发送完成。 */
void UART_SendBuffer(const uint8_t *data, uint16_t length);

/* 发送以 '\0' 结尾的字符串，并等待发送完成。 */
void UART_SendString(const char *text);

/* 轮询接收一个字节。收到返回 1，没有数据返回 0。 */
uint8_t UART_ReadByte(uint8_t *data);

/* 轮询读取多个字节，返回实际读到的字节数。 */
uint16_t UART_ReadBuffer(uint8_t *buffer, uint16_t capacity);

#endif /* UART_H */
