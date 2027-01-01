/** Only the first payment of a plan is taken with the registration, so only that one can show as paid. */
export const isScheduledPaymentPaid = (index: number, confirmedCents: number) => index === 0 && confirmedCents > 0;
