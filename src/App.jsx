import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const API_URL = 'https://script.google.com/macros/s/AKfycbxtSIenjONcRnIqrmIN_Pm9Pxsc7H6lUVkhp7rkUk_st8uBupkjvwsn3KqihrRuzzoI/exec';

const SPV_ORDER = [
  'MUHAMMAD RIZKY',
  'MUHAMAD SABRIAN',
  'AJID HAERUMAN',
  'RIZKI SUDARYAMIN',
  'RIFKI MUHAMMAD FATWA',
  'RISWAN SISWANTO',
];
const TYPE_ORDER = ['CDD', 'CDD Jumbo', 'Tronton WB', 'Tronton WB - Rack'];
const ENTITAS_ORDER = ['GRAHA', 'GAMA'];
const DASH_SLOTS = [
  { title: 'Pool Bandung', aliases: ['pool bandung', 'pool bdg'], head: 'bg-emerald-50 border-emerald-200 text-emerald-900', dot: 'bg-emerald-500' },
  { title: 'Pool Delta', aliases: ['pool delta'], head: 'bg-blue-50 border-blue-200 text-blue-900', dot: 'bg-blue-500' },
  { title: 'Tenjolaya', aliases: ['tenjolaya'], head: 'bg-rose-50 border-rose-200 text-rose-900', dot: 'bg-rose-500' },
  { title: 'Cirebon', aliases: ['cirebon'], head: 'bg-amber-50 border-amber-200 text-amber-900', dot: 'bg-amber-500' },
  { title: 'Tasikmalaya', aliases: ['tasikmalaya'], head: 'bg-stone-100 border-stone-300 text-stone-900', dot: 'bg-stone-500' },
];

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DURATION_BUCKETS = ['< 6 jam', '6 - 12 jam', '> 12 jam'];
const PCT_BUCKETS = ['<100%', '>=100%'];

const fmtNum = (n) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(n) || 0);
const fmtPct = (pct, dec = 2) =>
  `${(Number(pct) || 0).toLocaleString('id-ID', { minimumFractionDigits: dec, maximumFractionDigits: dec })}%`;

function byOrder(orderList) {
  const map = new Map((orderList || []).map((v, i) => [String(v).trim().toLowerCase(), i]));
  return (a, b) => {
    const ia = map.get(String(a).trim().toLowerCase());
    const ib = map.get(String(b).trim().toLowerCase());
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return String(a).localeCompare(String(b));
  };
}

function getDurationBucket(r) {
  if (DURATION_BUCKETS.includes(r?.durationBucket)) return r.durationBucket;
  const raw = String(r?.duration || '').trim();
  if (!raw || raw === '-') return '-';
  const hm = raw.match(/^(\d{1,3}):(\d{1,2})(?::\d{1,2})?$/);
  const hours = hm ? Number(hm[1]) + Number(hm[2]) / 60 : Number((raw.replace(',', '.').match(/(\d+(?:\.\d+)?)/) || [])[1]);
  if (!isFinite(hours)) return '-';
  if (hours < 6) return '< 6 jam';
  if (hours <= 12) return '6 - 12 jam';
  return '> 12 jam';
}

function getEhk(monthName, now = new Date()) {
  const idx = MONTHS.findIndex((m) => m.toLowerCase() === String(monthName || '').trim().toLowerCase());
  const mIdx = idx !== -1 ? idx : now.getMonth();
  const year = mIdx > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear();
  const totalDays = new Date(year, mIdx + 1, 0).getDate();
  const isCurrent = year === now.getFullYear() && mIdx === now.getMonth();
  const ehk = isCurrent ? Math.max(1, now.getDate() - 1) : totalDays;
  return { monthName: MONTHS[mIdx], ehk, totalDays, multiplier: ehk > 0 ? totalDays / ehk : 1, mode: isCurrent ? 'H-1 bulan berjalan' : 'Hari penuh bulan' };
}

function groupWithSubtotal(rows, keyFn, sumFn, labelFn) {
  const res = [];
  let cur = null;
  for (const r of rows) {
    const k = keyFn(r);
    if (!cur || cur.key !== k) {
      cur = { key: k, label: labelFn(r), items: [], subtotal: 0 };
      res.push(cur);
    }
    cur.items.push(r);
    cur.subtotal += sumFn(r);
  }
  return res;
}

function matchesMulti(val, selected) {
  if (!selected || selected.length === 0) return true;
  const t = String(val || '').trim().toLowerCase();
  return selected.some((s) => String(s).trim().toLowerCase() === t);
}

