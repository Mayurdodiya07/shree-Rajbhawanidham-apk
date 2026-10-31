import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errMsg } from '../api/client';
import toast from 'react-hot-toast';

/**
 * Server-side paginated list with search + filters.
 * Keeps previous rows visible while the next page loads (no flicker).
 */
export default function useList(endpoint, { limit: initialLimit = 10, filters: initialFilters = {}, sort } = {}) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: initialLimit, total: 0, totalPages: 1 });
  const [extra, setExtra] = useState({});
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(initialLimit);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [filters, setFilters] = useState(initialFilters);
  const [tick, setTick] = useState(0);
  const reqId = useRef(0);

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 350);
    return () => clearTimeout(id);
  }, [q]);

  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    const params = { page, limit, ...(sort ? { sort } : {}) };
    if (debouncedQ) params.q = debouncedQ;
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== '' && v !== undefined && v !== null) params[k] = v;
    });
    api
      .get(endpoint, { params })
      .then((res) => {
        if (id !== reqId.current) return;
        const { data, meta: m, ...rest } = res.data;
        setRows(data);
        setMeta(m);
        setExtra(rest);
        // if the current page vanished (e.g. last row deleted) step back
        if (data.length === 0 && m.page > 1) setPage(m.totalPages);
      })
      .catch((e) => id === reqId.current && toast.error(errMsg(e)))
      .finally(() => id === reqId.current && setLoading(false));
  }, [endpoint, page, limit, debouncedQ, filters, sort, tick]);

  const setFilter = useCallback((name, value) => {
    setFilters((f) => ({ ...f, [name]: value }));
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => {
    setFilters(initialFilters);
    setQ('');
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeLimit = useCallback((n) => {
    setLimit(n);
    setPage(1);
  }, []);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  return { rows, meta, extra, loading, page, setPage, limit, setLimit: changeLimit, q, setQ, filters, setFilter, clearFilters, reload };
}
