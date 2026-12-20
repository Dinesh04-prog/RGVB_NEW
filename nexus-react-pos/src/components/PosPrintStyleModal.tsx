import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { ShopBrand } from '../lib/shopBrand';
import {
  alignFromXPct,
  DEFAULT_PRINT_STYLE,
  type CustomPrintBlock,
  type ItemSeparatorStyle,
  type PrintAlign,
  type PrintBlockStyle,
  type PrintFontFamily,
  type PrintStyleConfig,
  type PrintVAlign,
} from '../lib/printStyle';
import { qrDataUrl, upiPayLink } from '../lib/upiQr';
import { IconArrowLeft, IconCheckCircle, IconPlus, IconTrash } from './PosIcons';
import PosReceiptPaper, { type ReceiptPaperData } from './PosReceiptPaper';

const BUILTIN_LABELS: Record<string, string> = {
  logo: 'Logo',
  shopName: 'Shop Name',
  tagline: 'Tagline',
  address: 'Address',
  phone: 'Phone',
  billMeta: 'Bill Info',
  items: 'Items',
  total: 'Total',
  qr: 'UPI QR',
  footer: 'Footer',
};

interface PosPrintStyleModalProps {
  brand: ShopBrand;
  initialStyle: PrintStyleConfig;
  onSave: (next: PrintStyleConfig) => void;
  onClose: () => void;
}

const DEMO_DATA: Omit<ReceiptPaperData, 'qrUrl'> = {
  receipt_no: 'AA-2012-001',
  date: '20/12/2026, 7:30 pm',
  items: [
    { id: 'd1', name: 'मॅगी मसाला', unit: 'pcs', qty: 1, rate: 5, total: 5 },
    { id: 'd2', name: 'मूगडाळ', unit: 'kg', qty: 1, rate: 130, total: 130 },
  ],
  total: 135,
};

