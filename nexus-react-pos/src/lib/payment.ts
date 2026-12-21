export type Payment = {
  method: 'Cash' | 'UPI' | 'Split' | 'Khata';
  cash: number;
  upi: number;
  credit: number;
  tendered: number;
  change: number;
  verifiedByCashier: boolean;
  accountId?: string;
  newCustomer?: boolean;
  upiId?: string;
  openingBalance?: number;
};

export function paise(text: string) {
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export const money = (value: number) => '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function paymentText(p: Payment) {
  const rs = (value: number) => 'Rs.' + value.toFixed(2);
  if (p.method === 'Khata') return 'Khata - due ' + rs(p.credit);
  if (p.method === 'Cash') return 'Cash ' + rs(p.cash) + ' / Change ' + rs(p.change);
  if (p.method === 'Split') return 'Cash ' + rs(p.cash) + ' + UPI ' + rs(p.upi);
  return 'UPI ' + rs(p.upi);
}
