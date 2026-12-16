import { paymentText } from '../lib/payment';
import { postCreditSale } from '../lib/firebase';
import { useMemo, useState } from 'react';
import type { Receipt } from '../lib/db';
import type { ShopBrand } from '../lib/shopBrand';
import { itemNameFields } from '../lib/itemNames';
import { sameUnit } from '../lib/units';
import {
  IconArrowLeft,
  IconChevronRight,
  IconDownload,
  IconEdit,
  IconMessageCircle,
  IconPhone,
  IconPlus,
  IconPrinter,
  IconReceipt,
  IconStar,
  IconTrash,
  IconUpload,
  IconUser,
} from './PosIcons';
import type { PosInventoryItem } from './PosTab';

const firstGrapheme = (s: string) => {
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) {
    for (const { segment } of new Seg(undefined, { granularity: 'grapheme' }).segment(s)) {
      return segment;
    }
  }
  return Array.from(s)[0] || '';
};

const placeholderText = (eng: string, marathi: string) => {
  const words = eng.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return firstGrapheme(marathi.trim()) || '?';
};

/* ── 1. POS INVENTORY VIEW ─────────────────────────────────────────────────── */

interface PosInventoryViewProps {
  items: PosInventoryItem[];
  totalCount: number;
  favoriteIds: Set<string>;
  uploadStatus: string;
  xlsxFileName: string;
  onAddNew: () => void;
  onEditItem: (item: PosInventoryItem) => void;
  onToggleFavorite: (id: string) => void;
  onDeleteItem: (item: PosInventoryItem) => void;
  onImportExcel: () => void;
  onExportExcel: () => void;
}

const INV_PAGE_SIZE = 18;

