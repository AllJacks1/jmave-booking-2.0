/**
 * Amounts in words for formal quotations: 6800000 →
 * "Sixty-Eight Thousand Pesos Only"; 158050 →
 * "One Thousand Five Hundred Eighty Pesos and 50/100 Only". Pure.
 */
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const SCALES = ["", "Thousand", "Million", "Billion"];

function belowThousand(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (rest >= 20) parts.push(rest % 10 ? `${TENS[Math.floor(rest / 10)]}-${ONES[rest % 10]}` : TENS[Math.floor(rest / 10)]);
  else if (rest) parts.push(ONES[rest]);
  return parts.join(" ");
}

/** Whole number in words: 68000 → "Sixty-Eight Thousand"; 0 → "Zero". */
export function numberInWords(n: number): string {
  if (!Number.isInteger(n) || n < 0) throw new Error("numberInWords: whole, non-negative numbers only");
  if (n === 0) return "Zero";
  const groups: string[] = [];
  let rest = n;
  for (let i = 0; rest > 0; i++) {
    const chunk = rest % 1000;
    if (chunk) groups.unshift([belowThousand(chunk), SCALES[i]].filter(Boolean).join(" "));
    rest = Math.floor(rest / 1000);
  }
  return groups.join(" ");
}

export function pesosInWords(centavos: number): string {
  const abs = Math.abs(Math.round(centavos));
  const pesos = Math.floor(abs / 100);
  const cents = abs % 100;
  const sign = centavos < 0 ? "Minus " : "";
  const unit = pesos === 1 ? "Peso" : "Pesos";
  return cents ? `${sign}${numberInWords(pesos)} ${unit} and ${String(cents).padStart(2, "0")}/100 Only` : `${sign}${numberInWords(pesos)} ${unit} Only`;
}
