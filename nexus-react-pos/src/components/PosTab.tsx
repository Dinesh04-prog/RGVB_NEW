import PaymentMotion from './PaymentMotion';
import PaymentPanel from './PaymentPanel';
import type { Payment } from '../lib/payment';
import { postCreditSale } from '../lib/firebase';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Fuse from 'fuse.js';
import localforage from 'localforage';
import type { CartItem, Receipt } from '../lib/db';
import type { ShopBrand } from '../lib/shopBrand';
import {
  getSalesHistory,
} from '../lib/db';
import {
  HINGLISH_TO_MARATHI,
  normalizeForSearch,
  parseUserQuery,
  scoreCandidate,
  translateHinglishToMarathi,
  transliterateDevanagariToLatin,
} from '../lib/phonetic';
import {
  buildChaudakhadi,
  getChaudakhadiForQuery,
  stripMarathiMatras,
} from '../lib/chaudakhadi';
import {
  getUnitMultiplier,
  isDozenUnit,
  isPieceUnit,
  sameUnit,
  STANDARD_UNITS,
} from '../lib/units';
import { itemNameFields } from '../lib/itemNames';
import { imageFileToThumbnail } from '../lib/itemImage';
import { qrDataUrl, upiPayLink } from '../lib/upiQr';
import PosPrintStyleModal from './PosPrintStyleModal';
import PosReceiptPaper from './PosReceiptPaper';
import PosReportsView from './PosReportsView';
import {
  loadPrintStyle,
  savePrintStyle,
  type PrintStyleConfig,
} from '../lib/printStyle';
import { PosCustomersView, PosInventoryView, PosReceiptsView } from './PosSubViews';
import {
  IconArrowLeft,
  IconBarChart,
  IconBilling,
  IconCalendar,
  IconCamera,
  IconCheckCircle,
  IconChevronRight,
  IconDownload,
  IconMail,
  IconMapPin,
  IconMessageCircle,
  IconPackage,
  IconPause,
  IconPhone,
  IconPlay,
  IconPlus,
  IconPrinter,
  IconQrCode,
  IconReceipt,
  IconScanBarcode,
  IconSearch,
  IconSettings,
  IconShoppingCart,
  IconSmartphone,
  IconStar,
  IconTag,
  IconTrash,
  IconTrendingUp,
  IconUser,
  IconUsers,
  IconWallet,
  IconX,
} from './PosIcons';
import './PosTab.css';

export interface PosInventoryItem {
  id: string;
  name: string;
  name_marathi?: string;
  name_eng?: string;
  brand?: string;
  search_key?: string;
  unit: string;
  price: number;
  stock_quantity?: number;
  stock_qty?: number;
  purchase_price?: number;
  barcode?: string;
  unit_rates?: Record<string, number>;
  net_qty?: string;
  full_name_eng?: string;
  image?: string;
}

interface HeldPosBill {
  id: string;
  cart: CartItem[];
  customerName: string;
  customerPhone: string;
  heldAt: number;
}

type PosBottomTab = 'billing' | 'inventory' | 'receipts' | 'customers';

interface PosTabProps {
  inventory: PosInventoryItem[];
  fuse: Fuse<PosInventoryItem> | null;
  brandIndex: Set<string>;
  brand: ShopBrand;
  user: { name: string; email: string; picture?: string } | null;
  favoriteIds: Set<string>;
  cart: CartItem[];
  setCart: React.Dispatch<React.SetStateAction<CartItem[]>>;
  onScanBarcode: () => void;
  onScanInventoryBarcode: () => void;
  onOpenQuickAdd: (prefill: { name: string; price: string; unit: string; barcode?: string }) => void;
  onUpdateItemImage?: (item: PosInventoryItem, imageDataUrl: string) => void;
  onAddInventoryItem: () => void;
  onEditInventoryItem: (item: PosInventoryItem) => void;
  onToggleFavorite: (id: string) => void;
  onDeleteInventoryItem: (item: PosInventoryItem) => void;
  onImportExcel: () => void;
  onExportExcel: () => void;
  uploadStatus: string;
  xlsxFileName: string;
  onCheckoutBill: (
    items: CartItem[],
    total: number,
    customerName: string,
    customerPhone: string,
    payment?: Payment,
  ) => Promise<Receipt>;
  onPrintBt: (receipt: Receipt) => void;
  onShareWhatsApp: (receipt: Receipt) => void;
  onSwitchTab: (tab: 'inventory' | 'receipts' | 'customers' | 'reports' | 'printer') => void;
  onUpdateBrand?: (updates: Partial<ShopBrand>) => Promise<void>;
  onConnectBt: () => void;
  onDisconnectBt: () => void;
  onBackupData: () => void;
  onRestoreData?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isFirebaseReady?: boolean;
  cloudBills?: { total: number; backedUp: number } | null;
  cloudBusy?: boolean;
  cloudMsg?: string;
  onBackupCloud?: () => Promise<void>;
  onRestoreCloud?: () => Promise<void>;
  onLogout: () => void;
  lastReceipt: Receipt | null;
  btConnected: boolean;
  btStatus: 'idle' | 'connecting' | 'connected' | 'error';
  btDeviceName: string;
  toastMessage: string;
}

const PAGE_SIZE = 45;

const formatDisplayName = (name: string) =>
  (name || '').replace(/\s*\([\d.\s]*(kg|g|gm|ml|l|L|Piece|Pack|Pack of \d+|unit|liter|litre)\)\s*$/i, '').trim();

const formatMoney = (n: number) => {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
};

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

const cardTint = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return h & 1 ? 'green' : 'blue';
};

const isTodayDateStr = (dateStr: string) => {
  if (!dateStr) return false;
  const parsed = new Date(dateStr);
  const now = new Date();
  if (!Number.isNaN(parsed.getTime())) {
    return (
      parsed.getFullYear() === now.getFullYear() &&
      parsed.getMonth() === now.getMonth() &&
      parsed.getDate() === now.getDate()
    );
  }
  return dateStr.startsWith(now.toLocaleDateString());
};

const unitChoicesForItem = (item: PosInventoryItem, currentUnit?: string): string[] => {
  const raw = [
    item.unit || 'pcs',
    ...Object.keys(item.unit_rates || {}),
    ...(currentUnit ? [currentUnit] : []),
    ...STANDARD_UNITS,
  ];
  const out: string[] = [];
  for (const u of raw) {
    const clean = (u || '').trim();
    if (!clean) continue;
    if (!out.some((existing) => sameUnit(existing, clean))) out.push(clean);
  }
  return out;
};

const rateAndMultForUnit = (item: PosInventoryItem, targetUnit: string) => {
  const baseUnit = item.unit || 'pcs';
  const dozenOfPieces = isDozenUnit(targetUnit) && isPieceUnit(baseUnit);
  const customRate = dozenOfPieces
    ? undefined
    : Object.entries(item.unit_rates || {}).find(([u]) => sameUnit(u, targetUnit))?.[1];
  const rate = customRate !== undefined ? customRate : item.price || 0;
  const multiplier = customRate !== undefined ? 1 : getUnitMultiplier(targetUnit, baseUnit);
  return { rate, multiplier };
};

/** Auto-resizing textarea that works across all Android WebView versions without relying on CSS field-sizing. */
const AutoGrowTextarea: React.FC<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
> = ({ value, onChange, ...rest }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const syncHeight = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(syncHeight, [value]);
  useEffect(() => {
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, []);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => {
        syncHeight();
        onChange?.(e);
      }}
      {...rest}
    />
  );
};

