import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { cacheGet, cachePut } from './offlineCache.js';

// (2026-12-22) Mahsulot kodi (OEM): yoqilganmi va qanday ataladi (Sozlamalar → Mahsulot turlari).
const DEFAULT = { enabled: true, label: 'OEM kodi' };
let cache = null;
let loading = null;
const listeners = new Set();
const put = (v) => { cache = v; for (const fn of listeners) fn(v); };

export function setOemCache(v) { cachePut('oem', v); put(v); }

export function useOem() {
  const [v, setV] = useState(cache || DEFAULT);
  useEffect(() => {
    listeners.add(setV);
    if (cache) setV(cache);
    else if (!loading) {
      loading = api.getOem().then(setOemCache)
        .catch(async () => put((await cacheGet('oem'))?.value || DEFAULT))
        .finally(() => { loading = null; });
    }
    return () => listeners.delete(setV);
  }, []);
  return v;
}

// Serverdagi lib/oem.js bilan bir xil qoida.
const key = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function oemMatch(codes, query) {
  if (!Array.isArray(codes) || codes.length === 0) return false;
  const q = key(query);
  if (q.length < 4 || !/\d/.test(q)) return false;
  const main = String(query).toUpperCase().split(/[^A-Z0-9]+/).sort((a, b) => b.length - a.length)[0] || '';
  return codes.some((c) => key(c).includes(q) || (main.length >= 6 && /\d/.test(main) && key(c).includes(main)));
}
