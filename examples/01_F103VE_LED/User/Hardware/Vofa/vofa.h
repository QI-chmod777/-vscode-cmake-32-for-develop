#ifndef VOFA_H
#define VOFA_H

#include <stddef.h>

#include "vofa_config.h"

/* VOFA+（FireWater 协议）发送驱动。
 *
 * 目标板：野火指南者 STM32F103VET6。
 * 板载 CH340G 已将 USART1 的 PA9(TX)/PA10(RX) 接到“USB转串口”接口，
 * 因此 VOFA+ 直接选择该 USB 串口即可，无需额外接线。
 *
 * 通道数和 VOFA+ 波特率在 vofa_config.h 中配置；
 * 串口实例和引脚在 uart.h/uart.c 中配置。
 */

/* 初始化 VOFA+ 使用的 UART 驱动。 */
void VOFA_Init(void);

/* 发送一帧 FireWater 数据。
 * channels 指向采样数组，count 为通道数（1 ~ VOFA_MAX_CHANNELS）。
 * channels[0] 对应 CH0，后续元素依次对应后续通道。
 * 每个数值按 %.3f 输出，以逗号分隔，以 '\n' 结束。
 * 成功返回 1；参数非法、数值不是有限值或格式化失败返回 0。
 * 函数会阻塞到整帧发送完成，调用期间应独占该串口。
 */
int VOFA_SendFrame(const float *channels, size_t count);

#endif /* VOFA_H */
