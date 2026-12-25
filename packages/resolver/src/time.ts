export { NEARLY, STEPS_PER_BAR } from '@score/instruments'

/** Logarithms and powers differ in their last digit between machines. Rounding there makes a plan the same everywhere. */
export const settle = (value: number, digits = 12): number => Number(value.toPrecision(digits))
