import PaymentMotion from './PaymentMotion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { subscribeToKhata, khataKey, isFirebaseReady, type KhataAccount } from '../lib/firebase';
import { qrDataUrl, upiPayLink } from '../lib/upiQr';
import { money, paise, type Payment } from '../lib/payment';
import './PaymentPanel.css';

type Props = {
  total: number; count: number; shop: string; upiId?: string;
  name: string; phone: string; busy: boolean;
  onClose: () => void;
  onConfirm: (payment: Payment, name: string, phone: string) => void;
};
const methods = ['Cash', 'UPI', 'Khata', 'Split'] as const;
const icons = [
  'M2 5h20v14H2z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M15 14v3h6v4m-6 0h1',
  'M5 3h15v18H5z M3 7h4M3 12h4M3 17h4M11 8h5M11 12h5',
  'M12 21V11L5 4m0 6V4h6M12 11l7-7m-6 0h6v6',
];

function SplitBreakdown({ cash, due }: { cash: number; due: number }) {
  // Both inputs are integer paise. Round only for display.
  const share = cash / due;
  const tenths = Math.round(share * 1000);
  const percent = (n: number) => n === 0 ? '<0.1%' : n === 1000 ? '>99.9%' : (n / 10) + '%';
  return (
    <div className="pay-breakdown" aria-live="polite" aria-atomic="true">
      <div className="pay-parts">
        <span>Cash · {percent(tenths)}<strong>{money(cash / 100)}</strong></span>
        <span>UPI · {percent(1000 - tenths)}<strong>{money((due - cash) / 100)}</strong></span>
      </div>
      <div className="pay-track" aria-hidden="true">
        <div style={{ transform: `scaleX(${share})` }} />
      </div>
    </div>
  );
}

function CustomerLabel({ customer, selected = false }: { customer: KhataAccount; selected?: boolean }) {
  return <>
    <span className="pay-avatar" aria-hidden="true">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21v-2c0-6 16-6 16 0v2" /></svg>
    </span>
    <span className="pay-contact">{customer.name}<small>{customer.phone}</small></span>
    {selected ? <span className="pay-selected">✓ Change</span> : <span aria-hidden="true">›</span>}
  </>;
}

