import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errMsg } from './api';

/** GET helper with loading/error/reload. `url` null => skip. */
export function useFetch(url, params, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(!!url);
  const [error, setError] = useState('');
  const key = JSON.stringify(params || {});
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!url) { setLoading(false); return; }
    const n = ++seq.current; setLoading(true); setError('');
    try { const r = await api.get(url, { params }); if (n === seq.current) setData(r.data); }
    catch (e) { if (n === seq.current) setError(errMsg(e)); }
    finally { if (n === seq.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key, ...deps]);
  useEffect(() => { load(); }, [load]);
  return { data, loading, error, reload: load, setData };
}
