// Export to a spreadsheet (D7, improvements 17 Dec 2026): CSV of the harvests, the hours, the purchases and the costs of a
// period, for the accountant and the franchisor.
//
//   exportCsv(filename, rows, columns) → number of rows written
//     rows: array of objects. columns: array of keys, or { key, label?, type?, get? } with type 'date' | 'datetime' |
//     'number' | 'text' (default: guessed). The file is UTF-8 with a byte-order mark (Excel opens it right), comma-separated,
//     CRLF lines, quotes doubled; dates are YYYY-MM-DD (a datetime: YYYY-MM-DD HH:mm on the farm's clock); numbers carry a
//     dot and no thousands sign; a text that starts with = + - @ is led by an apostrophe so a spreadsheet never runs it.
//   exportHarvests(farm, from, to), exportHours(farm, from, to), exportPurchases(farm, from, to), exportCosts(farm, from, to)
//     from, to: 'YYYY-MM-DD'. Each reads what its page reads (harvest_overview, labour_hours, purchasing, money) with the
//     person's own rights, and downloads a file named like farm-harvests-2026-12-01-to-2026-12-17.csv.
import { rpc } from './api.js';
import { farmLocal, toast, ymd } from './ui.js';

const pad = n => String(n).padStart(2, '0');
const isNum = v => typeof v === 'number' && Number.isFinite(v);

