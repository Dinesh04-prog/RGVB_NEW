// Picture box in the Add / Edit Inventory Item popup: take a photo or choose one, or remove it.
// Pictures are shrunk to a 240 px JPEG of at most 25 KB (see lib/itemImage.ts) before they reach the item.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { IMAGE_MAX_CHARS, formatKb, imageBytes, imageFileToThumbnail, isOverCap, recompressImage } from '../lib/itemImage';

interface Props {
  image: string | undefined;
  onChange: (image: string | null) => void;
  /** yellow "auto-filled, please check" background from the photo scan */
  highlight?: CSSProperties;
  /** Heading above the buttons (default "PICTURE (Optional)") */
  label?: string;
  /** Compact product-photo layout: preview only on the left, upload on the right. */
  minimal?: boolean;
}

const btn: CSSProperties = {
  minHeight: 36, padding: '6px 10px', borderRadius: 8, fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer',
  border: '1.5px solid #0d6efd', background: '#fff', color: '#0d6efd', display: 'inline-flex', alignItems: 'center', gap: 4,
};

export function ItemImageField({ image, onChange, highlight, label = 'PICTURE (Optional)', minimal = false }: Props) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const [shrunkFrom, setShrunkFrom] = useState(0);   // size before an automatic recompress
  const [cropOpen, setCropOpen] = useState(false);
  const [crop, setCrop] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const cropImageRef = useRef<HTMLImageElement>(null);
  const cropGesture = useRef<{ mode: 'draw' | 'move'; startX: number; startY: number; original: { x: number; y: number; w: number; h: number } | null } | null>(null);
  const photoPressAt = useRef(0);
  const photoLongPressed = useRef(false);

  // A picture over the cap (older data, another device) is recompressed as soon as the popup shows it
  const latest = useRef(onChange);
  useEffect(() => { latest.current = onChange; });
  useEffect(() => {
    if (!image || !isOverCap(image)) return;
    let alive = true;
    const before = imageBytes(image);
    recompressImage(image)
      .then(small => { if (alive) { setShrunkFrom(before); latest.current(small); } })
      .catch(err => { if (alive) setError(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, [image]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';   // the same file can be chosen again
    if (!file) return;
    await addImageFile(file);
  };

  const addImageFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('Please paste or drop an image file.');
      return;
    }
    setPicking(true); setError(''); setShrunkFrom(0);
    try { onChange(await imageFileToThumbnail(file)); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setPicking(false); }
  };

  const pasteImage = (e: React.ClipboardEvent<HTMLElement>) => {
    const file = Array.from(e.clipboardData.items)
      .find(item => item.type.startsWith('image/'))
      ?.getAsFile();
    if (!file) return;
    e.preventDefault();
    void addImageFile(file);
  };

  const dropImage = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = Array.from(e.dataTransfer.files).find(item => item.type.startsWith('image/'));
    if (file) void addImageFile(file);
    else setError('Please drop an image file.');
  };

  const cropPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const bounds = cropImageRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    return {
      x: Math.max(0, Math.min(bounds.width, e.clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, e.clientY - bounds.top)),
      width: bounds.width,
      height: bounds.height,
    };
  };

  const startCropGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const point = cropPoint(e);
    if (!point) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const current = crop;
    const inside = current && point.x >= current.x && point.x <= current.x + current.w && point.y >= current.y && point.y <= current.y + current.h;
    cropGesture.current = { mode: inside ? 'move' : 'draw', startX: point.x, startY: point.y, original: current };
    if (!inside) setCrop({ x: point.x, y: point.y, w: 0, h: 0 });
  };

  const moveCropGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const gesture = cropGesture.current;
    const point = cropPoint(e);
    if (!gesture || !point) return;
    if (gesture.mode === 'draw') {
      setCrop({
        x: Math.min(gesture.startX, point.x), y: Math.min(gesture.startY, point.y),
        w: Math.abs(point.x - gesture.startX), h: Math.abs(point.y - gesture.startY),
      });
      return;
    }
    const original = gesture.original;
    if (!original) return;
    setCrop({
      ...original,
      x: Math.max(0, Math.min(point.width - original.w, original.x + point.x - gesture.startX)),
      y: Math.max(0, Math.min(point.height - original.h, original.y + point.y - gesture.startY)),
    });
  };

  const finishCropGesture = () => { cropGesture.current = null; };

  const saveCrop = async () => {
    const img = cropImageRef.current;
    const selection = crop;
    if (!img || !selection || selection.w < 8 || selection.h < 8) {
      setError('Drag across the image to select the area to crop.');
      return;
    }
    setPicking(true); setError('');
    try {
      const scaleX = img.naturalWidth / img.clientWidth;
      const scaleY = img.naturalHeight / img.clientHeight;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(selection.w * scaleX));
      canvas.height = Math.max(1, Math.round(selection.h * scaleY));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Images are not supported on this device.');
      ctx.drawImage(img, selection.x * scaleX, selection.y * scaleY, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      const croppedFile = await (await fetch(canvas.toDataURL('image/jpeg', 0.92))).blob();
      const thumb = await imageFileToThumbnail(new File([croppedFile], 'cropped-image.jpg', { type: 'image/jpeg' }));
      onChange(thumb);
      setCropOpen(false);
      setCrop(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPicking(false);
    }
  };

  const size = imageBytes(image);
  const busy = picking || (isOverCap(image) && !error);   // over the cap → being recompressed
  return (
    <div
      tabIndex={0}
      onPaste={pasteImage}
      onDragOver={e => e.preventDefault()}
      onDrop={dropImage}
      onClick={e => e.currentTarget.focus()}
      style={{ display: 'flex', gap: minimal ? 14 : 10, alignItems: 'center', border: minimal ? 'none' : '1px solid #E5E7EB', borderRadius: 10, padding: minimal ? 0 : 8, marginBottom: 10, background: minimal ? 'transparent' : '#F8FAFC', ...highlight }}
    >
      <div
        onClick={() => {
          if (photoLongPressed.current) { photoLongPressed.current = false; return; }
          if (image) { setCrop(null); setError(''); setCropOpen(true); }
        }}
        title={image ? 'Click to crop image' : undefined}
        style={{ position: 'relative', width: minimal ? 96 : 64, height: minimal ? 96 : 64, flexShrink: 0, borderRadius: 8, overflow: 'hidden', background: '#E0EDFF', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0a3d62', fontSize: '1.7rem', cursor: image ? 'pointer' : 'default' }}
      >
        {image ? <img src={image} alt="Click to crop" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : '🖼'}
        <textarea
          aria-label="Paste product image"
          onPointerDown={() => { photoPressAt.current = Date.now(); photoLongPressed.current = false; }}
          onPointerUp={() => { photoLongPressed.current = Date.now() - photoPressAt.current > 450; }}
          onPointerCancel={() => { photoLongPressed.current = false; }}
          onPaste={pasteImage}
          onChange={e => { e.currentTarget.value = ''; }}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', padding: 0, resize: 'none', border: 0, outline: 0, background: 'transparent', color: 'transparent', caretColor: 'transparent', opacity: 0.01, overflow: 'hidden' }}
        />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        {minimal ? (
          <button type="button" style={{ ...btn, minHeight: 42, fontSize: '0.85rem' }} disabled={busy} onClick={() => fileRef.current?.click()}>
            Upload image
          </button>
        ) : (
          <>
            <div style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#6c757d', marginBottom: 4 }}>
              {label}{image ? ` · ${formatKb(size)}` : ''}
            </div>
            <div style={{ fontSize: '0.68rem', color: '#64748b', marginBottom: 5 }}>Paste (Ctrl+V) or drop an image here</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" style={btn} disabled={busy} onClick={() => cameraRef.current?.click()}>📷 Take photo</button>
              <button type="button" style={btn} disabled={busy} onClick={() => fileRef.current?.click()}>🖼 Choose image</button>
              {image && (
                <button type="button" style={{ ...btn, borderColor: '#DC2626', color: '#DC2626' }} disabled={busy}
                  onClick={() => { setError(''); setShrunkFrom(0); onChange(null); }}>Remove</button>
              )}
            </div>
            {shrunkFrom > 0 && !busy && (
              <div style={{ fontSize: '0.72rem', color: '#15803D', marginTop: 4 }}>
                Was {formatKb(shrunkFrom)} (over the {formatKb(IMAGE_MAX_CHARS)} limit), now {formatKb(size)}.
              </div>
            )}
          </>
        )}
        {busy && <div style={{ fontSize: '0.72rem', color: '#0d6efd', marginTop: 4 }}>Making the picture small…</div>}
        {error && <div style={{ fontSize: '0.72rem', color: '#DC2626', marginTop: 4 }}>{error}</div>}
      </div>
      {!minimal && <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={pick} />}
      <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={pick} />
      {cropOpen && image && (
        <div onClick={e => { if (e.target === e.currentTarget) setCropOpen(false); }} style={{ position: 'fixed', inset: 0, zIndex: 7000, background: 'rgba(15,23,42,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: 'white', borderRadius: 12, padding: 14, width: 'min(100%, 560px)', maxHeight: '95vh', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700 }}>Crop product image</div>
            <div
              onPointerDown={startCropGesture}
              onPointerMove={moveCropGesture}
              onPointerUp={finishCropGesture}
              onPointerCancel={finishCropGesture}
              style={{ position: 'relative', alignSelf: 'center', maxWidth: '100%', maxHeight: '70vh', touchAction: 'none', cursor: 'crosshair' }}
            >
              <img ref={cropImageRef} src={image} alt="Image to crop" draggable={false} style={{ display: 'block', maxWidth: 'min(100%, 520px)', maxHeight: '70vh', objectFit: 'contain', userSelect: 'none' }} />
              {crop && crop.w > 0 && crop.h > 0 && (
                <div style={{ position: 'absolute', left: crop.x, top: crop.y, width: crop.w, height: crop.h, border: '2px solid #fff', boxShadow: '0 0 0 9999px rgba(0,0,0,0.48)', cursor: 'move', pointerEvents: 'none' }} />
              )}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Drag to select the crop area. Drag inside the selection to move it.</div>
            {error && <div style={{ fontSize: '0.78rem', color: '#DC2626' }}>{error}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" style={btn} onClick={() => setCropOpen(false)}>Cancel</button>
              <button type="button" style={{ ...btn, color: 'white', background: '#0d6efd' }} disabled={picking} onClick={saveCrop}>{picking ? 'Saving…' : 'Apply crop'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
