import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const API_URL = 'https://script.google.com/macros/s/AKfycbxtSIenjONcRnIqrmIN_Pm9Pxsc7H6lUVkhp7rkUk_st8uBupkjvwsn3KqihrRuzzoI/exec';

const DEFAULT_SPV_ORDER = [
  'MUHAMMAD RIZKY',
  'MUHAMAD SABRIAN',
  'AJID HAERUMAN',
  'RIZKI SUDARYAMIN',
  'RIFKI MUHAMMAD FATWA',
  'RISWAN SISWANTO',
];
const DEFAULT_TYPE_ORDER = ['CDD', 'CDD Jumbo', 'Tronton WB', 'Tronton WB - Rack'];
const DEFAULT_ENTITAS_ORDER = ['GRAHA', 'GAMA'];
const DEFAULT_SLOTS = [
  { title: 'Pool Bandung', aliases: ['pool bandung', 'pool bdg'], accent: 'bg-emerald-50 border-emerald-200 text-emerald-900', dot: 'bg-emerald-500' },
  { title: 'Pool Delta', aliases: ['pool delta'], accent: 'bg-blue-50 border-blue-200 text-blue-900', dot: 'bg-blue-500' },
  { title: 'Tenjolaya', aliases: ['tenjolaya'], accent: 'bg-rose-50 border-rose-200 text-rose-900', dot: 'bg-rose-500' },
  { title: 'Cirebon', aliases: ['cirebon'], accent: 'bg-amber-50 border-amber-200 text-amber-900', dot: 'bg-amber-500' },
  { title: 'Tasikmalaya', aliases: ['tasikmalaya'], accent: 'bg-stone-100 border-stone-300 text-stone-900', dot: 'bg-stone-500' },
];

const MONTH_LIST = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const MONTH_ORDER = MONTH_LIST.map((m) => m.toLowerCase());
const PCT_GROUPS = ['<100%', '>=100%'];
const DURATION_BUCKETS = ['< 6 jam', '6 - 12 jam', '> 12 jam'];

function classifyDurationHours(hours) {
  if (hours === null || hours === undefined || !isFinite(hours)) return '-';
  if (hours < 6) return '< 6 jam';
  if (hours <= 12) return '6 - 12 jam';
  return '> 12 jam';
}

function getRecordDurationBucket(r) {
  if (r?.durationBucket && DURATION_BUCKETS.includes(r.durationBucket)) {
    return r.durationBucket;
  }
  if (typeof r?.durationHours === 'number' && isFinite(r.durationHours)) {
    return classifyDurationHours(r.durationHours);
  }
  const raw = String(r?.duration || '').trim();
  if (!raw || raw === '-') return '-';
  const timeMatch = raw.match(/^(\d{1,3}):(\d{1,2})(?::\d{1,2})?$/);
  if (timeMatch) {
    return classifyDurationHours(Number(timeMatch[1]) + Number(timeMatch[2]) / 60);
  }
  const numMatch = raw.replace(',', '.').match(/(\d+(?:\.\d+)?)/);
  if (numMatch) {
    return classifyDurationHours(Number(numMatch[1]));
  }
  return '-';
}

function getPctGroup(pct) {
  const num = Number(pct) || 0;
  return num >= 100 ? '>=100%' : '<100%';
}

function formatNumber(n) {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(n) || 0);
}

function formatPercent(pct, decimals = 2) {
  const num = Number(pct) || 0;
  return `${num.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

function makeOrderComparator(list) {
  const lower = (list || []).map((x) => String(x).trim().toLowerCase());
  return (a, b) => {
    const ia = lower.indexOf(String(a).trim().toLowerCase());
    const ib = lower.indexOf(String(b).trim().toLowerCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return String(a).localeCompare(String(b));
  };
}

function getMonthEhkSpec(monthName, refDate = new Date()) {
  const cleanMonth = String(monthName || '').trim();
  const monthIdx = MONTH_LIST.findIndex(
    (m) => m.toLowerCase() === cleanMonth.toLowerCase()
  );
  const safeIdx = monthIdx !== -1 ? monthIdx : refDate.getMonth();
  const resolvedMonthName = MONTH_LIST[safeIdx];

  const curYear = refDate.getFullYear();
  const curMonthIdx = refDate.getMonth();
  const curDay = refDate.getDate();

  const targetYear = safeIdx > curMonthIdx ? curYear - 1 : curYear;
  const totalDays = new Date(targetYear, safeIdx + 1, 0).getDate();

  let ehk = totalDays;
  let modeLabel = 'Hari penuh bulan';

  if (targetYear === curYear && safeIdx === curMonthIdx) {
    ehk = Math.max(1, curDay - 1);
    modeLabel = 'H-1 bulan berjalan';
  }

  const multiplier = ehk > 0 ? totalDays / ehk : 1;

  return {
    monthName: resolvedMonthName,
    year: targetYear,
    ehk,
    totalDays,
    multiplier,
    modeLabel,
  };
}

function computeGpRowForecast(record, ehkSpec) {
  const gpMtd =
    record?.gpMtd !== undefined && record?.gpMtd !== null
      ? Number(record.gpMtd) || 0
      : Number(record?.colJ) || 0;
  const target = Number(record?.target) || 0;
  const gpForecast = gpMtd * (ehkSpec?.multiplier ?? 1);
  const persentase = target > 0 ? (gpForecast / target) * 100 : 0;

  return {
    ...record,
    gpMtd,
    gpForecast,
    persentase,
  };
}

function groupRowsWithSubtotal(rows, keyFn, sumFn, labelFn) {
  const groups = [];
  let current = null;

  for (const r of rows) {
    const key = keyFn(r);
    if (!current || current.key !== key) {
      current = { key, label: labelFn(r), items: [], subtotal: 0 };
      groups.push(current);
    }
    current.items.push(r);
    current.subtotal += sumFn(r);
  }
  return groups;
}

function EntityBadge({ value }) {
  const u = String(value || '').trim().toUpperCase();
  if (u === 'GRAHA') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-[#0B3D91] border border-blue-200">
        {value}
      </span>
    );
  }
  if (u === 'GAMA') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-50 text-[#C65911] border border-orange-200">
        {value}
      </span>
    );
  }
  return <span className="text-slate-600 text-xs sm:text-sm">{value}</span>;
}

function ActivityBadge({ value }) {
  const low = String(value || '').toLowerCase();
  let cls = 'bg-slate-100 text-slate-700 border-slate-200';
  if (low === 'selesai muat') cls = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  else if (low.startsWith('standby')) cls = 'bg-amber-50 text-amber-800 border-amber-200';
  else if (low.includes('muat') || low.includes('bongkar')) cls = 'bg-sky-50 text-sky-700 border-sky-200';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${cls}`}>
      {value || '-'}
    </span>
  );
}

// --- MULTI-SELECT FILTER HELPERS ---
// Setiap filter kolom bertipe Array<string> (kosong [] = semua data tampil)
function isFilterActive(filterValues) {
  return Array.isArray(filterValues) && filterValues.length > 0;
}

function matchesColumnFilter(itemVal, filterValues) {
  if (!isFilterActive(filterValues)) return true;
  const target = String(itemVal || '').trim().toLowerCase();
  return filterValues.some((v) => String(v || '').trim().toLowerCase() === target);
}