function cell(v, type) {
  if (v == null || v === '') return '';
  let num = false;
  if (v instanceof Date) v = type === 'datetime' ? `${ymd(v)} ${pad(v.getHours())}:${pad(v.getMinutes())}` : ymd(v);
  else if (type === 'datetime' && typeof v === 'string' && v.includes('T')) v = farmLocal(v).replace('T', ' ');
  else if (type === 'date' && typeof v === 'string') v = v.slice(0, 10);
  else if (type === 'number' || isNum(v)) { const n = Number(v); if (!Number.isFinite(n)) return ''; v = String(n); num = true; }   // String() adds no thousands sign and no comma
  else if (typeof v === 'boolean') v = v ? 'yes' : 'no';
  else if (typeof v === 'object') v = JSON.stringify(v);
  v = String(v);
  if (!num && /^[=+\-@\t\r]/.test(v)) v = "'" + v;
  return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

export function csvText(rows, columns) {
  const cols = columns.map(c => typeof c === 'string' ? { key: c, label: c } : { label: c.key, ...c });
  const lines = [cols.map(c => cell(c.label ?? c.key, 'text')).join(',')];
  (rows || []).forEach(r => lines.push(cols.map(c => cell(c.get ? c.get(r) : r[c.key], c.type)).join(',')));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function exportCsv(filename, rows, columns) {
  const text = csvText(rows, columns);
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = /\.csv$/i.test(filename) ? filename : filename + '.csv';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return (rows || []).length;
}

const slug = s => String(s || 'farm').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'farm';
const name = (farm, what, from, to) => `${slug(farm?.name)}-${what}-${from}-to-${to}.csv`;
const done = (n, what) => { toast(n ? `${n} ${what} exported` : `No ${what} in this period`, n ? 'ok' : ''); return n; };
const inRange = (d, from, to) => { const s = String(d || '').slice(0, 10); return s >= from && s <= to; };

// every cut of the period (the function sends at most the newest 400: the page says the same)
export async function exportHarvests(farm, from, to) {
  const d = await rpc('harvest_overview', { p_farm: farm.id, p_from: from, p_to: to });
  const rows = (d?.cuts || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const n = exportCsv(name(farm, 'harvests', from, to), rows, [
    { key: 'date', label: 'Date', type: 'date' }, { key: 'crop', label: 'Crop' }, { key: 'batch', label: 'Batch' },
    { key: 'position', label: 'Position' }, { key: 'system', label: 'System' }, { key: 'cut', label: 'Cut', type: 'number' },
    { key: 'kg', label: 'Quantity', type: 'number' }, { key: 'unit', label: 'Unit' }, { key: 'grade', label: 'Grade' },
    { key: 'destination', label: 'Destination' }, { key: 'waste_kg', label: 'Waste', type: 'number' },
    { key: 'waste_reason', label: 'Waste reason' }, { key: 'who', label: 'Recorded by' }]);
  if (rows.length >= 400) toast('The newest 400 cuts only — choose a shorter period for the rest', 'warn');
  return done(n, 'cuts');
}

// the clock record: one row per time entry (the cost column only for those who may see what an hour costs)
export async function exportHours(farm, from, to) {
  const d = await rpc('labour_hours', { p_farm: farm.id, p_from: from, p_to: to });
  const rate = new Map((d?.people || []).map(p => [p.worker_id, p.hourly_cost]));
  const rows = (d?.entries || []).slice().reverse().map(e => ({ ...e, hours: e.minutes == null ? null : Math.round(Number(e.minutes) / 6) / 10,
    cost: rate.get(e.worker_id) != null && e.minutes != null ? Math.round(Number(e.minutes) / 60 * Number(rate.get(e.worker_id)) * 100) / 100 : null }));
  const cols = [{ key: 'name', label: 'Person' }, { key: 'clock_in', label: 'In', type: 'datetime' }, { key: 'clock_out', label: 'Out', type: 'datetime' },
    { key: 'hours', label: 'Hours', type: 'number' }, { key: 'source', label: 'From' }, { key: 'note', label: 'Note' }];
  if (rows.some(r => r.cost != null)) cols.push({ key: 'cost', label: `Cost (${d?.currency || farm?.currency || ''})`.replace(' ()', ''), type: 'number' });
  return done(exportCsv(name(farm, 'hours', from, to), rows, cols), 'time entries');
}

// the purchase order lines the page holds: the open orders and those of the last 30 days, kept to the period by their date
export async function exportPurchases(farm, from, to) {
  const d = await rpc('purchasing', { p_farm: farm.id });
  const rows = [];
  (d?.orders || []).filter(o => inRange(o.created_at, from, to)).forEach(o => (o.lines || []).forEach(l => rows.push({
    number: o.number, status: o.status, supplier: o.supplier, reference: o.reference, created: o.created_at, expected: o.expected_delivery,
    item: l.item, code: l.code, unit: l.unit, qty: l.qty, unit_cost: l.unit_cost, cost: l.cost, received: l.received_at })));
  return done(exportCsv(name(farm, 'purchases', from, to), rows, [
    { key: 'number', label: 'Order' }, { key: 'status', label: 'Status' }, { key: 'supplier', label: 'Supplier' }, { key: 'reference', label: 'Reference' },
    { key: 'created', label: 'Created', type: 'date' }, { key: 'expected', label: 'Expected', type: 'date' }, { key: 'item', label: 'Item' },
    { key: 'code', label: 'Code' }, { key: 'unit', label: 'Unit' }, { key: 'qty', label: 'Quantity', type: 'number' },
    { key: 'unit_cost', label: 'Unit cost', type: 'number' }, { key: 'cost', label: 'Line cost', type: 'number' }, { key: 'received', label: 'Received', type: 'date' }]), 'order lines');
}

// the cost entries of Office › Money for the period
export async function exportCosts(farm, from, to) {
  const d = await rpc('money', { p_farm: farm.id, p_from: from, p_to: to });
  const rows = (d?.entries || []).slice().sort((a, b) => String(a.day).localeCompare(String(b.day)));
  return done(exportCsv(name(farm, 'costs', from, to), rows, [
    { key: 'day', label: 'Date', type: 'date' }, { key: 'category', label: 'Category' }, { key: 'kind', label: 'Kind' },
    { key: 'amount', label: `Amount (${d?.currency || farm?.currency || ''})`.replace(' ()', ''), type: 'number' }, { key: 'description', label: 'Description' },
    { key: 'supplier', label: 'Supplier' }, { key: 'batch', label: 'Batch' }, { key: 'source', label: 'Source' }]), 'cost entries');
}