function EntityBadge({ value }) {
  const u = String(value || '').trim().toUpperCase();
  if (u === 'GRAHA') return <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-[#0B3D91] border border-blue-200">{value}</span>;
  if (u === 'GAMA') return <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-50 text-[#C65911] border border-orange-200">{value}</span>;
  return <span className="text-slate-600 text-xs sm:text-sm">{value}</span>;
}

function ActivityBadge({ value }) {
  const low = String(value || '').toLowerCase();
  const cls = low === 'selesai muat'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : low.startsWith('standby')
    ? 'bg-amber-50 text-amber-800 border-amber-200'
    : low.includes('muat') || low.includes('bongkar')
    ? 'bg-sky-50 text-sky-700 border-sky-200'
    : 'bg-slate-100 text-slate-700 border-slate-200';
  return <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${cls}`}>{value || '-'}</span>;
}

function StatCard({ label, value, sub, accent, danger = false }) {
  return (
    <div className={`rounded-xl border p-4 shadow-xs ${danger ? 'bg-red-50/70 border-red-200' : 'bg-white border-slate-200'}`}>
      <div className="text-xs sm:text-sm font-medium text-slate-500">{label}</div>
      <div className={`text-xl sm:text-2xl font-bold mt-1 tabular-nums ${accent}`}>{value}</div>
      <div className="text-xs text-slate-400 mt-1">{sub}</div>
    </div>
  );
}

function FilterTh({ label, value = [], onChange, options = [], align = 'left', isOpen, onToggle, onClose }) {
  const [q, setQ] = useState('');
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const inputRef = useRef(null);

  const selected = Array.isArray(value) ? value : [];
  const selectedSet = useMemo(() => new Set(selected.map((v) => String(v).trim().toLowerCase())), [selected]);

  const place = useCallback(() => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const w = 272;
    let left = align === 'right' ? rect.right - w : rect.left;
    if (left + w > window.innerWidth - 12) left = window.innerWidth - w - 12;
    if (left < 12) left = 12;
    setPos({ top: rect.bottom + 6, left });
  }, [align]);

  useEffect(() => {
    if (!isOpen) {
      setQ('');
      return;
    }
    place();
    const t = setTimeout(() => inputRef.current && inputRef.current.focus(), 10);
    const onDown = (e) => {
      if (!btnRef.current?.contains(e.target) && !popRef.current?.contains(e.target)) onClose();
    };
    const onMove = () => place();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [isOpen, onClose, place]);

  const trimmed = q.trim();
  const filtered = useMemo(() => {
    const low = trimmed.toLowerCase();
    return low ? options.filter((o) => String(o).toLowerCase().includes(low)) : options;
  }, [options, trimmed]);

  function toggleItem(item) {
    const low = String(item).trim().toLowerCase();
    onChange(
      selectedSet.has(low)
        ? selected.filter((x) => String(x).trim().toLowerCase() !== low)
        : [...selected, String(item)]
    );
  }

  function selectAllMatches() {
    if (!filtered.length) return;
    const map = new Map(selected.map((v) => [String(v).trim().toLowerCase(), String(v)]));
    for (const o of filtered) {
      const s = String(o);
      map.set(s.trim().toLowerCase(), s);
    }
    onChange(Array.from(map.values()));
    onClose();
  }

  return (
    <th className="px-3.5 py-3 font-semibold whitespace-nowrap select-none text-sm">
      <div className={`flex items-center gap-1.5 ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
        <span>{label}</span>
        <button
          ref={btnRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          className={`inline-flex items-center justify-center min-w-5 h-5 px-1 rounded text-xs cursor-pointer ${
            selected.length > 0 ? 'bg-teal-500 text-white font-bold' : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
          }`}
        >
          {selected.length > 0 ? selected.length : '▾'}
        </button>
      </div>

      {isOpen && (
        <div
          ref={popRef}
          onClick={(e) => e.stopPropagation()}
          style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: '272px' }}
          className="fixed z-50 rounded-xl border border-slate-200 bg-white text-slate-800 shadow-2xl p-3 text-left font-normal"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-700">
              Filter {label} {selected.length > 0 ? `(${selected.length})` : ''}
            </span>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChange([]);
                  setQ('');
                }}
                className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <input
            ref={inputRef}
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (trimmed) selectAllMatches();
                else onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder={`Cari ${label.toLowerCase()} (Enter = pilih semua)...`}
            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40 mb-2"
          />

          {trimmed && (
            <button
              type="button"
              onClick={selectAllMatches}
              className="mb-2 w-full text-left px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer flex items-center justify-between"
            >
              <span>Pilih semua "{trimmed}"</span>
              <span className="px-1.5 py-0.5 rounded bg-white/20 text-[11px] tabular-nums">{filtered.length}</span>
            </button>
          )}

          <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            <label
              onClick={(e) => {
                e.preventDefault();
                onChange([]);
              }}
              className={`flex items-center gap-2.5 px-2.5 py-2 text-xs sm:text-sm cursor-pointer ${
                selected.length === 0 ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <input type="checkbox" checked={selected.length === 0} readOnly className="w-4 h-4 accent-teal-600" />
              <span>Semua ({label})</span>
            </label>

            {filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-xs sm:text-sm text-slate-400">Tidak ada yang cocok</div>
            ) : (
              filtered.map((opt) => {
                const checked = selectedSet.has(String(opt).trim().toLowerCase());
                return (
                  <label
                    key={String(opt)}
                    onClick={(e) => {
                      e.preventDefault();
                      toggleItem(opt);
                    }}
                    className={`flex items-center gap-2.5 px-2.5 py-2 text-xs sm:text-sm cursor-pointer ${
                      checked ? 'bg-teal-50 text-teal-900 font-semibold' : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <input type="checkbox" checked={checked} readOnly className="w-4 h-4 accent-teal-600 shrink-0" />
                    <span className="truncate">{opt}</span>
                  </label>
                );
              })
            )}
          </div>

          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              Selesai
            </button>
          </div>
        </div>
      )}
    </th>
  );
}

