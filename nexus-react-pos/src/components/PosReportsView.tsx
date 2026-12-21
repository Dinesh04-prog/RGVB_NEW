import type { ChangeEvent } from 'react';
import { useMemo, useState } from 'react';
import type { CartItem, Receipt } from '../lib/db';
import { IconArrowLeft, IconDownload, IconTrendingUp, IconUpload } from './PosIcons';

interface InventoryCostLookup {
  id: string;
  purchase_price?: number;
}

interface PosReportsViewProps {
  sales: Receipt[];
  inventory: InventoryCostLookup[];
  onClose: () => void;
  onBackupData: () => void;
  onRestoreData?: (e: ChangeEvent<HTMLInputElement>) => void;
  isFirebaseReady?: boolean;
  cloudBills?: { total: number; backedUp: number } | null;
  cloudBusy?: boolean;
  cloudMsg?: string;
  onBackupCloud?: () => Promise<void>;
  onRestoreCloud?: () => Promise<void>;
}

type RangeKey = 'today' | 'week' | 'month' | 'all';

const fmtShort = (n: number) => {
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return `₹${Math.round(n)}`;
};

export default function PosReportsView({
  sales,
  inventory,
  onClose,
  onBackupData,
  onRestoreData,
  isFirebaseReady,
  cloudBills,
  cloudBusy,
  cloudMsg,
  onBackupCloud,
  onRestoreCloud,
}: PosReportsViewProps) {
  const [range, setRange] = useState<RangeKey>('week');

  const costMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const item of inventory) {
      if (item.purchase_price && item.purchase_price > 0) {
        m.set(item.id, item.purchase_price);
      }
    }
    return m;
  }, [inventory]);

  const itemProfit = (c: CartItem): number | null => {
    const pp = c.purchase_price && c.purchase_price > 0 ? c.purchase_price : costMap.get(c.id) || 0;
    if (!pp || pp <= 0) return null;
    return c.total - pp * c.qty * (c.multiplier || 1);
  };

  const analytics = useMemo(() => {
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startWeek = startToday - 6 * 86400000;
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const filtered = sales.filter((s) => {
      if (range === 'all') return true;
      const ts = Date.parse(s.date);
      if (Number.isNaN(ts)) return false;
      if (range === 'today') return ts >= startToday;
      if (range === 'week') return ts >= startWeek;
      return ts >= startMonth;
    });

    let revenue = 0;
    let profit = 0;
    let cost = 0;
    let itemsSold = 0;

    const byItem = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
    const byDay = new Map<string, { label: string; sortKey: number; revenue: number; profit: number }>();

    for (const sale of filtered) {
      revenue += sale.total || 0;
      const d = new Date(sale.date);
      const dayTs = Number.isNaN(d.getTime())
        ? 0
        : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const dayLabel = Number.isNaN(d.getTime())
        ? sale.date.split(',')[0]
        : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const dayEntry = byDay.get(dayLabel) || {
        label: dayLabel,
        sortKey: dayTs,
        revenue: 0,
        profit: 0,
      };
      dayEntry.revenue += sale.total || 0;

      for (const c of sale.items || []) {
        itemsSold += c.qty || 0;
        const p = itemProfit(c);
        const pVal = p !== null ? p : 0;
        if (p !== null) {
          profit += p;
          cost += c.total - p;
          dayEntry.profit += p;
        }
        const key = c.id || c.name;
        const cur = byItem.get(key) || { name: c.name, qty: 0, revenue: 0, profit: 0 };
        cur.qty += c.qty || 0;
        cur.revenue += c.total || 0;
        cur.profit += pVal;
        byItem.set(key, cur);
      }
      byDay.set(dayLabel, dayEntry);
    }

    const dailySeries = [...byDay.values()]
      .sort((a, b) => a.sortKey - b.sortKey)
      .slice(-7);
    const maxDayRev = Math.max(1, ...dailySeries.map((d) => d.revenue));

    const topItems = [...byItem.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);
    const maxItemRev = Math.max(1, ...topItems.map((i) => i.revenue));

    const avgBill = filtered.length > 0 ? revenue / filtered.length : 0;
    const marginPct = revenue > 0 ? Math.max(0, Math.min(100, (profit / revenue) * 100)) : 0;

    return {
      payments: filtered.reduce((sum, bill) => {
        const p = bill.payment;
        if (!p) sum.unassigned += bill.total;
        else { sum.cash += p.cash; sum.upi += p.upi; sum.credit += p.credit; }
        return sum;
      }, { cash: 0, upi: 0, credit: 0, unassigned: 0 }),
      billCount: filtered.length,
      revenue,
      profit,
      cost,
      itemsSold: Number(itemsSold.toFixed(1)),
      avgBill,
      marginPct,
      dailySeries,
      maxDayRev,
      topItems,
      maxItemRev,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales, range, costMap]);

  // SVG Donut ring geometry
  const ringR = 40;
  const ringC = 2 * Math.PI * ringR;
  const profitArc = (analytics.marginPct / 100) * ringC;

  return (
    <div className="pos-profile-overlay">
      <header className="pos-checkout-header">
        <div className="pos-checkout-header-left">
          <button
            type="button"
            className="pos-icon-circle-btn"
            aria-label="Back from reports"
            onClick={onClose}
          >
            <IconArrowLeft size={18} />
          </button>
          <h2 className="pos-checkout-title">Reports &amp; Analytics</h2>
        </div>

        <button
          type="button"
          className="pos-rep-export-btn"
          onClick={onBackupData}
        >
          <IconDownload size={14} />
          <span>Backup</span>
        </button>
      </header>

      <div className="pos-prof-body" style={{ paddingTop: 12 }}>
        {/* Range Filter Pills */}
        <div className="pos-rep-pills">
          {(
            [
              ['today', 'Today'],
              ['week', '7 Days'],
              ['month', 'This Month'],
              ['all', 'All Time'],
            ] as [RangeKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`pos-rep-pill${range === key ? ' active' : ''}`}
              onClick={() => setRange(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 4 Colorful KPI Cards */}
        <div className="pos-rep-kpi-grid">
          {(['cash','upi','credit','unassigned'] as const).map(k => (
            <div className="pos-rep-kpi blue" key={k}>
              <span className="pos-rep-kpi-cap">{{cash:'CASH', upi:'UPI', credit:'CREDIT ISSUED', unassigned:'METHOD UNKNOWN'}[k]}</span>
              <span className="pos-rep-kpi-val">₹{analytics.payments[k].toFixed(2)}</span>
            </div>
          ))}
          <div className="pos-rep-kpi blue">
            <span className="pos-rep-kpi-cap">TOTAL REVENUE</span>
            <span className="pos-rep-kpi-val">
              ₹{Math.round(analytics.revenue).toLocaleString('en-IN')}
            </span>
            <span className="pos-rep-kpi-sub">{analytics.billCount} bills</span>
          </div>

          <div className="pos-rep-kpi green">
            <span className="pos-rep-kpi-cap">NET PROFIT</span>
            <span className="pos-rep-kpi-val">
              ₹{Math.round(analytics.profit).toLocaleString('en-IN')}
            </span>
            <span className="pos-rep-kpi-sub">{analytics.marginPct.toFixed(1)}% margin</span>
          </div>

          <div className="pos-rep-kpi purple">
            <span className="pos-rep-kpi-cap">AVG BILL</span>
            <span className="pos-rep-kpi-val">
              ₹{Math.round(analytics.avgBill).toLocaleString('en-IN')}
            </span>
            <span className="pos-rep-kpi-sub">per customer</span>
          </div>

          <div className="pos-rep-kpi amber">
            <span className="pos-rep-kpi-cap">ITEMS SOLD</span>
            <span className="pos-rep-kpi-val">{analytics.itemsSold}</span>
            <span className="pos-rep-kpi-sub">units billed</span>
          </div>
        </div>

        {/* Graphical Daily Revenue & Profit Bar Chart */}
        <section className="pos-rep-card">
          <div className="pos-rep-card-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="pos-prof-row-icon" style={{ width: 26, height: 26 }}>
                <IconTrendingUp size={14} />
              </span>
              <h3 className="pos-rep-card-title">Sales Trend</h3>
            </div>
            <div className="pos-rep-legend">
              <span><i style={{ background: '#1D4ED8' }} /> Revenue</span>
              <span><i style={{ background: '#006D30' }} /> Profit</span>
            </div>
          </div>

          {analytics.dailySeries.length === 0 ? (
            <div className="pos-rep-empty">No sales recorded in this period yet.</div>
          ) : (
            <div className="pos-rep-chart">
              {analytics.dailySeries.map((day) => {
                const revH = Math.max(6, Math.round((day.revenue / analytics.maxDayRev) * 100));
                const profH = day.profit > 0
                  ? Math.max(4, Math.round((day.profit / analytics.maxDayRev) * 100))
                  : 0;
                return (
                  <div key={day.label} className="pos-rep-bar-col">
                    <span className="pos-rep-bar-amt">{fmtShort(day.revenue)}</span>
                    <div className="pos-rep-bar-track">
                      <div className="pos-rep-bar rev" style={{ height: `${revH}%` }} />
                      {profH > 0 && (
                        <div className="pos-rep-bar prof" style={{ height: `${profH}%` }} />
                      )}
                    </div>
                    <span className="pos-rep-bar-lbl">{day.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Profit Margin Donut Chart */}
        <section className="pos-rep-card">
          <div className="pos-rep-card-head">
            <h3 className="pos-rep-card-title">Margin Breakdown</h3>
          </div>
          <div className="pos-rep-donut-row">
            <div className="pos-rep-donut-wrap">
              <svg width="104" height="104" viewBox="0 0 104 104">
                <circle
                  cx="52"
                  cy="52"
                  r={ringR}
                  fill="none"
                  stroke="#DCE9FF"
                  strokeWidth="12"
                />
                <circle
                  cx="52"
                  cy="52"
                  r={ringR}
                  fill="none"
                  stroke="#006D30"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={`${profitArc} ${ringC}`}
                  transform="rotate(-90 52 52)"
                />
              </svg>
              <div className="pos-rep-donut-center">
                <strong>{analytics.marginPct.toFixed(0)}%</strong>
                <span>Margin</span>
              </div>
            </div>

            <div className="pos-rep-donut-stats">
              <div className="pos-rep-stat-line">
                <span><i style={{ background: '#1D4ED8' }} /> Revenue</span>
                <strong>₹{Math.round(analytics.revenue).toLocaleString('en-IN')}</strong>
              </div>
              <div className="pos-rep-stat-line">
                <span><i style={{ background: '#94A3B8' }} /> Est. Cost</span>
                <strong>₹{Math.round(analytics.cost).toLocaleString('en-IN')}</strong>
              </div>
              <div className="pos-rep-stat-line">
                <span><i style={{ background: '#006D30' }} /> Net Profit</span>
                <strong style={{ color: '#006D30' }}>
                  ₹{Math.round(analytics.profit).toLocaleString('en-IN')}
                </strong>
              </div>
            </div>
          </div>
        </section>

        {/* Top Selling Products */}
        <section className="pos-rep-card">
          <div className="pos-rep-card-head">
            <h3 className="pos-rep-card-title">Top Selling Products</h3>
          </div>
          {analytics.topItems.length === 0 ? (
            <div className="pos-rep-empty">No item sales in this range yet.</div>
          ) : (
            <div className="pos-rep-top-list">
              {analytics.topItems.map((it, idx) => {
                const pct = Math.max(8, Math.round((it.revenue / analytics.maxItemRev) * 100));
                const colors = ['#0037B0', '#006D30', '#6D28D9', '#B45309', '#0284C7', '#BE185D'];
                const barColor = colors[idx % colors.length];
                return (
                  <div key={`${it.name}-${idx}`} className="pos-rep-top-item">
                    <div className="pos-rep-top-meta">
                      <span className="pos-rep-rank" style={{ background: barColor }}>
                        {idx + 1}
                      </span>
                      <span className="pos-rep-top-name">{it.name}</span>
                      <span className="pos-rep-top-amt">
                        ₹{Math.round(it.revenue).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="pos-rep-prog-track">
                      <div
                        className="pos-rep-prog-fill"
                        style={{ width: `${pct}%`, background: barColor }}
                      />
                    </div>
                    <div className="pos-rep-top-sub">
                      <span>Qty: {Number(it.qty.toFixed(2))}</span>
                      {it.profit > 0 && (
                        <span style={{ color: '#006D30', fontWeight: 600 }}>
                          +₹{Math.round(it.profit)} profit
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Bills in the Cloud */}
        {isFirebaseReady && onBackupCloud && onRestoreCloud && (
          <section className="pos-rep-card">
            <div className="pos-rep-card-head">
              <h3 className="pos-rep-card-title">Bills in the Cloud</h3>
            </div>
            <p className="pos-rep-cloud-desc">
              Every bill is copied to the cloud automatically. On a new or reset phone, restore them here.
            </p>
            {cloudBills && (
              <div
                className={`pos-rep-cloud-status${cloudBills.backedUp === cloudBills.total ? ' ok' : ' pending'}`}
              >
                {cloudBills.backedUp === cloudBills.total
                  ? `All ${cloudBills.total} bills on this phone are in the cloud`
                  : `${cloudBills.backedUp} of ${cloudBills.total} bills in the cloud`}
              </div>
            )}
            <div className="pos-rep-cloud-actions">
              <button
                type="button"
                className="pos-sub-btn primary"
                disabled={cloudBusy}
                onClick={() => void onBackupCloud()}
              >
                <IconUpload size={14} />
                <span>Back up now</span>
              </button>
              <button
                type="button"
                className="pos-sub-btn outline"
                disabled={cloudBusy}
                onClick={() => void onRestoreCloud()}
              >
                <IconDownload size={14} />
                <span>Restore bills from cloud</span>
              </button>
            </div>
            {cloudMsg && <div className="pos-rep-cloud-msg">{cloudMsg}</div>}
          </section>
        )}

        {/* System Backup & Restore */}
        <section className="pos-rep-card">
          <div className="pos-rep-card-head">
            <h3 className="pos-rep-card-title">System Backup &amp; Restore</h3>
          </div>
          <p className="pos-rep-cloud-desc">
            Save a restorable JSON copy of your inventory, product photos, sales, and bill counter.
          </p>
          <div className="pos-rep-cloud-actions">
            <button
              type="button"
              className="pos-sub-btn primary"
              onClick={onBackupData}
            >
              <IconDownload size={14} />
              <span>Download Backup</span>
            </button>
            {onRestoreData && (
              <label className="pos-sub-btn outline" style={{ cursor: 'pointer' }}>
                <IconUpload size={14} />
                <span>Restore Data</span>
                <input
                  type="file"
                  accept=".json"
                  style={{ display: 'none' }}
                  onChange={onRestoreData}
                />
              </label>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
