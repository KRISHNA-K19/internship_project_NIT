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

// Convert paise amount to words in Indian Rupees
export function paiseToWords(paisa: number | bigint | string | null | undefined): string {
  if (paisa === null || paisa === undefined) return 'Zero Rupees Only';
  const val = typeof paisa === 'string' ? BigInt(paisa) : BigInt(Math.round(Number(paisa)));
  const rupees = Number(val / HUNDRED_BI);

  if (rupees === 0) return 'Zero Rupees Only';

  const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 
                 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function convertLessThanOneThousand(n: number): string {
    let current = '';
    if (n >= 100) {
      current += units[Math.floor(n / 100)] + ' Hundred ';
      n %= 100;
    }
    if (n > 0) {
      if (n < 20) {
        current += units[n] + ' ';
      } else {
        current += tens[Math.floor(n / 10)] + ' ';
        if (n % 10 > 0) {
          current += units[n % 10] + ' ';
        }
      }
    }
    return current.trim();
  }

  let num = rupees;
  let words = '';

  const crores = Math.floor(num / 10000000);
  num %= 10000000;
  if (crores > 0) {
    words += convertLessThanOneThousand(crores) + ' Crore ';
  }

  const lakhs = Math.floor(num / 100000);
  num %= 100000;
  if (lakhs > 0) {
    words += convertLessThanOneThousand(lakhs) + ' Lakh ';
  }

  const thousands = Math.floor(num / 1000);
  num %= 1000;
  if (thousands > 0) {
    words += convertLessThanOneThousand(thousands) + ' Thousand ';
  }

  if (num > 0) {
    words += convertLessThanOneThousand(num);
  }

  return `INR ${words.trim()} Only`;
}
