import { money, type Payment } from '../lib/payment';
import './PaymentMotion.css';

type Props =
  | { method: Payment['method']; payment?: never; creditConfirmed?: never }
  | { method?: never; payment: Payment; creditConfirmed: boolean };

function Phone() {
  return (
    <span className="pm-phone">
      <span className="pm-glass"><span className="pm-rupee">₹</span></span>
    </span>
  );
}

function Ledger({ amount }: { amount: string }) {
  return (
    <>
      <span className="pm-book">
        <span className="pm-page">
          <span className="pm-amount" style={{ fontSize: Math.min(22, 124 / amount.length) }}>{amount}</span>
        </span>
        <span className="pm-cover">
          <span className="pm-inside" />
          <span className="pm-front">₹</span>
        </span>
      </span>
      <span className="pm-pencil" />
    </>
  );
}

// This component only reads payment data. The existing checkout owns verification and saving.
export default function PaymentMotion({ method, payment, creditConfirmed }: Props) {
  const kind = payment?.method ?? method;
  if (!kind) return null;
  if (payment) {
    if (kind === 'Khata' && !creditConfirmed) return null;
    if ((kind === 'UPI' || kind === 'Split') && !payment.verifiedByCashier) return null;
  }

  return (
    <span aria-hidden="true" className={payment ? 'pm-stage pm-done' : 'pm-stage'}>
      <span key={kind} className={'pm-art pm-' + kind.toLowerCase()}>
        {kind === 'Cash' && <>
          <span className="pm-drawer">
            <span className="pm-tray" />
            <span className="pm-face" />
          </span>
          <span className="pm-note">₹</span>
          <span className="pm-note pm-second">₹</span>
        </>}
        {(kind === 'UPI' || kind === 'Split') && <Phone />}
        {kind === 'Split' && <>
          <span className="pm-note">₹</span>
          <span className="pm-plus">+</span>
        </>}
        {kind === 'Khata' && <Ledger amount={payment ? money(payment.credit) : ''} />}
        {payment && kind !== 'Khata' && <span className="pm-tick" />}
      </span>
    </span>
  );
}
