const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export const MONTHS_SHORT_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const numberFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const decimalFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

export function formatNumber(value) {
  const n = Number(value);
  return numberFormatter.format(Number.isFinite(n) ? n : 0);
}

export function formatRupiah(value) {
  const n = Number(value) || 0;
  const sign = n < 0 ? '-' : '';
  return `${sign}Rp ${numberFormatter.format(Math.abs(Math.round(n)))}`;
}

export function formatCompactNumber(value) {
  const n = Math.abs(Number(value) || 0);
  const sign = Number(value) < 0 ? '-' : '';
  if (n >= 1e12) return `${sign}${decimalFormatter.format(n / 1e12).replace(',0', '')} T`;
  if (n >= 1e9) return `${sign}${decimalFormatter.format(n / 1e9).replace(',0', '')} M`;
  if (n >= 1e6) return `${sign}${decimalFormatter.format(n / 1e6).replace(',0', '')} jt`;
  if (n >= 1e3) return `${sign}${decimalFormatter.format(n / 1e3).replace(',0', '')} rb`;
  return `${sign}${numberFormatter.format(n)}`;
}

export function formatRupiahShort(value) {
  const n = Number(value) || 0;
  return `${n < 0 ? '-' : ''}Rp ${formatCompactNumber(Math.abs(n))}`;
}

export function toISODate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export function fromISODate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function startOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date, delta) {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

export function monthKey(value = new Date()) {
  if (typeof value === 'string') return value.slice(0, 7);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
}

export function isSameMonth(a, b) {
  return monthKey(a) === monthKey(b);
}

export function daysInMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

export function formatMonthYear(date) {
  return `${MONTHS_ID[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatMonthShort(date) {
  return `${MONTHS_ID[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatFullDate(iso) {
  const d = fromISODate(iso);
  return `${DAYS_ID[d.getDay()]}, ${d.getDate()} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatShortDate(iso, { year = true } = {}) {
  const d = fromISODate(iso);
  return `${d.getDate()} ${MONTHS_SHORT_ID[d.getMonth()]}${year ? ` ${d.getFullYear()}` : ''}`;
}

export function formatDayDate(date = new Date(), { year = false } = {}) {
  return `${DAYS_ID[date.getDay()]}, ${date.getDate()} ${MONTHS_ID[date.getMonth()]}${year ? ` ${date.getFullYear()}` : ''}`;
}

export function formatTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '--.--';
  return `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
}

export function dateGroupLabel(iso, now = new Date()) {
  const today = toISODate(now);
  if (iso === today) return 'Hari ini';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (iso === toISODate(yesterday)) return 'Kemarin';
  const sameYear = fromISODate(iso).getFullYear() === now.getFullYear();
  return formatShortDate(iso, { year: !sameYear });
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatInputNumber(digits) {
  const clean = String(digits ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return clean ? numberFormatter.format(Number(clean)) : '';
}

export function digitsToNumber(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

export function greetingForHour(hour = new Date().getHours()) {
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

export function percentage(part, total) {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}