function ColumnFilterHeader({
  label,
  value = [],
  onChange,
  options = [],
  align = 'left',
  isOpen,
  onToggle,
  onClose,
}) {
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const inputRef = useRef(null);

  const selectedList = Array.isArray(value) ? value : [];
  const selectedLowerSet = useMemo(
    () => new Set(selectedList.map((v) => String(v).trim().toLowerCase())),
    [selectedList]
  );

  const updatePosition = useCallback(() => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const menuWidth = 276;
    const viewportW = window.innerWidth;
    let left = align === 'right' ? rect.right - menuWidth : rect.left;
    if (left + menuWidth > viewportW - 12) left = viewportW - menuWidth - 12;
    if (left < 12) left = 12;
    setCoords({
      top: rect.bottom + 6,
      left,
    });
  }, [align]);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      return;
    }
    updatePosition();
    const timer = setTimeout(() => {
      if (inputRef.current) inputRef.current.focus();
    }, 10);

    function handleOutside(e) {
      const clickedBtn = btnRef.current && btnRef.current.contains(e.target);
      const clickedPop = popRef.current && popRef.current.contains(e.target);
      if (!clickedBtn && !clickedPop) {
        onClose();
      }
    }
    function handleReposition() {
      updatePosition();
    }

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [isOpen, onClose, updatePosition]);

  const trimmedQuery = query.trim();
  const filteredOptions = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const lbl = typeof opt === 'string' ? opt : opt.label;
      return String(lbl).toLowerCase().includes(q);
    });
  }, [options, trimmedQuery]);

  const hasFilter = selectedList.length > 0;

  function toggleOption(valStr) {
    const low = valStr.trim().toLowerCase();
    if (selectedLowerSet.has(low)) {
      onChange(selectedList.filter((x) => String(x).trim().toLowerCase() !== low));
    } else {
      onChange([...selectedList, valStr]);
    }
  }

  // Tambah semua hasil pencarian ke pilihan aktif (atau ganti jika masih kosong)
  function selectAllFilteredMatches() {
    if (filteredOptions.length === 0) return;
    const merged = new Map();
    for (const v of selectedList) {
      merged.set(String(v).trim().toLowerCase(), String(v));
    }
    for (const opt of filteredOptions) {
      const v = typeof opt === 'string' ? opt : String(opt.value);
      merged.set(v.trim().toLowerCase(), v);
    }
    onChange(Array.from(merged.values()));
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
          title={hasFilter ? `Filter ${label} (${selectedList.length} dipilih)` : `Filter ${label}`}
          className={`inline-flex items-center justify-center min-w-5 h-5 px-1 rounded text-xs transition cursor-pointer ${
            hasFilter
              ? 'bg-teal-500 text-white font-bold shadow-xs'
              : 'bg-slate-700/90 text-slate-200 hover:bg-slate-600'
          }`}
        >
          {hasFilter ? selectedList.length : '▾'}
        </button>
      </div>

      {isOpen && (
        <div
          ref={popRef}
          onClick={(e) => e.stopPropagation()}
          style={{ top: `${coords.top}px`, left: `${coords.left}px`, width: '276px', maxHeight: '350px' }}
          className="fixed z-50 flex flex-col rounded-xl border border-slate-200 bg-white text-slate-800 shadow-2xl p-3 text-left font-normal"
        >
          <div className="shrink-0 flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-700">
              Filter {label} {hasFilter ? `(${selectedList.length})` : ''}
            </span>
            {hasFilter && (
              <button
                type="button"
                onClick={() => {
                  onChange([]);
                  setQuery('');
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
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (trimmedQuery) selectAllFilteredMatches();
                else onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder={`Cari ${label.toLowerCase()} (Enter = pilih semua)...`}
            className="shrink-0 w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-600 mb-2"
          />

          {trimmedQuery && (
            <button
              type="button"
              onClick={selectAllFilteredMatches}
              className="shrink-0 mb-2 w-full text-left px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer transition flex items-center justify-between"
            >
              <span>Pilih semua "{trimmedQuery}"</span>
              <span className="ml-1 px-1.5 py-0.5 rounded bg-white/20 text-[11px] tabular-nums">
                {filteredOptions.length}
              </span>
            </button>
          )}

          <div
            style={{ maxHeight: '195px', overflowY: 'auto', overflowX: 'hidden' }}
            className="flex-1 min-h-0 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white"
          >
            <label
              onClick={(e) => {
                e.preventDefault();
                onChange([]);
              }}
              className={`flex items-center gap-2.5 w-full text-left px-2.5 py-2 text-xs sm:text-sm hover:bg-slate-100 cursor-pointer ${
                !hasFilter ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-slate-600'
              }`}
            >
              <input
                type="checkbox"
                checked={!hasFilter}
                readOnly
                className="w-4 h-4 accent-teal-600 rounded cursor-pointer"
              />
              <span>Semua ({label})</span>
            </label>

            {filteredOptions.length === 0 ? (
              <div className="px-2.5 py-3 text-xs sm:text-sm text-slate-400">
                Tidak ada yang cocok
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const val = typeof opt === 'string' ? opt : String(opt.value);
                const lbl = typeof opt === 'string' ? opt : opt.label;
                const isChecked = selectedLowerSet.has(val.trim().toLowerCase());
                return (
                  <label
                    key={val}
                    onClick={(e) => {
                      e.preventDefault();
                      toggleOption(val);
                    }}
                    className={`flex items-center gap-2.5 w-full text-left px-2.5 py-2 text-xs sm:text-sm hover:bg-slate-100 cursor-pointer ${
                      isChecked ? 'bg-teal-50 text-teal-900 font-semibold' : 'text-slate-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      readOnly
                      className="w-4 h-4 accent-teal-600 rounded shrink-0 cursor-pointer"
                    />
                    <span className="truncate">{lbl}</span>
                  </label>
                );
              })
            )}
          </div>

          <div className="shrink-0 mt-2 flex items-center justify-end">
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

function GroupedTable({
  headers,
  groups,
  renderRowCells,
  totalLabel,
  totalValue,
  subtotalColSpan,
  tone = 'slate',
}) {
  const headerClass =
    tone === 'red'
      ? 'bg-red-700 text-white'
      : 'bg-slate-800 text-white';
  const totalClass =
    tone === 'red'
      ? 'bg-red-200/80 text-red-950 border-t-2 border-red-400'
      : 'bg-slate-300/80 text-slate-950 border-t-2 border-slate-500';
  const subtotalClass =
    tone === 'red'
      ? 'bg-red-100/90 text-red-900 border-y border-red-200'
      : 'bg-slate-200/90 text-slate-900 border-y border-slate-300';

  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className={headerClass}>
            {headers.map((h, i) => (
              <th
                key={i}
                className={`px-3.5 py-2.5 font-semibold whitespace-nowrap ${
                  i === headers.length - 1 ? 'text-right' : 'text-left'
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr>
              <td
                colSpan={headers.length}
                className="px-3.5 py-4 text-center text-slate-400"
              >
                Tidak ada data
              </td>
            </tr>
          ) : (
            groups.map((g, gIdx) => (
              <GroupSection
                key={g.key || gIdx}
                group={g}
                isFirstGroup={gIdx === 0}
                renderRowCells={renderRowCells}
                subtotalColSpan={subtotalColSpan}
                subtotalClass={subtotalClass}
                tone={tone}
              />
            ))
          )}
        </tbody>
        <tfoot>
          <tr className={`${totalClass} font-bold`}>
            <td colSpan={subtotalColSpan} className="px-3.5 py-2.5">
              {totalLabel}
            </td>
            <td className="px-3.5 py-2.5 text-right tabular-nums">{totalValue}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function GroupSection({
  group,
  isFirstGroup,
  renderRowCells,
  subtotalColSpan,
  subtotalClass,
  tone,
}) {
  const groupTopBorder = isFirstGroup
    ? ''
    : tone === 'red'
    ? 'border-t-2 border-t-red-300'
    : 'border-t-2 border-t-slate-400';

  return (
    <>
      {group.items.map((item, idx) => (
        <tr
          key={idx}
          className={`bg-white hover:bg-sky-50/50 transition-colors ${
            idx === 0 ? groupTopBorder : 'border-t border-t-slate-100'
          }`}
        >
          {renderRowCells(item, idx, group.items.length)}
        </tr>
      ))}
      <tr className={`${subtotalClass} font-semibold`}>
        <td colSpan={subtotalColSpan} className="px-3.5 py-2 text-xs sm:text-sm">
          Subtotal {group.label}
        </td>
        <td className="px-3.5 py-2 text-right text-xs sm:text-sm tabular-nums">
          {group.subtotal}
        </td>
      </tr>
    </>
  );
}

function GpEntitySection({
  title,
  tagStyle,
  bannerStyle,
  ehkSpec,
  board,
}) {
  const { rows, total } = board;

  const renderPct = (pct, muted = false) => {
    if (muted) return <span className="text-slate-300 tabular-nums">0,00%</span>;
    const isGood = pct >= 100;
    return (
      <span
        className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums ${
          isGood
            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
            : 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200'
        }`}
      >
        {formatPercent(pct, 2)}
      </span>
    );
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
      <div className={`px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 ${bannerStyle}`}>
        <div className="flex items-center gap-2.5">
          <span className={`px-2.5 py-1 rounded-lg text-xs sm:text-sm font-extrabold tracking-wide ${tagStyle}`}>
            {title}
          </span>
          <span className="text-xs sm:text-sm text-slate-600">
            {ehkSpec.monthName} • EHK {ehkSpec.ehk} of {ehkSpec.totalDays}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
          <div>
            <span className="text-slate-500">Unit: </span>
            <strong className="text-slate-900 tabular-nums">{formatNumber(total.units)}</strong>
          </div>
          <div>
            <span className="text-slate-500">%: </span>
            <strong className={total.pct >= 100 ? 'text-emerald-700 tabular-nums' : 'text-rose-700 tabular-nums'}>
              {formatPercent(total.pct, 2)}
            </strong>
          </div>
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
            {rows.map((r, idx) => {
              const isEmpty = r.units === 0 && r.target === 0 && r.gpForecast === 0;
              return (
                <tr key={r.spv} className="hover:bg-sky-50/40 transition-colors">
                  <td className="px-3 py-2.5 text-center text-slate-400 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="px-3.5 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                    {r.spv}
                  </td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums whitespace-nowrap ${isEmpty ? 'text-slate-300' : 'text-slate-700'}`}>
                    {formatNumber(r.units)}
                  </td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums whitespace-nowrap ${isEmpty ? 'text-slate-300' : 'text-slate-700'}`}>
                    {formatNumber(r.target)}
                  </td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums whitespace-nowrap ${isEmpty ? 'text-slate-300' : 'text-slate-700'}`}>
                    {formatNumber(r.avg)}
                  </td>
                  <td className={`px-3.5 py-2.5 text-right tabular-nums whitespace-nowrap ${isEmpty ? 'text-slate-300' : 'font-medium text-slate-900'}`}>
                    {formatNumber(r.gpForecast)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    {renderPct(r.pct, isEmpty)}
                  </td>
                </tr>
              );
            })}
          </tbody>

          <tfoot>
            <tr className="bg-slate-100 text-slate-900 border-t-2 border-slate-300 font-bold text-xs sm:text-sm">
              <td colSpan={2} className="px-3.5 py-3">
                TOTAL {title}
              </td>
              <td className="px-3.5 py-3 text-right tabular-nums whitespace-nowrap">
                {formatNumber(total.units)}
              </td>
              <td className="px-3.5 py-3 text-right tabular-nums whitespace-nowrap">
                {formatNumber(total.target)}
              </td>
              <td className="px-3.5 py-3 text-right tabular-nums whitespace-nowrap">
                {formatNumber(total.avg)}
              </td>
              <td className="px-3.5 py-3 text-right tabular-nums whitespace-nowrap">
                {formatNumber(total.gpForecast)}
              </td>
              <td className="px-3.5 py-3 text-right whitespace-nowrap">
                {renderPct(total.pct, total.target === 0 && total.gpForecast === 0)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

const EMPTY_TRACKER_FILTERS = {
  entitas: [],
  nopol: [],
  driver: [],
  spv: [],
  typeSplit: [],
  activity: [],
  duration: [],
  location: [],
};
const TRACKER_FILTER_KEYS = Object.keys(EMPTY_TRACKER_FILTERS);

const EMPTY_GP_FILTERS = {
  quarter: [],
  month: [],
  entitas: [],
  spv: [],
  typeSplit: [],
  nopol: [],
  driver: [],
  target: [],
  gpForecast: [],
  persentase: [],
  jumlahDo: [],
};
const GP_FILTER_KEYS = Object.keys(EMPTY_GP_FILTERS);

export default function App() {
  const [payload, setPayload] = useState(null);
  const [gpPayload, setGpPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [gpLoading, setGpLoading] = useState(false);
  const [error, setError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [activeTab, setActiveTab] = useState('dashboard-unit');

  const [searchQuery, setSearchQuery] = useState('');
  const [openTrackerCol, setOpenTrackerCol] = useState(null);
  const [trackerColFilters, setTrackerColFilters] = useState(EMPTY_TRACKER_FILTERS);

  const [openGpCol, setOpenGpCol] = useState(null);
  const [gpColFilters, setGpColFilters] = useState(EMPTY_GP_FILTERS);

  const [dashGpMonth, setDashGpMonth] = useState('Desember');

  function setTrackerCol(key, val) {
    setTrackerColFilters((prev) => ({ ...prev, [key]: Array.isArray(val) ? val : [] }));
  }

  function resetTrackerFilters() {
    setSearchQuery('');
    setTrackerColFilters(EMPTY_TRACKER_FILTERS);
    setOpenTrackerCol(null);
  }

  function setGpCol(key, val) {
    setGpColFilters((prev) => ({ ...prev, [key]: Array.isArray(val) ? val : [] }));
  }

  function resetGpFilters() {
    setGpColFilters(EMPTY_GP_FILTERS);
    setOpenGpCol(null);
  }

  async function loadUnitData() {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(API_URL);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Gagal memuat data unit');
      setPayload(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadGpData(force = false) {
    if (gpPayload && !force) return;
    setGpLoading(true);
    setError('');
    try {
      const sep = API_URL.includes('?') ? '&' : '?';
      const res = await fetch(`${API_URL}${sep}dataset=gp`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Gagal memuat data GP');
      setGpPayload(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setGpLoading(false);
    }
  }

  const isGpTab = activeTab === 'dashboard-gp' || activeTab === 'unit-gp';

  function handleRefresh() {
    setRefreshTick((t) => t + 1);
    loadUnitData();
    if (isGpTab || gpPayload) {
      loadGpData(true);
    }
  }

  useEffect(() => {
    loadUnitData();
  }, []);

  useEffect(() => {
    if (isGpTab) {
      loadGpData(false);
    }
  }, [isGpTab]);

  const records = payload?.records || [];
  const orders = payload?.orders || {};
  const gpRecords = gpPayload?.records || [];

  const dashGpMonths = useMemo(() => {
    const cmpMonth = makeOrderComparator(MONTH_ORDER);
    return Array.from(
      new Set(gpRecords.map((r) => r.month).filter((v) => v && v !== '-'))
    ).sort(cmpMonth);
  }, [gpRecords]);

  useEffect(() => {
    if (dashGpMonths.length > 0 && !dashGpMonths.includes(dashGpMonth)) {
      setDashGpMonth(dashGpMonths[dashGpMonths.length - 1]);
    }
  }, [dashGpMonths, dashGpMonth]);

  const dashEhkSpec = useMemo(() => {
    return getMonthEhkSpec(dashGpMonth, new Date());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashGpMonth, refreshTick]);

  const gpExecutive = useMemo(() => {
    const spvList = Array.from(
      new Set([
        ...DEFAULT_SPV_ORDER,
        ...gpRecords.map((r) => r.spv).filter((v) => v && v !== '-'),
      ])
    );

    const monthLow = String(dashEhkSpec.monthName || '').trim().toLowerCase();

    const buildBoard = (entityFilter) => {
      const rows = spvList.map((spvName, idx) => {
        const spvLow = spvName.toLowerCase();
        const unitSet = new Set();
        let rowCount = 0;
        let target = 0;
        let gpForecast = 0;

        for (const r of gpRecords) {
          if (String(r.spv || '').trim().toLowerCase() !== spvLow) continue;
          if (entityFilter !== 'ALL' && String(r.entitas || '').trim().toUpperCase() !== entityFilter) {
            continue;
          }
          if (String(r.month || '').trim().toLowerCase() !== monthLow) continue;

          const rowCalc = computeGpRowForecast(r, dashEhkSpec);
          target += Number(r.target) || 0;
          gpForecast += rowCalc.gpForecast;
          rowCount++;

          const nopolClean = String(r.nopol || '').trim();
          if (nopolClean && nopolClean !== '-') {
            unitSet.add(nopolClean.toUpperCase());
          }
        }

        const units = unitSet.size > 0 ? unitSet.size : rowCount;
        const avg = units > 0 ? gpForecast / units : 0;
        const pct = target > 0 ? (gpForecast / target) * 100 : 0;

        return {
          no: idx + 1,
          spv: spvName,
          units,
          target,
          avg,
          gpForecast,
          pct,
        };
      });

      const totalUnits = rows.reduce((acc, x) => acc + x.units, 0);
      const totalTarget = rows.reduce((acc, x) => acc + x.target, 0);
      const totalGpForecast = rows.reduce((acc, x) => acc + x.gpForecast, 0);
      const totalAvg = totalUnits > 0 ? totalGpForecast / totalUnits : 0;
      const totalPct = totalTarget > 0 ? (totalGpForecast / totalTarget) * 100 : 0;

      return {
        rows,
        total: {
          units: totalUnits,
          target: totalTarget,
          avg: totalAvg,
          gpForecast: totalGpForecast,
          pct: totalPct,
        },
      };
    };

    return {
      allBoard: buildBoard('ALL'),
      grahaBoard: buildBoard('GRAHA'),
      gamaBoard: buildBoard('GAMA'),
    };
  }, [gpRecords, dashEhkSpec]);

  // --- TRACKER UNIT: Filter Duration pakai kategori < 6 jam, 6 - 12 jam, > 12 jam ---
  const matchesSingleTrackerColumn = useCallback((r, colKey, filterValues) => {
    if (!isFilterActive(filterValues)) return true;
    if (colKey === 'duration') {
      return matchesColumnFilter(getRecordDurationBucket(r), filterValues);
    }
    return matchesColumnFilter(r[colKey], filterValues);
  }, []);

  const trackerColumnOptions = useMemo(() => {
    const cmpSpv = makeOrderComparator(orders.spv || DEFAULT_SPV_ORDER);
    const cmpType = makeOrderComparator(orders.type || DEFAULT_TYPE_ORDER);
    const cmpEnt = makeOrderComparator(orders.entitas || DEFAULT_ENTITAS_ORDER);

    const rowsForColumn = (targetKey) =>
      records.filter((r) => {
        for (const k of TRACKER_FILTER_KEYS) {
          if (k === targetKey) continue;
          if (!matchesSingleTrackerColumn(r, k, trackerColFilters[k])) return false;
        }
        return true;
      });

    const withSelectedValues = (opts, activeValues, cmpFn) => {
      const set = new Set(opts);
      for (const v of activeValues || []) {
        const trimmed = String(v || '').trim();
        if (trimmed && !Array.from(set).some((x) => String(x).toLowerCase() === trimmed.toLowerCase())) {
          set.add(trimmed);
        }
      }
      return cmpFn ? Array.from(set).sort(cmpFn) : Array.from(set);
    };

    const uniqueSorted = (rows, getter, cmp) =>
      Array.from(new Set(rows.map(getter).filter((v) => v && v !== '-'))).sort(cmp);

    const durRows = rowsForColumn('duration');
    const availableBuckets = DURATION_BUCKETS.filter((b) =>
      durRows.some((r) => getRecordDurationBucket(r) === b)
    );

    return {
      entitas: withSelectedValues(uniqueSorted(rowsForColumn('entitas'), (r) => r.entitas, cmpEnt), trackerColFilters.entitas, cmpEnt),
      nopol: withSelectedValues(uniqueSorted(rowsForColumn('nopol'), (r) => r.nopol, (a, b) => a.localeCompare(b)), trackerColFilters.nopol, (a, b) => a.localeCompare(b)),
      driver: withSelectedValues(uniqueSorted(rowsForColumn('driver'), (r) => r.driver, (a, b) => a.localeCompare(b)), trackerColFilters.driver, (a, b) => a.localeCompare(b)),
      spv: withSelectedValues(uniqueSorted(rowsForColumn('spv'), (r) => r.spv, cmpSpv), trackerColFilters.spv, cmpSpv),
      typeSplit: withSelectedValues(uniqueSorted(rowsForColumn('typeSplit'), (r) => r.typeSplit, cmpType), trackerColFilters.typeSplit, cmpType),
      activity: withSelectedValues(uniqueSorted(rowsForColumn('activity'), (r) => r.activity, (a, b) => a.localeCompare(b)), trackerColFilters.activity, (a, b) => a.localeCompare(b)),
      duration: withSelectedValues(availableBuckets, trackerColFilters.duration),
      location: withSelectedValues(uniqueSorted(rowsForColumn('location'), (r) => r.location, (a, b) => a.localeCompare(b)), trackerColFilters.location, (a, b) => a.localeCompare(b)),
    };
  }, [records, orders, trackerColFilters, matchesSingleTrackerColumn]);

  const trackerRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      for (const k of TRACKER_FILTER_KEYS) {
        if (!matchesSingleTrackerColumn(r, k, trackerColFilters[k])) return false;
      }

      if (q) {
        const bucket = getRecordDurationBucket(r);
        const hay = `${r.entitas || ''} ${r.nopol || ''} ${r.driver || ''} ${r.spv || ''} ${r.typeSplit || ''} ${r.activity || ''} ${r.duration || ''} ${bucket} ${r.location || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, searchQuery, trackerColFilters, matchesSingleTrackerColumn]);

  const activeTrackerFilterCount = useMemo(
    () =>
      Object.values(trackerColFilters).filter((v) => isFilterActive(v)).length +
      (searchQuery.trim() ? 1 : 0),
    [trackerColFilters, searchQuery]
  );

  // --- UNIT GP ---
  const computedGpRecords = useMemo(() => {
    const now = new Date();
    return gpRecords.map((r) => {
      const spec = getMonthEhkSpec(r.month, now);
      return {
        ...computeGpRowForecast(r, spec),
        ehkSpec: spec,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpRecords, refreshTick]);

  const matchesSingleGpColumn = useCallback((r, colKey, filterValues) => {
    if (!isFilterActive(filterValues)) return true;

    switch (colKey) {
      case 'quarter':
        return matchesColumnFilter(r.quarter, filterValues);
      case 'month':
        return matchesColumnFilter(r.month, filterValues);
      case 'entitas':
        return matchesColumnFilter(r.entitas, filterValues);
      case 'spv':
        return matchesColumnFilter(r.spv, filterValues);
      case 'typeSplit':
        return matchesColumnFilter(r.typeSplit, filterValues);
      case 'nopol':
        return matchesColumnFilter(r.nopol, filterValues);
      case 'driver':
        return matchesColumnFilter(r.driver, filterValues);
      case 'target':
        return matchesColumnFilter(formatNumber(r.target), filterValues);
      case 'gpForecast':
        return matchesColumnFilter(formatNumber(r.gpForecast), filterValues);
      case 'persentase':
        return matchesColumnFilter(getPctGroup(r.persentase), filterValues);
      case 'jumlahDo':
        return matchesColumnFilter(formatNumber(r.jumlahDo), filterValues);
      default:
        return true;
    }
  }, []);

  const gpColumnOptions = useMemo(() => {
    const cmpSpv = makeOrderComparator(orders.spv || DEFAULT_SPV_ORDER);
    const cmpType = makeOrderComparator(orders.type || DEFAULT_TYPE_ORDER);
    const cmpEnt = makeOrderComparator(orders.entitas || DEFAULT_ENTITAS_ORDER);
    const cmpMonth = makeOrderComparator(MONTH_ORDER);

    const rowsForColumn = (targetKey) =>
      computedGpRecords.filter((r) => {
        for (const k of GP_FILTER_KEYS) {
          if (k === targetKey) continue;
          if (!matchesSingleGpColumn(r, k, gpColFilters[k])) return false;
        }
        return true;
      });

    const withSelectedValues = (opts, activeValues, cmpFn) => {
      const set = new Set(opts);
      for (const v of activeValues || []) {
        const trimmed = String(v || '').trim();
        if (trimmed && !Array.from(set).some((x) => String(x).toLowerCase() === trimmed.toLowerCase())) {
          set.add(trimmed);
        }
      }
      return cmpFn ? Array.from(set).sort(cmpFn) : Array.from(set);
    };

    const uniqueSorted = (rows, getter, cmp) =>
      Array.from(new Set(rows.map(getter).filter((v) => v && v !== '-'))).sort(cmp);

    const uniqueNumSorted = (rows, getter, formatter) =>
      Array.from(new Set(rows.map((r) => formatter(getter(r))))).sort((a, b) =>
        String(a).localeCompare(String(b), undefined, { numeric: true })
      );

    const pctRows = rowsForColumn('persentase');
    const availablePctGroups = PCT_GROUPS.filter((g) =>
      pctRows.some((r) => getPctGroup(r.persentase) === g)
    );

    return {
      quarter: withSelectedValues(
        uniqueSorted(rowsForColumn('quarter'), (r) => r.quarter, (a, b) => a.localeCompare(b)),
        gpColFilters.quarter,
        (a, b) => a.localeCompare(b)
      ),
      month: withSelectedValues(
        uniqueSorted(rowsForColumn('month'), (r) => r.month, cmpMonth),
        gpColFilters.month,
        cmpMonth
      ),
      entitas: withSelectedValues(
        uniqueSorted(rowsForColumn('entitas'), (r) => r.entitas, cmpEnt),
        gpColFilters.entitas,
        cmpEnt
      ),
      spv: withSelectedValues(
        uniqueSorted(rowsForColumn('spv'), (r) => r.spv, cmpSpv),
        gpColFilters.spv,
        cmpSpv
      ),
      typeSplit: withSelectedValues(
        uniqueSorted(rowsForColumn('typeSplit'), (r) => r.typeSplit, cmpType),
        gpColFilters.typeSplit,
        cmpType
      ),
      nopol: withSelectedValues(
        uniqueSorted(rowsForColumn('nopol'), (r) => r.nopol, (a, b) => a.localeCompare(b)),
        gpColFilters.nopol,
        (a, b) => a.localeCompare(b)
      ),
      driver: withSelectedValues(
        uniqueSorted(rowsForColumn('driver'), (r) => r.driver, (a, b) => a.localeCompare(b)),
        gpColFilters.driver,
        (a, b) => a.localeCompare(b)
      ),
      target: withSelectedValues(
        uniqueNumSorted(rowsForColumn('target'), (r) => r.target, formatNumber),
        gpColFilters.target,
        (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })
      ),
      gpForecast: withSelectedValues(
        uniqueNumSorted(rowsForColumn('gpForecast'), (r) => r.gpForecast, formatNumber),
        gpColFilters.gpForecast,
        (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })
      ),
      persentase: withSelectedValues(availablePctGroups, gpColFilters.persentase),
      jumlahDo: withSelectedValues(
        uniqueNumSorted(rowsForColumn('jumlahDo'), (r) => r.jumlahDo, formatNumber),
        gpColFilters.jumlahDo,
        (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })
      ),
    };
  }, [computedGpRecords, gpColFilters, orders, matchesSingleGpColumn]);

  const gpFilteredRows = useMemo(() => {
    return computedGpRecords.filter((r) => {
      for (const k of GP_FILTER_KEYS) {
        if (!matchesSingleGpColumn(r, k, gpColFilters[k])) return false;
      }
      return true;
    });
  }, [computedGpRecords, gpColFilters, matchesSingleGpColumn]);

  const activeGpFilterCount = useMemo(
    () => Object.values(gpColFilters).filter((v) => isFilterActive(v)).length,
    [gpColFilters]
  );

  // Summary Unit GP: Total Target, Total GP Forecast, Persentase, Jumlah Unit ter-filter
  const gpSummary = useMemo(() => {
    let totalTarget = 0;
    let totalGpForecast = 0;
    const uniqueUnits = new Set();

    for (const r of gpFilteredRows) {
      totalTarget += Number(r.target) || 0;
      totalGpForecast += Number(r.gpForecast) || 0;
      const nopolClean = String(r.nopol || '').trim();
      if (nopolClean && nopolClean !== '-') {
        uniqueUnits.add(nopolClean.toUpperCase());
      }
    }

    const jumlahUnit = uniqueUnits.size > 0 ? uniqueUnits.size : gpFilteredRows.length;
    const persentase = totalTarget > 0 ? (totalGpForecast / totalTarget) * 100 : 0;
    return { totalTarget, totalGpForecast, persentase, jumlahUnit };
  }, [gpFilteredRows]);

  // --- DASHBOARD UNIT ---
  const dashboard = useMemo(() => {
    const cmpSpv = makeOrderComparator(orders.spv || DEFAULT_SPV_ORDER);
    const cmpType = makeOrderComparator(orders.type || DEFAULT_TYPE_ORDER);
    const cmpEnt = makeOrderComparator(orders.entitas || DEFAULT_ENTITAS_ORDER);
    const slotDefs = (orders.dashSlots || DEFAULT_SLOTS).map((s, idx) => ({
      ...s,
      accent: DEFAULT_SLOTS[idx]?.accent || 'bg-slate-100 border-slate-200 text-slate-900',
      dot: DEFAULT_SLOTS[idx]?.dot || 'bg-slate-500',
    }));

    const typeTotalMap = new Map();
    const typeEntMap = new Map();
    const spvTypeEntMap = new Map();
    const noDriverMap = new Map();
    const noDriverCapMap = new Map();
    const slotMaps = slotDefs.map(() => new Map());

    let totalArmada = 0;
    let totalGraha = 0;
    let totalGama = 0;
    let totalNoDriver = 0;

    for (const r of records) {
      totalArmada++;
      const entUpper = String(r.entitas || '').toUpperCase();
      if (entUpper === 'GRAHA') totalGraha++;
      else if (entUpper === 'GAMA') totalGama++;

      typeTotalMap.set(r.typeSplit, (typeTotalMap.get(r.typeSplit) || 0) + 1);

      const teKey = `${r.typeSplit}||${r.entitas}`;
      const te = typeEntMap.get(teKey) || { typeSplit: r.typeSplit, entitas: r.entitas, total: 0 };
      te.total++;
      typeEntMap.set(teKey, te);

      const steKey = `${r.spv}||${r.typeSplit}||${r.entitas}`;
      const ste = spvTypeEntMap.get(steKey) || {
        spv: r.spv,
        typeSplit: r.typeSplit,
        entitas: r.entitas,
        total: 0,
      };
      ste.total++;
      spvTypeEntMap.set(steKey, ste);

      if (r.rawPos) {
        const posLow = r.rawPos.toLowerCase();
        const sIdx = slotDefs.findIndex((s) =>
          (s.aliases || []).some((a) => posLow === a || posLow.includes(a))
        );
        if (sIdx !== -1) {
          const sObj = slotMaps[sIdx].get(steKey) || {
            spv: r.spv,
            typeSplit: r.typeSplit,
            entitas: r.entitas,
            total: 0,
          };
          sObj.total++;
          slotMaps[sIdx].set(steKey, sObj);
        }
      }

      if (r.isNoDriver) {
        totalNoDriver++;
        const ndKey = `${r.spv}||${r.typeSplit}||${r.entitas}||${r.posisi}`;
        const nd = noDriverMap.get(ndKey) || {
          spv: r.spv,
          typeSplit: r.typeSplit,
          entitas: r.entitas,
          posisi: r.posisi,
          count: 0,
        };
        nd.count++;
        noDriverMap.set(ndKey, nd);

        const capKey = `${r.spv}||${r.typeSplit}||${r.posisi}`;
        const cap = noDriverCapMap.get(capKey) || {
          spv: r.spv,
          typeSplit: r.typeSplit,
          posisi: r.posisi,
          count: 0,
        };
        cap.count++;
        noDriverCapMap.set(capKey, cap);
      }
    }

    const teSorted = Array.from(typeEntMap.values()).sort(
      (a, b) => cmpType(a.typeSplit, b.typeSplit) || cmpEnt(a.entitas, b.entitas)
    );
    const teGroups = groupRowsWithSubtotal(
      teSorted,
      (x) => x.typeSplit,
      (x) => x.total,
      (x) => x.typeSplit
    );

    const steSorted = Array.from(spvTypeEntMap.values()).sort(
      (a, b) =>
        cmpSpv(a.spv, b.spv) ||
        cmpType(a.typeSplit, b.typeSplit) ||
        cmpEnt(a.entitas, b.entitas)
    );
    const steGroups = groupRowsWithSubtotal(
      steSorted,
      (x) => x.spv,
      (x) => x.total,
      (x) => x.spv
    );

    const ndSorted = Array.from(noDriverMap.values()).sort(
      (a, b) =>
        cmpSpv(a.spv, b.spv) ||
        cmpType(a.typeSplit, b.typeSplit) ||
        cmpEnt(a.entitas, b.entitas) ||
        a.posisi.localeCompare(b.posisi)
    );
    const ndGroups = groupRowsWithSubtotal(
      ndSorted,
      (x) => x.spv,
      (x) => x.count,
      (x) => x.spv
    );

    const slots = slotDefs.map((slot, idx) => {
      const sorted = Array.from(slotMaps[idx].values()).sort(
        (a, b) =>
          cmpSpv(a.spv, b.spv) ||
          cmpType(a.typeSplit, b.typeSplit) ||
          cmpEnt(a.entitas, b.entitas)
      );
      const total = sorted.reduce((acc, x) => acc + x.total, 0);
      const groups = groupRowsWithSubtotal(
        sorted,
        (x) => x.spv,
        (x) => x.total,
        (x) => x.spv
      );
      return { ...slot, total, groups };
    });

    const typeOrder = orders.type || DEFAULT_TYPE_ORDER;
    const allTypes = Array.from(new Set([...typeOrder, ...Array.from(typeTotalMap.keys())]));
    const typeLines = allTypes.map((t) => `• ${t} : ${typeTotalMap.get(t) || 0} Unit`);
    const ndLines = noDriverCapMap.size
      ? Array.from(noDriverCapMap.values())
          .sort((a, b) => cmpSpv(a.spv, b.spv) || cmpType(a.typeSplit, b.typeSplit))
          .map((o) => `• ${o.spv}: ${o.count} Unit (${o.typeSplit} - ${o.posisi})`)
          .join('\n')
      : '• Nihil (Semua unit terisi driver)';

    const waCaption = [
      '*UPDATE MONITORING UNIT BANDUNG*:',
      payload?.captionTimestamp || payload?.serverTime || '',
      '',
      '*1. Summary Unit Bandung:*',
      ...typeLines,
      `*Total Unit : ${totalArmada} Unit*`,
      '',
      `*2. Unit No Driver (${totalNoDriver} Unit):*`,
      ndLines,
      '',
      'Detail lengkap per supervisor dan lokasi terlampir pada gambar. Terima kasih.',
    ].join('\n');

    return {
      totalArmada,
      totalGraha,
      totalGama,
      totalNoDriver,
      teGroups,
      steGroups,
      ndGroups,
      slots,
      waCaption,
    };
  }, [records, orders, payload]);

  async function handleCopyWa() {
    await navigator.clipboard.writeText(dashboard.waCaption);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const navItems = [
    { id: 'dashboard-unit', label: 'Dashboard Unit' },
    { id: 'tracker-unit', label: 'Tracker Unit' },
    { id: 'dashboard-gp', label: 'Dashboard GP' },
    { id: 'unit-gp', label: 'Unit GP' },
  ];

  const serverTimeFromS4 = payload?.serverTime || '-';

  const pageTitle =
    activeTab === 'dashboard-unit'
      ? 'Dashboard Unit Bandung'
      : activeTab === 'tracker-unit'
      ? 'Tracker Unit'
      : activeTab === 'dashboard-gp'
      ? 'Dashboard GP'
      : 'Unit GP';

  const isBusy = isGpTab ? gpLoading : loading;

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-slate-100 text-slate-800 text-sm sm:text-[15px]">
      <header className="lg:hidden flex items-center justify-between bg-[#0f292e] text-white px-4 py-3 sticky top-0 z-30 shadow">
        <div>
          <div className="font-bold text-base leading-tight">Monitoring Unit</div>
          <div className="text-xs text-teal-300">Branch Bandung</div>
        </div>
        <div className="flex items-center gap-2">
          {activeTab === 'dashboard-unit' && (
            <button
              onClick={handleCopyWa}
              className="text-xs sm:text-sm px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 cursor-pointer font-medium"
            >
              {copied ? 'Tersalin!' : 'Copy WA'}
            </button>
          )}
          <button
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="text-xs sm:text-sm px-3 py-1.5 rounded-lg border border-teal-500/70 cursor-pointer"
          >
            {mobileMenuOpen ? 'Tutup' : 'Menu'}
          </button>
        </div>
      </header>

      <aside
        className={`${
          mobileMenuOpen ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-64 bg-[#0f292e] text-slate-100 p-5 flex-col justify-between shrink-0 lg:sticky lg:top-0 lg:h-screen`}
      >
        <div>
          <div className="hidden lg:flex items-center gap-3 mb-8">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center font-bold text-base text-teal-300">
              MB
            </div>
            <div>
              <div className="text-base font-bold tracking-tight">Monitoring Unit</div>
              <div className="text-xs text-teal-300">Branch Bandung • Live Sheets</div>
            </div>
          </div>

          <nav className="space-y-1.5 text-sm sm:text-[15px]">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl font-medium cursor-pointer transition ${
                    isActive
                      ? 'bg-teal-700/90 text-white shadow-sm'
                      : 'text-teal-100/80 hover:bg-teal-900/70 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-6 pt-4 border-t border-teal-800/70 space-y-2.5">
          <div className="text-xs text-teal-300">
            <div>Server Time (S4)</div>
            <div className="text-white text-sm font-semibold mt-0.5">{serverTimeFromS4}</div>
          </div>
          <button
            onClick={handleRefresh}
            className="w-full text-center text-xs sm:text-sm px-3 py-2 rounded-lg bg-teal-800 hover:bg-teal-700 text-white font-medium cursor-pointer transition"
          >
            {isBusy ? 'Memuat Data...' : 'Refresh Data'}
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900">{pageTitle}</h1>
              <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                {isGpTab ? 'Database GP' : 'Database Unit • Branch Bandung'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Server Time (S4): <span className="font-semibold text-slate-700">{serverTimeFromS4}</span>
              {activeTab === 'tracker-unit' && (
                <span className="ml-2 text-slate-600">
                  • Menampilkan <span className="font-semibold text-slate-900">{trackerRows.length}</span> dari {records.length} unit
                </span>
              )}
              {activeTab === 'unit-gp' && (
                <span className="ml-2 text-slate-600">
                  • Menampilkan <span className="font-semibold text-slate-900">{gpFilteredRows.length}</span> dari {gpRecords.length} baris
                </span>
              )}
              {activeTab === 'dashboard-gp' && (
                <span className="ml-2 text-slate-600">
                  • Bulan <span className="font-semibold text-slate-900">{dashEhkSpec.monthName}</span> (EHK {dashEhkSpec.ehk} of {dashEhkSpec.totalDays})
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {activeTab === 'tracker-unit' && activeTrackerFilterCount > 0 && (
              <button
                onClick={resetTrackerFilters}
                className="px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-300 text-xs sm:text-sm font-medium text-amber-900 hover:bg-amber-100 cursor-pointer shadow-xs transition"
              >
                Reset Filter ({activeTrackerFilterCount})
              </button>
            )}
            {activeTab === 'unit-gp' && activeGpFilterCount > 0 && (
              <button
                onClick={resetGpFilters}
                className="px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-300 text-xs sm:text-sm font-medium text-amber-900 hover:bg-amber-100 cursor-pointer shadow-xs transition"
              >
                Reset Filter ({activeGpFilterCount})
              </button>
            )}
            <button
              onClick={handleRefresh}
              className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shadow-xs transition"
            >
              {isBusy ? 'Memuat...' : 'Refresh Data'}
            </button>
            {activeTab === 'dashboard-unit' && (
              <button
                onClick={handleCopyWa}
                className="hidden lg:inline-flex px-3.5 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 cursor-pointer shadow-xs transition"
              >
                {copied ? 'Caption Tersalin!' : 'Copy WA Caption'}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm">
            Error: {error}
          </div>
        )}

        {/* 1. DASHBOARD UNIT */}
        {activeTab === 'dashboard-unit' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <StatCard label="Total Armada" value={dashboard.totalArmada} sub="Branch Bandung" accent="text-slate-900" />
              <StatCard label="Entitas GRAHA" value={dashboard.totalGraha} sub="Unit GRAHA" accent="text-[#0B3D91]" />
              <StatCard label="Entitas GAMA" value={dashboard.totalGama} sub="Unit GAMA" accent="text-[#C65911]" />
              <StatCard
                label="Unit No Driver"
                value={dashboard.totalNoDriver}
                sub={dashboard.totalNoDriver > 0 ? 'Perlu tindak lanjut' : 'Semua terisi'}
                accent={dashboard.totalNoDriver > 0 ? 'text-red-700' : 'text-emerald-700'}
                danger={dashboard.totalNoDriver > 0}
              />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <section className="xl:col-span-5 space-y-5 min-w-0">
                <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">1. Rekap Tipe Unit & Entitas</h2>
                    <span className="text-xs sm:text-sm font-semibold text-slate-500">{dashboard.totalArmada} Unit</span>
                  </div>
                  <GroupedTable
                    headers={['Type Unit', 'Entitas', 'Total']}
                    groups={dashboard.teGroups}
                    subtotalColSpan={2}
                    totalLabel="TOTAL ARMADA"
                    totalValue={dashboard.totalArmada}
                    renderRowCells={(item, idx) => (
                      <>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800 whitespace-nowrap">
                          {idx === 0 ? item.typeSplit : ''}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <EntityBadge value={item.entitas} />
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">
                          {item.total}
                        </td>
                      </>
                    )}
                  />
                </div>

                <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">2. Rekap Supervisor, Tipe & Entitas</h2>
                    <span className="text-xs sm:text-sm font-semibold text-slate-500">{dashboard.totalArmada} Unit</span>
                  </div>
                  <GroupedTable
                    headers={['Supervisor', 'Type Unit', 'Entitas', 'Total']}
                    groups={dashboard.steGroups}
                    subtotalColSpan={3}
                    totalLabel="TOTAL ARMADA"
                    totalValue={dashboard.totalArmada}
                    renderRowCells={(item, idx) => (
                      <>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800 whitespace-nowrap">
                          {idx === 0 ? item.spv : ''}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{item.typeSplit}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <EntityBadge value={item.entitas} />
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">
                          {item.total}
                        </td>
                      </>
                    )}
                  />
                </div>

                <div className="bg-white rounded-xl border border-red-200 shadow-xs overflow-hidden">
                  <div className="px-4 py-3 border-b border-red-100 bg-red-50/60 flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-bold text-red-800">3. Rekap Unit No Driver</h2>
                    <span className="text-xs sm:text-sm font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-800">
                      {dashboard.totalNoDriver} Unit
                    </span>
                  </div>
                  <GroupedTable
                    headers={['Supervisor', 'Type Unit', 'Entitas', 'Location', 'Unit']}
                    groups={dashboard.ndGroups}
                    subtotalColSpan={4}
                    totalLabel="TOTAL NO DRIVER"
                    totalValue={dashboard.totalNoDriver}
                    tone="red"
                    renderRowCells={(item, idx) => (
                      <>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800 whitespace-nowrap">
                          {idx === 0 ? item.spv : ''}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{item.typeSplit}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <EntityBadge value={item.entitas} />
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{item.posisi}</td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-red-700 tabular-nums">
                          {item.count}
                        </td>
                      </>
                    )}
                  />
                </div>
              </section>

              <section className="xl:col-span-7 space-y-4 min-w-0">
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-xs">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    Distribusi Unit per Lokasi Prioritas
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                    Pool Bandung, Pool Delta, Tenjolaya, Cirebon & Tasikmalaya (lengkap dengan subtotal per Supervisor)
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  {[0, 1].map((colIdx) => (
                    <div key={colIdx} className="space-y-4 min-w-0">
                      {dashboard.slots
                        .filter((_, idx) => idx % 2 === colIdx)
                        .map((slot) => (
                          <div
                            key={slot.title}
                            className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden min-w-0"
                          >
                            <div className={`px-4 py-2.5 border-b flex items-center justify-between ${slot.accent}`}>
                              <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                                <span className={`w-2.5 h-2.5 rounded-full ${slot.dot}`} />
                                <span>{slot.title}</span>
                              </div>
                              <span className="text-xs sm:text-sm font-bold px-2.5 py-0.5 rounded-full bg-white/80 text-slate-800 border border-black/10">
                                {slot.total} Unit
                              </span>
                            </div>

                            <GroupedTable
                              headers={['Supervisor', 'Type Unit', 'Entitas', 'Total']}
                              groups={slot.groups}
                              subtotalColSpan={3}
                              totalLabel={`TOTAL ${slot.title.toUpperCase()}`}
                              totalValue={slot.total}
                              renderRowCells={(item, idx) => (
                                <>
                                  <td className="px-3.5 py-2 font-medium text-slate-800 whitespace-nowrap">
                                    {idx === 0 ? item.spv : ''}
                                  </td>
                                  <td className="px-3.5 py-2 text-slate-600 whitespace-nowrap">{item.typeSplit}</td>
                                  <td className="px-3.5 py-2 whitespace-nowrap">
                                    <EntityBadge value={item.entitas} />
                                  </td>
                                  <td className="px-3.5 py-2 text-right font-semibold tabular-nums">
                                    {item.total}
                                  </td>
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

        {/* 2. TRACKER UNIT */}
        {activeTab === 'tracker-unit' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari apapun di tabel (Entitas, Nopol, Driver, Supervisor, Type Unit, Activity, Duration, Location)..."
                className="flex-1 min-w-[240px] border border-slate-300 rounded-lg px-3.5 py-2 text-sm sm:text-[15px] bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-600"
              />
              <button
                onClick={resetTrackerFilters}
                className="px-3.5 py-2 rounded-lg bg-slate-100 border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-200 cursor-pointer transition"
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
                      <ColumnFilterHeader
                        label="Entitas"
                        value={trackerColFilters.entitas}
                        onChange={(v) => setTrackerCol('entitas', v)}
                        options={trackerColumnOptions.entitas}
                        isOpen={openTrackerCol === 'entitas'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'entitas' ? null : 'entitas')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Nopol"
                        value={trackerColFilters.nopol}
                        onChange={(v) => setTrackerCol('nopol', v)}
                        options={trackerColumnOptions.nopol}
                        isOpen={openTrackerCol === 'nopol'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'nopol' ? null : 'nopol')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Driver"
                        value={trackerColFilters.driver}
                        onChange={(v) => setTrackerCol('driver', v)}
                        options={trackerColumnOptions.driver}
                        isOpen={openTrackerCol === 'driver'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'driver' ? null : 'driver')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Supervisor"
                        value={trackerColFilters.spv}
                        onChange={(v) => setTrackerCol('spv', v)}
                        options={trackerColumnOptions.spv}
                        isOpen={openTrackerCol === 'spv'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'spv' ? null : 'spv')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Type Unit"
                        value={trackerColFilters.typeSplit}
                        onChange={(v) => setTrackerCol('typeSplit', v)}
                        options={trackerColumnOptions.typeSplit}
                        isOpen={openTrackerCol === 'typeSplit'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'typeSplit' ? null : 'typeSplit')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Activity"
                        value={trackerColFilters.activity}
                        onChange={(v) => setTrackerCol('activity', v)}
                        options={trackerColumnOptions.activity}
                        isOpen={openTrackerCol === 'activity'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'activity' ? null : 'activity')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Duration"
                        value={trackerColFilters.duration}
                        onChange={(v) => setTrackerCol('duration', v)}
                        options={trackerColumnOptions.duration}
                        isOpen={openTrackerCol === 'duration'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'duration' ? null : 'duration')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Location"
                        value={trackerColFilters.location}
                        onChange={(v) => setTrackerCol('location', v)}
                        options={trackerColumnOptions.location}
                        isOpen={openTrackerCol === 'location'}
                        onToggle={() => setOpenTrackerCol(openTrackerCol === 'location' ? null : 'location')}
                        onClose={() => setOpenTrackerCol(null)}
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trackerRows.length === 0 ? (
                      <tr>
                        <td colSpan="9" className="px-4 py-8 text-center text-slate-400">
                          Tidak ada unit yang cocok dengan pencarian / filter.
                        </td>
                      </tr>
                    ) : (
                      trackerRows.map((r, idx) => (
                        <tr
                          key={idx}
                          className={`transition-colors ${
                            r.isNoDriver
                              ? 'bg-red-50/70 hover:bg-red-100/70'
                              : 'bg-white hover:bg-sky-50/60'
                          }`}
                        >
                          <td className="px-3.5 py-2.5 text-center text-slate-400 tabular-nums whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <EntityBadge value={r.entitas} />
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                            {r.nopol || '-'}
                          </td>
                          <td className={`px-3.5 py-2.5 font-medium whitespace-nowrap ${r.isNoDriver ? 'text-red-700 font-bold' : 'text-slate-900'}`}>
                            {r.driver || '-'}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.spv}</td>
                          <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{r.typeSplit}</td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <ActivityBadge value={r.activity} />
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 tabular-nums whitespace-nowrap">{r.duration || '-'}</td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.location || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 3. DASHBOARD GP */}
        {activeTab === 'dashboard-gp' && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Bulan
                  </label>
                  <select
                    value={dashGpMonth}
                    onChange={(e) => setDashGpMonth(e.target.value)}
                    className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium bg-white text-slate-800"
                  >
                    {(dashGpMonths.length ? dashGpMonths : MONTH_LIST).map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    EHK
                  </span>
                  <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                    {dashEhkSpec.ehk} of {dashEhkSpec.totalDays}
                  </span>
                  <span className="text-xs text-slate-500">
                    ({dashEhkSpec.modeLabel})
                  </span>
                </div>
              </div>

              <div className="text-xs sm:text-sm text-slate-500">
                Rumus: <strong className="text-slate-700">GP Forecast</strong> = (GP MTD / {dashEhkSpec.ehk}) × {dashEhkSpec.totalDays} • <strong className="text-slate-700">Avg</strong> = GP Forecast / Unit • <strong className="text-slate-700">%</strong> = GP Forecast / Target
              </div>
            </div>

            {gpLoading && gpRecords.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400">
                Memuat data Dashboard GP...
              </div>
            ) : (
              <div className="space-y-5">
                <GpEntitySection
                  title="ALL UNIT"
                  tagStyle="bg-amber-300 text-slate-950"
                  bannerStyle="bg-amber-50/50"
                  ehkSpec={dashEhkSpec}
                  board={gpExecutive.allBoard}
                />

                <GpEntitySection
                  title="GRAHA"
                  tagStyle="bg-[#0B3D91] text-white"
                  bannerStyle="bg-blue-50/40"
                  ehkSpec={dashEhkSpec}
                  board={gpExecutive.grahaBoard}
                />

                <GpEntitySection
                  title="GAMA"
                  tagStyle="bg-[#C65911] text-white"
                  bannerStyle="bg-orange-50/40"
                  ehkSpec={dashEhkSpec}
                  board={gpExecutive.gamaBoard}
                />
              </div>
            )}
          </div>
        )}

        {/* 4. UNIT GP */}
        {activeTab === 'unit-gp' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              <StatCard
                label="Total Target"
                value={formatNumber(gpSummary.totalTarget)}
                sub={`${gpFilteredRows.length} baris terpilih`}
                accent="text-slate-900"
              />
              <StatCard
                label="Total GP Forecast"
                value={formatNumber(gpSummary.totalGpForecast)}
                sub="Akumulasi (GP MTD / EHK) × Hari"
                accent="text-teal-800"
              />
              <StatCard
                label="Persentase"
                value={formatPercent(gpSummary.persentase, 0)}
                sub="Total GP Forecast / Total Target"
                accent={gpSummary.persentase >= 100 ? 'text-emerald-700' : 'text-amber-700'}
              />
              <StatCard
                label="Jumlah Unit"
                value={formatNumber(gpSummary.jumlahUnit)}
                sub="Unit ter-filter"
                accent="text-slate-800"
              />
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs sm:text-sm text-left">
                  <thead className="bg-slate-800 text-white">
                    <tr>
                      <th className="px-3.5 py-3 font-semibold whitespace-nowrap text-center w-12">No</th>
                      <ColumnFilterHeader
                        label="Quarter"
                        value={gpColFilters.quarter}
                        onChange={(v) => setGpCol('quarter', v)}
                        options={gpColumnOptions.quarter}
                        isOpen={openGpCol === 'quarter'}
                        onToggle={() => setOpenGpCol(openGpCol === 'quarter' ? null : 'quarter')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Month"
                        value={gpColFilters.month}
                        onChange={(v) => setGpCol('month', v)}
                        options={gpColumnOptions.month}
                        isOpen={openGpCol === 'month'}
                        onToggle={() => setOpenGpCol(openGpCol === 'month' ? null : 'month')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Entitas"
                        value={gpColFilters.entitas}
                        onChange={(v) => setGpCol('entitas', v)}
                        options={gpColumnOptions.entitas}
                        isOpen={openGpCol === 'entitas'}
                        onToggle={() => setOpenGpCol(openGpCol === 'entitas' ? null : 'entitas')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Supervisor"
                        value={gpColFilters.spv}
                        onChange={(v) => setGpCol('spv', v)}
                        options={gpColumnOptions.spv}
                        isOpen={openGpCol === 'spv'}
                        onToggle={() => setOpenGpCol(openGpCol === 'spv' ? null : 'spv')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Type Unit"
                        value={gpColFilters.typeSplit}
                        onChange={(v) => setGpCol('typeSplit', v)}
                        options={gpColumnOptions.typeSplit}
                        isOpen={openGpCol === 'typeSplit'}
                        onToggle={() => setOpenGpCol(openGpCol === 'typeSplit' ? null : 'typeSplit')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Nopol"
                        value={gpColFilters.nopol}
                        onChange={(v) => setGpCol('nopol', v)}
                        options={gpColumnOptions.nopol}
                        isOpen={openGpCol === 'nopol'}
                        onToggle={() => setOpenGpCol(openGpCol === 'nopol' ? null : 'nopol')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Driver"
                        value={gpColFilters.driver}
                        onChange={(v) => setGpCol('driver', v)}
                        options={gpColumnOptions.driver}
                        isOpen={openGpCol === 'driver'}
                        onToggle={() => setOpenGpCol(openGpCol === 'driver' ? null : 'driver')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Target"
                        align="right"
                        value={gpColFilters.target}
                        onChange={(v) => setGpCol('target', v)}
                        options={gpColumnOptions.target}
                        isOpen={openGpCol === 'target'}
                        onToggle={() => setOpenGpCol(openGpCol === 'target' ? null : 'target')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="GP Forecast"
                        align="right"
                        value={gpColFilters.gpForecast}
                        onChange={(v) => setGpCol('gpForecast', v)}
                        options={gpColumnOptions.gpForecast}
                        isOpen={openGpCol === 'gpForecast'}
                        onToggle={() => setOpenGpCol(openGpCol === 'gpForecast' ? null : 'gpForecast')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Persentase"
                        align="right"
                        value={gpColFilters.persentase}
                        onChange={(v) => setGpCol('persentase', v)}
                        options={gpColumnOptions.persentase}
                        isOpen={openGpCol === 'persentase'}
                        onToggle={() => setOpenGpCol(openGpCol === 'persentase' ? null : 'persentase')}
                        onClose={() => setOpenGpCol(null)}
                      />
                      <ColumnFilterHeader
                        label="Jumlah DO"
                        align="right"
                        value={gpColFilters.jumlahDo}
                        onChange={(v) => setGpCol('jumlahDo', v)}
                        options={gpColumnOptions.jumlahDo}
                        isOpen={openGpCol === 'jumlahDo'}
                        onToggle={() => setOpenGpCol(openGpCol === 'jumlahDo' ? null : 'jumlahDo')}
                        onClose={() => setOpenGpCol(null)}
                      />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gpFilteredRows.length === 0 ? (
                      <tr>
                        <td colSpan="12" className="px-4 py-8 text-center text-slate-400">
                          {gpLoading ? 'Memuat data GP...' : 'Tidak ada data GP yang cocok dengan filter.'}
                        </td>
                      </tr>
                    ) : (
                      gpFilteredRows.map((r, idx) => (
                        <tr key={idx} className="bg-white hover:bg-sky-50/60 transition-colors">
                          <td className="px-3.5 py-2.5 text-center text-slate-400 tabular-nums whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.quarter}</td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.month}</td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <EntityBadge value={r.entitas} />
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{r.spv}</td>
                          <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{r.typeSplit}</td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                            {r.nopol}
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                            {r.driver}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-slate-700 tabular-nums whitespace-nowrap">
                            {formatNumber(r.target)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatNumber(r.gpForecast)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">
                            <span className={r.persentase >= 100 ? 'text-emerald-700' : 'text-amber-700'}>
                              {formatPercent(r.persentase, 0)}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-slate-700 tabular-nums whitespace-nowrap">
                            {formatNumber(r.jumlahDo)}
                          </td>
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

function StatCard({ label, value, sub, accent, danger = false }) {
  return (
    <div
      className={`rounded-xl border p-4 shadow-xs ${
        danger ? 'bg-red-50/70 border-red-200' : 'bg-white border-slate-200'
      }`}
    >
      <div className="text-xs sm:text-sm font-medium text-slate-500">{label}</div>
      <div className={`text-xl sm:text-2xl font-bold mt-1 tabular-nums ${accent}`}>
        {value}
      </div>
      <div className="text-xs text-slate-400 mt-1">{sub}</div>
    </div>
  );
}