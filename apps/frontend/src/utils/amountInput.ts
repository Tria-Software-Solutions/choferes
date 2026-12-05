import type React from "react";

// Helpers for money inputs that format themselves while the user types:
// "1234567,5" → "1.234.567,5" (dot = thousands, comma = decimals, max 2).

const groupThousands = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Formats a number for display in an input, e.g. 20285.52 → "20.285,52". */
export const formatAmountNumber = (value: number): string => {
  const safe = Number.isFinite(value) ? value : 0;
  const [integer, decimals] = Math.abs(safe).toFixed(2).split(".");
  return `${safe < 0 ? "-" : ""}${groupThousands(integer)},${decimals}`;
};

/** Normalizes whatever was typed/pasted into the "1.234,56" display format. */
export const formatAmountInput = (raw: string, allowNegative = false): string => {
  const negative = allowNegative && raw.trim().startsWith("-");
  const cleaned = raw.replace(/[^\d,]/g, "");
  const commaIndex = cleaned.indexOf(",");
  const integerRaw = commaIndex === -1 ? cleaned : cleaned.slice(0, commaIndex);
  const decimals =
    commaIndex === -1 ? null : cleaned.slice(commaIndex + 1).replace(/,/g, "").slice(0, 2);

  let integer = integerRaw.replace(/^0+(?=\d)/, "");
  if (integer === "" && decimals !== null) integer = "0";

  return `${negative ? "-" : ""}${groupThousands(integer)}${decimals !== null ? `,${decimals}` : ""}`;
};

/**
 * onChange handler: formats the typed value live and keeps the caret next to
 * the digit the user was editing. A typed "." is treated as the decimal comma.
 */
export const handleAmountInput = (
  event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  allowNegative: boolean,
  apply: (formatted: string) => void,
): void => {
  const element = event.target;
  let raw = element.value;
  const caret = element.selectionStart ?? raw.length;

  const typed = (event.nativeEvent as InputEvent | undefined)?.data;
  if (typed === "." && caret > 0 && raw[caret - 1] === ".") {
    raw = `${raw.slice(0, caret - 1)},${raw.slice(caret)}`;
  }

  const formatted = formatAmountInput(raw, allowNegative);
  const significantBefore = raw.slice(0, caret).replace(/[^\d,-]/g, "").length;

  apply(formatted);

  window.requestAnimationFrame(() => {
    let counted = 0;
    let position = 0;
    while (position < formatted.length && counted < significantBefore) {
      if (/[\d,-]/.test(formatted[position])) counted += 1;
      position += 1;
    }
    try {
      element.setSelectionRange(position, position);
    } catch {
      // Input type does not support selection: nothing to restore.
    }
  });
};
