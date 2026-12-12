#include <float.h>
#include <stdio.h>
#include "vofa.h"
#include "uart.h"

/* 单个通道最多占 45 字节：符号 1 + 整数 39 + 小数点 1 + 小数 3 + 逗号 1。 */
#define VOFA_BYTES_PER_CHANNEL 45U

void VOFA_Init(void)
{
    /* USART1、PA9/PA10 和 8N1 配置由 uart 驱动统一完成。 */
    UART_Init(VOFA_BAUDRATE);
}

int VOFA_SendFrame(const float *channels, size_t count)
{
    /* 额外留 1 字节给 snprintf 写入字符串结束符 '\0'。 */
    char frame[VOFA_MAX_CHANNELS * VOFA_BYTES_PER_CHANNEL + 1U];
    size_t length = 0U;
    size_t index;

    if (channels == NULL || count == 0U || count > VOFA_MAX_CHANNELS) {
        return 0;
    }

    /* 先在缓冲区拼好整帧，确保所有通道都有效后再发送。 */
    for (index = 0U; index < count; ++index) {
        float value = channels[index];
        size_t remaining = sizeof(frame) - length;
        int written;

        /* 无穷大超出有限范围，NaN 不满足范围比较。 */
        if (!(value >= -FLT_MAX && value <= FLT_MAX)) {
            return 0;
        }

        /* 从第二个通道开始在数值前插入逗号，每个数值保留三位小数。 */
        written = snprintf(frame + length, remaining, "%s%.3f",
                           index == 0U ? "" : ",", (double)value);
        /* snprintf 的返回长度不含 '\0'，达到剩余容量表示输出被截断。 */
        if (written < 0 || (size_t)written >= remaining) {
            return 0;
        }
        length += (size_t)written;
    }

    /* 用换行符覆盖 '\0' 作为 FireWater 帧尾，按字节数发送。 */
    frame[length++] = '\n';
    UART_SendBuffer((const uint8_t *)frame, (uint16_t)length);

    return 1;
}
