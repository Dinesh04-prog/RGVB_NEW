import type { CSSProperties, PointerEvent, RefObject } from 'react';
import type { CartItem } from '../lib/db';
import { cssFontFor, type PrintStyleConfig } from '../lib/printStyle';
import type { ShopBrand } from '../lib/shopBrand';
import { sameUnit } from '../lib/units';

export interface ReceiptPaperData {
  receipt_no: string;
  date: string;
  customerName?: string;
  customerPhone?: string;
  items: CartItem[];
  total: number;
  qrUrl?: string;
}

interface PosReceiptPaperProps {
  brand: ShopBrand;
  data: ReceiptPaperData;
  printStyle: PrintStyleConfig;
  className?: string;
  interactive?: {
    selectedId: string;
    onSelect: (id: string) => void;
    onPointerDownItem: (id: string, e: PointerEvent<HTMLDivElement>) => void;
    onPointerDownColGuide?: (guideIndex: 0 | 1 | 2, e: PointerEvent<HTMLDivElement>) => void;
    paperRef?: RefObject<HTMLDivElement | null>;
  };
}

function posStyle(xPct: number): CSSProperties {
  const clamped = Math.max(0, Math.min(100, xPct));
  return {
    display: 'inline-block',
    position: 'relative',
    left: `${clamped}%`,
    transform: `translateX(-${clamped}%)`,
    maxWidth: '100%',
  };
}

