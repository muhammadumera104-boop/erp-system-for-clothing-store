import { ScanLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Row } from '../lib/data';
import { rs } from '../lib/format';
import { useT } from '../lib/i18n';
import { Modal, useToast } from './ui';

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const toast = useToast();
  useEffect(() => {
    let stop: (() => void) | undefined, closed = false;
    void (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const controls = await new BrowserMultiFormatReader().decodeFromVideoDevice(undefined, video.current!, (result, _e, c) => {
          if (result) { c.stop(); onCode(result.getText()); }
        });
        if (closed) controls.stop(); else stop = () => controls.stop();
      } catch { toast('Camera is not available. Use a USB scanner or type the code.', true); onClose(); }
    })();
    return () => { closed = true; stop?.(); };
  }, []); // eslint-disable-line
  return <Modal title="Scan barcode or QR" onClose={onClose}><video ref={video} className="scanner" muted playsInline /></Modal>;
}

export const matches = (v: Row, term: string) =>
  [v.productName, v.designNumber, v.designName, v.sku, v.barcode, v.color, v.size, v.category].join(' ').toLowerCase().includes(term.toLowerCase());

/** Search box that also accepts USB scanners (type + Enter) and the camera. */
export function VariantPicker({ variants, onPick, showStock = true, placeholder = 'Scan barcode or search product' }: { variants: Row[]; onPick: (v: Row) => void; showStock?: boolean; placeholder?: string }) {
  const [term, setTerm] = useState('');
  const [scan, setScan] = useState(false);
  const toast = useToast();
  const t = useT();
  const found = term ? variants.filter((v) => v.status === 'active' && matches(v, term)).slice(0, 8) : [];
  const byCode = (code: string) => variants.find((v) => v.status === 'active' && [v.barcode, v.sku].some((x) => x?.toLowerCase() === code.trim().toLowerCase()));
  const pick = (v: Row) => { onPick(v); setTerm(''); };
  return (
    <div className="picker">
      <div className="picker-row">
        <input value={term} placeholder={t(placeholder)} aria-label={t(placeholder)} onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const v = byCode(term) ?? (found.length === 1 ? found[0] : undefined);
            if (v) pick(v); else if (term && !found.length) toast(`No product matches "${term}"`, true);
          }} />
        <button type="button" className="btn ghost" onClick={() => setScan(true)} aria-label="Scan with camera"><ScanLine size={18} /></button>
      </div>
      {found.length > 0 && <ul className="picker-list">{found.map((v) => (
        <li key={v.id}><button type="button" onClick={() => pick(v)}>
          <span><b>{v.productName}</b> · {v.designNumber} · {v.color} {v.size}</span>
          <span>{rs(v.sellingPrice)}{showStock && <em className={v.qty <= v.minStock ? 'low' : ''}> · {v.qty} left</em>}</span>
        </button></li>
      ))}</ul>}
      {scan && <Scanner onClose={() => setScan(false)} onCode={(c) => { setScan(false); const v = byCode(c); if (v) pick(v); else setTerm(c); }} />}
    </div>
  );
}