export function PosInventoryView({
  items,
  totalCount,
  favoriteIds,
  uploadStatus,
  xlsxFileName,
  onAddNew,
  onEditItem,
  onToggleFavorite,
  onDeleteItem,
  onImportExcel,
  onExportExcel,
}: PosInventoryViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'fav' | 'low'>('all');
  const [page, setPage] = useState(1);
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    if (filterMode === 'fav') return items.filter((i) => favoriteIds.has(i.id));
    if (filterMode === 'low') {
      return items.filter((i) => {
        const s = Number(i.stock_quantity ?? i.stock_qty ?? 0);
        return s < 10;
      });
    }
    return items;
  }, [items, filterMode, favoriteIds]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / INV_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * INV_PAGE_SIZE, safePage * INV_PAGE_SIZE);

  return (
    <div className="pos-sub-wrap">
      <div className="pos-catalog-header">
        <h1 className="pos-catalog-title">Inventory</h1>
        <span className="pos-sku-pill">{totalCount} SKUs</span>
      </div>

      {/* Action Toolbar */}
      <div className="pos-sub-actions">
        <button type="button" className="pos-sub-btn primary" onClick={onAddNew}>
          <IconPlus size={15} />
          <span>Add Item</span>
        </button>
        <button type="button" className="pos-sub-btn outline" onClick={onImportExcel}>
          <IconUpload size={15} />
          <span>{xlsxFileName ? 'Synced Excel' : 'Import Excel'}</span>
        </button>
        <button type="button" className="pos-sub-btn green" onClick={onExportExcel}>
          <IconDownload size={15} />
          <span>Export</span>
        </button>
      </div>

      {uploadStatus && <div className="pos-sub-notice">{uploadStatus}</div>}

      {/* Filter Pills */}
      <div className="pos-rep-pills">
        <button
          type="button"
          className={`pos-rep-pill${filterMode === 'all' ? ' active' : ''}`}
          onClick={() => { setFilterMode('all'); setPage(1); }}
        >
          All ({items.length})
        </button>
        <button
          type="button"
          className={`pos-rep-pill${filterMode === 'fav' ? ' active' : ''}`}
          onClick={() => { setFilterMode('fav'); setPage(1); }}
        >
          Favourites ({items.filter((i) => favoriteIds.has(i.id)).length})
        </button>
        <button
          type="button"
          className={`pos-rep-pill${filterMode === 'low' ? ' active' : ''}`}
          onClick={() => { setFilterMode('low'); setPage(1); }}
        >
          Low Stock (&lt;10)
        </button>
      </div>

      {paged.length === 0 ? (
        <div className="pos-empty-state">No matching inventory items.</div>
      ) : (
        <>
          <div className="pos-inv-grid">
            {paged.map((item) => {
              const names = itemNameFields(item);
              const title = names.marathi || names.eng || item.name || '—';
              const pack = (item.net_qty || item.unit || '').trim();
              const stock = Number(item.stock_quantity ?? item.stock_qty ?? 0);
              const low = stock < 10;
              const isFav = favoriteIds.has(item.id);
              const hasImg = !!item.image && !broken[item.id];

              return (
                <div
                  key={item.id}
                  className="pos-inv-card"
                  onClick={() => onEditItem(item)}
                >
                  <div className="pos-inv-img">
                    {hasImg ? (
                      <img
                        src={item.image}
                        alt={title}
                        loading="lazy"
                        onError={() => setBroken((p) => ({ ...p, [item.id]: true }))}
                      />
                    ) : (
                      <span className="pos-card-ph" style={{ fontSize: 18 }}>
                        {placeholderText(names.eng, names.marathi)}
                      </span>
                    )}
                    <button
                      type="button"
                      className="pos-inv-corner left"
                      aria-label={`Delete ${title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteItem(item);
                      }}
                    >
                      <IconTrash size={12} />
                    </button>
                    <button
                      type="button"
                      className={`pos-inv-corner right${isFav ? ' fav' : ''}`}
                      aria-label={isFav ? 'Remove favourite' : 'Add favourite'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(item.id);
                      }}
                    >
                      <IconStar size={12} filled={isFav} />
                    </button>
                  </div>

                  <div className="pos-inv-name">{title}</div>
                  {pack && <span className="pos-inv-pack">{pack}</span>}
                  <div className="pos-inv-rates">
                    <span className="sr">₹{item.price || 0}</span>
                    {item.purchase_price ? (
                      <span className="pr">PR ₹{item.purchase_price}</span>
                    ) : null}
                  </div>
                  <div className={`pos-inv-stock${low ? ' low' : ''}`}>
                    Stock {stock}
                  </div>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="pos-inv-pager">
              <button
                type="button"
                className="pos-btn-muted"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <span style={{ fontSize: 12, fontWeight: 600, color: '#434655' }}>
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                className="pos-btn-muted"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ── 2. POS RECEIPTS VIEW ──────────────────────────────────────────────────── */

interface PosReceiptsViewProps {
  sales: Receipt[];
  searchQuery: string;
  brand: ShopBrand;
  onShareWhatsApp: (receipt: Receipt) => void;
  onPrintReceipt: (receipt: Receipt) => void;
  onLoadToCart: (receipt: Receipt) => void;
}

export function PosReceiptsView({
  sales,
  searchQuery,
  brand,
  onShareWhatsApp,
  onPrintReceipt,
  onLoadToCart,
}: PosReceiptsViewProps) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selected, setSelected] = useState<Receipt | null>(null);

  const filtered = useMemo(() => {
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59`) : null;
    const q = searchQuery.trim().toLowerCase();

    return [...sales].reverse().filter((r) => {
      const d = new Date(r.date);
      if (from && d < from) return false;
      if (to && d > to) return false;
      if (
        q &&
        !r.receipt_no.toLowerCase().includes(q) &&
        !(r.customerName || '').toLowerCase().includes(q) &&
        !(r.customerPhone || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [sales, fromDate, toDate, searchQuery]);

  const filteredTotal = useMemo(
    () => filtered.reduce((sum, r) => sum + (Number(r.total) || 0), 0),
    [filtered],
  );

  if (selected) {
    return (
      <div className="pos-sub-wrap">
        <div className="pos-catalog-header">
          <button
            type="button"
            className="pos-sub-btn outline"
            onClick={() => setSelected(null)}
          >
            <IconArrowLeft size={15} />
            <span>All Receipts</span>
          </button>
          <span className="pos-sku-pill">#{selected.receipt_no}</span>
        </div>

        <div className="pos-thermal-paper">
          <div style={{ textAlign: 'center', fontWeight: 'bold', fontSize: 15 }}>
            {brand.name.toUpperCase()}
          </div>
          {brand.tagline && (
            <div style={{ textAlign: 'center', fontSize: 10, color: '#555' }}>
              {brand.tagline}
            </div>
          )}
          <div style={{ borderTop: '2px solid #000', borderBottom: '1px dashed #aaa', padding: '5px 0', margin: '6px 0', fontSize: 10 }}>
            {selected.payment && <div>{paymentText(selected.payment)}</div>}
            <div>Bill No : <b>{selected.receipt_no}</b></div>
            <div>Date    : {selected.date}</div>
            {selected.customerName && <div>Customer: {selected.customerName}</div>}
            {selected.customerPhone && <div>Mobile  : {selected.customerPhone}</div>}
          </div>

          <table className="pos-thermal-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'left', width: '44%' }}>ITEM</th>
                <th style={{ textAlign: 'center', width: '14%' }}>QTY</th>
                <th style={{ textAlign: 'right', width: '20%' }}>RATE</th>
                <th style={{ textAlign: 'right', width: '22%' }}>AMT</th>
              </tr>
            </thead>
            <tbody>
              {selected.items.map((item, idx) => (
                <tr key={`${item.id}-${idx}`}>
                  <td>{item.name}</td>
                  <td style={{ textAlign: 'center' }}>
                    {item.qty}{item.cartUnit && !sameUnit(item.cartUnit, item.unit) ? item.cartUnit : ''}
                  </td>
                  <td style={{ textAlign: 'right' }}>{(item.rate * (item.multiplier || 1)).toFixed(2)}</td>
                  <td style={{ textAlign: 'right' }}>{item.total.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ borderTop: '2px solid #000', marginTop: 6, paddingTop: 6, display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: 13 }}>
            <span>TOTAL</span>
            <span>Rs.{selected.total.toFixed(2)}</span>
          </div>
        </div>

        {selected.payment?.method === 'Khata' && (
          <button type="button" className="pos-sub-btn outline" onClick={async () => {
            if (!window.confirm('Check this bill in Khata and add the credit only if its original entry is missing?')) return;
            try {
              const balance = await postCreditSale(selected);
              alert('Khata entry confirmed. Current balance ₹' + balance.toFixed(2));
            } catch { alert('Could not verify this Khata entry. Check the connection and ledger.'); }
          }}>Check Khata entry</button>
        )}
        <div className="pos-sub-actions">
          <button
            type="button"
            className="pos-wa-btn"
            onClick={() => onShareWhatsApp(selected)}
          >
            <IconMessageCircle size={16} />
            <span>WhatsApp</span>
          </button>
          <button
            type="button"
            className="pos-sub-btn primary"
            onClick={() => onPrintReceipt(selected)}
          >
            <IconPrinter size={15} />
            <span>Print</span>
          </button>
          <button
            type="button"
            className="pos-sub-btn outline"
            onClick={() => {
              onLoadToCart(selected);
              setSelected(null);
            }}
          >
            <IconEdit size={14} />
            <span>Edit in Cart</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pos-sub-wrap">
      <div className="pos-catalog-header">
        <h1 className="pos-catalog-title">Receipts</h1>
        <span className="pos-sku-pill">
          {filtered.length} • ₹{Math.round(filteredTotal).toLocaleString('en-IN')}
        </span>
      </div>

      {/* Date Filter */}
      <div className="pos-sub-date-row">
        <label className="pos-field-label" style={{ flex: 1 }}>
          <span className="pos-field-caption">From</span>
          <input
            type="date"
            className="pos-inline-input"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </label>
        <label className="pos-field-label" style={{ flex: 1 }}>
          <span className="pos-field-caption">To</span>
          <input
            type="date"
            className="pos-inline-input"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </label>
        {(fromDate || toDate) && (
          <button
            type="button"
            className="pos-btn-muted"
            style={{ minHeight: 34, padding: '0 10px', alignSelf: 'flex-end' }}
            onClick={() => { setFromDate(''); setToDate(''); }}
          >
            Clear
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="pos-empty-state">No receipts found.</div>
      ) : (
        <div className="pos-sub-list">
          {filtered.map((r) => (
            <button
              key={r.receipt_no}
              type="button"
              className="pos-sub-list-card"
              onClick={() => setSelected(r)}
            >
              <div className="pos-prof-row-left">
                <span className="pos-prof-row-icon">
                  <IconReceipt size={16} />
                </span>
                <div className="pos-prof-row-text">
                  <span className="pos-prof-row-label">
                    {r.isShortBill ? 'S' : '#'}{r.receipt_no}{r.payment ? ' · ' + r.payment.method : ''}
                  </span>
                  <span className="pos-prof-row-val">
                    {r.date}{r.customerName ? ` • ${r.customerName}` : ''}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#006D30' }}>
                    ₹{r.total.toFixed(2)}
                  </div>
                  <div style={{ fontSize: 10, color: '#434655' }}>
                    {r.items.length} item{r.items.length === 1 ? '' : 's'}
                  </div>
                </div>
                <IconChevronRight size={16} />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── 3. POS CUSTOMERS VIEW ─────────────────────────────────────────────────── */

interface PosCustomersViewProps {
  sales: Receipt[];
  searchQuery: string;
  onLoadToCart: (receipt: Receipt) => void;
}

export function PosCustomersView({
  sales,
  searchQuery,
  onLoadToCart,
}: PosCustomersViewProps) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const customers = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; phone: string; bills: Receipt[]; total: number }
    >();
    for (const s of sales) {
      const k = (s.customerPhone || s.customerName || '').trim();
      if (!k) continue;
      const existing = map.get(k) || {
        key: k,
        name: s.customerName || 'Customer',
        phone: s.customerPhone || '',
        bills: [],
        total: 0,
      };
      if (s.customerName) existing.name = s.customerName;
      if (s.customerPhone) existing.phone = s.customerPhone;
      existing.bills.push(s);
      existing.total += Number(s.total) || 0;
      map.set(k, existing);
    }

    const q = searchQuery.trim().toLowerCase();
    return [...map.values()]
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q),
      )
      .sort((a, b) => b.total - a.total);
  }, [sales, searchQuery]);

  return (
    <div className="pos-sub-wrap">
      <div className="pos-catalog-header">
        <h1 className="pos-catalog-title">Customers</h1>
        <span className="pos-sku-pill">{customers.length} Saved</span>
      </div>

      {customers.length === 0 ? (
        <div className="pos-empty-state">
          No customer bills found yet. Attach a customer from the top bar when billing.
        </div>
      ) : (
        <div className="pos-sub-list">
          {customers.map((c) => {
            const isOpen = expandedKey === c.key;
            return (
              <div key={c.key} className="pos-cust-card">
                <button
                  type="button"
                  className="pos-cust-card-head"
                  onClick={() => setExpandedKey(isOpen ? null : c.key)}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon">
                      <IconUser size={16} />
                    </span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">{c.name}</span>
                      <span className="pos-prof-row-val" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {c.phone ? (
                          <>
                            <IconPhone size={11} /> {c.phone}
                          </>
                        ) : (
                          'No phone saved'
                        )}
                      </span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: '#006D30' }}>
                      ₹{Math.round(c.total).toLocaleString('en-IN')}
                    </div>
                    <div style={{ fontSize: 10, color: '#434655' }}>
                      {c.bills.length} bill{c.bills.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="pos-cust-history">
                    {[...c.bills].reverse().map((b) => (
                      <div key={b.receipt_no} className="pos-cust-bill-row">
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 12, color: '#0037B0' }}>
                            #{b.receipt_no}
                          </div>
                          <div style={{ fontSize: 11, color: '#434655' }}>{b.date}</div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontWeight: 700, fontSize: 13, color: '#006D30' }}>
                            ₹{b.total.toFixed(2)}
                          </span>
                          <button
                            type="button"
                            className="pos-sub-btn outline"
                            style={{ minHeight: 28, padding: '0 8px', fontSize: 11 }}
                            onClick={() => onLoadToCart(b)}
                          >
                            Reorder
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
