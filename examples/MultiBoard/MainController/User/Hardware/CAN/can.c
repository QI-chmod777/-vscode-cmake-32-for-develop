#include "can.h"

volatile uint8_t lab_init_status;
volatile uint8_t lab_loopback_done;
volatile uint8_t lab_last_tx_status;
volatile uint32_t lab_pclk1_hz;
volatile uint32_t lab_last_esr;
volatile LabObservation lab_frames[1];

uint8_t elapsed_millisecond(void)
{
    return (SysTick->CTRL & SysTick_CTRL_COUNTFLAG_Msk) != 0u;
}

void configure_filter(uint16_t id)
{
    CAN_FilterInitTypeDef filter;
    filter.CAN_FilterIdHigh = (uint16_t)((uint32_t)id <<5);
    filter.CAN_FilterIdLow = 0u;
    filter.CAN_FilterMaskIdHigh = 0u;
    filter.CAN_FilterMaskIdLow = 0u;

    filter.CAN_FilterFIFOAssignment = CAN_Filter_FIFO0;
    filter.CAN_FilterNumber = 0u;
    filter.CAN_FilterMode = CAN_FilterMode_IdMask;
    filter.CAN_FilterScale = CAN_FilterScale_32bit;
    filter.CAN_FilterActivation = ENABLE;

    CAN_FilterInit(&filter);
}

uint8_t configure_can(void)
{
    CAN_InitTypeDef   config;
    RCC_ClocksTypeDef clocks;
    const uint32_t divisor = LAB_CAN_BITRATE * LAB_CAN_TQ_PER_BIT;
    uint32_t prescaler;
    /*拿到板子时钟频率*/
    RCC_GetClocksFreq(&clocks);
    lab_pclk1_hz = clocks.PCLK1_Frequency;
    prescaler = lab_pclk1_hz / divisor;/*计算分频值*/

    if (lab_pclk1_hz % divisor !=0u||prescaler == 0u||prescaler > 1024u) {
        return 1u;
    }

    /*开启CAN1的时钟，复位外设*/
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_CAN1,ENABLE);
    CAN_DeInit(CAN1);
    CAN_StructInit(&config);

    config.CAN_Mode = CAN_Mode_LoopBack;
    config.CAN_SJW = CAN_SJW_1tq;
    config.CAN_BS1 = CAN_BS1_15tq;
    config.CAN_BS2 = CAN_BS2_2tq;
    config.CAN_Prescaler = (uint16_t) prescaler;
    config.CAN_NART = ENABLE;
    config.CAN_ABOM = DISABLE;

    /*提交配置*/
    if (CAN_Init(CAN1,&config) != CAN_InitStatus_Success) {
        return 2u;
    }

    configure_filter(LAB_ID_COUNTER);
    return 3U;
}

uint8_t send_two_bytes(uint16_t id,uint8_t first,uint8_t second)
{
    CanTxMsg tx ={0};
    uint8_t mailbox;
    uint8_t status;
    uint8_t remaining_ms = 20u;

    tx.StdId = id;
    tx.IDE = CAN_Id_Standard;
    tx.RTR = CAN_RTR_Data;
    tx.DLC = 2u;
    tx.Data[0] = first;
    tx.Data[1] = second;

    mailbox = CAN_Transmit(CAN1,&tx);
    if(mailbox == CAN_TxStatus_NoMailBox){
        status = 0x10u;
    }
    else{
        (void)elapsed_millisecond();

        while ((status = CAN_TransmitStatus(CAN1,mailbox)) == CAN_TxStatus_Pending) {
            if (elapsed_millisecond()&& (--remaining_ms == 0u)) {
                CAN_CancelTransmit(CAN1,mailbox);
                status = 0x11u;
                break;
            }
        }
    }
    lab_last_tx_status = status;
    lab_last_esr = CAN1->ESR;
    return status;
}

void run_loopback_test(void)
{
    unsigned int remaining_ms = 5u;
    CanRxMsg rx = {0};
    lab_frames[0].tx_status = send_two_bytes(LAB_ID_COUNTER, 0x34u, 0x12u);

    (void)elapsed_millisecond();
    while (CAN_MessagePending(CAN1, CAN_FIFO0) == 0u) {
        if (elapsed_millisecond() && --remaining_ms == 0u) {
            break;   /* 5 ms 内没等到，结束等待 */
        }
    }

    lab_frames[0].rx_pending = CAN_MessagePending(CAN1, CAN_FIFO0);
    if (lab_frames[0].rx_pending != 0u) {
        CAN_Receive(CAN1, CAN_FIFO0, &rx);  /* 取走 FIFO 队首并释放位置 */
        lab_frames[0].rx = rx;              /* 结构体整体复制，存进记录本 */
    }

    lab_loopback_done = 1u;
}