function GroupedTable({ headers, groups, renderRow, totalLabel, totalValue, span, tone = 'slate' }) {
  const isRed = tone === 'red';
  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className={isRed ? 'bg-red-700 text-white' : 'bg-slate-800 text-white'}>
            {headers.map((h, i) => (
              <th key={h} className={`px-3.5 py-2.5 font-semibold whitespace-nowrap ${i === headers.length - 1 ? 'text-right' : 'text-left'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-3.5 py-4 text-center text-slate-400">Tidak ada data</td>
            </tr>
          ) : (
            groups.map((g, gIdx) => (
              <GroupBlock key={g.key || gIdx} group={g} first={gIdx === 0} renderRow={renderRow} span={span} isRed={isRed} />
            ))
          )}
        </tbody>
        <tfoot>
          <tr className={`font-bold ${isRed ? 'bg-red-200/80 text-red-950 border-t-2 border-red-400' : 'bg-slate-300/80 text-slate-950 border-t-2 border-slate-500'}`}>
            <td colSpan={span} className="px-3.5 py-2.5">{totalLabel}</td>
            <td className="px-3.5 py-2.5 text-right tabular-nums">{totalValue}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function GroupBlock({ group, first, renderRow, span, isRed }) {
  const topBorder = first ? '' : isRed ? 'border-t-2 border-t-red-300' : 'border-t-2 border-t-slate-400';
  const subCls = isRed ? 'bg-red-100/90 text-red-900 border-y border-red-200' : 'bg-slate-200/90 text-slate-900 border-y border-slate-300';
  return (
    <>
      {group.items.map((item, i) => (
        <tr key={i} className={`bg-white hover:bg-sky-50/50 ${i === 0 ? topBorder : 'border-t border-t-slate-100'}`}>
          {renderRow(item, i)}
        </tr>
      ))}
      <tr className={`${subCls} font-semibold`}>
        <td colSpan={span} className="px-3.5 py-2 text-xs sm:text-sm">Subtotal {group.label}</td>
        <td className="px-3.5 py-2 text-right text-xs sm:text-sm tabular-nums">{group.subtotal}</td>
      </tr>
    </>
  );
}

function GpBoard({ title, tagCls, bannerCls, ehk, board }) {
  const pctBadge = (pct, muted = false) => {
    if (muted) return <span className="text-slate-300 tabular-nums">0,00%</span>;
    const ok = pct >= 100;
    return (
      <span className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums ${ok ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200'}`}>
        {fmtPct(pct, 2)}
      </span>
    );
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
      <div className={`px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 ${bannerCls}`}>
        <div className="flex items-center gap-2.5">
          <span className={`px-2.5 py-1 rounded-lg text-xs sm:text-sm font-extrabold tracking-wide ${tagCls}`}>{title}</span>
          <span className="text-xs sm:text-sm text-slate-600">{ehk.monthName} • EHK {ehk.ehk} of {ehk.totalDays}</span>
        </div>
        <div className="flex items-center gap-4 text-xs sm:text-sm">
          <div><span className="text-slate-500">Unit: </span><strong className="text-slate-900 tabular-nums">{fmtNum(board.total.units)}</strong></div>
          <div><span className="text-slate-500">%: </span><strong className={board.total.pct >= 100 ? 'text-emerald-700 tabular-nums' : 'text-rose-700 tabular-nums'}>{fmtPct(board.total.pct, 2)}</strong></div>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="bg-slate-900 text-white border-b border-slate-800">
              <th className="px-3 py-3 font-semibold text-center w-12">No</th>
              <th className="px-3.5 py-3 font-semibold text-left whitespace-nowrap">Supervisor</th>
              <th className="px-3.5 py-3 font-semibold text-right whitespace-nowrap">Unit</th>
              <th className="px-3.5 py-3 font-semibold text-right whitespace-nowrap">Target</th>
              <th className="px-3.5 py-3 font-semibold text-right whitespace-nowrap">Avg</th>
              <th className="px-3.5 py-3 font-semibold text-right whitespace-nowrap">GP Forecast</th>
              <th className="px-3.5 py-3 font-semibold text-right whitespace-nowrap">%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {board.rows.map((r, i) => {
              const empty = r.units === 0 && r.target === 0 && r.gpForecast === 0;
              return (
                <tr key={r.spv} className="hover:bg-sky-50/40">
                  <td className="px-3 py-2.5 text-center text-slate-400 tabular-nums">{i + 1}</td>
                  <td className="px-3.5 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{r.spv}</td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums ${empty ? 'text-slate-300' : 'text-slate-700'}`}>{fmtNum(r.units)}</td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums ${empty ? 'text-slate-300' : 'text-slate-700'}`}>{fmtNum(r.target)}</td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums ${empty ? 'text-slate-300' : 'text-slate-700'}`}>{fmtNum(r.avg)}</td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums ${empty ? 'text-slate-300' : 'font-medium text-slate-900'}`}>{fmtNum(r.gpForecast)}</td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">{pctBadge(r.pct, empty)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-slate-100 text-slate-900 border-t-2 border-slate-300 font-bold text-xs sm:text-sm">
              <td colSpan={2} className="px-3.5 py-3">TOTAL {title}</td>
              <td className="px-3.5 py-3 text-right tabular-nums">{fmtNum(board.total.units)}</td>
              <td className="px-3.5 py-3 text-right tabular-nums">{fmtNum(board.total.target)}</td>
              <td className="px-3.5 py-3 text-right tabular-nums">{fmtNum(board.total.avg)}</td>
              <td className="px-3.5 py-3 text-right tabular-nums">{fmtNum(board.total.gpForecast)}</td>
              <td className="px-3.5 py-3 text-right whitespace-nowrap">{pctBadge(board.total.pct, board.total.target === 0 && board.total.gpForecast === 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

const INIT_TRACKER = { entitas: [], nopol: [], driver: [], spv: [], typeSplit: [], activity: [], duration: [], location: [] };
const INIT_GP = { quarter: [], month: [], entitas: [], spv: [], typeSplit: [], nopol: [], driver: [], target: [], gpForecast: [], persentase: [], jumlahDo: [] };

const NAV = [
  { id: 'dashboard-unit', label: 'Dashboard Unit' },
  { id: 'tracker-unit', label: 'Tracker Unit' },
  { id: 'dashboard-gp', label: 'Dashboard GP' },
  { id: 'unit-gp', label: 'Unit GP' },
];

export default function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [tick, setTick] = useState(0);

  const [tab, setTab] = useState('dashboard-unit');
  const [search, setSearch] = useState('');
  const [openCol, setOpenCol] = useState(null);
  const [tFilters, setTFilters] = useState(INIT_TRACKER);
  const [gFilters, setGFilters] = useState(INIT_GP);
  const [gpMonth, setGpMonth] = useState('Desember');

  const fetchAll = useCallback(async (bypassCache = false) => {
    setLoading(true);
    setError('');
    try {
      const sep = API_URL.includes('?') ? '&' : '?';
      const url = `${API_URL}${sep}dataset=all${bypassCache ? '&nocache=1' : ''}`;
      const res = await fetch(url);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Gagal memuat data');
      setData({
        serverTime: json.serverTime || '-',
        captionTimestamp: json.captionTimestamp || json.serverTime || '',
        records: json.records || [],
        gpRecords: json.gpRecords || [],
        orders: json.orders || {},
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  const handleRefresh = () => {
    setTick((x) => x + 1);
    fetchAll(true);
  };

  const records = data?.records || [];
  const gpRecords = data?.gpRecords || [];
  const orders = data?.orders || {};

  const cmpSpv = useMemo(() => byOrder(orders.spv || SPV_ORDER), [orders.spv]);
  const cmpType = useMemo(() => byOrder(orders.type || TYPE_ORDER), [orders.type]);
  const cmpEnt = useMemo(() => byOrder(orders.entitas || ENTITAS_ORDER), [orders.entitas]);
  const cmpMonth = useMemo(() => byOrder(MONTHS), []);

  // Tracker Unit
  const matchT = useCallback((r, k, sel) => {
    if (!sel || sel.length === 0) return true;
    return matchesMulti(k === 'duration' ? getDurationBucket(r) : r[k], sel);
  }, []);

  const tOptions = useMemo(() => {
    const forCol = (target) =>
      records.filter((r) => Object.keys(INIT_TRACKER).every((k) => k === target || matchT(r, k, tFilters[k])));
    const uniq = (rows, fn, cmp) => {
      const s = new Set(rows.map(fn).filter((v) => v && v !== '-'));
      return cmp ? Array.from(s).sort(cmp) : Array.from(s);
    };
    const dRows = forCol('duration');
    return {
      entitas: uniq(forCol('entitas'), (r) => r.entitas, cmpEnt),
      nopol: uniq(forCol('nopol'), (r) => r.nopol, (a, b) => a.localeCompare(b)),
      driver: uniq(forCol('driver'), (r) => r.driver, (a, b) => a.localeCompare(b)),
      spv: uniq(forCol('spv'), (r) => r.spv, cmpSpv),
      typeSplit: uniq(forCol('typeSplit'), (r) => r.typeSplit, cmpType),
      activity: uniq(forCol('activity'), (r) => r.activity, (a, b) => a.localeCompare(b)),
      duration: DURATION_BUCKETS.filter((b) => dRows.some((r) => getDurationBucket(r) === b)),
      location: uniq(forCol('location'), (r) => r.location, (a, b) => a.localeCompare(b)),
    };
  }, [records, tFilters, matchT, cmpEnt, cmpSpv, cmpType]);

  const trackerRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (!Object.keys(INIT_TRACKER).every((k) => matchT(r, k, tFilters[k]))) return false;
      if (!q) return true;
      return `${r.entitas} ${r.nopol} ${r.driver} ${r.spv} ${r.typeSplit} ${r.activity} ${r.duration} ${getDurationBucket(r)} ${r.location}`
        .toLowerCase()
        .includes(q);
    });
  }, [records, search, tFilters, matchT]);

  const tFilterCount = Object.values(tFilters).filter((v) => v.length > 0).length + (search.trim() ? 1 : 0);

  // GP rows dengan rumus EHK otomatis per bulan
  const gpComputed = useMemo(() => {
    const now = new Date();
    return gpRecords.map((r) => {
      const spec = getEhk(r.month, now);
      const gpForecast = (Number(r.gpMtd) || 0) * spec.multiplier;
      const target = Number(r.target) || 0;
      const persentase = target > 0 ? (gpForecast / target) * 100 : 0;
      return { ...r, gpForecast, persentase, ehkSpec: spec };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpRecords, tick]);

  const availableMonths = useMemo(() => {
    const s = new Set(gpRecords.map((r) => r.month).filter((m) => m && m !== '-'));
    return Array.from(s).sort(cmpMonth);
  }, [gpRecords, cmpMonth]);

  useEffect(() => {
    if (availableMonths.length && !availableMonths.includes(gpMonth)) {
      setGpMonth(availableMonths[availableMonths.length - 1]);
    }
  }, [availableMonths, gpMonth]);

  const dashEhk = useMemo(() => getEhk(gpMonth, new Date()), [gpMonth, tick]);

  // Dashboard GP
  const gpBoards = useMemo(() => {
    const spvs = Array.from(new Set([...SPV_ORDER, ...gpRecords.map((r) => r.spv).filter((v) => v && v !== '-')]));
    const mLow = String(dashEhk.monthName || '').toLowerCase();

    const makeBoard = (ent) => {
      const rows = spvs.map((spv, i) => {
        const spvLow = spv.toLowerCase();
        const unitsSet = new Set();
        let count = 0;
        let target = 0;
        let gpForecast = 0;

        for (const r of gpRecords) {
          if (String(r.spv || '').trim().toLowerCase() !== spvLow) continue;
          if (ent !== 'ALL' && String(r.entitas || '').trim().toUpperCase() !== ent) continue;
          if (String(r.month || '').trim().toLowerCase() !== mLow) continue;
          target += Number(r.target) || 0;
          gpForecast += (Number(r.gpMtd) || 0) * dashEhk.multiplier;
          count++;
          const np = String(r.nopol || '').trim();
          if (np && np !== '-') unitsSet.add(np.toUpperCase());
        }

        const units = unitsSet.size || count;
        const avg = units > 0 ? gpForecast / units : 0;
        const pct = target > 0 ? (gpForecast / target) * 100 : 0;
        return { no: i + 1, spv, units, target, avg, gpForecast, pct };
      });

      const units = rows.reduce((a, b) => a + b.units, 0);
      const target = rows.reduce((a, b) => a + b.target, 0);
      const gpForecast = rows.reduce((a, b) => a + b.gpForecast, 0);
      const avg = units > 0 ? gpForecast / units : 0;
      const pct = target > 0 ? (gpForecast / target) * 100 : 0;
      return { rows, total: { units, target, avg, gpForecast, pct } };
    };

    return { all: makeBoard('ALL'), graha: makeBoard('GRAHA'), gama: makeBoard('GAMA') };
  }, [gpRecords, dashEhk]);

  // Unit GP
  const matchG = useCallback((r, k, sel) => {
    if (!sel || sel.length === 0) return true;
    const val = k === 'target'
      ? fmtNum(r.target)
      : k === 'gpForecast'
      ? fmtNum(r.gpForecast)
      : k === 'jumlahDo'
      ? fmtNum(r.jumlahDo)
      : k === 'persentase'
      ? (Number(r.persentase) || 0 >= 100 ? '>=100%' : '<100%')
      : r[k];
    return matchesMulti(val, sel);
  }, []);

  const gOptions = useMemo(() => {
    const forCol = (target) =>
      gpComputed.filter((r) => Object.keys(INIT_GP).every((k) => k === target || matchG(r, k, gFilters[k])));
    const uniq = (rows, fn, cmp) => {
      const s = new Set(rows.map(fn).filter((v) => v && v !== '-'));
      return cmp ? Array.from(s).sort(cmp) : Array.from(s);
    };
    const uniqNum = (rows, fn) =>
      Array.from(new Set(rows.map((r) => fmtNum(fn(r))))).sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
    const pRows = forCol('persentase');

    return {
      quarter: uniq(forCol('quarter'), (r) => r.quarter, (a, b) => a.localeCompare(b)),
      month: uniq(forCol('month'), (r) => r.month, cmpMonth),
      entitas: uniq(forCol('entitas'), (r) => r.entitas, cmpEnt),
      spv: uniq(forCol('spv'), (r) => r.spv, cmpSpv),
      typeSplit: uniq(forCol('typeSplit'), (r) => r.typeSplit, cmpType),
      nopol: uniq(forCol('nopol'), (r) => r.nopol, (a, b) => a.localeCompare(b)),
      driver: uniq(forCol('driver'), (r) => r.driver, (a, b) => a.localeCompare(b)),
      target: uniqNum(forCol('target'), (r) => r.target),
      gpForecast: uniqNum(forCol('gpForecast'), (r) => r.gpForecast),
      persentase: PCT_BUCKETS.filter((b) => pRows.some((r) => ((Number(r.persentase) || 0) >= 100 ? '>=100%' : '<100%') === b)),
      jumlahDo: uniqNum(forCol('jumlahDo'), (r) => r.jumlahDo),
    };
  }, [gpComputed, gFilters, matchG, cmpMonth, cmpEnt, cmpSpv, cmpType]);

  const gpFiltered = useMemo(
    () => gpComputed.filter((r) => Object.keys(INIT_GP).every((k) => matchG(r, k, gFilters[k]))),
    [gpComputed, gFilters, matchG]
  );

  const gFilterCount = Object.values(gFilters).filter((v) => v.length > 0).length;

  const gpSummary = useMemo(() => {
    let totalTarget = 0;
    let totalGpForecast = 0;
    const units = new Set();
    for (const r of gpFiltered) {
      totalTarget += Number(r.target) || 0;
      totalGpForecast += Number(r.gpForecast) || 0;
      const np = String(r.nopol || '').trim();
      if (np && np !== '-') units.add(np.toUpperCase());
    }
    return {
      totalTarget,
      totalGpForecast,
      persentase: totalTarget > 0 ? (totalGpForecast / totalTarget) * 100 : 0,
      jumlahUnit: units.size || gpFiltered.length,
    };
  }, [gpFiltered]);

  // Dashboard Unit
  const dash = useMemo(() => {
    const slotDefs = (orders.dashSlots || DASH_SLOTS).map((s, i) => ({
      ...s,
      head: DASH_SLOTS[i]?.head || 'bg-slate-100 border-slate-200 text-slate-900',
      dot: DASH_SLOTS[i]?.dot || 'bg-slate-500',
    }));

    const typeTotal = new Map();
    const teMap = new Map();
    const steMap = new Map();
    const ndMap = new Map();
    const ndCap = new Map();
    const slotMaps = slotDefs.map(() => new Map());

    let totalArmada = 0;
    let totalGraha = 0;
    let totalGama = 0;
    let totalNoDriver = 0;

    for (const r of records) {
      totalArmada++;
      const eu = String(r.entitas || '').toUpperCase();
      if (eu === 'GRAHA') totalGraha++;
      else if (eu === 'GAMA') totalGama++;

      typeTotal.set(r.typeSplit, (typeTotal.get(r.typeSplit) || 0) + 1);

      const teKey = `${r.typeSplit}||${r.entitas}`;
      const te = teMap.get(teKey) || { typeSplit: r.typeSplit, entitas: r.entitas, total: 0 };
      te.total++;
      teMap.set(teKey, te);

      const steKey = `${r.spv}||${r.typeSplit}||${r.entitas}`;
      const ste = steMap.get(steKey) || { spv: r.spv, typeSplit: r.typeSplit, entitas: r.entitas, total: 0 };
      ste.total++;
      steMap.set(steKey, ste);

      if (r.rawPos) {
        const pLow = r.rawPos.toLowerCase();
        const idx = slotDefs.findIndex((s) => (s.aliases || []).some((a) => pLow === a || pLow.includes(a)));
        if (idx !== -1) {
          const sObj = slotMaps[idx].get(steKey) || { spv: r.spv, typeSplit: r.typeSplit, entitas: r.entitas, total: 0 };
          sObj.total++;
          slotMaps[idx].set(steKey, sObj);
        }
      }

      if (r.isNoDriver) {
        totalNoDriver++;
        const k = `${r.spv}||${r.typeSplit}||${r.entitas}||${r.posisi}`;
        const nd = ndMap.get(k) || { spv: r.spv, typeSplit: r.typeSplit, entitas: r.entitas, posisi: r.posisi, count: 0 };
        nd.count++;
        ndMap.set(k, nd);

        const ck = `${r.spv}||${r.typeSplit}||${r.posisi}`;
        const cap = ndCap.get(ck) || { spv: r.spv, typeSplit: r.typeSplit, posisi: r.posisi, count: 0 };
        cap.count++;
        ndCap.set(ck, cap);
      }
    }

    const teGroups = groupWithSubtotal(
      Array.from(teMap.values()).sort((a, b) => cmpType(a.typeSplit, b.typeSplit) || cmpEnt(a.entitas, b.entitas)),
      (x) => x.typeSplit,
      (x) => x.total,
      (x) => x.typeSplit
    );
    const steGroups = groupWithSubtotal(
      Array.from(steMap.values()).sort((a, b) => cmpSpv(a.spv, b.spv) || cmpType(a.typeSplit, b.typeSplit) || cmpEnt(a.entitas, b.entitas)),
      (x) => x.spv,
      (x) => x.total,
      (x) => x.spv
    );
    const ndGroups = groupWithSubtotal(
      Array.from(ndMap.values()).sort((a, b) => cmpSpv(a.spv, b.spv) || cmpType(a.typeSplit, b.typeSplit) || cmpEnt(a.entitas, b.entitas) || a.posisi.localeCompare(b.posisi)),
      (x) => x.spv,
      (x) => x.count,
      (x) => x.spv
    );
    const slots = slotDefs.map((slot, i) => {
      const sorted = Array.from(slotMaps[i].values()).sort((a, b) => cmpSpv(a.spv, b.spv) || cmpType(a.typeSplit, b.typeSplit) || cmpEnt(a.entitas, b.entitas));
      return {
        ...slot,
        total: sorted.reduce((a, b) => a + b.total, 0),
        groups: groupWithSubtotal(sorted, (x) => x.spv, (x) => x.total, (x) => x.spv),
      };
    });

    const allTypes = Array.from(new Set([...(orders.type || TYPE_ORDER), ...typeTotal.keys()]));
    const waCaption = [
      '*UPDATE MONITORING UNIT BANDUNG*:',
      data?.captionTimestamp || data?.serverTime || '',
      '',
      '*1. Summary Unit Bandung:*',
      ...allTypes.map((t) => `• ${t} : ${typeTotal.get(t) || 0} Unit`),
      `*Total Unit : ${totalArmada} Unit*`,
      '',
      `*2. Unit No Driver (${totalNoDriver} Unit):*`,
      ndCap.size
        ? Array.from(ndCap.values())
            .sort((a, b) => cmpSpv(a.spv, b.spv) || cmpType(a.typeSplit, b.typeSplit))
            .map((o) => `• ${o.spv}: ${o.count} Unit (${o.typeSplit} - ${o.posisi})`)
            .join('\n')
        : '• Nihil (Semua unit terisi driver)',
      '',
      'Detail lengkap per supervisor dan lokasi terlampir pada gambar. Terima kasih.',
    ].join('\n');

    return { totalArmada, totalGraha, totalGama, totalNoDriver, teGroups, steGroups, ndGroups, slots, waCaption };
  }, [records, orders, data, cmpSpv, cmpType, cmpEnt]);

  const copyWa = async () => {
    await navigator.clipboard.writeText(dash.waCaption);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isGp = tab === 'dashboard-gp' || tab === 'unit-gp';
  const serverTime = data?.serverTime || '-';
  const title = NAV.find((n) => n.id === tab)?.label || 'Dashboard Unit';

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-slate-100 text-slate-800 text-sm sm:text-[15px]">
      <header className="lg:hidden flex items-center justify-between bg-[#0f292e] text-white px-4 py-3 sticky top-0 z-30 shadow">
        <div>
          <div className="font-bold text-base leading-tight">Monitoring Unit</div>
          <div className="text-xs text-teal-300">Branch Bandung</div>
        </div>
        <div className="flex items-center gap-2">
          {tab === 'dashboard-unit' && (
            <button onClick={copyWa} className="text-xs sm:text-sm px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 cursor-pointer font-medium">
              {copied ? 'Tersalin!' : 'Copy WA'}
            </button>
          )}
          <button onClick={() => setNavOpen((v) => !v)} className="text-xs sm:text-sm px-3 py-1.5 rounded-lg border border-teal-500/70 cursor-pointer">
            {navOpen ? 'Tutup' : 'Menu'}
          </button>
        </div>
      </header>

      <aside className={`${navOpen ? 'flex' : 'hidden'} lg:flex w-full lg:w-64 bg-[#0f292e] text-slate-100 p-5 flex-col justify-between shrink-0 lg:sticky lg:top-0 lg:h-screen`}>
        <div>
          <div className="hidden lg:flex items-center gap-3 mb-8">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center font-bold text-base text-teal-300">MB</div>
            <div>
              <div className="text-base font-bold tracking-tight">Monitoring Unit</div>
              <div className="text-xs text-teal-300">Branch Bandung • Live Sheets</div>
            </div>
          </div>
          <nav className="space-y-1.5">
            {NAV.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setNavOpen(false);
                }}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl font-medium cursor-pointer transition ${
                  tab === item.id ? 'bg-teal-700/90 text-white shadow-sm' : 'text-teal-100/80 hover:bg-teal-900/70 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="mt-6 pt-4 border-t border-teal-800/70 space-y-2.5">
          <div className="text-xs text-teal-300">
            <div>Server Time (S4)</div>
            <div className="text-white text-sm font-semibold mt-0.5">{serverTime}</div>
          </div>
          <button onClick={handleRefresh} className="w-full text-center text-xs sm:text-sm px-3 py-2 rounded-lg bg-teal-800 hover:bg-teal-700 text-white font-medium cursor-pointer">
            {loading ? 'Memuat Data...' : 'Refresh Data'}
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900">{title}</h1>
              <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                {isGp ? 'Database GP' : 'Database Unit • Branch Bandung'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Server Time (S4): <span className="font-semibold text-slate-700">{serverTime}</span>
              {tab === 'tracker-unit' && (
                <span className="ml-2 text-slate-600">• Menampilkan <strong className="text-slate-900">{trackerRows.length}</strong> dari {records.length} unit</span>
              )}
              {tab === 'unit-gp' && (
                <span className="ml-2 text-slate-600">• Menampilkan <strong className="text-slate-900">{gpFiltered.length}</strong> dari {gpRecords.length} baris</span>
              )}
              {tab === 'dashboard-gp' && (
                <span className="ml-2 text-slate-600">• Bulan <strong className="text-slate-900">{dashEhk.monthName}</strong> (EHK {dashEhk.ehk} of {dashEhk.totalDays})</span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {tab === 'tracker-unit' && tFilterCount > 0 && (
              <button
                onClick={() => {
                  setSearch('');
                  setTFilters(INIT_TRACKER);
                  setOpenCol(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-300 text-xs sm:text-sm font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                Reset Filter ({tFilterCount})
              </button>
            )}
            {tab === 'unit-gp' && gFilterCount > 0 && (
              <button
                onClick={() => {
                  setGFilters(INIT_GP);
                  setOpenCol(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-300 text-xs sm:text-sm font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                Reset Filter ({gFilterCount})
              </button>
            )}
            <button onClick={handleRefresh} className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
              {loading ? 'Memuat...' : 'Refresh Data'}
            </button>
            {tab === 'dashboard-unit' && (
              <button onClick={copyWa} className="hidden lg:inline-flex px-3.5 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer">
                {copied ? 'Caption Tersalin!' : 'Copy WA Caption'}
              </button>
            )}
          </div>
        </div>

        {error && <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm">Error: {error}</div>}

        {tab === 'dashboard-unit' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <StatCard label="Total Armada" value={dash.totalArmada} sub="Branch Bandung" accent="text-slate-900" />
              <StatCard label="Entitas GRAHA" value={dash.totalGraha} sub="Unit GRAHA" accent="text-[#0B3D91]" />
              <StatCard label="Entitas GAMA" value={dash.totalGama} sub="Unit GAMA" accent="text-[#C65911]" />
              <StatCard label="Unit No Driver" value={dash.totalNoDriver} sub={dash.totalNoDriver > 0 ? 'Perlu tindak lanjut' : 'Semua terisi'} accent={dash.totalNoDriver > 0 ? 'text-red-700' : 'text-emerald-700'} danger={dash.totalNoDriver > 0} />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <section className="xl:col-span-5 space-y-5 min-w-0">
                <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">1. Rekap Tipe Unit & Entitas</h2>
                    <span className="text-xs sm:text-sm font-semibold text-slate-500">{dash.totalArmada} Unit</span>
                  </div>
                  <GroupedTable
                    headers={['Type Unit', 'Entitas', 'Total']}
                    groups={dash.teGroups}
                    span={2}
                    totalLabel="TOTAL ARMADA"
                    totalValue={dash.totalArmada}
                    renderRow={(item, i) => (
                      <>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800 whitespace-nowrap">{i === 0 ? item.typeSplit : ''}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap"><EntityBadge value={item.entitas} /></td>
                        <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">{item.total}</td>
                      </>
                    )}
                  />
                </div>

                <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">2. Rekap Supervisor, Tipe & Entitas</h2>
                    <span className="text-xs sm:text-sm font-semibold text-slate-500">{dash.totalArmada} Unit</span>
                  </div>
                  <GroupedTable
                    headers={['Supervisor', 'Type Unit', 'Entitas', 'Total']}
                    groups={dash.steGroups}
                    span={3}
                    totalLabel="TOTAL ARMADA"
                    totalValue={dash.totalArmada}
                    renderRow={(item, i) => (
                      <>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800 whitespace-nowrap">{i === 0 ? item.spv : ''}</td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{item.typeSplit}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap"><EntityBadge value={item.entitas} /></td>
                        <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">{item.total}</td>
                      </>
                    )}
                  />
                </div>

                <div className="bg-white rounded-xl border border-red-200 shadow-xs overflow-hidden">
                  <div className="px-4 py-3 border-b border-red-100 bg-red-50/60 flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-bold text-red-800">3. Rekap Unit No Driver</h2>
                    <span className="text-xs sm:text-sm font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-800">{dash.totalNoDriver} Unit</span>
                  </div>
                  <GroupedTable
                    headers={['Supervisor', 'Type Unit', 'Entitas', 'Location', 'Unit']}
                    groups={dash.ndGroups}
                    span={4}
                    totalLabel="TOTAL NO DRIVER"
                    totalValue={dash.totalNoDriver}
                    tone="red"
                    renderRow={(item, i) => (
                      <>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800 whitespace-nowrap">{i === 0 ? item.spv : ''}</td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{item.typeSplit}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap"><EntityBadge value={item.entitas} /></td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{item.posisi}</td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-red-700 tabular-nums">{item.count}</td>
                      </>
                    )}
                  />
                </div>
              </section>

              <section className="xl:col-span-7 space-y-4 min-w-0">
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-xs">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">Distribusi Unit per Lokasi Prioritas</h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-0.5">Pool Bandung, Pool Delta, Tenjolaya, Cirebon & Tasikmalaya</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  {[0, 1].map((col) => (
                    <div key={col} className="space-y-4 min-w-0">
                      {dash.slots.filter((_, i) => i % 2 === col).map((slot) => (
                        <div key={slot.title} className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden min-w-0">
                          <div className={`px-4 py-2.5 border-b flex items-center justify-between ${slot.head}`}>
                            <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                              <span className={`w-2.5 h-2.5 rounded-full ${slot.dot}`} />
                              <span>{slot.title}</span>
                            </div>
                            <span className="text-xs sm:text-sm font-bold px-2.5 py-0.5 rounded-full bg-white/80 text-slate-800 border border-black/10">{slot.total} Unit</span>
                          </div>
                          <GroupedTable
                            headers={['Supervisor', 'Type Unit', 'Entitas', 'Total']}
                            groups={slot.groups}
                            span={3}
                            totalLabel={`TOTAL ${slot.title.toUpperCase()}`}
                            totalValue={slot.total}
                            renderRow={(item, i) => (
                              <>
                                <td className="px-3.5 py-2 font-medium text-slate-800 whitespace-nowrap">{i === 0 ? item.spv : ''}</td>
                                <td className="px-3.5 py-2 text-slate-600 whitespace-nowrap">{item.typeSplit}</td>
                                <td className="px-3.5 py-2 whitespace-nowrap"><EntityBadge value={item.entitas} /></td>
                                <td className="px-3.5 py-2 text-right font-semibold tabular-nums">{item.total}</td>
                              </>
                            )}
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </>
        )}

        {tab === 'tracker-unit' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari apapun di tabel (Entitas, Nopol, Driver, Supervisor, Type Unit, Activity, Duration, Location)..."
                className="flex-1 min-w-[240px] border border-slate-300 rounded-lg px-3.5 py-2 text-sm sm:text-[15px] bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
              <button
                onClick={() => {
                  setSearch('');
                  setTFilters(INIT_TRACKER);
                  setOpenCol(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-slate-100 border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Reset Filter
              </button>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs sm:text-sm text-left">
                  <thead className="bg-slate-800 text-white">
                    <tr>
                      <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-center w-12">No</th>
                      {[
                        ['entitas', 'Entitas'],
                        ['nopol', 'Nopol'],
                        ['driver', 'Driver'],
                        ['spv', 'Supervisor'],
                        ['typeSplit', 'Type Unit'],
                        ['activity', 'Activity'],
                        ['duration', 'Duration'],
                        ['location', 'Location'],
                      ].map(([key, lbl]) => (
                        <FilterTh
                          key={key}
                          label={lbl}
                          value={tFilters[key]}
                          onChange={(v) => setTFilters((p) => ({ ...p, [key]: v }))}
                          options={tOptions[key]}
                          isOpen={openCol === `t:${key}`}
                          onToggle={() => setOpenCol(openCol === `t:${key}` ? null : `t:${key}`)}
                          onClose={() => setOpenCol(null)}
                        />
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trackerRows.length === 0 ? (
                      <tr><td colSpan="9" className="px-4 py-8 text-center text-slate-400">Tidak ada unit yang cocok.</td></tr>
                    ) : (
                      trackerRows.map((r, i) => (
                        <tr key={i} className={r.isNoDriver ? 'bg-red-50/70 hover:bg-red-100/70' : 'bg-white hover:bg-sky-50/60'}>
                          <td className="px-3.5 py-2.5 text-center text-slate-400 tabular-nums">{i + 1}</td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap"><EntityBadge value={r.entitas} /></td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap tabular-nums">{r.nopol}</td>
                          <td className={`px-3.5 py-2.5 whitespace-nowrap ${r.isNoDriver ? 'text-red-700 font-bold' : 'font-medium text-slate-900'}`}>{r.driver}</td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.spv}</td>
                          <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{r.typeSplit}</td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap"><ActivityBadge value={r.activity} /></td>
                          <td className="px-3.5 py-2.5 text-slate-700 tabular-nums whitespace-nowrap">{r.duration}</td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.location}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'dashboard-gp' && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">Bulan</label>
                  <select
                    value={gpMonth}
                    onChange={(e) => setGpMonth(e.target.value)}
                    className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium bg-white text-slate-800"
                  >
                    {(availableMonths.length ? availableMonths : MONTHS).map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">EHK</span>
                  <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">{dashEhk.ehk} of {dashEhk.totalDays}</span>
                  <span className="text-xs text-slate-500">({dashEhk.mode})</span>
                </div>
              </div>
              <div className="text-xs sm:text-sm text-slate-500">
                GP Forecast = (GP MTD / {dashEhk.ehk}) × {dashEhk.totalDays} • Avg = GP Forecast / Unit • % = GP Forecast / Target
              </div>
            </div>

            <div className="space-y-5">
              <GpBoard title="ALL UNIT" tagCls="bg-amber-300 text-slate-950" bannerCls="bg-amber-50/50" ehk={dashEhk} board={gpBoards.all} />
              <GpBoard title="GRAHA" tagCls="bg-[#0B3D91] text-white" bannerCls="bg-blue-50/40" ehk={dashEhk} board={gpBoards.graha} />
              <GpBoard title="GAMA" tagCls="bg-[#C65911] text-white" bannerCls="bg-orange-50/40" ehk={dashEhk} board={gpBoards.gama} />
            </div>
          </div>
        )}

        {tab === 'unit-gp' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              <StatCard label="Total Target" value={fmtNum(gpSummary.totalTarget)} sub={`${gpFiltered.length} baris terpilih`} accent="text-slate-900" />
              <StatCard label="Total GP Forecast" value={fmtNum(gpSummary.totalGpForecast)} sub="Akumulasi (GP MTD / EHK) × Hari" accent="text-teal-800" />
              <StatCard label="Persentase" value={fmtPct(gpSummary.persentase, 0)} sub="Total GP Forecast / Total Target" accent={gpSummary.persentase >= 100 ? 'text-emerald-700' : 'text-amber-700'} />
              <StatCard label="Jumlah Unit" value={fmtNum(gpSummary.jumlahUnit)} sub="Unit ter-filter" accent="text-slate-800" />
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs sm:text-sm text-left">
                  <thead className="bg-slate-800 text-white">
                    <tr>
                      <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-center w-12">No</th>
                      {[
                        ['quarter', 'Quarter', 'left'],
                        ['month', 'Month', 'left'],
                        ['entitas', 'Entitas', 'left'],
                        ['spv', 'Supervisor', 'left'],
                        ['typeSplit', 'Type Unit', 'left'],
                        ['nopol', 'Nopol', 'left'],
                        ['driver', 'Driver', 'left'],
                        ['target', 'Target', 'right'],
                        ['gpForecast', 'GP Forecast', 'right'],
                        ['persentase', 'Persentase', 'right'],
                        ['jumlahDo', 'Jumlah DO', 'right'],
                      ].map(([key, lbl, align]) => (
                        <FilterTh
                          key={key}
                          label={lbl}
                          align={align}
                          value={gFilters[key]}
                          onChange={(v) => setGFilters((p) => ({ ...p, [key]: v }))}
                          options={gOptions[key]}
                          isOpen={openCol === `g:${key}`}
                          onToggle={() => setOpenCol(openCol === `g:${key}` ? null : `g:${key}`)}
                          onClose={() => setOpenCol(null)}
                        />
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gpFiltered.length === 0 ? (
                      <tr><td colSpan="12" className="px-4 py-8 text-center text-slate-400">Tidak ada data GP yang cocok.</td></tr>
                    ) : (
                      gpFiltered.map((r, i) => (
                        <tr key={i} className="bg-white hover:bg-sky-50/60">
                          <td className="px-3.5 py-2.5 text-center text-slate-400 tabular-nums">{i + 1}</td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.quarter}</td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.month}</td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap"><EntityBadge value={r.entitas} /></td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.spv}</td>
                          <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{r.typeSplit}</td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap tabular-nums">{r.nopol}</td>
                          <td className="px-3.5 py-2.5 font-medium text-slate-900 whitespace-nowrap">{r.driver}</td>
                          <td className="px-3.5 py-2.5 text-right text-slate-700 tabular-nums">{fmtNum(r.target)}</td>
                          <td className="px-3.5 py-2.5 text-right font-semibold text-slate-900 tabular-nums">{fmtNum(r.gpForecast)}</td>
                          <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">
                            <span className={r.persentase >= 100 ? 'text-emerald-700' : 'text-amber-700'}>{fmtPct(r.persentase, 0)}</span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-slate-700 tabular-nums">{fmtNum(r.jumlahDo)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}