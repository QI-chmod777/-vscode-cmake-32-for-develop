#ifndef VOFA_CONFIG_H
#define VOFA_CONFIG_H

/* VOFA+ 应用层参数。
 * 串口实例、GPIO 引脚、数据位、校验位和停止位统一由 uart.h/uart.c 配置。
 */
#define VOFA_BAUDRATE               115200U

/* 单帧最多通道数，同时决定发送缓冲区大小。 */
#define VOFA_MAX_CHANNELS           8U

#endif /* VOFA_CONFIG_H */