export default function PosReceiptPaper({
  brand,
  data,
  printStyle,
  className = '',
  interactive,
}: PosReceiptPaperProps) {
  const fontCss = cssFontFor(printStyle.fontFamily);
  const scalePx = (px: number, min = 8) => Math.max(min, Math.round(px * 0.47));
  const fmtN = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

  const sepBorder =
    printStyle.items.separator === 'none'
      ? 'none'
      : printStyle.items.separator === 'dashed'
        ? '1px dashed #64748B'
        : '1px dotted #cbd5e1';

  const wrap = (id: string, hidden: boolean, node: React.ReactNode, fullWidth = false) => {
    if (!interactive && hidden) return null;
    const isSel = interactive?.selectedId === id;
    return (
      <div
        key={id}
        data-el-id={id}
        className={
          interactive
            ? `pos-pstyle-el${isSel ? ' selected' : ''}${hidden ? ' hidden-el' : ''}`
            : undefined
        }
        style={{
          width: '100%',
          overflow: fullWidth ? 'visible' : 'hidden',
          touchAction: interactive ? 'none' : undefined,
        }}
        onClick={interactive ? () => interactive.onSelect(id) : undefined}
        onPointerDown={interactive ? (e) => interactive.onPointerDownItem(id, e) : undefined}
      >
        {node}
      </div>
    );
  };

  return (
    <div
      ref={interactive?.paperRef}
      className={`pos-thermal-paper${className ? ` ${className}` : ''}`}
      style={{ fontFamily: fontCss }}
    >
      {printStyle.order.map((id) => {
        if (id === 'logo') {
          if (!brand.logo && !interactive) return null;
          return wrap(
            id,
            !printStyle.logo.show,
            <div style={posStyle(printStyle.logo.xPct)}>
              {brand.logo ? (
                <img
                  src={brand.logo}
                  alt="Logo"
                  style={{
                    height: Math.max(18, Math.round(printStyle.logo.size * 0.34)),
                    width: 'auto',
                    display: 'block',
                  }}
                />
              ) : (
                <span className="pos-pstyle-placeholder">[SHOP LOGO]</span>
              )}
            </div>,
          );
        }

        if (id === 'shopName') {
          const text = printStyle.shopName.customText?.trim() || brand.name;
          if (!text && !interactive) return null;
          return wrap(
            id,
            !printStyle.shopName.show,
            <div
              style={{
                ...posStyle(printStyle.shopName.xPct),
                fontWeight: printStyle.shopName.bold ? 'bold' : 'normal',
                fontSize: scalePx(printStyle.shopName.size, 10),
                lineHeight: 1.25,
              }}
            >
              {text || 'Shop Name'}
            </div>,
          );
        }

        if (id === 'tagline') {
          const text = printStyle.tagline.customText !== undefined
            ? printStyle.tagline.customText
            : brand.tagline;
          if (!text && !interactive) return null;
          return wrap(
            id,
            !printStyle.tagline.show,
            <div
              style={{
                ...posStyle(printStyle.tagline.xPct),
                fontSize: scalePx(printStyle.tagline.size),
                fontWeight: printStyle.tagline.bold ? 700 : 400,
                color: '#333',
                lineHeight: 1.3,
              }}
            >
              {text || 'Tagline'}
            </div>,
          );
        }

        if (id === 'address') {
          const text = printStyle.address.customText !== undefined
            ? printStyle.address.customText
            : brand.address;
          if (!text && !interactive) return null;
          return wrap(
            id,
            !printStyle.address.show,
            <div
              style={{
                ...posStyle(printStyle.address.xPct),
                fontSize: scalePx(printStyle.address.size),
                fontWeight: printStyle.address.bold ? 700 : 400,
                color: '#333',
                lineHeight: 1.3,
              }}
            >
              {text || 'Shop Address'}
            </div>,
          );
        }

        if (id === 'phone') {
          const text = printStyle.phone.customText !== undefined
            ? printStyle.phone.customText
            : brand.phone
              ? `Ph: ${brand.phone}`
              : '';
          if (!text && !interactive) return null;
          return wrap(
            id,
            !printStyle.phone.show,
            <div
              style={{
                ...posStyle(printStyle.phone.xPct),
                fontSize: scalePx(printStyle.phone.size),
                fontWeight: printStyle.phone.bold ? 700 : 400,
                color: '#333',
                lineHeight: 1.3,
              }}
            >
              {text || 'Ph: 9876543210'}
            </div>,
          );
        }

        if (id === 'billMeta') {
          const prefix = printStyle.billMeta.customText?.trim();
          const bLbl = printStyle.billMeta.billNoLabel ?? 'Bill No :';
          const dLbl = printStyle.billMeta.dateLabel ?? 'Date    :';
          const cLbl = printStyle.billMeta.customerLabel ?? 'Customer:';
          const mLbl = printStyle.billMeta.mobileLabel ?? 'Mobile  :';
          return wrap(
            id,
            !printStyle.billMeta.show,
            <div
              style={{
                borderTop: '1px dashed #222',
                borderBottom: '1px dashed #222',
                padding: '5px 0',
                margin: '4px 0',
                fontSize: scalePx(printStyle.billMeta.size),
                fontWeight: printStyle.billMeta.bold ? 700 : 400,
                lineHeight: 1.45,
              }}
            >
              <div style={posStyle(printStyle.billMeta.xPct)}>
                {prefix && <div>{prefix}</div>}
                <div>{bLbl} <b>{data.receipt_no}</b></div>
                <div>{dLbl} {data.date}</div>
                {data.customerName && <div>{cLbl} {data.customerName}</div>}
                {data.customerPhone && <div>{mLbl} {data.customerPhone}</div>}
              </div>
            </div>,
            true,
          );
        }

        if (id === 'items') {
          const colItem = printStyle.items.colItem ?? 'Item';
          const colQty = printStyle.items.colQty ?? 'Qty';
          const colRate = printStyle.items.colRate ?? 'Rate';
          const colAmt = printStyle.items.colAmt ?? 'Amt';
          const itemAlign = printStyle.items.itemAlign ?? 'left';
          const qtyAlign = printStyle.items.qtyAlign ?? 'right';
          const rateAlign = printStyle.items.rateAlign ?? 'right';
          const amtAlign = printStyle.items.amtAlign ?? 'right';
          const valign = printStyle.items.valign ?? 'top';
          const rowPad = printStyle.items.rowPad ?? 3;
          const colPad = printStyle.items.colPad ?? 1;
          const wItem = printStyle.items.colItemPct ?? (printStyle.items.showRate ? 44 : 56);
          const wQty = printStyle.items.colQtyPct ?? 18;
          const wRate = printStyle.items.colRatePct ?? 18;
          const wAmt = printStyle.items.colAmtPct ?? (printStyle.items.showRate ? 20 : 26);
          const totW = wItem + wQty + (printStyle.items.showRate ? wRate : 0) + wAmt || 100;
          const pct = (w: number) => `${((w / totW) * 100).toFixed(1)}%`;
          const pItemPct = (wItem / totW) * 100;
          const pQtyPct = (wQty / totW) * 100;
          const pRatePct = printStyle.items.showRate ? (wRate / totW) * 100 : 0;
          const guidePositions: Array<{ idx: 0 | 1 | 2; leftPct: number }> = printStyle.items.showRate
            ? [
                { idx: 0, leftPct: pItemPct },
                { idx: 1, leftPct: pItemPct + pQtyPct },
                { idx: 2, leftPct: pItemPct + pQtyPct + pRatePct },
              ]
            : [{ idx: 0, leftPct: pItemPct }];
          const showGuides = interactive?.selectedId === 'items' && !!interactive.onPointerDownColGuide;
          return wrap(
            id,
            false,
            <div style={{ position: 'relative' }}>
              <table className="pos-thermal-table" style={{ fontFamily: fontCss }}>
                <thead>
                  <tr style={{ borderBottom: '1px dashed #222' }}>
                    <th style={{ textAlign: itemAlign, width: pct(wItem), paddingInline: colPad, fontWeight: 700 }}>{colItem}</th>
                    <th style={{ textAlign: qtyAlign, width: pct(wQty), paddingInline: colPad, fontWeight: 700 }}>{colQty}</th>
                    {printStyle.items.showRate && <th style={{ textAlign: rateAlign, width: pct(wRate), paddingInline: colPad, fontWeight: 700 }}>{colRate}</th>}
                    <th style={{ textAlign: amtAlign, width: pct(wAmt), paddingInline: colPad, fontWeight: 700 }}>{colAmt}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item, idx) => {
                    const effRate = item.rate * (item.multiplier || 1);
                    const unit = item.cartUnit && !sameUnit(item.cartUnit, item.unit) ? item.cartUnit : item.unit;
                    const cellStyle: CSSProperties = { verticalAlign: valign, paddingBlock: rowPad, paddingInline: colPad };
                    return (
                      <tr
                        key={`${item.id}-${idx}`}
                        style={{
                          borderBottom: idx < data.items.length - 1 ? sepBorder : 'none',
                          fontSize: scalePx(printStyle.items.fontSize),
                          fontWeight: printStyle.items.bold ? 700 : 400,
                        }}
                      >
                        <td style={{ ...cellStyle, textAlign: itemAlign, wordBreak: 'break-word' }}>{idx + 1}. {item.name}</td>
                        <td style={{ ...cellStyle, textAlign: qtyAlign, whiteSpace: 'nowrap' }}>
                          {fmtN(item.qty)}{unit ? ` ${unit}` : ''}
                        </td>
                        {printStyle.items.showRate && <td style={{ ...cellStyle, textAlign: rateAlign }}>{fmtN(effRate)}</td>}
                        <td style={{ ...cellStyle, textAlign: amtAlign }}>{fmtN(item.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {showGuides &&
                guidePositions.map((g) => (
                  <div
                    key={g.idx}
                    className="pos-pstyle-col-guide"
                    style={{ left: `${g.leftPct.toFixed(1)}%` }}
                    title="Drag left or right to adjust column width"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      interactive.onPointerDownColGuide?.(g.idx, e);
                    }}
                  >
                    <span className="pos-pstyle-col-knob" />
                  </div>
                ))}
            </div>,
            true,
          );
        }

        if (id === 'total') {
          const label = printStyle.total.customText?.trim() || 'TOTAL';
          const curr = printStyle.total.currencyLabel ?? 'Rs.';
          const lblX = printStyle.total.labelXPct ?? 0;
          const valX = printStyle.total.valueXPct ?? 100;
          const padY = printStyle.total.padY ?? 5;
          const totalFont = scalePx(printStyle.total.size, 10);
          return wrap(
            id,
            !printStyle.total.show,
            <div
              style={{
                borderTop: '1px dashed #222',
                borderBottom: '1px dashed #222',
                marginTop: 4,
                paddingBlock: padY,
                fontWeight: printStyle.total.bold ? 'bold' : 'normal',
                fontSize: totalFont,
                position: 'relative',
                minHeight: totalFont + padY * 2 + 4,
              }}
            >
              <span style={{ ...posStyle(lblX), position: 'absolute', top: '50%', transform: `translate(-${lblX}%, -50%)` }}>
                {label}
              </span>
              <span style={{ ...posStyle(valX), position: 'absolute', top: '50%', transform: `translate(-${valX}%, -50%)` }}>
                {curr}{fmtN(data.total)}
              </span>
            </div>,
            true,
          );
        }

        if (id === 'qr') {
          if (!data.qrUrl && !interactive) return null;
          const qrPx = Math.max(30, Math.round(printStyle.qr.size * 0.54));
          const cap = printStyle.qr.caption ?? 'Scan to pay';
          const curr = printStyle.total.currencyLabel ?? 'Rs.';
          return wrap(
            id,
            !printStyle.qr.show,
            <div style={{ ...posStyle(printStyle.qr.xPct), textAlign: 'center', marginTop: 4 }}>
              {cap && (
                <div style={{ fontSize: 9, fontWeight: 600, marginBottom: 2 }}>
                  {cap} {curr}{fmtN(data.total)}
                </div>
              )}
              {data.qrUrl && (
                <img
                  src={data.qrUrl}
                  alt="UPI QR"
                  style={{ width: qrPx, height: qrPx, imageRendering: 'pixelated', display: 'inline-block' }}
                />
              )}
            </div>,
          );
        }

        if (id === 'footer') {
          const text = printStyle.footer.customText !== undefined
            ? printStyle.footer.customText
            : brand.footer;
          if (!text && !interactive) return null;
          return wrap(
            id,
            !printStyle.footer.show,
            <div
              style={{
                ...posStyle(printStyle.footer.xPct),
                marginTop: 4,
                fontSize: scalePx(printStyle.footer.size),
                fontWeight: printStyle.footer.bold ? 700 : 400,
                color: '#222',
              }}
            >
              * {text || 'Thank you !!!'} *
            </div>,
          );
        }

        const custom = printStyle.customBlocks[id];
        if (!custom) return null;
        if (custom.kind === 'divider') {
          return wrap(
            id,
            !custom.show,
            <div style={{ borderTop: '1px dashed #222', margin: '4px 0' }} />,
            true,
          );
        }
        if (custom.kind === 'spacer') {
          return wrap(
            id,
            !custom.show,
            <div style={{ height: Math.max(6, Math.round(custom.size * 0.5)) }}>
              {interactive ? <span className="pos-pstyle-placeholder">[Space]</span> : null}
            </div>,
            true,
          );
        }
        return wrap(
          id,
          !custom.show,
          <div
            style={{
              ...posStyle(custom.xPct),
              fontSize: scalePx(custom.size),
              fontWeight: custom.bold ? 700 : 400,
              color: '#111',
            }}
          >
            {custom.text || 'Custom Text'}
          </div>,
        );
      })}
    </div>
  );
}
