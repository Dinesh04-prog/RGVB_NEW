export type PrintAlign = 'left' | 'center' | 'right';
export type PrintFontFamily = 'sans' | 'mono' | 'serif';
export type ItemSeparatorStyle = 'dotted' | 'dashed' | 'none';

export type PrintVAlign = 'top' | 'middle' | 'bottom';

export interface PrintBlockStyle {
  show: boolean;
  align: PrintAlign;
  xPct: number; // 0 (left) .. 50 (center) .. 100 (right)
  size: number;
  bold: boolean;
  customText?: string;
  currencyLabel?: string;
  labelXPct?: number;
  valueXPct?: number;
  padY?: number;
  billNoLabel?: string;
  dateLabel?: string;
  customerLabel?: string;
  mobileLabel?: string;
}

export interface PrintItemsStyle {
  fontSize: number;
  bold: boolean;
  showRate: boolean;
  separator: ItemSeparatorStyle;
  colItem?: string;
  colQty?: string;
  colRate?: string;
  colAmt?: string;
  itemAlign?: PrintAlign;
  qtyAlign?: PrintAlign;
  rateAlign?: PrintAlign;
  amtAlign?: PrintAlign;
  valign?: PrintVAlign;
  rowPad?: number;
  colPad?: number;
  colItemPct?: number;
  colQtyPct?: number;
  colRatePct?: number;
  colAmtPct?: number;
}

export interface PrintMediaStyle {
  show: boolean;
  align: PrintAlign;
  xPct: number;
  size: number;
  caption?: string;
}

export interface CustomPrintBlock {
  id: string;
  kind: 'text' | 'divider' | 'spacer';
  text: string;
  show: boolean;
  align: PrintAlign;
  xPct: number;
  size: number;
  bold: boolean;
}

export const BUILTIN_ORDER = [
  'logo',
  'shopName',
  'tagline',
  'address',
  'phone',
  'billMeta',
  'items',
  'total',
  'qr',
  'footer',
] as const;

export interface PrintStyleConfig {
  fontFamily: PrintFontFamily;
  order: string[];
  logo: PrintMediaStyle;
  shopName: PrintBlockStyle;
  tagline: PrintBlockStyle;
  address: PrintBlockStyle;
  phone: PrintBlockStyle;
  billMeta: PrintBlockStyle;
  items: PrintItemsStyle;
  total: PrintBlockStyle;
  qr: PrintMediaStyle;
  footer: PrintBlockStyle;
  customBlocks: Record<string, CustomPrintBlock>;
}

export const DEFAULT_PRINT_STYLE: PrintStyleConfig = {
  fontFamily: 'sans',
  order: [...BUILTIN_ORDER],
  logo: { show: true, align: 'center', xPct: 50, size: 90 },
  shopName: { show: true, align: 'center', xPct: 50, size: 34, bold: true },
  tagline: { show: true, align: 'center', xPct: 50, size: 22, bold: false },
  address: { show: true, align: 'center', xPct: 50, size: 22, bold: false },
  phone: { show: true, align: 'center', xPct: 50, size: 22, bold: false },
  billMeta: {
    show: true,
    align: 'left',
    xPct: 0,
    size: 20,
    bold: false,
    billNoLabel: 'Bill No :',
    dateLabel: 'Date    :',
    customerLabel: 'Customer:',
    mobileLabel: 'Mobile  :',
  },
  items: {
    fontSize: 22,
    bold: false,
    showRate: true,
    separator: 'dotted',
    colItem: 'Item',
    colQty: 'Qty',
    colRate: 'Rate',
    colAmt: 'Amt',
    itemAlign: 'left',
    qtyAlign: 'right',
    rateAlign: 'right',
    amtAlign: 'right',
    valign: 'top',
    rowPad: 3,
    colPad: 1,
    colItemPct: 44,
    colQtyPct: 18,
    colRatePct: 18,
    colAmtPct: 20,
  },
  total: { show: true, align: 'left', xPct: 0, labelXPct: 0, valueXPct: 100, padY: 5, size: 30, bold: true, customText: 'TOTAL', currencyLabel: 'Rs.' },
  qr: { show: true, align: 'center', xPct: 50, size: 90, caption: 'Scan to pay' },
  footer: { show: true, align: 'center', xPct: 50, size: 20, bold: false },
  customBlocks: {},
};

const STORAGE_KEY = 'pos_print_style_v1';

export function loadPrintStyle(): PrintStyleConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PRINT_STYLE;
    const parsed = JSON.parse(raw) as Partial<PrintStyleConfig>;
    const customBlocks = parsed.customBlocks || {};
    const rawOrder = Array.isArray(parsed.order) && parsed.order.length > 0
      ? parsed.order
      : [...BUILTIN_ORDER];
    return {
      fontFamily: parsed.fontFamily || DEFAULT_PRINT_STYLE.fontFamily,
      order: rawOrder,
      logo: { ...DEFAULT_PRINT_STYLE.logo, ...parsed.logo },
      shopName: { ...DEFAULT_PRINT_STYLE.shopName, ...parsed.shopName },
      tagline: { ...DEFAULT_PRINT_STYLE.tagline, ...parsed.tagline },
      address: { ...DEFAULT_PRINT_STYLE.address, ...parsed.address },
      phone: { ...DEFAULT_PRINT_STYLE.phone, ...parsed.phone },
      billMeta: { ...DEFAULT_PRINT_STYLE.billMeta, ...parsed.billMeta },
      items: { ...DEFAULT_PRINT_STYLE.items, ...parsed.items },
      total: { ...DEFAULT_PRINT_STYLE.total, ...parsed.total },
      qr: { ...DEFAULT_PRINT_STYLE.qr, ...parsed.qr },
      footer: { ...DEFAULT_PRINT_STYLE.footer, ...parsed.footer },
      customBlocks,
    };
  } catch {
    return DEFAULT_PRINT_STYLE;
  }
}

export function savePrintStyle(style: PrintStyleConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(style));
  } catch {
    // ignore storage errors
  }
}

export function cssFontFor(family: PrintFontFamily): string {
  if (family === 'mono') return "'Courier New', 'JetBrains Mono', monospace";
  if (family === 'serif') return "Georgia, 'Times New Roman', serif";
  return "'Noto Sans Devanagari', 'Plus Jakarta Sans', -apple-system, sans-serif";
}

export function alignFromXPct(xPct: number): PrintAlign {
  if (xPct <= 25) return 'left';
  if (xPct >= 75) return 'right';
  return 'center';
}