// Capture the origin before React replaces ADD with the quantity control.
function animateCartChange(button: HTMLButtonElement, action: 'add' | 'remove') {
  if (!button.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const shell = button.closest('.pos-shell');
  const start = button.getBoundingClientRect();
  const photo = button.closest('.pos-card')?.querySelector<HTMLImageElement>('.pos-card-media img');
  const removing = action === 'remove';
  const fly = () => {
    const target = shell?.querySelector<HTMLElement>('.pos-basket');
    if (!target?.isConnected) return;
    const end = target.getBoundingClientRect();
    const dx = end.left + end.width / 2 - start.left - start.width / 2;
    const dy = end.top + end.height * .25 - start.top - start.height / 2;
    const chip = document.createElement('span');
    chip.className = 'pos-flight';
    chip.setAttribute('aria-hidden', 'true');
    chip.style.left = start.left + start.width / 2 - 16 + 'px';
    chip.style.top = start.top + start.height / 2 - 16 + 'px';
    if (photo?.naturalWidth) {
      const image = new Image();
      image.src = photo.currentSrc;
      chip.append(image);
    } else {
      chip.textContent = removing ? '−' : '+';
    }
    // Use viewport coordinates outside the transformed cart button.
    document.body.append(chip);
    const flight = chip.animate([
      { transform: 'scale(.65)' },
      { transform: `translate(${dx * .45}px, ${dy * .45 - 36}px) scale(1)`, offset: .45 },
      { transform: `translate(${dx}px, ${dy}px) scale(.35)`, opacity: 0 },
    ], {
      duration: removing ? 225 : 340,
      direction: removing ? 'reverse' : 'normal',
      easing: 'ease-in-out',
    });
    flight.oncancel = () => chip.remove();
    flight.onfinish = () => {
      chip.remove();
      if (removing || !target.isConnected) return;
      // Settle once, even when several products arrive in quick succession.
      target.getAnimations().forEach((animation) => animation.cancel());
      target.animate([
        { transform: 'none' },
        { transform: 'translateY(2px) scale(1.08, .9)' },
        { transform: 'translateY(-5px) rotate(-7deg)' },
        { transform: 'translateY(1px) rotate(3deg)' },
        { transform: 'none' },
      ], { duration: 310, easing: 'ease-out' });
    };
  };
  // Capture the basket before the last removal unmounts it. First adds need a render.
  if (removing) fly();
  else requestAnimationFrame(fly);
}

type RemovedLine = { line: CartItem; index: number };

function CheckoutLine({ line, onRemove, children }: {
  line: CartItem;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number } | null>(null);
  const previous = useRef({ qty: line.qty, total: line.total });
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = { qty: line.qty, total: line.total };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [changed, selector] of [
      [old.qty !== line.qty, '.pos-ck-qty-input'],
      [old.total !== line.total, '.pos-ck-num-box.total'],
    ] as const) {
      const field = row.current?.querySelector(selector);
      if (changed && field && !field.matches(':focus-within')) {
        field.animate?.([{ transform: 'scale(.94)' }, { transform: 'scale(1.05)' }, { transform: 'none' }], 195);
      }
    }
  }, [line.qty, line.total]);

  const reset = () => {
    gesture.current = null;
    row.current?.style.removeProperty('transform');
    row.current?.classList.remove('swiping');
  };

  return (
    <div className="ck-swipe">
      <div className="ck-swipe-hint" aria-hidden="true"><IconTrash size={20} /></div>
      <div ref={row} className="pos-ck-card"
        onTouchStart={(e) => {
          reset();
          if (e.touches.length !== 1 || (e.target as Element).closest('button,select,input:focus,textarea:focus')) return;
          const touch = e.touches[0];
          gesture.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchMove={(e) => {
          const start = gesture.current;
          if (!start || e.touches.length !== 1) return reset();
          const dx = start.x - e.touches[0].clientX;
          const dy = Math.abs(start.y - e.touches[0].clientY);
          if (dy > 10 && dy > dx) return reset();
          if (dx < 8 && !e.currentTarget.classList.contains('swiping')) return;
          e.currentTarget.classList.add('swiping');
          e.currentTarget.style.transform = `translateX(-${Math.max(0, Math.min(dx, 104))}px)`;
        }}
        onTouchCancel={reset}
        onTouchEnd={(e) => {
          const start = gesture.current;
          const touch = e.changedTouches[0];
          const dx = start ? start.x - touch.clientX : 0;
          const dy = start ? Math.abs(start.y - touch.clientY) : 0;
          if (dx >= 80 && dx > dy * 2 && e.currentTarget.classList.contains('swiping')) {
            onRemove();
          }
          reset();
        }}
      >
        {children}
      </div>
    </div>
  );
}

export default function PosTab({
  inventory,
  fuse,
  brandIndex,
  brand,
  user,
  favoriteIds,
  cart,
  setCart,
  onScanBarcode,
  onScanInventoryBarcode,
  onOpenQuickAdd,
  onUpdateItemImage,
  onAddInventoryItem,
  onEditInventoryItem,
  onToggleFavorite,
  onDeleteInventoryItem,
  onImportExcel,
  onExportExcel,
  uploadStatus,
  xlsxFileName,
  onSwitchTab,
  onUpdateBrand,
  onCheckoutBill,
  onPrintBt,
  onShareWhatsApp,
  onConnectBt,
  onDisconnectBt,
  onBackupData,
  onRestoreData,
  isFirebaseReady,
  cloudBills,
  cloudBusy,
  cloudMsg,
  onBackupCloud,
  onRestoreCloud,
  onLogout,
  lastReceipt,
  btConnected,
  btStatus,
  btDeviceName,
  toastMessage,
}: PosTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [chaudakhadiEnabled, setChaudakhadiEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pos_chaudakhadi_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [selectedChaudakhadiBase, setSelectedChaudakhadiBase] = useState<string | null>(null);
  const [chaudakhadiOpen, setChaudakhadiOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [mobileFrame, setMobileFrame] = useState(false);
  const [subTab, setSubTab] = useState<PosBottomTab>('billing');
  const catalogRef = useRef<HTMLElement>(null);
  const scrollAnchor = useRef(0);
  const [compact, setCompact] = useState(false);
  const handleCatalogScroll = (event: React.UIEvent<HTMLElement>) => {
    const y = Math.max(0, event.currentTarget.scrollTop);
    if (y <= 8 || y < scrollAnchor.current - 24) {
      setCompact(false);
      scrollAnchor.current = y;
    } else if (y > scrollAnchor.current + 24) {
      if (y > 84 && event.currentTarget.scrollHeight - event.currentTarget.clientHeight > 200) {
        setCompact(true);
      }
      scrollAnchor.current = y;
    }
  };
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [removed, setRemoved] = useState<RemovedLine[]>([]);
  const [collect, setCollect] = useState(false);
  const [ledger, setLedger] = useState<number | 'pending' | 'failed'>('pending');
  const saveLock = useRef(false);
  const ledgerRequest = useRef(0);
  const syncCredit = async (bill: Receipt) => {
    const request = ++ledgerRequest.current;
    setLedger('pending');
    try {
      const balance = await postCreditSale(bill);
      if (request === ledgerRequest.current) setLedger(balance);
    } catch { if (request === ledgerRequest.current) setLedger('failed'); }
  };
  const closeCheckout = () => {
    setCollect(false);
    setRemoved([]);
    setCheckoutOpen(false);
  };
  const [profileOpen, setProfileOpen] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(false);
  const [printStyleOpen, setPrintStyleOpen] = useState(false);
  const [printStyle, setPrintStyle] = useState<PrintStyleConfig>(() => loadPrintStyle());
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [heldModalNow, setHeldModalNow] = useState(0);
  const [heldBills, setHeldBills] = useState<HeldPosBill[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [receiptPreview, setReceiptPreview] = useState<Receipt | null>(null);
  const [freshReceipt, setFreshReceipt] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [qtyTextDrafts, setQtyTextDrafts] = useState<Record<string, string>>({});
  const [qtyErrorIds, setQtyErrorIds] = useState<Set<string>>(new Set());
  const [allSales, setAllSales] = useState<Receipt[]>([]);
  const [salesStats, setSalesStats] = useState<{
    todayCount: number;
    todayTotal: number;
    allCount: number;
    allTotal: number;
  }>({ todayCount: 0, todayTotal: 0, allCount: 0, allTotal: 0 });
  const [cardDrafts, setCardDrafts] = useState<Record<string, { name?: string; unit?: string; effRate?: number; image?: string }>>({});
  const [profileDraft, setProfileDraft] = useState<{
    name: string;
    tagline: string;
    address: string;
    phone: string;
    whatsapp: string;
    billPrefix: string;
    upiId: string;
    footer: string;
    logo: string;
  }>({
    name: brand.name || '',
    tagline: brand.tagline || '',
    address: brand.address || '',
    phone: brand.phone || '',
    whatsapp: brand.whatsapp || '',
    billPrefix: brand.billPrefix || '',
    upiId: brand.upiId || '',
    footer: brand.footer || '',
    logo: brand.logo || '',
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState('');

  const openProfilePanel = () => {
    refreshTodayStats();
    setProfileDraft({
      name: brand.name || '',
      tagline: brand.tagline || '',
      address: brand.address || '',
      phone: brand.phone || '',
      whatsapp: brand.whatsapp || '',
      billPrefix: brand.billPrefix || '',
      upiId: brand.upiId || '',
      footer: brand.footer || '',
      logo: brand.logo || '',
    });
    setProfileSavedMsg('');
    setProfileOpen(true);
  };

  const handleSaveProfile = async () => {
    if (!onUpdateBrand) return;
    if (!profileDraft.name.trim()) {
      alert('Shop / Company name cannot be empty.');
      return;
    }
    setProfileSaving(true);
    setProfileSavedMsg('');
    try {
      await onUpdateBrand({
        name: profileDraft.name.trim(),
        tagline: profileDraft.tagline.trim(),
        address: profileDraft.address.trim(),
        phone: profileDraft.phone.trim(),
        whatsapp: profileDraft.whatsapp.trim(),
        billPrefix: profileDraft.billPrefix.trim(),
        upiId: profileDraft.upiId.trim(),
        footer: profileDraft.footer.trim(),
        logo: profileDraft.logo,
      });
      setProfileSavedMsg('✓ Profile saved');
      setTimeout(() => setProfileSavedMsg(''), 2400);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not save profile changes.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleProfileLogoChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const thumb = await imageFileToThumbnail(file);
      setProfileDraft((p) => ({ ...p, logo: thumb }));
      if (onUpdateBrand) {
        await onUpdateBrand({ logo: thumb });
        setProfileSavedMsg('✓ Logo updated');
        setTimeout(() => setProfileSavedMsg(''), 2200);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not load logo image.');
    }
  };

  const refreshTodayStats = () => {
    getSalesHistory()
      .then((sales) => {
        setAllSales(sales);
        const todays = sales.filter((s) => isTodayDateStr(s.date));
        setSalesStats({
          todayCount: todays.length,
          todayTotal: todays.reduce((sum, s) => sum + (Number(s.total) || 0), 0),
          allCount: sales.length,
          allTotal: sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0),
        });
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshTodayStats();
    localforage.getItem('pos_held_bills').then((saved) => {
      if (Array.isArray(saved)) setHeldBills(saved as HeldPosBill[]);
    }).catch(() => {});
  }, []);

  // Dismiss Chaudakhadi keypad on outside click
  useEffect(() => {
    if (!chaudakhadiOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (e.target instanceof Node && searchWrapRef.current?.contains(e.target)) return;
      setChaudakhadiOpen(false);
    };
    document.addEventListener('click', onClickOutside, true);
    return () => {
      document.removeEventListener('click', onClickOutside, true);
    };
  }, [chaudakhadiOpen]);

  const inventoryMap = useMemo(() => {
    const map = new Map<string, PosInventoryItem>();
    for (const item of inventory) map.set(item.id, item);
    return map;
  }, [inventory]);

  const cartById = useMemo(() => {
    const map = new Map<string, CartItem>();
    for (const c of cart) map.set(c.id, c);
    return map;
  }, [cart]);

  // Search pipeline matching App.tsx's billing search (search_key, barcode, Hinglish->Marathi, Fuse)
  useLayoutEffect(() => {
    scrollAnchor.current = 0;
    setCompact(false);
    if (catalogRef.current) catalogRef.current.scrollTop = 0;
  }, [searchQuery, subTab]);
  const searchResults = useMemo(() => {
    const raw = searchQuery.trim();
    if (!raw) {
      return [...inventory].sort((a, b) => {
        const aCart = cartById.has(a.id) ? 1 : 0;
        const bCart = cartById.has(b.id) ? 1 : 0;
        if (aCart !== bCart) return bCart - aCart;
        const aFav = favoriteIds.has(a.id) ? 1 : 0;
        const bFav = favoriteIds.has(b.id) ? 1 : 0;
        if (aFav !== bFav) return bFav - aFav;
        const aPriced = (a.price || 0) > 0 ? 1 : 0;
        const bPriced = (b.price || 0) > 0 ? 1 : 0;
        return bPriced - aPriced;
      });
    }

    const q = raw.toLowerCase();
    const normQ0 = normalizeForSearch(q);

    // 1. Exact barcode / ID fast path (unique identifiers only)
    const exactIdOrBarcode = inventory.filter((item) => {
      const barcode = (item.barcode || '').trim().toLowerCase();
      const id = (item.id || '').trim().toLowerCase();
      return (barcode && barcode === q) || id === q;
    });
    if (exactIdOrBarcode.length > 0) {
      return exactIdOrBarcode;
    }

    // 2. Build query variants (raw, Hinglish->Marathi, normalized, Devanagari->Latin, word-level)
    const parsed = parseUserQuery(raw, brandIndex);
    const hasSignals = !!(parsed.brandHint || parsed.unitHint || parsed.priceHint);
    const effectiveQ = (hasSignals && parsed.cleanQuery ? parsed.cleanQuery : raw).trim();
    const eqLower = effectiveQ.toLowerCase();

    const variantSet = new Set<string>([q]);
    if (eqLower && eqLower !== q) variantSet.add(eqLower);
    if (normQ0 && normQ0 !== q) variantSet.add(normQ0);
    const mrFull = translateHinglishToMarathi(raw).trim().toLowerCase();
    if (mrFull && mrFull !== q) variantSet.add(mrFull);
    const latFull = transliterateDevanagariToLatin(raw).trim().toLowerCase();
    if (latFull && latFull !== q) variantSet.add(latFull);
    if (effectiveQ) {
      const mrEff = translateHinglishToMarathi(effectiveQ).trim().toLowerCase();
      if (mrEff) variantSet.add(mrEff);
      const nrEff = normalizeForSearch(effectiveQ);
      if (nrEff) variantSet.add(nrEff);
    }

    const queryTokens = (eqLower || q).split(/\s+/).filter(Boolean);
    const tokenVariants = queryTokens.map((w) => {
      const tv = new Set<string>([w]);
      const dict = HINGLISH_TO_MARATHI[w];
      if (dict) tv.add(dict.toLowerCase());
      const mw = translateHinglishToMarathi(w).trim().toLowerCase();
      if (mw && mw !== w) tv.add(mw);
      const lw = transliterateDevanagariToLatin(w).trim().toLowerCase();
      if (lw && lw !== w) tv.add(lw);
      const nw = normalizeForSearch(w);
      if (nw && nw !== w) tv.add(nw);
      return Array.from(tv);
    });

    // 3. Deterministic exact / prefix / multi-word / substring scoring across all inventory
    const scoreMap = new Map<string, { item: PosInventoryItem; score: number }>();

    for (const item of inventory) {
      const fields = [
        item.name_eng,
        item.name,
        item.name_marathi,
        item.full_name_eng,
        item.brand,
        item.search_key ? String(item.search_key) : '',
      ]
        .map((f) => (f || '').trim().toLowerCase())
        .filter(Boolean);

      if (fields.length === 0) continue;
      const joined = fields.join(' ');
      let best = 0;

      // Tier 1: Exact field match
      for (const v of variantSet) {
        if (fields.some((f) => f === v)) {
          best = Math.max(best, 10000 + (v === q ? 500 : 0));
        }
      }

      // Tier 2: Prefix match on any field (prefer shorter names)
      if (best < 10000) {
        for (const v of variantSet) {
          const hit = fields.find((f) => f.startsWith(v));
          if (hit) {
            best = Math.max(best, 5000 + (v === q ? 200 : 0) - Math.min(hit.length, 60));
          }
        }
      }

      // Tier 3: All query words present across item fields
      if (best < 5000 && queryTokens.length > 0) {
        let matchedWords = 0;
        let wordStartHits = 0;
        for (const tvList of tokenVariants) {
          const matchedVariant = tvList.find((tv) => joined.includes(tv));
          if (matchedVariant) {
            matchedWords++;
            if (fields.some((f) => f.split(/\s+/).some((fw) => fw.startsWith(matchedVariant)))) {
              wordStartHits++;
            }
          }
        }
        if (matchedWords === queryTokens.length) {
          best = Math.max(best, 2500 + wordStartHits * 150 - Math.min(fields[0].length, 60));
        } else if (matchedWords > 0 && queryTokens.length > 1) {
          best = Math.max(best, 700 + matchedWords * 250 + wordStartHits * 80);
        }
      }

      // Tier 4: Substring match for single-word / phrase queries
      if (best < 2500) {
        for (const v of variantSet) {
          if (v.length >= 2 && joined.includes(v)) {
            best = Math.max(best, 1200 + (v === q ? 150 : 0) - Math.min(fields[0].length, 60));
          }
        }
      }

      // Tier 4.5: Marathi consonant-skeleton match (so "guhu" -> "गुहु" -> "गह" matches "गहू" -> "गह")
      if (best < 1200) {
        const qSkel = stripMarathiMatras(mrFull || translateHinglishToMarathi(raw));
        if (qSkel.length >= 2) {
          const itemSkel = stripMarathiMatras(item.name_marathi || item.name || '');
          if (itemSkel && (itemSkel === qSkel || itemSkel.startsWith(qSkel) || itemSkel.includes(qSkel))) {
            best = Math.max(best, itemSkel === qSkel ? 980 : 880 - Math.min(itemSkel.length, 40));
          }
        }
      }

      if (best > 0) {
        if (hasSignals) best += scoreCandidate(item, parsed) * 5;
        if (favoriteIds.has(item.id)) best += 20;
        if ((item.price || 0) > 0) best += 10;
        scoreMap.set(item.id, { item, score: best });
      }
    }

    // 4. Add Fuse.js fuzzy matches for typo tolerance
    if (fuse) {
      const fuseVariants = new Set<string>([raw, ...variantSet]);
      for (const w of queryTokens) {
        if (w.length >= 2) fuseVariants.add(w);
      }
      for (const fv of fuseVariants) {
        if (!fv) continue;
        for (const r of fuse.search(fv, { limit: 25 })) {
          const fuzzyScore = Math.round((1 - (r.score ?? 0.5)) * 500)
            + (hasSignals ? scoreCandidate(r.item, parsed) * 5 : 0);
          const prev = scoreMap.get(r.item.id);
          if (!prev) {
            scoreMap.set(r.item.id, { item: r.item, score: fuzzyScore });
          } else if (fuzzyScore > prev.score) {
            scoreMap.set(r.item.id, { item: r.item, score: fuzzyScore });
          }
        }
      }
    }

    return Array.from(scoreMap.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 60)
      .map((s) => s.item);
  }, [searchQuery, inventory, fuse, brandIndex, cartById, favoriteIds]);

  const filteredProducts = searchResults;

  const displayedProducts = useMemo(
    () => filteredProducts.slice(0, visibleLimit),
    [filteredProducts, visibleLimit],
  );

  // Deduplicated customers from saved bills (for autocomplete when entering customer name)
  const knownCustomers = useMemo(() => {
    const byKey = new Map<string, { name: string; phone: string; bills: number; total: number }>();
    for (const sale of allSales) {
      const name = (sale.customerName || '').trim();
      const phone = (sale.customerPhone || '').trim();
      if (!name && !phone) continue;
      const key = phone ? `p:${phone}` : `n:${name.toLowerCase()}`;
      const cur = byKey.get(key);
      if (cur) {
        cur.bills += 1;
        cur.total += Number(sale.total) || 0;
        if (!cur.name && name) cur.name = name;
        if (!cur.phone && phone) cur.phone = phone;
      } else {
        byKey.set(key, { name, phone, bills: 1, total: Number(sale.total) || 0 });
      }
    }
    return Array.from(byKey.values()).filter((c) => c.name.length > 0);
  }, [allSales]);

  const matchingCustomers = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (!q) return [];
    const exactMatch = knownCustomers.some(
      (c) => c.name.toLowerCase() === q && (!c.phone || c.phone === customerPhone.trim())
    );
    if (exactMatch) return [];
    return knownCustomers
      .filter((c) => c.name.toLowerCase().includes(q) || (c.phone && c.phone.includes(q)))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return b.bills - a.bills;
      })
      .slice(0, 6);
  }, [knownCustomers, customerName, customerPhone]);

  // Frequency count across all saved receipts (how many bills each item appears in)
  const itemFrequencyMap = useMemo(() => {
    const freq = new Map<string, number>();
    for (const sale of allSales) {
      for (const line of sale.items || []) {
        freq.set(line.id, (freq.get(line.id) || 0) + 1);
      }
    }
    return freq;
  }, [allSales]);

  const { favoriteProducts, frequentProducts, remainingProducts } = useMemo(() => {
    const favs: PosInventoryItem[] = [];
    const nonFavs: PosInventoryItem[] = [];
    for (const item of filteredProducts) {
      if (favoriteIds.has(item.id)) favs.push(item);
      else nonFavs.push(item);
    }
    const freqList = nonFavs
      .filter((item) => (itemFrequencyMap.get(item.id) || 0) > 0)
      .sort((a, b) => (itemFrequencyMap.get(b.id) || 0) - (itemFrequencyMap.get(a.id) || 0))
      .slice(0, 10);
    const freqIds = new Set(freqList.map((i) => i.id));
    const rest = nonFavs.filter((item) => !freqIds.has(item.id));
    return {
      favoriteProducts: favs,
      frequentProducts: freqList,
      remainingProducts: rest,
    };
  }, [filteredProducts, favoriteIds, itemFrequencyMap]);

  const totals = useMemo(() => {
    let totalUnits = 0;
    let totalAmount = 0;

    for (const line of cart) {
      if (line.qty <= 0) continue;
      totalUnits += line.qty;
      totalAmount += line.total;
    }

    return {
      lineCount: cart.length,
      itemCountDisplay: Number(totalUnits.toFixed(2)),
      total: Number(totalAmount.toFixed(2)),
    };
  }, [cart]);

  const getCardState = (item: PosInventoryItem) => {
    const entry = cartById.get(item.id);
    const draft = cardDrafts[item.id];
    const baseName = formatDisplayName(item.name_marathi || item.name_eng || item.name) || item.name;
    const name = entry?.name ?? draft?.name ?? baseName;
    const unit = entry?.cartUnit ?? draft?.unit ?? (item.unit || 'pcs');
    const effRate = entry
      ? Number((entry.rate * (entry.multiplier || 1)).toFixed(2))
      : (draft?.effRate ?? (item.price || 0));
    const qty = entry ? entry.qty : 0;
    const total = entry ? entry.total : 0;
    const image = draft?.image ?? item.image;
    return { entry, name, unit, effRate, qty, total, image };
  };

  const upsertCartLine = (
    item: PosInventoryItem,
    nextQty: number,
    nextName: string,
    nextUnit: string,
    nextEffRate: number,
    explicitTotal?: number,
  ) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.id !== item.id));
      return;
    }
    const { multiplier } = rateAndMultForUnit(item, nextUnit);
    const baseRate = multiplier > 0 ? nextEffRate / multiplier : nextEffRate;
    const nextTotal = explicitTotal !== undefined
      ? Number(explicitTotal.toFixed(2))
      : Number((nextQty * nextEffRate).toFixed(2));

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === item.id);
      const nextLine: CartItem = {
        id: item.id,
        name: nextName,
        name_marathi: item.name_marathi,
        unit: item.unit || 'pcs',
        qty: nextQty,
        rate: baseRate,
        purchase_price: item.purchase_price || 0,
        total: nextTotal,
        cartUnit: nextUnit,
        multiplier,
      };
      if (idx === -1) return [...prev, nextLine];
      return prev.map((c, i) => (i === idx ? nextLine : c));
    });
  };

  const clearQtyDraftAndError = (id: string) => {
    setQtyTextDrafts((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setQtyErrorIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const updateCartQty = (item: PosInventoryItem, delta: number, keepZero = false) => {
    clearQtyDraftAndError(item.id);
    const state = getCardState(item);
    const nextQty = Math.max(0, Number((state.qty + delta).toFixed(2)));
    if (keepZero && nextQty === 0) {
      setCart((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, qty: 0, total: 0 } : c)),
      );
      return;
    }
    upsertCartLine(item, nextQty, state.name, state.unit, state.effRate);
  };

  const handleCardPhotoChange = async (item: PosInventoryItem, file: File | undefined) => {
    if (!file) return;
    try {
      const thumb = await imageFileToThumbnail(file);
      setCardDrafts((prev) => ({
        ...prev,
        [item.id]: { ...prev[item.id], image: thumb },
      }));
      setBrokenImages((prev) => ({ ...prev, [item.id]: false }));
      onUpdateItemImage?.(item, thumb);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleCardNameChange = (item: PosInventoryItem, nextName: string) => {
    setCardDrafts((prev) => ({
      ...prev,
      [item.id]: { ...prev[item.id], name: nextName },
    }));
    setCart((prev) =>
      prev.map((c) => (c.id === item.id ? { ...c, name: nextName } : c)),
    );
  };

  const handleCardQtyInput = (item: PosInventoryItem, raw: string) => {
    if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
    setQtyTextDrafts((prev) => ({ ...prev, [item.id]: raw }));
    if (raw === '' || raw.endsWith('.')) return;
    const nextQty = Number(raw);
    if (!Number.isFinite(nextQty)) return;
    if (nextQty > 0) {
      setQtyErrorIds((prev) => {
        if (!prev.has(item.id)) return prev;
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      const state = getCardState(item);
      upsertCartLine(item, nextQty, state.name, state.unit, state.effRate);
    } else if (cartById.has(item.id)) {
      setCart((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, qty: 0, total: 0 } : c)),
      );
    }
  };

  const handleCardQtyBlur = (item: PosInventoryItem) => {
    const raw = qtyTextDrafts[item.id];
    if (raw !== undefined) {
      const n = Number(raw);
      if (raw === '' || !Number.isFinite(n) || n <= 0) {
        setCart((prev) => prev.filter((c) => c.id !== item.id));
      }
      setQtyTextDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleCheckoutQtyInput = (id: string, raw: string) => {
    if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
    setQtyTextDrafts((prev) => ({ ...prev, [id]: raw }));
    const parsed = raw === '' || raw === '.' ? 0 : Number(raw);
    if (!Number.isFinite(parsed)) return;
    const safeQty = Math.max(0, parsed);
    if (safeQty > 0) {
      setQtyErrorIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
    setCart((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, qty: safeQty, total: Number((safeQty * c.rate * (c.multiplier || 1)).toFixed(2)) }
          : c,
      ),
    );
  };

  const handleCheckoutQtyBlur = (id: string) => {
    setQtyTextDrafts((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleCardUnitChange = (item: PosInventoryItem, nextUnit: string) => {
    const state = getCardState(item);
    const { rate, multiplier } = rateAndMultForUnit(item, nextUnit);
    const nextEffRate = Number((rate * multiplier).toFixed(2));
    setCardDrafts((prev) => ({
      ...prev,
      [item.id]: { ...prev[item.id], unit: nextUnit, effRate: nextEffRate },
    }));
    if (state.qty > 0) {
      upsertCartLine(item, state.qty, state.name, nextUnit, nextEffRate);
    }
  };

  const handleCardRateChange = (item: PosInventoryItem, raw: string) => {
    const state = getCardState(item);
    const nextEffRate = Math.max(0, Number(raw) || 0);
    setCardDrafts((prev) => ({
      ...prev,
      [item.id]: { ...prev[item.id], effRate: nextEffRate },
    }));
    if (state.qty > 0) {
      upsertCartLine(item, state.qty, state.name, state.unit, nextEffRate);
    }
  };

  const handleCardTotalChange = (item: PosInventoryItem, raw: string) => {
    const state = getCardState(item);
    const nextTotal = Math.max(0, Number(raw) || 0);
    if (state.qty > 0) {
      const nextEffRate = Number((nextTotal / state.qty).toFixed(2));
      setCardDrafts((prev) => ({
        ...prev,
        [item.id]: { ...prev[item.id], effRate: nextEffRate },
      }));
      upsertCartLine(item, state.qty, state.name, state.unit, nextEffRate, nextTotal);
      return;
    }
    if (nextTotal > 0) {
      if (state.effRate > 0) {
        const calcQty = Number((nextTotal / state.effRate).toFixed(3));
        upsertCartLine(item, calcQty, state.name, state.unit, state.effRate, nextTotal);
      } else {
        setCardDrafts((prev) => ({
          ...prev,
          [item.id]: { ...prev[item.id], effRate: nextTotal },
        }));
        upsertCartLine(item, 1, state.name, state.unit, nextTotal, nextTotal);
      }
    }
  };

  const setCartLineField = (
    id: string,
    field: 'name' | 'rate' | 'qty' | 'unit' | 'total',
    value: string,
  ) => {
    const item = inventoryMap.get(id);
    if (field === 'name') {
      setCardDrafts((prev) => ({
        ...prev,
        [id]: { ...prev[id], name: value },
      }));
      setCart((prev) => prev.map((c) => (c.id === id ? { ...c, name: value } : c)));
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      if (idx === -1) return prev;
      const line = prev[idx];

      if (field === 'rate') {
        const nextEffRate = Math.max(0, Number(value) || 0);
        const mult = line.multiplier || 1;
        const nextBaseRate = mult > 0 ? nextEffRate / mult : nextEffRate;
        setCardDrafts((d) => ({ ...d, [id]: { ...d[id], effRate: nextEffRate } }));
        const nextLine: CartItem = {
          ...line,
          rate: nextBaseRate,
          total: Number((line.qty * nextEffRate).toFixed(2)),
        };
        return prev.map((c, i) => (i === idx ? nextLine : c));
      }

      if (field === 'total') {
        const nextTotal = Math.max(0, Number(value) || 0);
        if (line.qty <= 0) return prev;
        const nextEffRate = Number((nextTotal / line.qty).toFixed(2));
        const mult = line.multiplier || 1;
        const nextBaseRate = mult > 0 ? nextEffRate / mult : nextEffRate;
        setCardDrafts((d) => ({ ...d, [id]: { ...d[id], effRate: nextEffRate } }));
        const nextLine: CartItem = {
          ...line,
          rate: nextBaseRate,
          total: Number(nextTotal.toFixed(2)),
        };
        return prev.map((c, i) => (i === idx ? nextLine : c));
      }

      if (field === 'qty') {
        const nextQty = Math.max(0, Number(value) || 0);
        if (nextQty === 0) {
          return prev.filter((_, i) => i !== idx);
        }
        const mult = line.multiplier || 1;
        const nextLine: CartItem = {
          ...line,
          qty: nextQty,
          total: Number((nextQty * line.rate * mult).toFixed(2)),
        };
        return prev.map((c, i) => (i === idx ? nextLine : c));
      }

      // field === 'unit'
      const nextUnit = value;
      const { rate, multiplier } = item
        ? rateAndMultForUnit(item, nextUnit)
        : { rate: line.rate, multiplier: 1 };
      const nextEffRate = Number((rate * multiplier).toFixed(2));
      setCardDrafts((d) => ({ ...d, [id]: { ...d[id], unit: nextUnit, effRate: nextEffRate } }));
      const nextLine: CartItem = {
        ...line,
        cartUnit: nextUnit,
        rate,
        multiplier,
        total: Number((line.qty * rate * multiplier).toFixed(2)),
      };
      return prev.map((c, i) => (i === idx ? nextLine : c));
    });
  };

  const resetBillDrafts = () => {
    setCardDrafts((prev) => {
      const next: typeof prev = {};
      for (const [id, d] of Object.entries(prev)) {
        if (d?.image) next[id] = { image: d.image };
      }
      return next;
    });
  };

  const handleHoldBill = async (nowMs: number) => {
    if (cart.length === 0) return;
    const entry: HeldPosBill = {
      id: String(nowMs),
      cart,
      customerName,
      customerPhone,
      heldAt: nowMs,
    };
    const updated = [...heldBills, entry];
    setHeldBills(updated);
    await localforage.setItem('pos_held_bills', updated);
    setCart([]);
    setCustomerName('');
    setCustomerPhone('');
    setQtyTextDrafts({});
    setQtyErrorIds(new Set());
    resetBillDrafts();
    closeCheckout();
  };

  const handleResumeBill = async (id: string, nowMs: number) => {
    const held = heldBills.find((h) => h.id === id);
    if (!held) return;
    let updated = heldBills.filter((h) => h.id !== id);
    if (cart.length > 0) {
      updated = [
        ...updated,
        {
          id: String(nowMs),
          cart,
          customerName,
          customerPhone,
          heldAt: nowMs,
        },
      ];
    }
    setHeldBills(updated);
    await localforage.setItem('pos_held_bills', updated);
    resetBillDrafts();
    setQtyTextDrafts({});
    setQtyErrorIds(new Set());
    setCart(held.cart);
    setCustomerName(held.customerName);
    setCustomerPhone(held.customerPhone);
    setHeldModalOpen(false);
    setSubTab('billing');
  };

  const handleDiscardHeldBill = async (id: string) => {
    const updated = heldBills.filter((h) => h.id !== id);
    setHeldBills(updated);
    await localforage.setItem('pos_held_bills', updated);
  };

  const lastRemoved = removed[removed.length - 1];
  const listRef = useRef<HTMLDivElement>(null);
  const oldPositions = useRef<number[]>([]);
  const rememberPositions = () => {
    oldPositions.current = Array.from(listRef.current?.children ?? [], el => el.getBoundingClientRect().top);
  };
  useLayoutEffect(() => {
    const before = oldPositions.current;
    oldPositions.current = [];
    if (!before.length || !listRef.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rows = Array.from(listRef.current.children);
    const deltas = rows.map((el, i) => (before[i] ?? 0) - el.getBoundingClientRect().top);
    rows.forEach((el, i) => {
      if (i < before.length && deltas[i]) el.animate?.(
        [{ transform: `translateY(${deltas[i]}px)` }, { transform: 'none' }], 160,
      );
    });
  }, [cart.length]);

  const removeLine = (line: CartItem, index: number) => {
    if (checkingOut) return;
    rememberPositions();
    oldPositions.current.splice(index, 1);
    setRemoved(prev => [...prev, { line, index }]);
    clearQtyDraftAndError(line.id);
    setCardDrafts((prev) => {
      if (!prev[line.id]) return prev;
      const next = { ...prev };
      if (prev[line.id]?.image) next[line.id] = { image: prev[line.id].image };
      else delete next[line.id];
      return next;
    });
    setCart(prev => prev.filter(c => c.id !== line.id));
  };

  const undoRemoval = () => {
    if (!lastRemoved || checkingOut) return;
    const { line, index } = lastRemoved;
    setRemoved(prev => prev.slice(0, -1));
    setCart(prev => {
      if (prev.some(item => item.id === line.id)) return prev;
      const next = [...prev];
      next.splice(index, 0, line);
      return next;
    });
  };

  const handleCheckoutAndPrint = async (payment?: Payment, name = customerName, phone = customerPhone) => {
    if (!cart.length || checkingOut || saveLock.current) return;
    const invalidIds = cart.filter((c) => !Number.isFinite(c.qty) || c.qty <= 0).map((c) => c.id);
    if (invalidIds.length > 0) {
      setCollect(false);
      setQtyErrorIds(new Set(invalidIds));
      return;
    }
    setQtyErrorIds(new Set());
    saveLock.current = true;
    setCheckingOut(true);
    try {
      const receipt = await onCheckoutBill(cart, totals.total, name, phone, payment);
      if (payment?.method === 'Khata') void syncCredit(receipt);
      if (!payment && btConnected) {
        try { onPrintBt(receipt); } catch { alert('Bill saved. Reprint from the receipt.'); }
      }
      setFreshReceipt(true);
      setReceiptPreview(receipt);
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setQtyTextDrafts({});
      resetBillDrafts();
      closeCheckout();
      refreshTodayStats();
    } catch (err) {
      console.error(err);
      alert('Checkout failed. Please try again.');
    } finally {
      saveLock.current = false;
      setCheckingOut(false);
    }
  };

  const dismissReceipt = () => {
    if (receiptPreview?.payment?.method === 'Khata' && typeof ledger !== 'number' &&
      !window.confirm('Ledger update unconfirmed. Use Check Khata entry in Receipts to retry. Close receipt?')) return;
    setFreshReceipt(false);
    setReceiptPreview(null);
  };
  const receiptQrUrl = useMemo(() => {
    if (!receiptPreview || receiptPreview.payment || !brand.upiId) return '';
    return qrDataUrl(
      upiPayLink(brand.upiId, brand.name, receiptPreview.total, `Bill ${receiptPreview.receipt_no}`),
      180,
    );
  }, [receiptPreview, brand.upiId, brand.name]);

  const renderThumb = (item: PosInventoryItem, imageOverride?: string) => {
    const names = itemNameFields(item);
    const src = imageOverride ?? item.image;
    const hasImg = !!src && !brokenImages[item.id];
    if (hasImg) {
      return (
        <img
          src={src}
          alt={names.marathi || names.eng || item.name}
          className="pos-card-img"
          loading="lazy"
          decoding="async"
          onError={() => setBrokenImages((prev) => ({ ...prev, [item.id]: true }))}
        />
      );
    }
    return <span className="pos-card-ph">{placeholderText(names.eng, names.marathi)}</span>;
  };

  const renderProductCard = (item: PosInventoryItem) => {
    const { name, unit, effRate, qty, total, image } = getCardState(item);
    const hasImg = !!image && !brokenImages[item.id];
    const unitOptions = unitChoicesForItem(item, unit);
    const isFav = favoriteIds.has(item.id);

    return (
      <article key={item.id} className={`pos-card${qty > 0 ? ' in-cart' : ''}`}>
        {/* 1. COMBINED IMAGE + UNIT/ADD CONTAINER */}
        <div className="pos-card-media-box">
          <label
            className={`pos-card-media ${hasImg ? '' : `ph-${cardTint(item.id)}`}`}
            title="Tap to change photo"
          >
            {renderThumb(item, image)}
            <button
              type="button"
              className={`pos-card-fav-btn${isFav ? ' active' : ''}`}
              aria-label={isFav ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
              title={isFav ? 'Remove from Favorites' : 'Add to Favorites'}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggleFavorite(item.id);
              }}
            >
              <IconStar size={12} filled={isFav} />
            </button>
            <span className="pos-photo-badge" aria-hidden="true">
              <IconCamera size={13} />
            </span>
            <input
              type="file"
              accept="image/*"
              className="pos-photo-input"
              onChange={(e) => {
                void handleCardPhotoChange(item, e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>

          <div className="pos-card-action-bar">
            <select
              className="pos-cell-unit-select"
              value={unit}
              aria-label={`Unit for ${name}`}
              onChange={(e) => handleCardUnitChange(item, e.target.value)}
            >
              {unitOptions.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            {qty <= 0 ? (
              <button
                type="button"
                className="pos-card-add-btn"
                aria-label={`Add ${name}`}
                onClick={(event) => {
                  updateCartQty(item, 1);
                  animateCartChange(event.currentTarget, 'add');
                }}
              >
                ADD
              </button>
            ) : (
              <div className="pos-cell-stepper">
                <button
                  type="button"
                  className="pos-cell-step-btn"
                  aria-label={`Decrease ${name}`}
                  onClick={(event) => {
                    updateCartQty(item, -1);
                    animateCartChange(event.currentTarget, 'remove');
                  }}
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="decimal"
                  className="pos-cell-qty-input"
                  value={qtyTextDrafts[item.id] ?? String(qty)}
                  aria-label={`Quantity for ${name}`}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => handleCardQtyInput(item, e.target.value)}
                  onBlur={() => handleCardQtyBlur(item)}
                />
                <button
                  type="button"
                  className="pos-cell-step-btn"
                  aria-label={`Increase ${name}`}
                  onClick={(event) => {
                    updateCartQty(item, 1);
                    animateCartChange(event.currentTarget, 'add');
                  }}
                >
                  +
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 2. NATURAL MULTILINE NAME (editable) */}
        <AutoGrowTextarea
          className="pos-card-name-input"
          value={name}
          aria-label={`Item name for ${item.id}`}
          onChange={(e) => handleCardNameChange(item, e.target.value)}
        />

        {/* 3. PLAIN RATE & TOTAL ROW */}
        <div className="pos-card-price-row">
          <label className="pos-cell-box rate">
            <span className="pos-cell-label">RATE</span>
            <div className="pos-cell-num-row">
              <span className="pos-cell-rupee">₹</span>
              <input
                type="number"
                min="0"
                step="0.01"
                className="pos-cell-num-input"
                style={{ width: `${Math.max(1.8, String(effRate).length + 0.4)}ch` }}
                value={effRate}
                aria-label={`Rate for ${name}`}
                onFocus={(e) => e.target.select()}
                onChange={(e) => handleCardRateChange(item, e.target.value)}
              />
            </div>
          </label>

          <label className="pos-cell-box total">
            <span className="pos-cell-label">TOTAL</span>
            <div className="pos-cell-num-row">
              <span className="pos-cell-rupee">₹</span>
              <input
                type="number"
                min="0"
                step="0.01"
                className="pos-cell-num-input"
                style={{ width: `${Math.max(1.8, String(Number(total.toFixed(2))).length + 0.4)}ch` }}
                value={Number(total.toFixed(2))}
                aria-label={`Total for ${name}`}
                onFocus={(e) => e.target.select()}
                onChange={(e) => handleCardTotalChange(item, e.target.value)}
              />
            </div>
          </label>
        </div>
      </article>
    );
  };

  return (
    <div data-catalog={subTab === 'billing' || undefined} data-compact={compact || undefined}
      className={`pos-shell${mobileFrame ? ' pos-mobile-frame' : ''}`}>
      {/* Blue Top Header with Search, Barcode & Profile */}
      <header className="pos-header">
        <div className="pos-header-top">
          <div className="pos-brand-col">
            <div className="pos-brand-row">
              <span className="pos-brand-title">{brand.name}</span>
            </div>
            <span className="pos-brand-sub">
              <IconMapPin size={14} className="pos-brand-pin" />
              <span className="pos-brand-sub-text">
                {brand.tagline || brand.address || `${user?.name || 'Cashier'} • Counter POS`}
              </span>
            </span>
          </div>

          <div className="pos-header-right">
            <div className="pos-header-actions">
              <button
                type="button"
                className="pos-hdr-icon-btn hold"
                disabled={cart.length === 0}
                title="Hold current bill"
                aria-label="Hold current bill"
                onClick={() => void handleHoldBill(Date.now())}
              >
                <IconPause size={18} />
              </button>

              {heldBills.length > 0 && (
                <button
                  type="button"
                  className="pos-hdr-icon-btn resume"
                  title={`Resume held bill (${heldBills.length})`}
                  aria-label={`Resume held bill (${heldBills.length})`}
                  onClick={() => {
                    setHeldModalNow(Date.now());
                    setHeldModalOpen(true);
                  }}
                >
                  <IconPlay size={17} />
                  <span className="pos-hdr-icon-badge">{heldBills.length}</span>
                </button>
              )}

              <button
                type="button"
                className={`pos-hdr-icon-btn cust${customerName || customerPhone ? ' active' : ''}`}
                title={
                  customerName.trim()
                    ? customerName.trim()
                    : customerPhone.trim()
                      ? customerPhone.trim()
                      : 'Customer details'
                }
                aria-label="Customer details"
                onClick={() => setCustomerModalOpen(true)}
              >
                <IconUsers size={18} />
              </button>

              <div className="pos-wallet-pill" title="Today's Sales Collection">
                <span className="pos-wallet-icon" aria-hidden="true">
                  <IconWallet size={17} />
                </span>
                <span>₹{Math.round(salesStats.todayTotal).toLocaleString('en-IN')}</span>
              </div>
            </div>

            <button
              type="button"
              className="pos-profile-btn"
              aria-label="View cashier profile"
              onClick={openProfilePanel}
            >
              <IconUser size={20} />
            </button>
          </div>
        </div>

        {/* Search & Barcode Bar */}
        <div ref={searchWrapRef} className="pos-search-wrap">
          <div className="pos-search-box">
            <label className="pos-search-field">
              <span className="pos-search-icon" aria-hidden="true">
                <IconSearch size={18} />
              </span>
              <input
                ref={searchInputRef}
                type="text"
                inputMode="search"
                className="pos-search-input"
                aria-label={subTab === 'billing' ? 'Search item, brand, SKU or barcode' : undefined}
                placeholder={
                  subTab === 'receipts'
                    ? 'Search bill #, customer name or phone...'
                    : subTab === 'customers'
                      ? 'Search customer name or phone...'
                      : subTab === 'billing' ? ' ' : 'Search item, brand, SKU or barcode...'
                }
                value={searchQuery}
                onFocus={() => setChaudakhadiOpen(true)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedChaudakhadiBase(null);
                  setChaudakhadiOpen(true);
                  if (val.endsWith(' ')) {
                    setSearchQuery(translateHinglishToMarathi(val.trim()) + ' ');
                  } else {
                    setSearchQuery(val);
                  }
                  setVisibleLimit(PAGE_SIZE);
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || subTab !== 'billing') return;
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return;
                  const exactMatch = inventory.find(
                    (it) =>
                      it.id.trim().toLowerCase() === q ||
                      (it.barcode && it.barcode.trim().toLowerCase() === q),
                  );
                  if (exactMatch) {
                    e.preventDefault();
                    updateCartQty(exactMatch, 1);
                    setSearchQuery('');
                    setVisibleLimit(PAGE_SIZE);
                  }
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="pos-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery('');
                    setVisibleLimit(PAGE_SIZE);
                  }}
                >
                  <IconX size={15} />
                </button>
              )}
              {subTab === 'billing' && (
                <span className="rgvb-hints" aria-hidden="true">
                  <span>Search item, brand or barcode</span>
                  <span>Search by SKU or product name</span>
                  <span>मराठी किंवा इंग्रजीत शोधा</span>
                </span>
              )}
            </label>
            {(subTab === 'billing' || subTab === 'inventory') && (
              <button
                type="button"
                className="pos-scan-btn"
                aria-label="Scan barcode"
                onClick={subTab === 'inventory' ? onScanInventoryBarcode : onScanBarcode}
              >
                <IconScanBarcode size={19} />
              </button>
            )}
          </div>

          {chaudakhadiEnabled && chaudakhadiOpen && (subTab === 'billing' || subTab === 'inventory') && (() => {
            const suggestion = getChaudakhadiForQuery(searchQuery);
            if (!suggestion) return null;
            const activeBase =
              selectedChaudakhadiBase && suggestion.bases.includes(selectedChaudakhadiBase)
                ? selectedChaudakhadiBase
                : suggestion.bases[0];
            const syllables = buildChaudakhadi(activeBase);
            return (
              <div className="pos-chaudakhadi-bar" role="region" aria-label="Marathi Chaudakhadi keypad">
                {suggestion.bases.length > 1 && (
                  <div className="pos-ckd-bases">
                    {suggestion.bases.map((b) => (
                      <button
                        key={b}
                        type="button"
                        className={`pos-ckd-base-btn${b === activeBase ? ' active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setSelectedChaudakhadiBase(b)}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                )}
                <div className="pos-ckd-pills">
                  {syllables.map((syl) => (
                    <button
                      key={syl}
                      type="button"
                      className="pos-ckd-pill"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        const prefix = searchQuery.slice(0, searchQuery.length - suggestion.replaceLen);
                        setSearchQuery(prefix + syl);
                        setSelectedChaudakhadiBase(null);
                        setVisibleLimit(PAGE_SIZE);
                        searchInputRef.current?.focus();
                      }}
                    >
                      {syl}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Mobile Quick Action Toolbar */}
        <div className="pos-quick-toolbar" role="toolbar" aria-label="Quick POS actions">
          <button
            type="button"
            className="pos-qt-btn hold"
            disabled={cart.length === 0}
            title="Hold current bill"
            aria-label="Hold current bill"
            onClick={() => void handleHoldBill(Date.now())}
          >
            <IconPause size={18} />
            <span className="pos-qt-label">Hold</span>
          </button>

          {heldBills.length > 0 && (
            <button
              type="button"
              className="pos-qt-btn resume"
              title={`Resume held bill (${heldBills.length})`}
              aria-label={`Resume held bill (${heldBills.length})`}
              onClick={() => {
                setHeldModalNow(Date.now());
                setHeldModalOpen(true);
              }}
            >
              <IconPlay size={18} />
              <span className="pos-qt-label">Held</span>
              <span className="pos-qt-badge">{heldBills.length}</span>
            </button>
          )}

          <button
            type="button"
            className={`pos-qt-btn cust${customerName || customerPhone ? ' active' : ''}`}
            title={
              customerName.trim()
                ? customerName.trim()
                : customerPhone.trim()
                  ? customerPhone.trim()
                  : 'Customer details'
            }
            aria-label="Customer details"
            onClick={() => setCustomerModalOpen(true)}
          >
            <IconUsers size={18} />
            <span className="pos-qt-label">
              {customerName.trim() ? customerName.trim() : 'Customer'}
            </span>
          </button>

          <div className="pos-qt-wallet" title="Today's Sales Collection">
            <IconWallet size={18} />
            <span className="pos-qt-label">Sales</span>
            <span className="pos-qt-val">
              ₹{Math.round(salesStats.todayTotal).toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      </header>

      {toastMessage && <div className="pos-toast">{toastMessage}</div>}

      {/* Main Content */}
      <main className="pos-main" ref={catalogRef}
        onScroll={subTab === 'billing' ? handleCatalogScroll : undefined}>
        {subTab === 'billing' && (
          <>
            <div className="pos-catalog-header">
              <h1 className="pos-catalog-title">Store Catalog</h1>
              <div className="pos-catalog-actions">
                <span className="pos-sku-pill">
                  {filteredProducts.length.toLocaleString('en-IN')} SKUs
                </span>
                <button
                  type="button"
                  className="pos-catalog-add-btn"
                  aria-label="Add New Item"
                  title="Add New Item"
                  onClick={() =>
                    onOpenQuickAdd({
                      name: '',
                      price: '',
                      unit: 'pcs',
                      barcode: '',
                    })
                  }
                >
                  <IconPlus size={22} />
                </button>
              </div>
            </div>

        {displayedProducts.length === 0 ? (
          <div className="pos-empty-state">
            <div>
              {searchQuery.trim()
                ? `No products matching "${searchQuery.trim()}"`
                : 'No products in inventory yet.'}
            </div>
            {searchQuery.trim() && (
              <button
                type="button"
                className="pos-btn-primary-green"
                onClick={() =>
                  onOpenQuickAdd({
                    name: searchQuery.trim(),
                    price: '',
                    unit: 'pcs',
                  })
                }
              >
                ➕ Add "{searchQuery.trim()}" as new item
              </button>
            )}
          </div>
        ) : searchQuery.trim() ? (
          <>
            <div className="pos-grid">
              {displayedProducts.map(renderProductCard)}
            </div>

            {filteredProducts.length > visibleLimit && (
              <div className="pos-load-more-wrap">
                <button
                  type="button"
                  className="pos-load-more-btn"
                  onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                >
                  Show more ({filteredProducts.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {favoriteProducts.length > 0 && (
              <section className="pos-cat-section">
                <div className="pos-sec-head">
                  <span className="pos-sec-title fav">
                    <IconStar size={14} filled />
                    <span>Favorite Items</span>
                  </span>
                  <span className="pos-sec-count">{favoriteProducts.length}</span>
                </div>
                <div className="pos-grid">
                  {favoriteProducts.map(renderProductCard)}
                </div>
              </section>
            )}

            {frequentProducts.length > 0 && (
              <section className="pos-cat-section">
                <div className="pos-sec-head">
                  <span className="pos-sec-title freq">
                    <IconTrendingUp size={14} />
                    <span>Most Frequently Taken</span>
                  </span>
                  <span className="pos-sec-count">{frequentProducts.length}</span>
                </div>
                <div className="pos-grid">
                  {frequentProducts.map(renderProductCard)}
                </div>
              </section>
            )}

            {remainingProducts.length > 0 && (
              <section className="pos-cat-section">
                {(favoriteProducts.length > 0 || frequentProducts.length > 0) && (
                  <div className="pos-sec-head">
                    <span className="pos-sec-title all">
                      <IconPackage size={14} />
                      <span>All Other Items</span>
                    </span>
                    <span className="pos-sec-count">{remainingProducts.length}</span>
                  </div>
                )}
                <div className="pos-grid">
                  {remainingProducts.slice(0, visibleLimit).map(renderProductCard)}
                </div>

                {remainingProducts.length > visibleLimit && (
                  <div className="pos-load-more-wrap">
                    <button
                      type="button"
                      className="pos-load-more-btn"
                      onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                    >
                      Show more ({remainingProducts.length - visibleLimit} remaining)
                    </button>
                  </div>
                )}
              </section>
            )}
          </>
        )}
          </>
        )}

        {subTab === 'inventory' && (
          <PosInventoryView
            items={filteredProducts}
            totalCount={inventory.length}
            favoriteIds={favoriteIds}
            uploadStatus={uploadStatus}
            xlsxFileName={xlsxFileName}
            onAddNew={onAddInventoryItem}
            onEditItem={onEditInventoryItem}
            onToggleFavorite={onToggleFavorite}
            onDeleteItem={onDeleteInventoryItem}
            onImportExcel={onImportExcel}
            onExportExcel={onExportExcel}
          />
        )}

        {subTab === 'receipts' && (
          <PosReceiptsView
            sales={allSales}
            searchQuery={searchQuery}
            brand={brand}
            printStyle={printStyle}
            onShareWhatsApp={onShareWhatsApp}
            onPrintReceipt={onPrintBt}
            onLoadToCart={(receipt) => {
              setCart(receipt.items.map((i) => ({ ...i })));
              setCustomerName(receipt.customerName || '');
              setCustomerPhone(receipt.customerPhone || '');
              setSubTab('billing');
              setCheckoutOpen(true);
            }}
          />
        )}

        {subTab === 'customers' && (
          <PosCustomersView
            sales={allSales}
            searchQuery={searchQuery}
            onLoadToCart={(receipt) => {
              setCart(receipt.items.map((i) => ({ ...i })));
              setCustomerName(receipt.customerName || '');
              setCustomerPhone(receipt.customerPhone || '');
              setSubTab('billing');
              setCheckoutOpen(true);
            }}
          />
        )}
      </main>

      {/* Compact Floating Green "View cart" Pill */}
      {subTab === 'billing' && cart.length > 0 && !checkoutOpen && (
        <button
          type="button"
          className="pos-view-cart-pill"
          onClick={() => setCheckoutOpen(true)}
        >
          <span className="pos-basket" aria-hidden="true">
            <span className="pos-basket-load">
              {cart.slice(-3).map(({ id }) => {
                const photo = cardDrafts[id]?.image ?? inventoryMap.get(id)?.image;
                return (
                  <span key={id} className="pos-basket-pack">
                    {photo && !brokenImages[id] && (
                      <img key={photo} src={photo} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />
                    )}
                  </span>
                );
              })}
            </span>
            <span className="pos-basket-front" />
            <span className="pos-basket-rim" />
          </span>
          <div className="pos-pill-text">
            <span className="pos-pill-title">View cart</span>
            <span className="pos-pill-sub" aria-live="polite" aria-atomic="true">
              {cart.length} {cart.length === 1 ? 'item' : 'items'} · ₹{formatMoney(totals.total)}
            </span>
          </div>
          <div className="pos-pill-arrow" aria-hidden="true">
            <IconChevronRight size={17} />
          </div>
        </button>
      )}

      {/* Floating White Bottom Tab Bar: Billing (Home), Inventory, Receipts, Customers */}
      <nav aria-label="POS Navigation" className="pos-bottom-nav">
        <button
          type="button"
          className={`pos-nav-item ${subTab === 'billing' ? 'active' : ''}`}
          onClick={() => {
            setSubTab('billing');
            closeCheckout();
          }}
        >
          <IconBilling size={20} />
          <span>Billing</span>
        </button>

        <button
          type="button"
          className={`pos-nav-item ${subTab === 'inventory' ? 'active' : ''}`}
          onClick={() => {
            closeCheckout();
            setSubTab('inventory');
          }}
        >
          <IconPackage size={20} />
          <span>Inventory</span>
        </button>

        <button
          type="button"
          className={`pos-nav-item ${subTab === 'receipts' ? 'active' : ''}`}
          onClick={() => {
            refreshTodayStats();
            closeCheckout();
            setSubTab('receipts');
          }}
        >
          <IconReceipt size={20} />
          <span>Receipts</span>
        </button>

        <button
          type="button"
          className={`pos-nav-item ${subTab === 'customers' ? 'active' : ''}`}
          onClick={() => {
            refreshTodayStats();
            closeCheckout();
            setSubTab('customers');
          }}
        >
          <IconUsers size={20} />
          <span>Customers</span>
        </button>
      </nav>

      {/* Checkout Sheet / View */}
      {checkoutOpen && (
        <div className={collect ? "pos-checkout-overlay ck-compact pay-open" : "pos-checkout-overlay ck-compact"}>
          <header className="pos-checkout-header">
            <div className="pos-checkout-header-left">
              <button
                type="button"
                className="pos-icon-circle-btn"
                aria-label="Back to catalog"
                onClick={closeCheckout}
              >
                <IconArrowLeft size={20} />
              </button>
              <h2 className="pos-checkout-title">Checkout</h2>
            </div>

            {cart.length > 0 && (
              <button
                type="button"
                className="pos-clear-cart-btn"
                onClick={() => {
                  if (checkingOut || !window.confirm('Clear all items from the cart?')) return;
                  setRemoved([]);
                  setCart([]);
                  setQtyTextDrafts({});
                  setQtyErrorIds(new Set());
                  resetBillDrafts();
                }}
              >
                <IconTrash size={16} />
                <span>Clear Cart</span>
              </button>
            )}
          </header>

          <div className="pos-checkout-body">
            <div className="pos-checkout-section-title">
              <span>Cart Items</span>
              <span className="pos-ck-count-badge">
                {totals.lineCount} item{totals.lineCount === 1 ? '' : 's'}
              </span>
            </div>

            {cart.length === 0 ? (
              <div className="pos-ck-empty">
                <div className="pos-ck-empty-icon" aria-hidden="true">
                  <IconShoppingCart size={40} />
                </div>
                <p className="pos-ck-empty-text">Your cart is empty</p>
                <button
                  type="button"
                  className="pos-ck-continue-btn"
                  onClick={closeCheckout}
                >
                  Continue Billing
                </button>
              </div>
            ) : (
              <div className="pos-ck-list" ref={listRef}>
                {cart.map((entry, idx) => {
                  const item = inventoryMap.get(entry.id);
                  const effRate = Number((entry.rate * (entry.multiplier || 1)).toFixed(2));
                  const activeUnit = entry.cartUnit || entry.unit;
                  const unitOptions = item
                    ? unitChoicesForItem(item, activeUnit)
                    : [activeUnit, ...STANDARD_UNITS.filter((u) => !sameUnit(u, activeUnit))];
                  const imgSrc = cardDrafts[entry.id]?.image ?? item?.image;
                  const hasImg = !!imgSrc && !brokenImages[entry.id];
                  const names = item
                    ? itemNameFields(item)
                    : { eng: entry.name, marathi: entry.name };

                  return (
                    <CheckoutLine key={entry.id} line={entry} onRemove={() => removeLine(entry, idx)}>
                      <label
                        className="pos-ck-thumb"
                        title="Tap to change photo"
                      >
                        {hasImg ? (
                          <img
                            src={imgSrc}
                            alt={entry.name}
                            onError={() => setBrokenImages((prev) => ({ ...prev, [entry.id]: true }))}
                          />
                        ) : (
                          <span>{placeholderText(names.eng, names.marathi)}</span>
                        )}
                        {item && (
                          <input
                            type="file"
                            accept="image/*"
                            className="pos-photo-input"
                            onChange={(e) => {
                              void handleCardPhotoChange(item, e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                        )}
                      </label>

                      <div className="pos-ck-title-col">
                        <AutoGrowTextarea
                          className="pos-ck-name-input"
                          value={entry.name}
                          aria-label={`Item ${idx + 1} name`}
                          onChange={(e) => setCartLineField(entry.id, 'name', e.target.value)}
                        />
                        <label className="pos-ck-rate-inline">
                          <span className="pos-ck-rate-label">Rate: ₹</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="pos-ck-rate-inline-input"
                            style={{ width: `${Math.max(2.2, String(effRate).length + 0.5)}ch` }}
                            value={effRate}
                            aria-label={`Rate for ${entry.name}`}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setCartLineField(entry.id, 'rate', e.target.value)}
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        className="pos-ck-remove-btn"
                        aria-label={`Remove ${entry.name}`}
                        title="Remove item"
                        onClick={() => removeLine(entry, idx)}
                      >
                        <IconTrash size={19} />
                      </button>

                      <div className="pos-ck-qty-col">
                        <div className={`pos-ck-qty-stepper${qtyErrorIds.has(entry.id) ? ' error' : ''}`}>
                          <button
                            type="button"
                            className="pos-ck-step-btn"
                            aria-label={`Decrease ${entry.name}`}
                            onClick={() => {
                              if (item) updateCartQty(item, -1, true);
                              else {
                                clearQtyDraftAndError(entry.id);
                                setCartLineField(entry.id, 'qty', String(Math.max(0, entry.qty - 1)));
                              }
                            }}
                          >
                            −
                          </button>
                          <input
                            type="text"
                            inputMode="decimal"
                            className="pos-ck-qty-input"
                            value={qtyTextDrafts[entry.id] ?? String(entry.qty)}
                            aria-label={`Quantity for ${entry.name}`}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => handleCheckoutQtyInput(entry.id, e.target.value)}
                            onBlur={() => handleCheckoutQtyBlur(entry.id)}
                          />
                          <button
                            type="button"
                            className="pos-ck-step-btn"
                            aria-label={`Increase ${entry.name}`}
                            onClick={() => {
                              if (item) updateCartQty(item, 1, true);
                              else {
                                clearQtyDraftAndError(entry.id);
                                setCartLineField(entry.id, 'qty', String(entry.qty + 1));
                              }
                            }}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="pos-ck-unit-col">
                        <label className="pos-ck-unit-box">
                          <select
                            className="pos-ck-unit-select"
                            value={activeUnit}
                            aria-label={`Unit for ${entry.name}`}
                            onChange={(e) => setCartLineField(entry.id, 'unit', e.target.value)}
                          >
                            {unitOptions.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="pos-ck-num-box total" data-wide={String(entry.total).length > 7 || undefined}>
                        <div className="pos-ck-num-row">
                          <span className="pos-cell-rupee">₹</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="pos-ck-num-input"
                            style={{ width: `${Math.max(2, String(Number(entry.total.toFixed(2))).length + 0.4)}ch` }}
                            value={Number(entry.total.toFixed(2))}
                            aria-label={`Total for ${entry.name}`}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setCartLineField(entry.id, 'total', e.target.value)}
                          />
                        </div>
                      </label>
                      {qtyErrorIds.has(entry.id) && (
                        <div className="pos-ck-qty-err-msg">Enter a valid quantity (&gt; 0)</div>
                      )}
                    </CheckoutLine>
                  );
                })}
              </div>
            )}

          </div>

          {/* Sticky Bottom Checkout Summary + Print Bill */}
          <footer className="pos-ck-sticky-footer">
            {qtyErrorIds.size > 0 && (
              <div className="pos-ck-footer-err">
                Enter proper quantity (&gt; 0) for highlighted item{qtyErrorIds.size > 1 ? 's' : ''} before printing
              </div>
            )}
            {lastRemoved && (
              <div className="ck-undo">
                <span role="status">Removed {lastRemoved.line.name}</span>
                <button type="button" disabled={checkingOut} onClick={undoRemoval}>Undo</button>
              </div>
            )}
            <div className="pos-ck-footer-top">
              <span className="pos-ck-grand-label">Grand Total</span>
              <span key={totals.total} className="pos-ck-grand-val">₹{formatMoney(totals.total)}</span>
            </div>

            <div className="pos-ck-actions-row">
              <button
                type="button"
                className="pos-ck-print-btn"
                aria-busy={checkingOut}
                disabled={cart.length === 0 || checkingOut}
                onClick={() => void handleCheckoutAndPrint()}
              >
                <IconPrinter size={22} />
                <span>{checkingOut ? 'Saving...' : 'Print Bill'}</span>
              </button>
              <button className="pos-ck-print-btn collect" type="button"
                disabled={checkingOut || !cart.length || !(totals.total > 0)}
                onClick={() => {
                  const bad = cart.filter(c => !(c.qty > 0) || !Number.isFinite(c.qty));
                  if (bad.length) {setQtyErrorIds(new Set(bad.map(c => c.id))); return;}
                  setCollect(true);
                }}>Collect Payment</button>
            </div>
          </footer>
          {collect && <PaymentPanel key={totals.total} total={totals.total} count={cart.length}
            name={customerName} phone={customerPhone} shop={brand.name} upiId={brand.upiId}
            busy={checkingOut} onClose={() => setCollect(false)} onConfirm={handleCheckoutAndPrint}/>}
        </div>
      )}

      {/* Blinkit-Style Profile Page */}
      {profileOpen && (
        <div className="pos-profile-overlay">
          <div className="pos-prof-hero">
            <div className="pos-prof-topbar">
              <div className="pos-prof-back-wrap">
                <button
                  type="button"
                  className="pos-prof-back-btn"
                  aria-label="Back from profile"
                  onClick={() => setProfileOpen(false)}
                >
                  <IconArrowLeft size={18} />
                </button>
                <span className="pos-prof-back-label">Profile</span>
              </div>
            </div>

            <label className="pos-prof-logo-circle editable" title="Tap to change shop logo">
              {profileDraft.logo ? (
                <img src={profileDraft.logo} alt={profileDraft.name || brand.name} />
              ) : user?.picture ? (
                <img src={user.picture} alt={user.name} />
              ) : (
                <span>{((profileDraft.name || brand.name)?.[0] || 'S').toUpperCase()}</span>
              )}
              <span className="pos-prof-logo-cam" aria-hidden="true">
                <IconCamera size={12} />
              </span>
              <input
                type="file"
                accept="image/*"
                className="pos-photo-input"
                onChange={(e) => {
                  void handleProfileLogoChange(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            <input
              type="text"
              className="pos-prof-company-input"
              value={profileDraft.name}
              aria-label="Company name"
              placeholder="Company / Shop Name"
              onChange={(e) => setProfileDraft((p) => ({ ...p, name: e.target.value }))}
            />
            <div className="pos-prof-sub">
              {profileDraft.phone || user?.email || user?.name || 'Counter POS'}
            </div>
          </div>

          <div className="pos-prof-body">
            {/* 3 Quick-Action Cards (Blinkit Reference) */}
            <div className="pos-prof-quick-grid">
              <button
                type="button"
                className="pos-prof-quick-card"
                onClick={() => {
                  setProfileOpen(false);
                  setSubTab('receipts');
                }}
              >
                <span className="pos-prof-quick-icon" aria-hidden="true">
                  <IconReceipt size={20} />
                </span>
                <span className="pos-prof-quick-title">Receipts</span>
                <span className="pos-prof-quick-meta">{salesStats.allCount} bills</span>
              </button>

              <button
                type="button"
                className="pos-prof-quick-card"
                onClick={() => {
                  setProfileOpen(false);
                  setReportsOpen(true);
                }}
              >
                <span className="pos-prof-quick-icon" aria-hidden="true">
                  <IconBarChart size={20} />
                </span>
                <span className="pos-prof-quick-title">Reports</span>
                <span className="pos-prof-quick-meta">₹{Math.round(salesStats.todayTotal).toLocaleString('en-IN')}</span>
              </button>

              <button
                type="button"
                className="pos-prof-quick-card"
                onClick={() => {
                  setProfileOpen(false);
                  onSwitchTab('printer');
                }}
              >
                <span className="pos-prof-quick-icon" aria-hidden="true">
                  <IconPrinter size={20} />
                </span>
                <span className="pos-prof-quick-title">Printer</span>
                <span className="pos-prof-quick-meta" style={{ color: btConnected ? '#006D30' : undefined }}>
                  {btConnected ? 'Connected' : 'Setup'}
                </span>
              </button>
            </div>

            {/* Highlighted Printer Status Bar */}
            <button
              type="button"
              className="pos-prof-highlight-bar"
              onClick={() => {
                if (btStatus === 'connected') onDisconnectBt();
                else onConnectBt();
              }}
            >
              <div className="pos-prof-row-left">
                <span className="pos-prof-row-icon" style={{ background: btConnected ? '#E6F8EC' : '#EFF4FF', color: btConnected ? '#006D30' : '#0037B0' }}>
                  <IconPrinter size={16} />
                </span>
                <div className="pos-prof-row-text">
                  <span className="pos-prof-row-label">
                    {btStatus === 'connected'
                      ? `Bluetooth: ${btDeviceName || 'Printer'}`
                      : btStatus === 'connecting'
                        ? 'Connecting Bluetooth Printer...'
                        : 'Bluetooth Printer'}
                  </span>
                  <span className="pos-prof-row-val">
                    {btStatus === 'connected' ? 'Tap to disconnect' : 'Tap to pair & print directly'}
                  </span>
                </div>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className={`pos-prof-badge${btConnected ? '' : ' muted'}`}>
                  {btConnected ? 'LIVE' : 'CONNECT'}
                </span>
                <IconChevronRight size={15} className="pos-prof-chevron" />
              </div>
            </button>

            {/* Section 1: PERSONAL INFO (Editable) */}
            <section className="pos-prof-section">
              <div className="pos-prof-sec-head">
                <h3 className="pos-prof-section-title">Personal Info</h3>
                {profileSavedMsg && <span className="pos-prof-saved-pill">{profileSavedMsg}</span>}
              </div>
              <div className="pos-prof-card">
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconUser size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">Shop / Company Name</span>
                      <input
                        type="text"
                        className="pos-prof-edit-input"
                        value={profileDraft.name}
                        placeholder="Enter shop name"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, name: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconMapPin size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">Address</span>
                      <input
                        type="text"
                        className="pos-prof-edit-input"
                        value={profileDraft.address}
                        placeholder="Enter shop address"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, address: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconPhone size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">Phone</span>
                      <input
                        type="tel"
                        className="pos-prof-edit-input"
                        value={profileDraft.phone}
                        placeholder="Enter phone number"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, phone: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconMessageCircle size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">WhatsApp Number</span>
                      <input
                        type="tel"
                        className="pos-prof-edit-input"
                        value={profileDraft.whatsapp}
                        placeholder="Enter WhatsApp number"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, whatsapp: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                {user?.email && (
                  <div className="pos-prof-row">
                    <div className="pos-prof-row-left">
                      <span className="pos-prof-row-icon"><IconMail size={16} /></span>
                      <div className="pos-prof-row-text">
                        <span className="pos-prof-row-label">Email</span>
                        <span className="pos-prof-row-val">{user.email}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Section 2: RECEIPT (Editable) */}
            <section className="pos-prof-section">
              <h3 className="pos-prof-section-title">Receipt</h3>
              <div className="pos-prof-card">
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconTag size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">Bill Prefix</span>
                      <input
                        type="text"
                        className="pos-prof-edit-input"
                        value={profileDraft.billPrefix}
                        placeholder="e.g. AA"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, billPrefix: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconTag size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">Tagline</span>
                      <input
                        type="text"
                        className="pos-prof-edit-input"
                        value={profileDraft.tagline}
                        placeholder="Optional shop tagline"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, tagline: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconQrCode size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">UPI QR on Bills</span>
                      <input
                        type="text"
                        className="pos-prof-edit-input"
                        value={profileDraft.upiId}
                        placeholder="shopname@okaxis"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, upiId: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                <label className="pos-prof-row">
                  <div className="pos-prof-row-left" style={{ width: '100%' }}>
                    <span className="pos-prof-row-icon"><IconMessageCircle size={16} /></span>
                    <div className="pos-prof-row-text" style={{ flex: 1 }}>
                      <span className="pos-prof-row-label">Footer Note</span>
                      <input
                        type="text"
                        className="pos-prof-edit-input"
                        value={profileDraft.footer}
                        placeholder="Thank you! Visit again"
                        onChange={(e) => setProfileDraft((p) => ({ ...p, footer: e.target.value }))}
                      />
                    </div>
                  </div>
                </label>
                {onUpdateBrand && (
                  <div className="pos-prof-save-wrap">
                    <button
                      type="button"
                      className="pos-prof-save-btn"
                      disabled={profileSaving}
                      onClick={() => void handleSaveProfile()}
                    >
                      {profileSaving ? 'Saving...' : 'Save Profile & Receipt Settings'}
                    </button>
                  </div>
                )}
                {lastReceipt && (
                  <button
                    type="button"
                    className="pos-prof-row clickable"
                    onClick={() => {
                      setProfileOpen(false);
                      setReceiptPreview(lastReceipt);
                    }}
                  >
                    <div className="pos-prof-row-left">
                      <span className="pos-prof-row-icon"><IconReceipt size={16} /></span>
                      <div className="pos-prof-row-text">
                        <span className="pos-prof-row-label">View / Print Last Bill</span>
                        <span className="pos-prof-row-val">
                          #{lastReceipt.receipt_no} • ₹{formatMoney(lastReceipt.total)}
                        </span>
                      </div>
                    </div>
                    <IconChevronRight size={15} className="pos-prof-chevron" />
                  </button>
                )}
                <button
                  type="button"
                  className="pos-prof-row clickable"
                  onClick={() => {
                    setProfileOpen(false);
                    setSubTab('receipts');
                  }}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconReceipt size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">All Saved Receipts</span>
                      <span className="pos-prof-row-val">{salesStats.allCount} total receipts</span>
                    </div>
                  </div>
                  <IconChevronRight size={15} className="pos-prof-chevron" />
                </button>
              </div>
            </section>

            {/* Section 3: REPORT (From Sketch) */}
            <section className="pos-prof-section">
              <h3 className="pos-prof-section-title">Report</h3>
              <div className="pos-prof-card">
                <div className="pos-prof-row">
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconCalendar size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">Today&apos;s Sales</span>
                      <span className="pos-prof-row-val">
                        ₹{Math.round(salesStats.todayTotal).toLocaleString('en-IN')} across {salesStats.todayCount} bill{salesStats.todayCount === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="pos-prof-row">
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconTrendingUp size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">All-Time Sales</span>
                      <span className="pos-prof-row-val">
                        ₹{Math.round(salesStats.allTotal).toLocaleString('en-IN')} ({salesStats.allCount} bills)
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="pos-prof-row clickable"
                  onClick={onBackupData}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconDownload size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">Export JSON Backup</span>
                      <span className="pos-prof-row-val">Download inventory &amp; sales backup</span>
                    </div>
                  </div>
                  <IconChevronRight size={15} className="pos-prof-chevron" />
                </button>
                <button
                  type="button"
                  className="pos-prof-row clickable"
                  onClick={() => {
                    setProfileOpen(false);
                    setReportsOpen(true);
                  }}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconBarChart size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">Graphical Sales &amp; Profit Reports</span>
                      <span className="pos-prof-row-val">Charts, top products &amp; profit margin</span>
                    </div>
                  </div>
                  <IconChevronRight size={15} className="pos-prof-chevron" />
                </button>
              </div>
            </section>

            {/* Section 4: PRINTING & PREFERENCES */}
            <section className="pos-prof-section">
              <h3 className="pos-prof-section-title">Settings &amp; Printing</h3>
              <div className="pos-prof-card">
                <button
                  type="button"
                  role="switch"
                  aria-checked={chaudakhadiEnabled}
                  className="pos-prof-row clickable"
                  onClick={() => {
                    setChaudakhadiEnabled((prev) => {
                      const next = !prev;
                      try { localStorage.setItem('pos_chaudakhadi_enabled', String(next)); } catch { /* ignore */ }
                      return next;
                    });
                  }}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon" style={{ fontFamily: "'Noto Sans Devanagari', sans-serif", fontWeight: 800, fontSize: 15 }}>अ</span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">Marathi Chaudakhadi Keypad</span>
                      <span className="pos-prof-row-val">
                        {chaudakhadiEnabled ? 'Show चौदाखडी bar while searching' : 'Off — standard search bar'}
                      </span>
                    </div>
                  </div>
                  <span className={`pos-toggle-switch${chaudakhadiEnabled ? ' on' : ''}`} aria-hidden="true">
                    <span className="pos-toggle-thumb" />
                  </span>
                </button>
                <button
                  type="button"
                  className="pos-prof-row clickable"
                  onClick={() => setPrintStyleOpen(true)}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconReceipt size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">Receipt Print Style &amp; Layout</span>
                      <span className="pos-prof-row-val">Customize alignment, font, size &amp; elements</span>
                    </div>
                  </div>
                  <IconChevronRight size={15} className="pos-prof-chevron" />
                </button>
                <button
                  type="button"
                  className="pos-prof-row clickable"
                  onClick={() => setMobileFrame((v) => !v)}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconSmartphone size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">POS Appearance</span>
                      <span className="pos-prof-row-val">{mobileFrame ? 'Mobile View' : 'Full Width'}</span>
                    </div>
                  </div>
                  <IconChevronRight size={15} className="pos-prof-chevron" />
                </button>
                <button
                  type="button"
                  className="pos-prof-row clickable"
                  onClick={() => {
                    setProfileOpen(false);
                    onSwitchTab('printer');
                  }}
                >
                  <div className="pos-prof-row-left">
                    <span className="pos-prof-row-icon"><IconSettings size={16} /></span>
                    <div className="pos-prof-row-text">
                      <span className="pos-prof-row-label">Printer Setup &amp; Test Print</span>
                      <span className="pos-prof-row-val">Configure thermal Bluetooth printer</span>
                    </div>
                  </div>
                  <IconChevronRight size={15} className="pos-prof-chevron" />
                </button>
              </div>
            </section>

            {user && (
              <button
                type="button"
                className="pos-prof-signout"
                onClick={onLogout}
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      )}

      {/* Graphical Reports View */}
      {reportsOpen && (
        <PosReportsView
          sales={allSales}
          inventory={inventory}
          onClose={() => setReportsOpen(false)}
          onBackupData={onBackupData}
          onRestoreData={onRestoreData}
          isFirebaseReady={isFirebaseReady}
          cloudBills={cloudBills}
          cloudBusy={cloudBusy}
          cloudMsg={cloudMsg}
          onBackupCloud={onBackupCloud}
          onRestoreCloud={
            onRestoreCloud
              ? async () => {
                  await onRestoreCloud();
                  refreshTodayStats();
                }
              : undefined
          }
        />
      )}

      {/* Receipt Print Style Customizer */}
      {printStyleOpen && (
        <PosPrintStyleModal
          brand={brand}
          initialStyle={printStyle}
          onClose={() => setPrintStyleOpen(false)}
          onSave={(next) => {
            savePrintStyle(next);
            setPrintStyle(next);
            setPrintStyleOpen(false);
            setProfileSavedMsg('✓ Print style saved');
            setTimeout(() => setProfileSavedMsg(''), 2400);
          }}
        />
      )}



      {/* Customer Adding Popup (POS Tab Style) */}
      {customerModalOpen && (
        <div className="pos-modal-backdrop" onClick={() => setCustomerModalOpen(false)}>
          <div className="pos-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-head">
              <h3 className="pos-modal-title">Customer Details</h3>
              <button
                type="button"
                className="pos-modal-close"
                aria-label="Close customer popup"
                onClick={() => setCustomerModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <form
              className="pos-modal-body"
              onSubmit={(e) => {
                e.preventDefault();
                setCustomerModalOpen(false);
              }}
            >
              <label className="pos-field-label">
                <span className="pos-field-caption">Customer Name</span>
                <input
                  type="text"
                  className="pos-form-input"
                  placeholder="Enter customer name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  autoFocus
                />
              </label>

              {matchingCustomers.length > 0 && (
                <div
                  style={{
                    border: '1px solid #DBEAFE',
                    borderRadius: 10,
                    background: '#F8FAFF',
                    maxHeight: 170,
                    overflowY: 'auto',
                    marginTop: -6,
                    marginBottom: 10,
                  }}
                >
                  <div style={{ fontSize: 10, fontWeight: 700, color: '#1D4ED8', padding: '5px 10px 3px', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    Existing Customers (tap to select)
                  </div>
                  {matchingCustomers.map((c, idx) => (
                    <button
                      key={`${c.name}-${c.phone}-${idx}`}
                      type="button"
                      onClick={() => {
                        setCustomerName(c.name);
                        if (c.phone) setCustomerPhone(c.phone);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 10px',
                        border: 'none',
                        borderTop: '1px solid #EFF6FF',
                        background: 'transparent',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          👤 {c.name}
                        </div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>
                          {c.phone ? `📞 ${c.phone}` : 'No mobile saved'}
                        </div>
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 600, color: '#1D4ED8', background: '#EFF6FF', padding: '2px 7px', borderRadius: 999, flexShrink: 0 }}>
                        {c.bills} {c.bills === 1 ? 'bill' : 'bills'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <label className="pos-field-label">
                <span className="pos-field-caption">Mobile Number</span>
                <input
                  type="tel"
                  className="pos-form-input"
                  placeholder="Enter mobile number"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                />
              </label>

              <div className="pos-modal-actions">
                {(customerName || customerPhone) && (
                  <button
                    type="button"
                    className="pos-btn-muted"
                    onClick={() => {
                      setCustomerName('');
                      setCustomerPhone('');
                    }}
                  >
                    Clear
                  </button>
                )}
                <button type="submit" className="pos-btn-primary-green">
                  Save Details
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Held Bills Modal (POS Tab Style) */}
      {heldModalOpen && (
        <div className="pos-modal-backdrop" onClick={() => setHeldModalOpen(false)}>
          <div className="pos-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-head">
              <h3 className="pos-modal-title">Held Bills ({heldBills.length})</h3>
              <button
                type="button"
                className="pos-modal-close"
                aria-label="Close held bills"
                onClick={() => setHeldModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="pos-modal-body">
              {heldBills.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#434655', fontSize: 13, padding: '12px 0' }}>
                  No held bills.
                </div>
              ) : (
                heldBills.map((h) => {
                  const total = h.cart.reduce((s, c) => s + c.total, 0);
                  const mins = Math.max(0, Math.floor((heldModalNow - h.heldAt) / 60000));
                  return (
                    <div key={h.id} className="pos-held-card">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        {h.customerName && (
                          <div style={{ fontWeight: 700, fontSize: 13, color: '#0037B0' }}>
                            👤 {h.customerName}
                          </div>
                        )}
                        <div style={{ fontSize: 12, color: '#434655' }}>
                          {h.cart.length} item{h.cart.length !== 1 ? 's' : ''} • {mins < 1 ? 'just now' : `${mins}m ago`}
                        </div>
                        <div style={{ fontWeight: 700, fontSize: 15, color: '#006D30', marginTop: 2 }}>
                          ₹{formatMoney(total)}
                        </div>
                        <div style={{ fontSize: 11, color: '#434655', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {h.cart.slice(0, 3).map((c) => c.name).join(', ')}
                          {h.cart.length > 3 ? '...' : ''}
                        </div>
                      </div>
                      <div className="pos-held-actions">
                        <button
                          type="button"
                          className="pos-held-resume-btn"
                          onClick={() => void handleResumeBill(h.id, Date.now())}
                        >
                          ▶ Resume
                        </button>
                        <button
                          type="button"
                          className="pos-held-discard-btn"
                          onClick={() => void handleDiscardHeldBill(h.id)}
                        >
                          ✕ Discard
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Compact In-Mobile Print View + WhatsApp Share */}
      {receiptPreview && (
        <div className="pos-modal-backdrop" onClick={dismissReceipt}>
          <div className="pos-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-head green rgvb-saved">
              <h3 className="pos-modal-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="pos-save-icon" aria-hidden="true">
                  {freshReceipt && (
                    <span className="pos-mini-printer">
                      <span className="pos-mini-slip" />
                    </span>
                  )}
                  <IconCheckCircle size={18} />
                </span>
                <span role="status">{!receiptPreview.payment ? 'Bill Saved' : receiptPreview.payment.method === 'Khata'
                  ? (typeof ledger === 'number' ? 'Credit recorded' : 'Bill saved') : 'Payment recorded'} · ₹{formatMoney(receiptPreview.total)}</span>
              </h3>
              <button
                type="button"
                className="pos-modal-close"
                aria-label="Close print view"
                onClick={dismissReceipt}
              >
                ✕
              </button>
            </div>

            <div className="pos-receipt-wrap">
              {freshReceipt && receiptPreview.payment && (
                <PaymentMotion payment={receiptPreview.payment} creditConfirmed={Number.isFinite(ledger)} />
              )}
              <PosReceiptPaper
                brand={brand}
                printStyle={printStyle}
                data={{
                  receipt_no: receiptPreview.receipt_no,
                  date: receiptPreview.date,
                  customerName: receiptPreview.customerName,
                  customerPhone: receiptPreview.customerPhone,
                  items: receiptPreview.items,
                  total: receiptPreview.total,
                  qrUrl: receiptQrUrl,
                }}
              />
              {receiptPreview.payment?.method === 'Khata' && ledger === 'failed' && (
                <div className="pay-receipt due" role="alert">
                  Bill saved. Khata update unconfirmed. Do not bill again.
                  <button type="button" onClick={() => void syncCredit(receiptPreview)}>Retry ledger update</button>
                </div>
              )}
            </div>

            <div className="pos-receipt-compact-bar">
              <button
                type="button"
                className="pos-wa-btn"
                onClick={() => onShareWhatsApp(receiptPreview)}
              >
                <IconMessageCircle size={16} />
                <span>Share on WhatsApp</span>
              </button>
              <button
                type="button"
                className="pos-reprint-icon-btn"
                title={btConnected ? 'Reprint on Bluetooth Printer' : 'Print'}
                aria-label="Reprint"
                onClick={() => onPrintBt(receiptPreview)}
              >
                <IconPrinter size={18} />
              </button>
              <button
                type="button"
                className="pos-btn-muted"
                style={{ minHeight: 40, borderRadius: 9999 }}
                onClick={dismissReceipt}
              >
                New Bill
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