export default function PaymentPanel(props: Props) {
  const [method, setMethod] = useState<Payment['method']>('Cash');
  const [cash, setCash] = useState('');
  const [split, setSplit] = useState('');
  const [verified, setVerified] = useState('');
  const [accounts, setAccounts] = useState<KhataAccount[] | null>(null);
  const [search, setSearch] = useState(props.phone || props.name);
  const [selected, setSelected] = useState('');
  const [create, setCreate] = useState(false);
  const [name, setName] = useState(props.name);
  const [phone, setPhone] = useState(props.phone);
  const cashInput = useRef<HTMLInputElement>(null);
  const pickCash = (value: number) => {
    setCash(String(value));
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cashInput.current?.animate?.([{ color: '#147856' }, { color: '#102142' }], 180);
    }
  };
  const credit = method === 'Khata';
  const digital = method === 'UPI' || method === 'Split';
  const due = Math.round(props.total * 100);
  const entered = paise(method === 'Split' ? split : cash);
  const cashPart = method === 'Cash' ? due : method === 'Split' ? entered ?? 0 : 0;
  const validSplit = method !== 'Split' || (cashPart > 0 && cashPart < due);
  const upi = digital && validSplit ? (due - cashPart) / 100 : 0;
  const vpa = props.upiId?.trim() || '';
  const token = JSON.stringify([vpa, upi, method, due]);
  const qr = useMemo(() => {
    if (!upi || !/^[\w.-]+@[\w.-]+$/.test(vpa)) return '';
    try { return qrDataUrl(upiPayLink(vpa, props.shop, upi, 'Store purchase'), 260); }
    catch { return ''; }
  }, [vpa, props.shop, upi]);

  useEffect(() => {
    if (credit && isFirebaseReady) return subscribeToKhata(setAccounts);
  }, [credit]);

  const account = accounts?.find(a => a.id === selected);
  const matches = accounts?.filter(a => (a.name + ' ' + a.phone).toLowerCase().includes(search.trim().toLowerCase()));
  const newId = khataKey(name, phone);
  const duplicate = accounts?.find(a => a.id === newId);
  const validNew = accounts && name.trim() && /^\d{10}$/.test(phone) && !duplicate;
  const canSave = due > 0 && (credit ? Boolean(create ? validNew : account)
    : digital ? Boolean(qr && verified === token && validSplit) : entered !== null && entered >= due);
  const change = method === 'Cash' ? ((entered ?? 0) - due) / 100 : 0;
  const balance = create ? 0 : account?.balance ?? 0;
  const confirm = () => {
    if (!canSave || props.busy) return;
    props.onConfirm({
      method, cash: cashPart / 100, upi, credit: credit ? due / 100 : 0,
      tendered: method === 'Cash' ? (entered ?? 0) / 100 : cashPart / 100,
      change, verifiedByCashier: digital,
      ...(digital ? { upiId: vpa } : {}),
      ...(credit ? { accountId: create ? newId : account?.id, openingBalance: balance, newCustomer: create } : {}),
    }, credit ? (create ? name.trim() : account!.name) : props.name,
       credit ? (create ? phone : account!.phone) : props.phone);
  };

  return <section className="rg-pay" aria-label="Collect payment">
    <header><button type="button" disabled={props.busy} onClick={props.onClose} aria-label="Back to checkout">←</button>
      <strong>Collect Payment</strong><small>RGVB</small></header>
    <fieldset disabled={props.busy}>
      <div className="pay-line blue pm-due">
        <span>Amount due<small>{props.count} {props.count === 1 ? 'item' : 'items'}</small></span>
        <PaymentMotion method={method} />
        <b>{money(props.total)}</b>
      </div>
      <div className="pay-tabs pay-methods">
        <span aria-hidden="true" className="pay-slide" style={{ transform: `translateX(${methods.indexOf(method) * 100}%)` }} />
        {methods.map((m,i) =>
        <button type="button" key={m} aria-pressed={m === method} onClick={() => {setMethod(m); setVerified('');}}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[i]}/></svg>{m}</button>)}</div>
      {method === 'Cash' && <>
        <label>Cash received (₹)<input ref={cashInput} inputMode="decimal" placeholder="0" value={cash} onChange={e => setCash(e.target.value)}/></label>
        <div className="pay-tabs quick">{[props.total,100,200,500].map((value,i) =>
          <button key={i} type="button" aria-pressed={entered === Math.round(value * 100)} onClick={() => pickCash(value)}>
            {i ? money(value) : 'Exact'}</button>)}</div>
        {cash && entered === null ? <p>Enter up to two decimal places.</p> :
          <div aria-live="polite" className={'pay-line '+(change < 0 ? 'amber':'green')}>
            {change < 0 ? 'Still due' : 'Change to return'}<b className="pay-change" key={change}>{money(Math.abs(change))}</b></div>}
      </>}
      {method === 'Split' && <>
        <label>Cash portion (₹)<input value={split} inputMode="decimal" placeholder="0" onChange={e=>{setSplit(e.target.value); setVerified('');}}/></label>
        {validSplit ? <SplitBreakdown cash={cashPart} due={due} />
          : <p>{split === '' ? 'Enter the cash portion to see the UPI balance.' : <>Enter a cash amount above zero and below {money(props.total)}.</>}</p>}
      </>}
      {digital && validSplit && (qr ? <>
        <div className="pay-qr"><img src={qr} alt="UPI payment QR"/><strong>Scan to pay {money(upi)}</strong><small>{vpa}</small></div>
        {method === 'Split' && <div className="pay-line">Remaining after split<strong>₹0</strong></div>}
        <div className={'pay-line '+(verified === token ? 'green':'amber')}>{verified === token ? 'Verified by cashier' : 'Awaiting manual verification'}</div>
        <label className="pay-check"><input type="checkbox" checked={verified === token} onChange={e => setVerified(e.target.checked ? token : '')}/>
          I verified {money(upi)} in the store’s UPI app</label>
      </> : <p>Set a valid UPI ID in the store profile before collecting UPI.</p>)}
      {credit && (!isFirebaseReady ? <p>Khata requires a connected shop.</p> : !accounts ? <p>Waiting for the shop’s customer ledger…</p> : <>
        {!create && !account && <>
          <label>Find customer<input value={search} placeholder="Name or phone" onChange={e=>setSearch(e.target.value)}/></label>
          {matches?.slice(0,6).map(a=><button className="pay-account" type="button" key={a.id} onClick={()=>setSelected(a.id)}><CustomerLabel customer={a} /></button>)}
          <button type="button" onClick={()=>setCreate(true)}>+ New customer</button>
        </>}
        {account && !create && <button type="button" className="pay-account" aria-pressed={true} onClick={()=>setSelected('')}><CustomerLabel customer={account} selected /></button>}
        {create && <>
          <label>Customer name<input value={name} onChange={e=>setName(e.target.value)}/></label>
          <label>10-digit phone<input inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
          {duplicate && <p>This phone is already registered. Select the existing account.</p>}
          <button type="button" onClick={()=>{setCreate(false);setSearch('');}}>Choose existing customer</button>
        </>}
        {(account || create) && <>
          <div className="pay-line">Previous balance<strong>{money(balance)}</strong></div>
          <div className="pay-line">This bill<strong>+ {money(props.total)}</strong></div>
          <div className="pay-line blue">New balance<b>{money(balance + props.total)}</b></div>
          <p>No payment received. This adds to the customer’s balance.</p>
        </>}
      </>)}
    </fieldset>
    <footer><button aria-busy={props.busy} className={credit ? 'credit':''} disabled={!canSave || props.busy} type="button" onClick={confirm}>
      {props.busy ? 'Saving…' : credit ? 'Add ' + money(props.total) + ' to Khata' : 'Confirm ' + method}</button></footer>
  </section>;
}
