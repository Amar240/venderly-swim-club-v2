export const PIN_LENGTH = 6;

// The keypad's digits in order, with 0 at both ends.
const RUN_UP = "01234567890";
const RUN_DOWN = "09876543210";

/** Says why a PIN cannot be used, or null when it can. The server applies the same rule in src/lib/staffPins.ts. */
export const getPinProblem = (pin: string): string | null => {
  if (!/^\d{6}$/.test(pin)) return "The PIN must be exactly 6 digits.";
  if (/^(\d)\1+$/.test(pin)) {
    return "This PIN is too easy to guess because it repeats the same digit. Choose a different one.";
  }
  if (RUN_UP.includes(pin) || RUN_DOWN.includes(pin)) {
    return "This PIN is too easy to guess because its digits are in order. Choose a different one.";
  }
  return null;
};
