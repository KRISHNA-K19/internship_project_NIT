// Utility for exact integer paise currency calculations and display
// Ensures no floating-point rounding drift in accounting and UI displays.

const ZERO_BI = BigInt(0);
const HUNDRED_BI = BigInt(100);

export function formatPaiseToRupees(paisa: number | bigint | string | null | undefined): string {
  if (paisa === null || paisa === undefined) return '₹0.00';
  const val = typeof paisa === 'string' ? BigInt(paisa) : BigInt(Math.round(Number(paisa)));
  const isNegative = val < ZERO_BI;
  const absVal = isNegative ? -val : val;
  const rupees = absVal / HUNDRED_BI;
  const paise = absVal % HUNDRED_BI;
  const paiseStr = paise.toString().padStart(2, '0');
  
  // Format rupees with Indian numbering system (e.g., 1,23,456)
  const rupeesStr = rupees.toString();
  let formattedRupees = rupeesStr;
  if (rupeesStr.length > 3) {
    const lastThree = rupeesStr.substring(rupeesStr.length - 3);
    const otherNumbers = rupeesStr.substring(0, rupeesStr.length - 3);
    formattedRupees = otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + lastThree;
  }
  
  return `${isNegative ? '-' : ''}₹${formattedRupees}.${paiseStr}`;
}

export function rupeesToPaise(rupees: number | string): bigint {
  const num = typeof rupees === 'string' ? parseFloat(rupees) : rupees;
  if (isNaN(num)) return ZERO_BI;
  return BigInt(Math.round(num * 100));
}