export default function PosPrintStyleModal({
  brand,
  initialStyle,
  onSave,
  onClose,
}: PosPrintStyleModalProps) {
  const [draft, setDraft] = useState<PrintStyleConfig>(initialStyle);
  const [selected, setSelected] = useState<string>('shopName');
  const paperRef = useRef<HTMLDivElement | null>(null);
  const colDragRef = useRef<{
    guideIdx: 0 | 1 | 2;
    startX: number;
    paperWidth: number;
    startItem: number;
    startQty: number;
    startRate: number;
    startAmt: number;
  } | null>(null);

  const demoData: ReceiptPaperData = useMemo(() => {
    const upi = brand.upiId || 'shop@okaxis';
    return {
      ...DEMO_DATA,
      receipt_no: `${brand.billPrefix || 'AA'}-2012-001`,
      qrUrl: qrDataUrl(upiPayLink(upi, brand.name || 'Shop', 135, 'Demo Bill'), 90),
    };
  }, [brand.upiId, brand.name, brand.billPrefix]);

  const isBuiltinText = (k: string): k is 'shopName' | 'tagline' | 'address' | 'phone' | 'billMeta' | 'total' | 'footer' =>
    k === 'shopName' || k === 'tagline' || k === 'address' || k === 'phone' || k === 'billMeta' || k === 'total' || k === 'footer';

  const isMedia = (k: string): k is 'logo' | 'qr' => k === 'logo' || k === 'qr';
  const customBlock: CustomPrintBlock | undefined = draft.customBlocks[selected];

  const getXPct = (id: string): number => {
    if (id === 'items') return 0;
    if (isMedia(id) || isBuiltinText(id)) return draft[id].xPct ?? 50;
    return draft.customBlocks[id]?.xPct ?? 50;
  };

  const setXPct = (id: string, nextXPct: number) => {
    const xPct = Math.max(0, Math.min(100, Math.round(nextXPct)));
    const align = alignFromXPct(xPct);
    if (id === 'items') return;
    setDraft((prev) => {
      if (isMedia(id) || isBuiltinText(id)) {
        return { ...prev, [id]: { ...prev[id], xPct, align } };
      }
      const cb = prev.customBlocks[id];
      if (!cb) return prev;
      return {
        ...prev,
        customBlocks: { ...prev.customBlocks, [id]: { ...cb, xPct, align } },
      };
    });
  };

  const moveOrder = (id: string, delta: -1 | 1) => {
    setDraft((prev) => {
      const idx = prev.order.indexOf(id);
      const nextIdx = idx + delta;
      if (idx === -1 || nextIdx < 0 || nextIdx >= prev.order.length) return prev;
      const nextOrder = [...prev.order];
      [nextOrder[idx], nextOrder[nextIdx]] = [nextOrder[nextIdx], nextOrder[idx]];
      return { ...prev, order: nextOrder };
    });
  };

  const handlePointerDownItem = (id: string, e: ReactPointerEvent<HTMLDivElement>) => {
    setSelected(id);
    const width = paperRef.current?.clientWidth || 280;
    dragRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      startXPct: getXPct(id),
      paperWidth: width,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    startXPct: number;
    paperWidth: number;
  } | null>(null);

  const handlePointerDownColGuide = (guideIdx: 0 | 1 | 2, e: ReactPointerEvent<HTMLDivElement>) => {
    const width = paperRef.current?.clientWidth || 280;
    colDragRef.current = {
      guideIdx,
      startX: e.clientX,
      paperWidth: width,
      startItem: draft.items.colItemPct ?? 44,
      startQty: draft.items.colQtyPct ?? 18,
      startRate: draft.items.colRatePct ?? 18,
      startAmt: draft.items.colAmtPct ?? 20,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMovePaper = (e: ReactPointerEvent<HTMLDivElement>) => {
    const cDrag = colDragRef.current;
    if (cDrag) {
      const dxPct = Math.round(((e.clientX - cDrag.startX) / Math.max(120, cDrag.paperWidth)) * 100);
      setDraft((prev) => {
        let nextItem = cDrag.startItem;
        let nextQty = cDrag.startQty;
        let nextRate = cDrag.startRate;
        let nextAmt = cDrag.startAmt;
        if (cDrag.guideIdx === 0) {
          const minDelta = 24 - cDrag.startItem;
          const maxDelta = cDrag.startQty - 10;
          const d = Math.max(minDelta, Math.min(maxDelta, dxPct));
          nextItem = cDrag.startItem + d;
          nextQty = cDrag.startQty - d;
        } else if (cDrag.guideIdx === 1) {
          const minDelta = 10 - cDrag.startQty;
          const maxDelta = cDrag.startRate - 10;
          const d = Math.max(minDelta, Math.min(maxDelta, dxPct));
          nextQty = cDrag.startQty + d;
          nextRate = cDrag.startRate - d;
        } else {
          const minDelta = 10 - cDrag.startRate;
          const maxDelta = cDrag.startAmt - 12;
          const d = Math.max(minDelta, Math.min(maxDelta, dxPct));
          nextRate = cDrag.startRate + d;
          nextAmt = cDrag.startAmt - d;
        }
        return {
          ...prev,
          items: {
            ...prev.items,
            colItemPct: nextItem,
            colQtyPct: nextQty,
            colRatePct: nextRate,
            colAmtPct: nextAmt,
          },
        };
      });
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.id !== 'items' && Math.abs(dx) > 4) {
      const deltaPct = (dx / Math.max(120, drag.paperWidth)) * 100;
      setXPct(drag.id, drag.startXPct + deltaPct);
    }
    if (Math.abs(dy) >= 26) {
      moveOrder(drag.id, dy > 0 ? 1 : -1);
      drag.startY = e.clientY;
    }
  };

  const handlePointerUpPaper = () => {
    dragRef.current = null;
    colDragRef.current = null;
  };

  const addCustomBlock = (kind: CustomPrintBlock['kind']) => {
    const id = `custom-${Date.now()}`;
    const nextBlock: CustomPrintBlock = {
      id,
      kind,
      text: kind === 'text' ? 'Custom Note' : '',
      show: true,
      align: 'center',
      xPct: 50,
      size: kind === 'spacer' ? 20 : 20,
      bold: false,
    };
    setDraft((prev) => ({
      ...prev,
      order: [...prev.order, id],
      customBlocks: { ...prev.customBlocks, [id]: nextBlock },
    }));
    setSelected(id);
  };

  const deleteElement = (id: string) => {
    if (id === 'items') return;
    setDraft((prev) => {
      const nextOrder = prev.order.filter((x) => x !== id);
      if (prev.customBlocks[id]) {
        const nextCustom = { ...prev.customBlocks };
        delete nextCustom[id];
        return { ...prev, order: nextOrder, customBlocks: nextCustom };
      }
      if (isMedia(id) || isBuiltinText(id)) {
        return {
          ...prev,
          order: nextOrder,
          [id]: { ...prev[id], show: false },
        };
      }
      return { ...prev, order: nextOrder };
    });
    const remaining = draft.order.filter((x) => x !== id);
    setSelected(remaining[0] || 'items');
  };

  const currentShow = (): boolean => {
    if (selected === 'items') return true;
    if (customBlock) return customBlock.show;
    if (isMedia(selected) || isBuiltinText(selected)) return draft[selected].show;
    return true;
  };

  const toggleShow = () => {
    if (selected === 'items') return;
    if (customBlock) {
      setDraft((prev) => ({
        ...prev,
        customBlocks: {
          ...prev.customBlocks,
          [selected]: { ...customBlock, show: !customBlock.show },
        },
      }));
      return;
    }
    if (isMedia(selected) || isBuiltinText(selected)) {
      setDraft((prev) => ({
        ...prev,
        [selected]: { ...prev[selected], show: !prev[selected].show },
      }));
    }
  };

  const setAlignPreset = (align: PrintAlign) => {
    const xPct = align === 'left' ? 0 : align === 'right' ? 100 : 50;
    setXPct(selected, xPct);
  };

  const getEditableText = (): string | null => {
    if (customBlock && customBlock.kind === 'text') return customBlock.text;
    if (selected === 'shopName') return draft.shopName.customText ?? brand.name;
    if (selected === 'tagline') return draft.tagline.customText ?? brand.tagline;
    if (selected === 'address') return draft.address.customText ?? brand.address;
    if (selected === 'phone') return draft.phone.customText ?? (brand.phone ? `Ph: ${brand.phone}` : '');
    if (selected === 'billMeta') return draft.billMeta.customText ?? '';
    if (selected === 'total') return draft.total.customText ?? 'TOTAL';
    if (selected === 'footer') return draft.footer.customText ?? brand.footer;
    return null;
  };

  const setEditableText = (val: string) => {
    if (customBlock && customBlock.kind === 'text') {
      setDraft((prev) => ({
        ...prev,
        customBlocks: { ...prev.customBlocks, [selected]: { ...customBlock, text: val } },
      }));
      return;
    }
    if (isBuiltinText(selected)) {
      setDraft((prev) => ({
        ...prev,
        [selected]: { ...prev[selected], customText: val },
      }));
    }
  };

  const currentBold = (): boolean => {
    if (selected === 'items') return draft.items.bold;
    if (customBlock) return customBlock.bold;
    if (isBuiltinText(selected)) return draft[selected].bold;
    return false;
  };

  const setBold = (bold: boolean) => {
    if (selected === 'items') {
      setDraft((prev) => ({ ...prev, items: { ...prev.items, bold } }));
      return;
    }
    if (customBlock) {
      setDraft((prev) => ({
        ...prev,
        customBlocks: { ...prev.customBlocks, [selected]: { ...customBlock, bold } },
      }));
      return;
    }
    if (isBuiltinText(selected)) {
      setDraft((prev) => ({
        ...prev,
        [selected]: { ...prev[selected], bold },
      }));
    }
  };

  const currentSize = (): number => {
    if (selected === 'items') return draft.items.fontSize;
    if (customBlock) return customBlock.size;
    if (isMedia(selected) || isBuiltinText(selected)) return draft[selected].size;
    return 22;
  };

  const setSizeValue = (size: number) => {
    if (selected === 'items') {
      setDraft((prev) => ({ ...prev, items: { ...prev.items, fontSize: size } }));
      return;
    }
    if (customBlock) {
      setDraft((prev) => ({
        ...prev,
        customBlocks: { ...prev.customBlocks, [selected]: { ...customBlock, size } },
      }));
      return;
    }
    if (isMedia(selected) || isBuiltinText(selected)) {
      setDraft((prev) => ({
        ...prev,
        [selected]: { ...(prev[selected] as PrintBlockStyle), size },
      }));
    }
  };

  const labelFor = (id: string) => {
    if (BUILTIN_LABELS[id]) return BUILTIN_LABELS[id];
    const cb = draft.customBlocks[id];
    if (!cb) return id;
    if (cb.kind === 'divider') return 'Divider';
    if (cb.kind === 'spacer') return 'Space';
    return cb.text.trim().slice(0, 12) || 'Custom Text';
  };

  const editableText = getEditableText();
  const selIndex = draft.order.indexOf(selected);

  return (
    <div className="pos-profile-overlay" style={{ zIndex: 1380 }}>
      <header className="pos-checkout-header">
        <div className="pos-checkout-header-left">
          <button
            type="button"
            className="pos-icon-circle-btn"
            aria-label="Back"
            onClick={onClose}
          >
            <IconArrowLeft size={18} />
          </button>
          <h2 className="pos-checkout-title">Advanced Print Designer</h2>
        </div>
        <button
          type="button"
          className="pos-clear-cart-btn"
          onClick={() => {
            setDraft(DEFAULT_PRINT_STYLE);
            setSelected('shopName');
          }}
        >
          Reset
        </button>
      </header>

      <div className="pos-pstyle-body">
        {/* Add New Element Bar */}
        <div className="pos-pstyle-add-bar">
          <span className="pos-pstyle-lbl">Add Element:</span>
          <button type="button" className="pos-pstyle-add-btn" onClick={() => addCustomBlock('text')}>
            <IconPlus size={12} /> Text
          </button>
          <button type="button" className="pos-pstyle-add-btn" onClick={() => addCustomBlock('divider')}>
            <IconPlus size={12} /> Line
          </button>
          <button type="button" className="pos-pstyle-add-btn" onClick={() => addCustomBlock('spacer')}>
            <IconPlus size={12} /> Space
          </button>
        </div>

        {/* Element Selector Chips */}
        <div className="pos-pstyle-chips" role="tablist" aria-label="Receipt elements">
          {draft.order.map((id) => {
            const hidden =
              id !== 'items' &&
              (draft.customBlocks[id] ? !draft.customBlocks[id].show : !(draft[id as 'logo']?.show ?? true));
            return (
              <button
                key={id}
                type="button"
                className={`pos-pstyle-chip${selected === id ? ' active' : ''}${hidden ? ' muted' : ''}`}
                onClick={() => setSelected(id)}
              >
                {labelFor(id)}{hidden ? ' (Off)' : ''}
              </button>
            );
          })}
        </div>

        {/* Interactive Drag-and-Drop Demo Receipt */}
        <div
          className="pos-pstyle-preview-box"
          onPointerMove={handlePointerMovePaper}
          onPointerUp={handlePointerUpPaper}
          onPointerCancel={handlePointerUpPaper}
        >
          <div className="pos-pstyle-hint">
            Drag any element left/right or up/down to place it anywhere
          </div>
          <PosReceiptPaper
            brand={brand}
            data={demoData}
            printStyle={draft}
            className="pos-pstyle-paper"
            interactive={{
              selectedId: selected,
              onSelect: setSelected,
              onPointerDownItem: handlePointerDownItem,
              onPointerDownColGuide: handlePointerDownColGuide,
              paperRef,
            }}
          />
        </div>

        {/* Customization Controls for Selected Element */}
        <div className="pos-pstyle-controls">
          <div className="pos-pstyle-ctrl-head">
            <span>Selected: <strong>{labelFor(selected)}</strong></span>
            <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              {selected !== 'items' && (
                <button
                  type="button"
                  className={`pos-pstyle-vis-btn${currentShow() ? ' on' : ''}`}
                  onClick={toggleShow}
                >
                  {currentShow() ? 'Shown' : 'Hidden'}
                </button>
              )}
              {selected !== 'items' && (
                <button
                  type="button"
                  className="pos-pstyle-del-btn"
                  style={{ width: 'auto', padding: '0 10px', gap: 4, fontSize: 11, fontWeight: 700 }}
                  aria-label="Delete element"
                  title="Delete element"
                  onClick={() => deleteElement(selected)}
                >
                  <IconTrash size={13} />
                  <span>Delete</span>
                </button>
              )}
            </div>
          </div>

          {/* Edit Text directly */}
          {editableText !== null && (
            <label className="pos-pstyle-text-edit">
              <span className="pos-pstyle-lbl">
                {selected === 'billMeta' ? 'Extra Header Note (above Bill No)' : 'Edit Text'}
              </span>
              <input
                type="text"
                className="pos-prof-edit-input"
                value={editableText}
                placeholder={selected === 'billMeta' ? 'Optional (e.g. GSTIN / Tax Invoice)' : 'Enter text...'}
                onChange={(e) => setEditableText(e.target.value)}
              />
            </label>
          )}

          {selected === 'billMeta' && (
            <div className="pos-form-grid2">
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Bill No Label</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.billMeta.billNoLabel ?? 'Bill No :'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, billMeta: { ...prev.billMeta, billNoLabel: e.target.value } }))}
                />
              </label>
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Date Label</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.billMeta.dateLabel ?? 'Date    :'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, billMeta: { ...prev.billMeta, dateLabel: e.target.value } }))}
                />
              </label>
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Customer Label</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.billMeta.customerLabel ?? 'Customer:'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, billMeta: { ...prev.billMeta, customerLabel: e.target.value } }))}
                />
              </label>
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Mobile Label</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.billMeta.mobileLabel ?? 'Mobile  :'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, billMeta: { ...prev.billMeta, mobileLabel: e.target.value } }))}
                />
              </label>
            </div>
          )}

          {selected === 'total' && (
            <>
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Currency Prefix</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.total.currencyLabel ?? 'Rs.'}
                  placeholder="Rs. or ₹"
                  onChange={(e) => setDraft((prev) => ({ ...prev, total: { ...prev.total, currencyLabel: e.target.value } }))}
                />
              </label>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">TOTAL Label X ({draft.total.labelXPct ?? 0}%)</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={draft.total.labelXPct ?? 0}
                  className="pos-pstyle-slider"
                  style={{ maxWidth: 160 }}
                  onChange={(e) => setDraft((prev) => ({ ...prev, total: { ...prev.total, labelXPct: Number(e.target.value) } }))}
                />
              </div>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Amount Value X ({draft.total.valueXPct ?? 100}%)</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={draft.total.valueXPct ?? 100}
                  className="pos-pstyle-slider"
                  style={{ maxWidth: 160 }}
                  onChange={(e) => setDraft((prev) => ({ ...prev, total: { ...prev.total, valueXPct: Number(e.target.value) } }))}
                />
              </div>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Vertical Padding ({draft.total.padY ?? 5}px)</span>
                <input
                  type="range"
                  min={2}
                  max={16}
                  value={draft.total.padY ?? 5}
                  className="pos-pstyle-slider"
                  style={{ maxWidth: 160 }}
                  onChange={(e) => setDraft((prev) => ({ ...prev, total: { ...prev.total, padY: Number(e.target.value) } }))}
                />
              </div>
            </>
          )}

          {selected === 'qr' && (
            <label className="pos-pstyle-text-edit">
              <span className="pos-pstyle-lbl">QR Caption Text</span>
              <input
                type="text"
                className="pos-prof-edit-input"
                value={draft.qr.caption ?? 'Scan to pay'}
                placeholder="Scan to pay"
                onChange={(e) => setDraft((prev) => ({ ...prev, qr: { ...prev.qr, caption: e.target.value } }))}
              />
            </label>
          )}

          {selected === 'items' && (
            <div className="pos-form-grid2">
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Item Header</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.items.colItem ?? 'Item'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, items: { ...prev.items, colItem: e.target.value } }))}
                />
              </label>
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Qty Header</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.items.colQty ?? 'Qty'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, items: { ...prev.items, colQty: e.target.value } }))}
                />
              </label>
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Rate Header</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.items.colRate ?? 'Rate'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, items: { ...prev.items, colRate: e.target.value } }))}
                />
              </label>
              <label className="pos-pstyle-text-edit">
                <span className="pos-pstyle-lbl">Amt Header</span>
                <input
                  type="text"
                  className="pos-prof-edit-input"
                  value={draft.items.colAmt ?? 'Amt'}
                  onChange={(e) => setDraft((prev) => ({ ...prev, items: { ...prev.items, colAmt: e.target.value } }))}
                />
              </label>
            </div>
          )}

          {/* Move Up / Down Order */}
          <div className="pos-pstyle-row">
            <span className="pos-pstyle-lbl">Position Order</span>
            <div className="pos-pstyle-seg">
              <button
                type="button"
                disabled={selIndex <= 0}
                onClick={() => moveOrder(selected, -1)}
              >
                ↑ Move Up
              </button>
              <button
                type="button"
                disabled={selIndex === -1 || selIndex >= draft.order.length - 1}
                onClick={() => moveOrder(selected, 1)}
              >
                ↓ Move Down
              </button>
            </div>
          </div>

          {/* Global Font Style */}
          <div className="pos-pstyle-row">
            <span className="pos-pstyle-lbl">Receipt Font</span>
            <div className="pos-pstyle-seg">
              {(['sans', 'mono', 'serif'] as PrintFontFamily[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={draft.fontFamily === f ? 'active' : ''}
                  onClick={() => setDraft((prev) => ({ ...prev, fontFamily: f }))}
                >
                  {f === 'sans' ? 'Sans' : f === 'mono' ? 'Mono' : 'Serif'}
                </button>
              ))}
            </div>
          </div>

          {/* Free Horizontal Position + Quick Presets */}
          {selected !== 'items' && selected !== 'total' && customBlock?.kind !== 'divider' && customBlock?.kind !== 'spacer' && (
            <>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Horizontal ({getXPct(selected)}%)</span>
                <div className="pos-pstyle-seg">
                  {(['left', 'center', 'right'] as PrintAlign[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      className={alignFromXPct(getXPct(selected)) === a ? 'active' : ''}
                      onClick={() => setAlignPreset(a)}
                    >
                      {a === 'left' ? 'Left' : a === 'center' ? 'Center' : 'Right'}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={getXPct(selected)}
                aria-label="Horizontal position percentage"
                className="pos-pstyle-slider"
                onChange={(e) => setXPct(selected, Number(e.target.value))}
              />
            </>
          )}

          {/* Size Slider */}
          {customBlock?.kind !== 'divider' && (
            <div className="pos-pstyle-row">
              <span className="pos-pstyle-lbl">
                Size ({currentSize()}px)
              </span>
              <input
                type="range"
                min={isMedia(selected) ? 48 : 14}
                max={isMedia(selected) ? 180 : 42}
                value={currentSize()}
                aria-label="Element size"
                className="pos-pstyle-slider"
                style={{ maxWidth: 180 }}
                onChange={(e) => setSizeValue(Number(e.target.value))}
              />
            </div>
          )}

          {/* Bold Toggle */}
          {(selected === 'items' || isBuiltinText(selected) || customBlock?.kind === 'text') && (
            <div className="pos-pstyle-row">
              <span className="pos-pstyle-lbl">Text Weight</span>
              <div className="pos-pstyle-seg">
                <button
                  type="button"
                  className={!currentBold() ? 'active' : ''}
                  onClick={() => setBold(false)}
                >
                  Normal
                </button>
                <button
                  type="button"
                  className={currentBold() ? 'active' : ''}
                  onClick={() => setBold(true)}
                >
                  Bold
                </button>
              </div>
            </div>
          )}

          {/* Items-specific options */}
          {selected === 'items' && (
            <>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Item Separator</span>
                <div className="pos-pstyle-seg">
                  {(['dotted', 'dashed', 'none'] as ItemSeparatorStyle[]).map((sep) => (
                    <button
                      key={sep}
                      type="button"
                      className={draft.items.separator === sep ? 'active' : ''}
                      onClick={() => setDraft((prev) => ({ ...prev, items: { ...prev.items, separator: sep } }))}
                    >
                      {sep === 'dotted' ? 'Dotted' : sep === 'dashed' ? 'Dashed' : 'None'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Vertical Align</span>
                <div className="pos-pstyle-seg">
                  {(['top', 'middle', 'bottom'] as PrintVAlign[]).map((va) => (
                    <button
                      key={va}
                      type="button"
                      className={(draft.items.valign ?? 'top') === va ? 'active' : ''}
                      onClick={() => setDraft((prev) => ({ ...prev, items: { ...prev.items, valign: va } }))}
                    >
                      {va === 'top' ? 'Top' : va === 'middle' ? 'Middle' : 'Bottom'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Row Spacing ({draft.items.rowPad ?? 3}px)</span>
                <input
                  type="range"
                  min={1}
                  max={12}
                  value={draft.items.rowPad ?? 3}
                  className="pos-pstyle-slider"
                  style={{ maxWidth: 160 }}
                  onChange={(e) => setDraft((prev) => ({ ...prev, items: { ...prev.items, rowPad: Number(e.target.value) } }))}
                />
              </div>
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Column Gap ({draft.items.colPad ?? 1}px)</span>
                <input
                  type="range"
                  min={0}
                  max={8}
                  value={draft.items.colPad ?? 1}
                  className="pos-pstyle-slider"
                  style={{ maxWidth: 160 }}
                  onChange={(e) => setDraft((prev) => ({ ...prev, items: { ...prev.items, colPad: Number(e.target.value) } }))}
                />
              </div>
              {(
                [
                  ['itemAlign', 'Item Align', 'left'],
                  ['qtyAlign', 'Qty Align', 'right'],
                  ['rateAlign', 'Rate Align', 'right'],
                  ['amtAlign', 'Amt Align', 'right'],
                ] as const
              ).map(([field, label, defVal]) => (
                <div key={field} className="pos-pstyle-row">
                  <span className="pos-pstyle-lbl">{label}</span>
                  <div className="pos-pstyle-seg">
                    {(['left', 'center', 'right'] as PrintAlign[]).map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={(draft.items[field] ?? defVal) === a ? 'active' : ''}
                        onClick={() => setDraft((prev) => ({ ...prev, items: { ...prev.items, [field]: a } }))}
                      >
                        {a === 'left' ? 'Left' : a === 'center' ? 'Center' : 'Right'}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="pos-pstyle-row">
                <span className="pos-pstyle-lbl">Rate Column</span>
                <div className="pos-pstyle-seg">
                  <button
                    type="button"
                    className={draft.items.showRate ? 'active' : ''}
                    onClick={() => setDraft((prev) => ({ ...prev, items: { ...prev.items, showRate: true } }))}
                  >
                    Show Rate
                  </button>
                  <button
                    type="button"
                    className={!draft.items.showRate ? 'active' : ''}
                    onClick={() => setDraft((prev) => ({ ...prev, items: { ...prev.items, showRate: false } }))}
                  >
                    Hide Rate
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          className="pos-prof-save-btn"
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
          onClick={() => onSave(draft)}
        >
          <IconCheckCircle size={16} />
          <span>Save Print Layout</span>
        </button>
      </div>
    </div>
  );
}
