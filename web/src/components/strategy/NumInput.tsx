'use client';
import { useEffect, useState } from 'react';
import { parseNum } from '@/lib/risk';

const show = (v: number | null) => (v == null ? '' : String(v).replace('.', ','));

/** Campo numérico que aceita vírgula e deixa apagar para digitar de novo; só avisa quando o texto vira um número válido. */
export default function NumInput({ value, onChange, label, nullable = false, width = 64 }: { value: number | null; onChange: (v: number | null) => void; label: string; nullable?: boolean; width?: number }) {
  const [txt, setTxt] = useState(show(value));
  useEffect(() => {
    const cur = txt.trim() ? parseNum(txt) : null;
    if (cur !== value && !(Number.isNaN(cur) && value == null)) setTxt(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input aria-label={label} title={label} inputMode="decimal" value={txt} style={{ width }}
      onBlur={() => setTxt(show(value))}
      onChange={(e) => {
        setTxt(e.target.value);
        if (!e.target.value.trim()) { if (nullable) onChange(null); return; }
        const v = parseNum(e.target.value);
        if (Number.isFinite(v)) onChange(v);
      }} />
  );
}
