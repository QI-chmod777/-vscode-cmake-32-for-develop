#ifndef _CAN_H
#define _CAN_H

#include "stm32f10x.h"
#include "stm32f10x_can.h"
#include "stm32f10x_gpio.h"
#include "stm32f10x_rcc.h"

/*波特率设置为5MHZ,tq：18校验位0x123*/
#define LAB_CAN_BITRATE    500000u
#define LAB_CAN_TQ_PER_BIT 18u
#define LAB_ID_COUNTER     0x123u

typedef struct{
    uint8_t tx_status;
    uint8_t rx_pending;
    CanRxMsg rx;
} LabObservation;

extern volatile uint8_t lab_init_status;
extern volatile uint8_t lab_loopback_done;
extern volatile uint8_t lab_last_tx_status;
extern volatile uint32_t lab_pclk1_hz;
extern volatile uint32_t lab_last_esr;
extern volatile LabObservation lab_frames[1];

uint8_t elapsed_millisecond(void);
void configure_filter(uint16_t id);
uint8_t configure_can(void);
uint8_t send_two_bytes(uint16_t id,uint8_t first,uint8_t second);
void run_loopback_test(void);

#endif
