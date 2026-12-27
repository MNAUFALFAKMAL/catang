import {
  formatRupiah,
  formatRupiahShort,
  formatInputNumber,
  digitsToNumber,
  formatMonthYear,
  formatFullDate,
  formatShortDate,
  formatDayDate,
  formatTime,
  dateGroupLabel,
  formatDuration,
  toISODate,
  isValidISODate,
  fromISODate,
  startOfMonth,
  addMonths,
  monthKey,
  isSameMonth,
  daysInMonth,
  greetingForHour,
  MONTHS_SHORT_ID,
} from './format.js';
import {
  categoriesFor,
  getCategory,
  isCategoryOfType,
  WALLETS,
  getWallet,
  isWalletId,
  FUEL_TYPES,
  getFuelType,
} from './categories.js';
import { parseVoiceInput } from './parser.js';
import {
  getAllTransactions,
  putTransaction,
  putTransactions,
  deleteTransaction,
  deleteTransactions,
  getSetting,
  setSetting,
  clearAllData,
} from './store.js';
import { VoiceCapture, speechSupported } from './voice.js';

const APP_VERSION = '1.0.0';
const DEFAULT_BUDGET = 5000000;
const BUDGET_PRESETS = [1000000, 2000000, 3000000, 5000000];
const VIEWS = ['home', 'transaksi', 'laporan', 'atur'];
const FILTERS = [
  { id: 'all', label: 'Semua' },
  { id: 'expense', label: 'Pengeluaran' },
  { id: 'income', label: 'Pemasukan' },
  { id: 'voice', label: 'Lewat suara' },
];
const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const WALLET_IDS = WALLETS.map((wallet) => wallet.id);
const DRAFT_TYPES = [
  { id: 'expense', label: 'Keluar', aria: 'Pengeluaran' },
  { id: 'income', label: 'Masuk', aria: 'Pemasukan' },
  { id: 'transfer', label: 'Pindah', aria: 'Pindah saldo antar dompet' },
];
const QUICK_NOTES = {
  expense: ['Bensin', 'Makan siang', 'Beli kopi', 'Parkir'],
  income: ['Ngojek', 'Ngojek pagi', 'Bonus', 'Insentif'],
  transfer: ['Tarik tunai', 'Top up dompet', 'Tukar saldo', 'Pindah saldo'],
};
const VOICE_EXAMPLES = [
  'Ngojek 5 ribu masuk gopay',
  'Bensin 35 ribu cash',
  'Ngojek 10 ribu masuk dana',
];
const MAX_RECORDING_SECONDS = 45;
const SHEET_CLOSE_MS = 220;

const state = {
  view: 'home',
  month: startOfMonth(new Date()),
  txns: [],
  settings: {
    onboarded: false,
    budget: DEFAULT_BUDGET,
    dailyTarget: 0,
    dataMode: null,
    openingBalances: { cash: 0, gopay: 0, dana: 0 },
  },
  filter: { query: '', type: 'all', wallet: 'all' },
  reportMode: 'expense',
  sheet: null,
  sheetHideTimer: null,
  lastFocused: null,
  toastTimer: null,
  toastHideTimer: null,
  toastAction: null,
  deferredPrompt: null,
  onboardingBusy: false,
  voice: null,
  voiceBusy: false,
  voiceTimer: null,
};

const els = {
  views: [...document.querySelectorAll('.view')],
  tabbar: document.querySelector('.tabbar'),
  appScroll: document.getElementById('appScroll'),
  sheetLayer: document.getElementById('sheetLayer'),
  sheet: document.getElementById('sheet'),
  toast: document.getElementById('toast'),
  onboarding: document.getElementById('onboarding'),
  confirmDialog: document.getElementById('confirmDialog'),
  importFile: document.getElementById('importFile'),
  homeDate: document.getElementById('homeDate'),
  homeTitle: document.getElementById('homeTitle'),
  sampleBanner: document.getElementById('sampleBanner'),
  homeHero: document.getElementById('homeHero'),
  homeWallets: document.getElementById('homeWallets'),
  homeBudget: document.getElementById('homeBudget'),
  homeDailyTarget: document.getElementById('homeDailyTarget'),
  homeRecent: document.getElementById('homeRecent'),
  txnSearch: document.getElementById('txnSearch'),
  txnSearchClear: document.getElementById('txnSearchClear'),
  txnFilters: document.getElementById('txnFilters'),
  txnWalletFilters: document.getElementById('txnWalletFilters'),
  txnSummary: document.getElementById('txnSummary'),
  txnList: document.getElementById('txnList'),
  reportHero: document.getElementById('reportHero'),
  reportBody: document.getElementById('reportBody'),
  settingsBody: document.getElementById('settingsBody'),
};

// __HELPERS__

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}

function uid(prefix = 'tx') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function atCurrentMonth() {
  return monthKey(state.month) >= monthKey(new Date());
}

function monthTxns(month = state.month, list = state.txns) {
  const key = monthKey(month);
  return list.filter((tx) => monthKey(tx.date) === key);
}

function totalsOf(list) {
  let income = 0;
  let expense = 0;
  for (const tx of list) {
    if (tx.type === 'income') income += Number(tx.amount) || 0;
    else if (tx.type === 'expense') expense += Number(tx.amount) || 0;
  }
  return { income, expense, net: income - expense, count: list.length };
}

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function emptyOpening() {
  return Object.fromEntries(WALLET_IDS.map((id) => [id, 0]));
}

function normalizeOpening(raw) {
  const result = emptyOpening();
  if (raw && typeof raw === 'object') {
    for (const id of WALLET_IDS) {
      const value = Math.round(Number(raw[id]) || 0);
      result[id] = Number.isFinite(value) ? value : 0;
    }
  }
  return result;
}

function walletBalances(list = state.txns, opening = state.settings.openingBalances) {
  const balances = { ...emptyOpening(), ...normalizeOpening(opening) };
  for (const tx of list) {
    const amount = Number(tx.amount) || 0;
    if (tx.type === 'income' && isWalletId(tx.wallet)) balances[tx.wallet] += amount;
    else if (tx.type === 'expense' && isWalletId(tx.wallet)) balances[tx.wallet] -= amount;
    else if (tx.type === 'transfer') {
      if (isWalletId(tx.fromWallet)) balances[tx.fromWallet] -= amount;
      if (isWalletId(tx.toWallet)) balances[tx.toWallet] += amount;
    }
  }
  return balances;
}

function totalWalletBalance() {
  const balances = walletBalances();
  return WALLET_IDS.reduce((sum, id) => sum + balances[id], 0);
}

function walletLabel(id) {
  return getWallet(id).label;
}

function walletSummary(tx) {
  if (tx.type === 'transfer') return `${walletLabel(tx.fromWallet)} ke ${walletLabel(tx.toWallet)}`;
  return walletLabel(tx.wallet);
}

function ensureTxShape(raw) {
  const tx = { ...raw };
  if (tx.type === 'transfer') {
    tx.category = 'transfer';
    tx.wallet = null;
    if (!isWalletId(tx.fromWallet)) tx.fromWallet = 'gopay';
    if (!isWalletId(tx.toWallet) || tx.toWallet === tx.fromWallet) {
      tx.toWallet = tx.fromWallet === 'cash' ? 'gopay' : 'cash';
    }
  } else {
    tx.type = tx.type === 'income' ? 'income' : 'expense';
    if (!isWalletId(tx.wallet)) tx.wallet = tx.type === 'income' ? 'gopay' : 'cash';
    if (tx.category === 'transport') tx.category = 'bensin';
    if (!isCategoryOfType(tx.category, tx.type)) {
      tx.category = tx.type === 'income' ? 'other-income' : 'other-expense';
    }
    tx.fromWallet = null;
    tx.toWallet = null;
  }
  tx.amount = Math.max(0, Math.round(Number(tx.amount) || 0));
  tx.note = String(tx.note || '');
  return tx;
}

function sortTxns(list) {
  return [...list].sort((a, b) => {
    const byDate = String(b.date).localeCompare(String(a.date));
    if (byDate !== 0) return byDate;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

function categoryOf(tx) {
  return getCategory(tx.category, tx.type);
}

function amountWithSign(tx) {
  if (tx.type === 'transfer') return formatRupiah(tx.amount);
  return `${tx.type === 'income' ? '+' : '-'}${formatRupiah(tx.amount)}`;
}

function plainAmountText(value) {
  return formatRupiah(value).replace('Rp ', '');
}

function sourceBadges(tx) {
  const parts = [];
  if (tx.source === 'voice') {
    parts.push(`<span class="badge badge-voice">${icon('mic')}Voice</span>`);
  }
  if (tx.sample) parts.push('<span class="badge badge-sample">Contoh</span>');
  return parts.join('');
}

function emptyIllustration() {
  return `
    <svg class="empty-art" viewBox="0 0 168 124" role="img" aria-label="Ilustrasi struk dan gelombang suara">
      <rect x="52" y="12" width="82" height="100" rx="8" fill="#fff" stroke="#0f0d0a" stroke-width="3"/>
      <path d="M52 112h82l-8 8H60z" fill="#fff" stroke="#0f0d0a" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="70" cy="30" r="7" fill="#ffc900" stroke="#0f0d0a" stroke-width="2.5"/>
      <path d="M82 28h36M82 37h22" stroke="#0f0d0a" stroke-width="3" stroke-linecap="round"/>
      <path d="M66 56h54M66 68h38M66 80h46" stroke="#0f0d0a" stroke-width="3" stroke-linecap="round" opacity=".35"/>
      <path d="M116 84h18" stroke="#dc341e" stroke-width="5" stroke-linecap="round"/>
      <circle cx="32" cy="62" r="20" fill="#1e40c9" stroke="#0f0d0a" stroke-width="3"/>
      <rect x="27" y="50" width="10" height="17" rx="5" fill="#ffc900" stroke="#0f0d0a" stroke-width="2.5"/>
      <path d="M21 62v2a11 11 0 0 0 22 0v-2M32 75v6M26 81h12" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M140 38l4 8 8 4-8 4-4 8-4-8-8-4 8-4z" fill="#dc341e" stroke="#0f0d0a" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M24 96c6-3 10 3 16 0s10 3 16 0" fill="none" stroke="#ffc900" stroke-width="5" stroke-linecap="round"/>
    </svg>`;
}

function trapFocus(event, container) {
  if (event.key !== 'Tab' || !container) return;
  const focusables = [...container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function monthLabel(date) {
  return formatMonthYear(date);
}

function shiftMonth(delta) {
  if (delta > 0 && atCurrentMonth()) return;
  state.month = addMonths(state.month, delta);
  render();
}


// __DATA__

async function loadData() {
  const [txns, onboarded, budget, dailyTarget, dataMode, opening] = await Promise.all([
    getAllTransactions(),
    getSetting('onboarded', false),
    getSetting('budget', null),
    getSetting('dailyTarget', 0),
    getSetting('dataMode', null),
    getSetting('openingBalances', null),
  ]);
  state.txns = (txns || []).filter((tx) => tx && typeof tx === 'object' && tx.id).map(ensureTxShape);
  await stripLegacyAudio(state.txns);
  const numericBudget = budget === null || budget === undefined ? DEFAULT_BUDGET : Number(budget);
  const numericTarget = Number(dailyTarget);
  state.settings = {
    onboarded: Boolean(onboarded),
    budget: Number.isFinite(numericBudget) ? Math.max(0, Math.round(numericBudget)) : DEFAULT_BUDGET,
    dailyTarget: Number.isFinite(numericTarget) ? Math.max(0, Math.round(numericTarget)) : 0,
    dataMode: dataMode === 'sample' || dataMode === 'real' ? dataMode : null,
    openingBalances: normalizeOpening(opening),
  };
}

async function saveSettings(patch) {
  Object.assign(state.settings, patch);
  const entries = Object.entries(patch);
  for (const [key, value] of entries) {
    await setSetting(key, value);
  }
}

async function stripLegacyAudio(txns) {
  const legacy = txns.filter((tx) => tx.audioBlob);
  if (!legacy.length) return;
  await Promise.all(legacy.map((tx) => {
    tx.audioBlob = null;
    tx.audioMime = '';
    tx.audioDuration = 0;
    return putTransaction(tx);
  }));
}

function sampleTransaction({ id, type, amount, category, note, date, time, source = 'manual', transcript = '', wallet = null, fromWallet = null, toWallet = null }) {
  const createdAt = `${date}T${time}:00`;
  return {
    id: `sample-${id}`,
    type,
    amount,
    category,
    note,
    wallet: type === 'transfer' ? null : wallet,
    fromWallet: type === 'transfer' ? fromWallet : null,
    toWallet: type === 'transfer' ? toWallet : null,
    date,
    createdAt,
    updatedAt: createdAt,
    source,
    transcript,
    sample: true,
  };
}

function buildSampleTransactions() {
  const now = new Date();
  const today = now.getDate();
  const currentDate = (offset) => toISODate(new Date(now.getFullYear(), now.getMonth(), Math.max(1, today - offset)));
  const previousDate = (day) => toISODate(new Date(now.getFullYear(), now.getMonth() - 1, Math.min(day, 28)));
  const items = [];

  const cur = (cfg) => items.push(sampleTransaction({ ...cfg, date: currentDate(cfg.offset) }));
  const prev = (cfg) => items.push(sampleTransaction({ ...cfg, date: previousDate(cfg.day) }));

  cur({ id: 'c01', offset: 0, time: '05:40', type: 'income', amount: 85000, category: 'ojek', note: 'Ngojek pagi', wallet: 'gopay', source: 'voice', transcript: 'Ngojek pagi delapan puluh lima ribu masuk gopay' });
  cur({ id: 'c02', offset: 0, time: '09:15', type: 'expense', amount: 20000, category: 'transport', note: 'Bensin', wallet: 'cash', source: 'voice', transcript: 'Bensin dua puluh ribu cash' });
  cur({ id: 'c03', offset: 0, time: '12:20', type: 'expense', amount: 18000, category: 'food', note: 'Makan siang', wallet: 'cash' });
  cur({ id: 'c04', offset: 0, time: '15:10', type: 'income', amount: 62000, category: 'ojek', note: 'Ngojek siang', wallet: 'gopay' });
  cur({ id: 'c05', offset: 0, time: '19:40', type: 'expense', amount: 12000, category: 'food', note: 'Beli kopi', wallet: 'cash' });
  cur({ id: 'c06', offset: 1, time: '06:05', type: 'expense', amount: 25000, category: 'transport', note: 'Bensin', wallet: 'cash', source: 'voice', transcript: 'Isi bensin dua puluh lima ribu cash' });
  cur({ id: 'c07', offset: 1, time: '10:30', type: 'income', amount: 105000, category: 'ojek', note: 'Ngojek pagi', wallet: 'gopay' });
  cur({ id: 'c08', offset: 1, time: '14:00', type: 'income', amount: 45000, category: 'ojek', note: 'Ngojek', wallet: 'gopay', source: 'voice', transcript: 'Ngojek empat puluh lima ribu masuk gopay' });
  cur({ id: 'c09', offset: 1, time: '21:00', type: 'transfer', amount: 100000, category: 'transfer', note: 'Tarik tunai', wallet: null, fromWallet: 'gopay', toWallet: 'cash', source: 'voice', transcript: 'Tarik tunai gopay seratus ribu' });
  cur({ id: 'c10', offset: 2, time: '07:50', type: 'expense', amount: 22000, category: 'transport', note: 'Bensin', wallet: 'cash' });
  cur({ id: 'c11', offset: 2, time: '13:15', type: 'expense', amount: 35000, category: 'food', note: 'Makan siang', wallet: 'gopay' });
  cur({ id: 'c12', offset: 2, time: '18:25', type: 'income', amount: 78000, category: 'ojek', note: 'Ngojek sore', wallet: 'dana', source: 'voice', transcript: 'Ngojek tujuh puluh delapan ribu masuk dana' });
  cur({ id: 'c13', offset: 3, time: '08:10', type: 'expense', amount: 50000, category: 'bills', note: 'Pulsa dan paket data', wallet: 'dana' });
  cur({ id: 'c14', offset: 3, time: '11:00', type: 'transfer', amount: 50000, category: 'transfer', note: 'Tukar saldo', wallet: null, fromWallet: 'dana', toWallet: 'cash', source: 'voice', transcript: 'Dana tuker cash lima puluh ribu' });
  cur({ id: 'c15', offset: 3, time: '20:00', type: 'expense', amount: 45000, category: 'fun', note: 'Nonton bioskop', wallet: 'gopay' });
  cur({ id: 'c16', offset: 4, time: '09:20', type: 'income', amount: 92000, category: 'ojek', note: 'Ngojek pagi', wallet: 'gopay' });
  cur({ id: 'c17', offset: 4, time: '16:45', type: 'expense', amount: 38000, category: 'shopping', note: 'Belanja mingguan', wallet: 'cash' });
  cur({ id: 'c18', offset: 5, time: '10:10', type: 'expense', amount: 80000, category: 'health', note: 'Obat batuk', wallet: 'cash' });
  cur({ id: 'c19', offset: 6, time: '15:00', type: 'income', amount: 150000, category: 'bonus', note: 'Bonus mingguan', wallet: 'gopay' });
  cur({ id: 'c20', offset: 7, time: '08:00', type: 'transfer', amount: 50000, category: 'transfer', note: 'Top up dompet', wallet: null, fromWallet: 'cash', toWallet: 'dana' });
  cur({ id: 'c21', offset: 8, time: '13:00', type: 'expense', amount: 28000, category: 'food', note: 'Makan siang', wallet: 'gopay' });
  cur({ id: 'c22', offset: 9, time: '07:30', type: 'expense', amount: 20000, category: 'transport', note: 'Bensin', wallet: 'cash' });
  cur({ id: 'c23', offset: 10, time: '17:00', type: 'expense', amount: 55000, category: 'transport', note: 'Ganti oli', wallet: 'cash' });
  cur({ id: 'c24', offset: 11, time: '19:00', type: 'expense', amount: 240000, category: 'shopping', note: 'Beli sepatu', wallet: 'gopay' });

  prev({ id: 'p01', day: 2, time: '07:00', type: 'income', amount: 85000, category: 'ojek', note: 'Ngojek pagi', wallet: 'gopay' });
  prev({ id: 'p02', day: 5, time: '08:15', type: 'expense', amount: 20000, category: 'transport', note: 'Bensin', wallet: 'cash' });
  prev({ id: 'p03', day: 8, time: '09:30', type: 'income', amount: 96000, category: 'ojek', note: 'Ngojek pagi', wallet: 'gopay' });
  prev({ id: 'p04', day: 12, time: '13:10', type: 'expense', amount: 42000, category: 'food', note: 'Makan dan kopi', wallet: 'cash' });
  prev({ id: 'p05', day: 15, time: '20:00', type: 'transfer', amount: 75000, category: 'transfer', note: 'Tarik tunai', wallet: null, fromWallet: 'gopay', toWallet: 'cash' });
  prev({ id: 'p06', day: 19, time: '18:40', type: 'income', amount: 88000, category: 'ojek', note: 'Ngojek malam', wallet: 'dana' });
  prev({ id: 'p07', day: 23, time: '16:20', type: 'expense', amount: 95000, category: 'shopping', note: 'Belanja bulanan', wallet: 'cash' });
  prev({ id: 'p08', day: 26, time: '10:00', type: 'expense', amount: 50000, category: 'bills', note: 'Paket data', wallet: 'gopay' });
  prev({ id: 'p09', day: 28, time: '21:15', type: 'income', amount: 110000, category: 'ojek', note: 'Ngojek akhir bulan', wallet: 'gopay' });

  return items;
}

async function seedSampleData() {
  const previous = state.txns.filter((tx) => tx.sample).map((tx) => tx.id);
  if (previous.length) await deleteTransactions(previous);
  const samples = buildSampleTransactions();
  await putTransactions(samples);
  state.txns = [...state.txns.filter((tx) => !tx.sample), ...samples];
  await saveSettings({
    onboarded: true,
    budget: DEFAULT_BUDGET,
    dataMode: 'sample',
    openingBalances: { cash: 350000, gopay: 325000, dana: 90000 },
  });
  state.month = startOfMonth(new Date());
}

async function removeSamplesIfNeeded() {
  const ids = state.txns.filter((tx) => tx.sample).map((tx) => tx.id);
  if (!ids.length) return false;
  await deleteTransactions(ids);
  state.txns = state.txns.filter((tx) => !tx.sample);
  return true;
}

function blankDraft(overrides = {}) {
  return {
    type: 'expense',
    amount: 0,
    category: 'food',
    note: '',
    date: toISODate(new Date()),
    transcript: '',
    source: 'manual',
    wallet: 'cash',
    fromWallet: 'gopay',
    toWallet: 'cash',
    ...overrides,
  };
}

function draftFromParsed(parsed, extra = {}) {
  const type = ['income', 'expense', 'transfer'].includes(parsed.type) ? parsed.type : 'expense';
  if (type === 'transfer') {
    const fromWallet = isWalletId(parsed.fromWallet) ? parsed.fromWallet : 'gopay';
    let toWallet = isWalletId(parsed.toWallet) && parsed.toWallet !== fromWallet ? parsed.toWallet : (fromWallet === 'cash' ? 'gopay' : 'cash');
    return blankDraft({
      type,
      amount: Number(parsed.amount) || 0,
      category: 'transfer',
      note: parsed.note || 'Pindah saldo',
      transcript: parsed.transcript || '',
      wallet: null,
      fromWallet,
      toWallet,
      source: 'manual',
      ...extra,
    });
  }
  const category = isCategoryOfType(parsed.category, type) ? parsed.category : categoriesFor(type)[0].id;
  const note = parsed.note && parsed.note !== 'Transaksi' ? parsed.note : '';
  const wallet = isWalletId(parsed.wallet) ? parsed.wallet : (type === 'income' ? 'gopay' : 'cash');
  return blankDraft({
    type,
    amount: Number(parsed.amount) || 0,
    category,
    fuelType: parsed.fuelType || (category === 'bensin' ? 'spbu' : null),
    note,
    transcript: parsed.transcript || '',
    source: 'manual',
    wallet,
    ...extra,
  });
}

function draftFromTransaction(tx) {
  const type = ['income', 'expense', 'transfer'].includes(tx.type) ? tx.type : 'expense';
  const common = {
    type,
    amount: Number(tx.amount) || 0,
    note: tx.note || '',
    date: tx.date,
    transcript: tx.transcript || '',
    source: tx.source || 'manual',
  };
  if (type === 'transfer') {
    const fromWallet = isWalletId(tx.fromWallet) ? tx.fromWallet : 'gopay';
    const toWallet = isWalletId(tx.toWallet) && tx.toWallet !== fromWallet ? tx.toWallet : (fromWallet === 'cash' ? 'gopay' : 'cash');
    return blankDraft({ ...common, category: 'transfer', wallet: null, fromWallet, toWallet });
  }
  return blankDraft({
    ...common,
    category: isCategoryOfType(tx.category, type) ? tx.category : categoriesFor(type)[0].id,
    wallet: isWalletId(tx.wallet) ? tx.wallet : (type === 'income' ? 'gopay' : 'cash'),
  });
}

function normalizeImportedTransaction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = ['income', 'expense', 'transfer'].includes(raw.type) ? raw.type : null;
  const amount = Math.round(Number(raw.amount));
  if (!type || !Number.isFinite(amount) || amount <= 0 || amount > 1e13) return null;
  const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : toISODate(new Date());

  let fromWallet = null;
  let toWallet = null;
  let wallet = null;
  let category = 'transfer';
  if (type === 'transfer') {
    fromWallet = isWalletId(raw.fromWallet) ? raw.fromWallet : 'gopay';
    toWallet = isWalletId(raw.toWallet) && raw.toWallet !== fromWallet ? raw.toWallet : (fromWallet === 'cash' ? 'gopay' : 'cash');
  } else {
    wallet = isWalletId(raw.wallet) ? raw.wallet : (type === 'income' ? 'gopay' : 'cash');
    category = isCategoryOfType(raw.category, type) ? raw.category : (type === 'income' ? 'other-income' : 'other-expense');
  }

  const fallbackNote = type === 'transfer' ? 'Pindah saldo' : getCategory(category, type).label;
  const note = String(raw.note || '').trim().slice(0, 120) || fallbackNote;

  const now = new Date().toISOString();
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : uid(),
    type,
    amount,
    category,
    note,
    wallet,
    fromWallet,
    toWallet,
    date,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : `${date}T12:00:00`,
    updatedAt: now,
    source: raw.source === 'voice' ? 'voice' : 'manual',
    transcript: String(raw.transcript || '').slice(0, 500),
    sample: Boolean(raw.sample),
  };
}


// __RENDER_HOME__

function transactionRow(tx) {
  const cat = categoryOf(tx);
  const time = formatTime(tx.createdAt);
  const walletInfo = walletSummary(tx);
  const typeLabel = tx.type === 'income' ? 'pemasukan' : tx.type === 'expense' ? 'pengeluaran' : 'pindah saldo';
  const isTransfer = tx.type === 'transfer';
  const aria = isTransfer
    ? `${walletInfo}, ${tx.note}, pindah saldo ${formatRupiah(tx.amount)}`
    : `${tx.note}, ${cat.label}, ${walletInfo}, ${typeLabel} ${formatRupiah(tx.amount)}`;
  const amountLabel = isTransfer ? formatRupiah(tx.amount) : amountWithSign(tx);
  return `
    <button class="txn-row" type="button" data-action="open-detail" data-id="${escapeHTML(tx.id)}" aria-label="${escapeHTML(aria)}">
      <span class="cat-tile tone-${cat.tone}" aria-hidden="true">${icon(cat.icon)}</span>
      <span class="txn-main">
        <span class="txn-title">${escapeHTML(tx.note)}</span>
        <span class="txn-meta">
          ${isTransfer ? '' : `<span>${escapeHTML(cat.label)}</span><span class="meta-dot" aria-hidden="true"></span>`}
          <span class="txn-wallet">${escapeHTML(walletInfo)}</span>
          <span class="meta-dot" aria-hidden="true"></span>
          <span>${escapeHTML(time)}</span>
          ${sourceBadges(tx)}
        </span>
      </span>
      <span class="txn-amount ${tx.type}">${escapeHTML(amountLabel)}</span>
    </button>`;
}

function emptyState({ title, text, secondary = '' }) {
  return `
    <div class="empty-state">
      ${emptyIllustration()}
      <h3>${escapeHTML(title)}</h3>
      <p>${escapeHTML(text)}</p>
      <div class="empty-actions">
        <button class="btn primary pressable" type="button" data-action="open-voice">${icon('mic')}CATAT PAKAI SUARA</button>
        ${secondary || `<button class="btn ghost pressable" type="button" data-action="open-form">${icon('plus')}CATAT MANUAL</button>`}
      </div>
    </div>`;
}

function monthSwitcherHtml({ tone = 'ink' } = {}) {
  return `
    <div class="month-switch tone-${tone}">
      <button class="month-btn" type="button" data-action="month-prev" aria-label="Bulan sebelumnya">${icon('chevron-left')}</button>
      <strong class="month-label" aria-live="polite">${escapeHTML(monthLabel(state.month))}</strong>
      <button class="month-btn" type="button" data-action="month-next" aria-label="Bulan berikutnya" ${atCurrentMonth() ? 'disabled' : ''}>${icon('chevron-right')}</button>
    </div>`;
}

function renderSampleBanner() {
  const hasSample = state.txns.some((tx) => tx.sample);
  if (!hasSample) {
    els.sampleBanner.innerHTML = '';
    return;
  }
  els.sampleBanner.innerHTML = `
    <div class="sample-banner" role="status">
      <span class="sample-banner-icon" aria-hidden="true">${icon('info')}</span>
      <div class="sample-banner-copy">
        <strong>Mode data contoh</strong>
        <span>Angka ini bukan milikmu. Transaksi pertamamu akan menggantikannya.</span>
      </div>
      <button class="mini-btn pressable" type="button" data-action="clear-samples">Hapus contoh</button>
    </div>`;
}

function renderHomeHero() {
  const list = monthTxns();
  const totals = totalsOf(list);
  els.homeHero.innerHTML = `
    <section class="balance-card" aria-label="Saldo bulan ${escapeHTML(monthLabel(state.month))}">
      <div class="balance-dots" aria-hidden="true"></div>
      <div class="balance-head">
        <div>
          <p class="balance-label">SALDO BULAN INI</p>
          ${monthSwitcherHtml({ tone: 'light' })}
        </div>
        <span class="balance-stamp">${escapeHTML(monthKey(state.month).slice(2).replace('-', '/'))}</span>
      </div>
      <p class="balance-amount ${totals.net < 0 ? 'is-negative' : ''}">${escapeHTML(formatRupiah(totals.net))}</p>
      <div class="balance-split">
        <div class="balance-col">
          <span class="split-label"><span class="split-dot income" aria-hidden="true"></span>PEMASUKAN</span>
          <strong>${escapeHTML(formatRupiah(totals.income))}</strong>
        </div>
        <div class="balance-col">
          <span class="split-label"><span class="split-dot expense" aria-hidden="true"></span>PENGELUARAN</span>
          <strong>${escapeHTML(formatRupiah(totals.expense))}</strong>
        </div>
      </div>
    </section>`;
}

function budgetStatus(spent, budget) {
  if (!budget || budget <= 0) return { pct: 0, raw: 0, tone: 'none' };
  const raw = Math.round((spent / budget) * 100);
  const tone = spent > budget ? 'over' : raw >= 80 ? 'warn' : 'ok';
  return { pct: clamp(raw, 0, 100), raw, tone };
}

function renderHomeWallets() {
  const balances = walletBalances();
  const total = WALLET_IDS.reduce((sum, id) => sum + balances[id], 0);
  els.homeWallets.innerHTML = `
    <section class="wallet-strip" aria-labelledby="walletStripTitle">
      <div class="wallet-strip-head">
        <div>
          <p class="panel-kicker" id="walletStripTitle">SALDO DOMPET</p>
          <p class="wallet-total">Total <strong>${escapeHTML(formatRupiah(total))}</strong></p>
        </div>
        <button class="text-link" type="button" data-action="edit-opening">Atur saldo awal ${icon('arrow-right')}</button>
      </div>
      <div class="wallet-grid">
        ${WALLETS.map((wallet) => `
          <button class="wallet-card pressable" type="button" data-action="open-wallet" data-wallet="${wallet.id}" aria-label="Lihat transaksi ${escapeHTML(wallet.label)}, saldo ${escapeHTML(formatRupiah(balances[wallet.id]))}">
            <span class="wallet-icon tone-${wallet.tone}" aria-hidden="true">${icon(wallet.icon)}</span>
            <span class="wallet-name">${escapeHTML(wallet.label)}</span>
            <strong class="wallet-balance ${balances[wallet.id] < 0 ? 'is-negative' : ''}">${escapeHTML(formatRupiah(balances[wallet.id]))}</strong>
          </button>`).join('')}
      </div>
    </section>`;
}

function renderHomeBudget() {
  const totals = totalsOf(monthTxns());
  const budget = Number(state.settings.budget) || 0;
  const status = budgetStatus(totals.expense, budget);
  const footText = budget > 0
    ? (totals.expense > budget
      ? `Lewat ${formatRupiah(totals.expense - budget)} dari anggaran`
      : `Sisa ${formatRupiah(budget - totals.expense)} dari anggaran`)
    : 'Belum ada batas pengeluaran bulan ini.';

  els.homeBudget.innerHTML = `
    <section class="budget-card" aria-labelledby="budgetCardTitle">
      <div class="budget-head">
        <div>
          <p class="panel-kicker" id="budgetCardTitle">ANGGARAN BULAN INI</p>
          <p class="budget-numbers">
            <strong>${escapeHTML(formatRupiah(totals.expense))}</strong>
            <span>${budget > 0 ? `dari ${escapeHTML(formatRupiah(budget))}` : 'terpakai'}</span>
          </p>
        </div>
        <button class="icon-btn sm pressable" type="button" data-action="go-budget" aria-label="${budget > 0 ? 'Ubah anggaran' : 'Atur anggaran'}">${icon('edit')}</button>
      </div>
      <div class="budget-track" role="progressbar" aria-label="Pemakaian anggaran" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(status.raw, 100)}" aria-valuetext="${escapeHTML(`${status.raw}% terpakai`)}">
        <span class="budget-fill tone-${status.tone}" style="width:${status.pct}%"></span>
      </div>
      <div class="budget-foot">
        <span class="budget-foot-text ${status.tone === 'over' ? 'is-over' : ''}">${escapeHTML(footText)}</span>
        ${budget > 0 ? `<span class="budget-pct tone-${status.tone}">${status.raw}%</span>` : ''}
      </div>
      ${budget <= 0 ? `<button class="btn ghost sm pressable budget-set-btn" type="button" data-action="go-budget">${icon('plus')}ATUR ANGGARAN</button>` : ''}
    </section>`;
}

function renderHomeRecent() {
  const list = sortTxns(monthTxns()).slice(0, 5);
  if (!list.length) {
    els.homeRecent.innerHTML = emptyState({
      title: 'Belum ada catatan bulan ini',
      text: 'Mulai dari suara atau ketik manual. Contoh: "Ngojek 85 ribu masuk gopay".',
    });
    return;
  }
  els.homeRecent.innerHTML = `<div class="txn-list">${list.map(transactionRow).join('')}</div>`;
}

function renderHomeDailyTarget() {
  if (!els.homeDailyTarget) return;
  const todayISO = toISODate(new Date());
  const todayIncome = state.txns
    .filter((tx) => tx.type === 'income' && tx.date === todayISO)
    .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const target = Number(state.settings.dailyTarget) || 0;
  const rawPct = target > 0 ? Math.round((todayIncome / target) * 100) : 0;
  const pct = clamp(rawPct, 0, 100);
  const reached = target > 0 && todayIncome >= target;
  const footText = target > 0
    ? (reached
      ? `Target tercapai! Lebih ${formatRupiah(todayIncome - target)}`
      : `Kurang ${formatRupiah(target - todayIncome)} lagi untuk target hari ini`)
    : 'Atur target pendapatan harian supaya makin semangat narik.';

  els.homeDailyTarget.innerHTML = `
    <section class="budget-card daily-target-card" aria-labelledby="dailyTargetTitle" style="margin-top:12px">
      <div class="budget-head">
        <div>
          <p class="panel-kicker" id="dailyTargetTitle">TARGET PENDAPATAN HARI INI</p>
          <p class="budget-numbers">
            <strong>${escapeHTML(formatRupiah(todayIncome))}</strong>
            <span>${target > 0 ? `dari ${escapeHTML(formatRupiah(target))}` : 'hari ini'}</span>
          </p>
        </div>
        <button class="icon-btn sm pressable" type="button" data-action="go-daily-target" aria-label="${target > 0 ? 'Ubah target pendapatan' : 'Atur target pendapatan'}">${icon('edit')}</button>
      </div>
      <div class="budget-track" role="progressbar" aria-label="Progres target pendapatan hari ini" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(rawPct, 100)}" aria-valuetext="${escapeHTML(`${rawPct}% tercapai`)}">
        <span class="budget-fill ${reached ? 'tone-ok' : 'tone-warn'}" style="width:${pct}%"></span>
      </div>
      <div class="budget-foot">
        <span class="budget-foot-text">${escapeHTML(footText)}</span>
        ${target > 0 ? `<span class="budget-pct ${reached ? 'tone-ok' : 'tone-warn'}">${rawPct}%</span>` : ''}
      </div>
      ${target <= 0 ? `<button class="btn ghost sm pressable budget-set-btn" type="button" data-action="go-daily-target">${icon('plus')}ATUR TARGET</button>` : ''}
    </section>`;
}

function renderHome() {
  const now = new Date();
  els.homeDate.textContent = formatDayDate(now, { year: true }).toUpperCase();
  els.homeTitle.innerHTML = `${escapeHTML(greetingForHour(now.getHours()))}<span class="text-red">.</span>`;
  renderSampleBanner();
  renderHomeHero();
  renderHomeWallets();
  renderHomeBudget();
  renderHomeDailyTarget();
  renderHomeRecent();
}


// __RENDER_VIEWS__

function txTouchesWallet(tx, walletId) {
  if (!walletId || walletId === 'all') return true;
  if (tx.type === 'transfer') return tx.fromWallet === walletId || tx.toWallet === walletId;
  return tx.wallet === walletId;
}

function walletFilterOptions() {
  return [
    { id: 'all', label: 'Semua dompet' },
    ...WALLETS.map((wallet) => ({ id: wallet.id, label: wallet.label })),
  ];
}

function filteredTransactions() {
  const query = state.filter.query.trim().toLowerCase();
  const mode = state.filter.type;
  const walletFilter = state.filter.wallet || 'all';
  return sortTxns(state.txns.filter((tx) => {
    const cat = categoryOf(tx);
    const isVoice = tx.source === 'voice';
    if (mode === 'expense' && tx.type !== 'expense') return false;
    if (mode === 'income' && tx.type !== 'income') return false;
    if (mode === 'voice' && !isVoice) return false;
    if (!txTouchesWallet(tx, walletFilter)) return false;
    if (!query) return true;
    const walletText = tx.type === 'transfer'
      ? `${walletLabel(tx.fromWallet)} ${walletLabel(tx.toWallet)}`
      : walletLabel(tx.wallet);
    const haystack = `${tx.note} ${cat.label} ${walletText} ${tx.transcript || ''} ${formatRupiah(tx.amount)} ${tx.amount}`.toLowerCase();
    return haystack.includes(query);
  }));
}

function renderTransactions() {
  const query = state.filter.query;
  if (els.txnSearch.value !== query) els.txnSearch.value = query;
  els.txnSearchClear.hidden = !query;

  els.txnFilters.innerHTML = FILTERS.map((filter) => `
    <button class="chip ${state.filter.type === filter.id ? 'is-active' : ''}" type="button" data-action="set-filter" data-filter="${filter.id}" aria-pressed="${state.filter.type === filter.id}">
      ${escapeHTML(filter.label)}
    </button>`).join('');

  const activeWallet = state.filter.wallet || 'all';
  els.txnWalletFilters.innerHTML = walletFilterOptions().map((wallet) => `
    <button class="chip chip-wallet ${activeWallet === wallet.id ? 'is-active' : ''}" type="button" data-action="set-wallet-filter" data-wallet="${wallet.id}" aria-pressed="${activeWallet === wallet.id}">
      ${wallet.icon ? icon(wallet.icon) : ''}${escapeHTML(wallet.label)}
    </button>`).join('');

  const list = filteredTransactions();
  const totals = totalsOf(list);
  const hasFilter = Boolean(query.trim()) || state.filter.type !== 'all' || activeWallet !== 'all';
  const walletNote = activeWallet !== 'all' ? ` - Dompet ${walletLabel(activeWallet)}` : '';
  els.txnSummary.textContent = `${hasFilter ? 'Hasil: ' : ''}${totals.count} catatan${walletNote} - Pengeluaran ${formatRupiah(totals.expense)} - Pemasukan ${formatRupiah(totals.income)}`;

  if (!state.txns.length) {
    els.txnList.innerHTML = emptyState({
      title: 'Belum ada transaksi',
      text: 'Catat pengeluaran atau pemasukan pertamamu. Bisa lewat suara, bisa juga diketik.',
    });
    return;
  }

  if (!list.length) {
    els.txnList.innerHTML = `
      <div class="empty-filter">
        <span class="empty-filter-icon" aria-hidden="true">${icon('search')}</span>
        <h3>Tidak ada yang cocok</h3>
        <p>Coba kata kunci lain atau tampilkan semua catatan.</p>
        <button class="btn ghost pressable" type="button" data-action="reset-filter">${icon('refresh')}TAMPILKAN SEMUA</button>
      </div>`;
    return;
  }

  const groups = new Map();
  for (const tx of list) {
    if (!groups.has(tx.date)) groups.set(tx.date, []);
    groups.get(tx.date).push(tx);
  }
  const groupsHtml = [...groups.entries()].map(([date, items]) => {
    const dayTotals = totalsOf(items);
    const net = dayTotals.income - dayTotals.expense;
    return `
      <section class="txn-group" aria-label="${escapeHTML(dateGroupLabel(date))}">
        <div class="group-head">
          <h2 class="group-label">${escapeHTML(dateGroupLabel(date))}</h2>
          <span class="group-total ${net < 0 ? 'is-negative' : ''}">${escapeHTML(formatRupiah(net))}</span>
        </div>
        <div class="txn-list">${items.map(transactionRow).join('')}</div>
      </section>`;
  }).join('');

  els.txnList.innerHTML = groupsHtml;
}

function donutSvg(catRows, total, mode) {
  const radius = 37;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = catRows.map(([id, value]) => {
    const cat = getCategory(id, mode);
    const length = total > 0 ? (value / total) * circumference : 0;
    const seg = `<circle cx="55" cy="55" r="${radius}" fill="none" stroke="${cat.chart}" stroke-width="15" stroke-dasharray="${length.toFixed(2)} ${(circumference - length).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 55 55)"/>`;
    offset += length;
    return seg;
  }).join('');
  return `
    <svg class="donut" viewBox="0 0 110 110" role="img" aria-label="${mode === 'expense' ? 'Komposisi pengeluaran' : 'Komposisi pemasukan'} sebesar ${escapeHTML(formatRupiah(total))}">
      <circle cx="55" cy="55" r="${radius}" fill="none" stroke="#f6f1e6" stroke-width="15"/>
      ${segments}
      <circle cx="55" cy="55" r="46.5" fill="none" stroke="#0f0d0a" stroke-width="2.5"/>
      <circle cx="55" cy="55" r="27.5" fill="#ffffff" stroke="#0f0d0a" stroke-width="2.5"/>
      <text x="55" y="53" text-anchor="middle" class="donut-value">${escapeHTML(formatRupiahShort(total))}</text>
      <text x="55" y="64" text-anchor="middle" class="donut-label">${mode === 'expense' ? 'KELUAR' : 'MASUK'}</text>
    </svg>`;
}

function renderReport() {
  const now = new Date();
  const current = state.month;
  const list = monthTxns(current);
  const totals = totalsOf(list);

  els.reportHero.innerHTML = `
    <div class="hero-dots" aria-hidden="true"></div>
    <header class="view-head">
      <div>
        <p class="eyebrow">REKAP BULANAN</p>
        <h1 class="view-title" id="reportTitle">LAPORAN<span class="text-red">.</span></h1>
      </div>
    </header>
    ${monthSwitcherHtml({ tone: 'ink' })}`;

  const mode = state.reportMode === 'income' ? 'income' : 'expense';
  const modeTotal = mode === 'income' ? totals.income : totals.expense;
  const byCategory = new Map();
  for (const tx of list) {
    if (tx.type !== mode) continue;
    byCategory.set(tx.category, (byCategory.get(tx.category) || 0) + tx.amount);
  }
  const catRows = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const legendHtml = catRows.length
    ? catRows.map(([id, value]) => {
      const cat = getCategory(id, mode);
      const pct = modeTotal > 0 ? Math.round((value / modeTotal) * 100) : 0;
      return `
        <li class="legend-row">
          <div class="legend-top">
            <span class="legend-name"><i class="legend-swatch" style="background:${cat.chart}" aria-hidden="true"></i>${escapeHTML(cat.label)}</span>
            <strong class="legend-amount">${escapeHTML(formatRupiah(value))}</strong>
          </div>
          <div class="legend-bottom">
            <span class="legend-bar" aria-hidden="true"><i style="width:${pct}%; background:${cat.chart}"></i></span>
            <span class="legend-pct">${pct}%</span>
          </div>
        </li>`;
    }).join('')
    : `<li class="legend-empty">Belum ada ${mode === 'expense' ? 'pengeluaran' : 'pemasukan'} di bulan ini.</li>`;

  const trendMonths = [];
  for (let i = 5; i >= 0; i -= 1) trendMonths.push(addMonths(current, -i));
  const trend = trendMonths.map((month) => ({ month, totals: totalsOf(monthTxns(month)) }));
  const maxTrend = Math.max(1, ...trend.map((item) => Math.max(item.totals.income, item.totals.expense)));
  const trendHtml = trend.map((item) => {
    const incomeH = item.totals.income > 0 ? Math.max(4, Math.round((item.totals.income / maxTrend) * 100)) : 2;
    const expenseH = item.totals.expense > 0 ? Math.max(4, Math.round((item.totals.expense / maxTrend) * 100)) : 2;
    const label = MONTHS_SHORT_ID[item.month.getMonth()];
    const currentCls = monthKey(item.month) === monthKey(current) ? ' is-current' : '';
    return `
      <div class="trend-col${currentCls}" title="${escapeHTML(monthLabel(item.month))}: masuk ${escapeHTML(formatRupiah(item.totals.income))}, keluar ${escapeHTML(formatRupiah(item.totals.expense))}">
        <div class="trend-bars" aria-hidden="true">
          <span class="trend-bar income" style="height:${incomeH}%"></span>
          <span class="trend-bar expense" style="height:${expenseH}%"></span>
        </div>
        <span class="trend-month">${escapeHTML(label)}</span>
      </div>`;
  }).join('');

  const elapsedDays = isSameMonth(current, now) ? Math.max(1, now.getDate()) : daysInMonth(current);
  const avgPerDay = Math.round(totals.expense / elapsedDays);
  const pickLargest = (items) => items.reduce((best, tx) => (!best || tx.amount > best.amount ? tx : best), null);
  const largestExpense = pickLargest(list.filter((tx) => tx.type === 'expense'));
  const largestIncome = pickLargest(list.filter((tx) => tx.type === 'income'));
  const largest = largestExpense || largestIncome || null;
  const largestIsFallback = !largestExpense && Boolean(largestIncome);

  const emptyNotice = list.length ? '' : `
    <div class="report-empty">
      <span class="report-empty-icon" aria-hidden="true">${icon('chart')}</span>
      <div>
        <strong>Belum ada transaksi di ${escapeHTML(monthLabel(current))}</strong>
        <p>Pindah ke bulan lain atau catat transaksi baru untuk melihat laporannya.</p>
      </div>
    </div>`;

  els.reportBody.innerHTML = `
    <div class="band band-newsprint view-body report-body">
      ${emptyNotice}
      <div class="report-stats" aria-label="Ringkasan ${escapeHTML(monthLabel(current))}">
        <article class="stat-card">
          <span class="stat-icon income" aria-hidden="true">${icon('arrow-down-left')}</span>
          <span class="stat-label">PEMASUKAN</span>
          <strong class="stat-value">${escapeHTML(formatRupiahShort(totals.income))}</strong>
        </article>
        <article class="stat-card">
          <span class="stat-icon expense" aria-hidden="true">${icon('arrow-up-right')}</span>
          <span class="stat-label">PENGELUARAN</span>
          <strong class="stat-value">${escapeHTML(formatRupiahShort(totals.expense))}</strong>
        </article>
        <article class="stat-card stat-card-net ${totals.net < 0 ? 'is-negative' : ''}">
          <span class="stat-icon net" aria-hidden="true">${icon('bolt')}</span>
          <span class="stat-label">SELISIH</span>
          <strong class="stat-value">${escapeHTML(formatRupiahShort(totals.net))}</strong>
        </article>
      </div>

      <section class="comic-panel report-panel" aria-labelledby="breakdownTitle">
        <div class="panel-top">
          <div>
            <p class="panel-kicker">KOMPOSISI</p>
            <h2 class="panel-title" id="breakdownTitle">${mode === 'expense' ? 'KE MANA UANGMU?' : 'DARI MANA UANGMU?'}</h2>
          </div>
          <div class="segmented" role="group" aria-label="Pilih jenis laporan">
            <button class="segment ${mode === 'expense' ? 'is-active' : ''}" type="button" data-action="report-mode" data-mode="expense" aria-pressed="${mode === 'expense'}">Keluar</button>
            <button class="segment ${mode === 'income' ? 'is-active' : ''}" type="button" data-action="report-mode" data-mode="income" aria-pressed="${mode === 'income'}">Masuk</button>
          </div>
        </div>
        <div class="breakdown">
          <div class="donut-wrap">${donutSvg(catRows, modeTotal, mode)}</div>
          <ul class="legend">${legendHtml}</ul>
        </div>
      </section>

      <section class="comic-panel report-panel" aria-labelledby="trendTitle">
        <div class="panel-top">
          <div>
            <p class="panel-kicker">6 BULAN TERAKHIR</p>
            <h2 class="panel-title" id="trendTitle">NAIK TURUNNYA</h2>
          </div>
          <div class="chart-key" aria-hidden="true">
            <span><i class="key-dot income"></i>Masuk</span>
            <span><i class="key-dot expense"></i>Keluar</span>
          </div>
        </div>
        <div class="trend-chart" role="img" aria-label="Grafik pemasukan dan pengeluaran enam bulan terakhir">${trendHtml}</div>
      </section>

      <div class="highlight-grid">
        <article class="highlight-card">
          <span class="highlight-icon yellow" aria-hidden="true">${icon('calendar')}</span>
          <div>
            <span class="highlight-label">RATA-RATA PER HARI</span>
            <strong>${escapeHTML(formatRupiah(avgPerDay))}</strong>
            <small>Pengeluaran, ${elapsedDays} hari</small>
          </div>
        </article>
        <article class="highlight-card">
          <span class="highlight-icon red" aria-hidden="true">${icon(largest ? categoryOf(largest).icon : 'other')}</span>
          <div>
            <span class="highlight-label">${largestIsFallback ? 'PEMASUKAN TERBESAR' : 'PENGELUARAN TERBESAR'}</span>
            <strong>${largest ? escapeHTML(formatRupiah(largest.amount)) : 'Belum ada'}</strong>
            <small>${largest ? escapeHTML(largest.note) : 'Catat transaksi dulu'}</small>
          </div>
        </article>
      </div>
    </div>`;
}

function dataModeInfo() {
  const sampleCount = state.txns.filter((tx) => tx.sample).length;
  const realCount = state.txns.length - sampleCount;
  if (sampleCount > 0) {
    return { label: 'Data contoh aktif', detail: `${sampleCount} transaksi contoh. Tambah transaksi pertamamu untuk mulai data asli.`, tone: 'warn' };
  }
  if (realCount > 0) {
    return { label: 'Data asli', detail: `${realCount} transaksi tersimpan hanya di perangkat ini.`, tone: 'ok' };
  }
  return { label: 'Belum ada data', detail: 'Mulai catat lewat suara atau ketik manual.', tone: 'idle' };
}

function supportRow(label, ok, okText, failText) {
  return `
    <li class="support-row">
      <span class="support-dot ${ok ? 'ok' : 'idle'}" aria-hidden="true"></span>
      <span class="support-label">${escapeHTML(label)}</span>
      <strong class="support-state ${ok ? 'ok' : 'idle'}">${escapeHTML(ok ? okText : failText)}</strong>
    </li>`;
}

function formatSignedInput(value) {
  const str = String(value ?? '').trim();
  const negative = str.startsWith('-');
  const digits = str.replace(/\D/g, '').slice(0, 13);
  if (!digits) return negative ? '-' : '';
  return `${negative ? '-' : ''}${formatInputNumber(digits)}`;
}

function signedDigitsToNumber(value) {
  const str = String(value ?? '').trim();
  const negative = str.startsWith('-');
  const num = digitsToNumber(str);
  return negative && num > 0 ? -num : num;
}

function renderSettings() {
  const budget = Number(state.settings.budget) || 0;
  const budgetValue = budget > 0 ? formatInputNumber(String(budget)) : '';
  const dailyTarget = Number(state.settings.dailyTarget) || 0;
  const dailyTargetValue = dailyTarget > 0 ? formatInputNumber(String(dailyTarget)) : '';
  const opening = normalizeOpening(state.settings.openingBalances);
  const openingValue = (id) => (opening[id] !== 0 ? formatSignedInput(String(opening[id])) : '');
  const mode = dataModeInfo();
  const canInstall = Boolean(state.deferredPrompt);

  els.settingsBody.innerHTML = `
    <div class="band band-newsprint view-body settings-body">
      <div class="settings-stack">

        <section class="comic-panel settings-card" aria-labelledby="setBudgetTitle">
          <div class="panel-top">
            <div>
              <p class="panel-kicker">KENDALI DOMPET</p>
              <h2 class="panel-title" id="setBudgetTitle">ANGGARAN BULANAN</h2>
            </div>
            <span class="panel-tag yellow">OPSIONAL</span>
          </div>
          <p class="panel-text">Tentukan batas pengeluaran tiap bulan. Beranda akan mengingatkanmu sebelum atau saat anggaran terlampaui.</p>
          <form class="budget-form" data-form="budget" novalidate>
            <label class="field-label" for="budgetInput">Batas pengeluaran</label>
            <div class="input-money">
              <span>Rp</span>
              <input id="budgetInput" name="budget" type="text" inputmode="numeric" autocomplete="off" value="${escapeHTML(budgetValue)}" placeholder="0">
            </div>
            <p class="field-hint">Kosongkan atau isi 0 untuk mematikan anggaran.</p>
            <div class="quick-amounts" role="group" aria-label="Pilihan cepat anggaran">
              ${BUDGET_PRESETS.map((amount) => `<button class="quick-chip" type="button" data-action="quick-budget" data-amount="${amount}">${escapeHTML(formatRupiahShort(amount))}</button>`).join('')}
            </div>
            <button class="btn primary block pressable" type="submit">${icon('check')}SIMPAN ANGGARAN</button>
          </form>
        </section>

        <section class="comic-panel settings-card" aria-labelledby="setDailyTargetTitle">
          <div class="panel-top">
            <div>
              <p class="panel-kicker">TARGET HARIAN</p>
              <h2 class="panel-title" id="setDailyTargetTitle">TARGET PENDAPATAN</h2>
            </div>
            <span class="panel-tag blue">HARIAN</span>
          </div>
          <p class="panel-text">Tentukan target pemasukan untuk hari ini. Beranda akan menampilkan progres dan sisa targetnya.</p>
          <form class="budget-form" data-form="daily-target" novalidate>
            <label class="field-label" for="dailyTargetInput">Target pendapatan hari ini</label>
            <div class="input-money">
              <span>Rp</span>
              <input id="dailyTargetInput" name="dailyTarget" type="text" inputmode="numeric" autocomplete="off" value="${escapeHTML(dailyTargetValue)}" placeholder="0">
            </div>
            <p class="field-hint">Kosongkan atau isi 0 untuk mematikan target harian.</p>
            <div class="quick-amounts" role="group" aria-label="Pilihan cepat target harian">
              ${[50000, 100000, 150000, 200000].map((amount) => `<button class="quick-chip" type="button" data-action="quick-daily-target" data-amount="${amount}">${escapeHTML(formatRupiahShort(amount))}</button>`).join('')}
            </div>
            <button class="btn primary block pressable" type="submit">${icon('check')}SIMPAN TARGET</button>
          </form>
        </section>

        <section class="comic-panel settings-card" aria-labelledby="setWalletTitle">
          <div class="panel-top">
            <div>
              <p class="panel-kicker">SALDO AWAL</p>
              <h2 class="panel-title" id="setWalletTitle">DOMPET &amp; SALDO AWAL</h2>
            </div>
            <span class="panel-tag red">3 DOMPET</span>
          </div>
          <p class="panel-text">Isi saldo yang sudah ada di tiap dompet saat mulai mencatat. Saldo berjalan dihitung dari saldo awal, ditambah pemasukan, dikurangi pengeluaran, lalu dipindahkan lewat catatan Pindah.</p>
          <form class="opening-form" data-form="opening" novalidate>
            <div class="opening-grid">
              ${WALLETS.map((wallet) => `
                <div class="opening-field">
                  <label class="field-label" for="opening-${wallet.id}"><span class="wallet-dot tone-${wallet.tone}" aria-hidden="true">${icon(wallet.icon)}</span>${escapeHTML(wallet.label)}</label>
                  <div class="input-money sm">
                    <span>Rp</span>
                    <input id="opening-${wallet.id}" name="opening_${wallet.id}" type="text" inputmode="numeric" autocomplete="off" value="${escapeHTML(openingValue(wallet.id))}" placeholder="0">
                  </div>
                </div>`).join('')}
            </div>
            <p class="field-hint">Bisa diisi minus (contoh: -50.000). Saldo otomatis tersinkron dengan catatan keluar, masuk, dan pindah.</p>
            <button class="btn primary block pressable" type="submit">${icon('check')}SIMPAN SALDO AWAL</button>
          </form>
        </section>

        <section class="comic-panel settings-card" aria-labelledby="setDataTitle">
          <div class="panel-top">
            <div>
              <p class="panel-kicker">100% LOKAL</p>
              <h2 class="panel-title" id="setDataTitle">DATA &amp; PRIVASI</h2>
            </div>
            <span class="panel-tag ${mode.tone === 'warn' ? 'yellow' : mode.tone === 'ok' ? 'blue' : 'paper'}">${mode.tone === 'warn' ? 'CONTOH' : mode.tone === 'ok' ? 'AKTIF' : 'KOSONG'}</span>
          </div>
          <div class="data-status tone-${mode.tone}">
            <span class="data-status-dot" aria-hidden="true"></span>
            <div>
              <strong>${escapeHTML(mode.label)}</strong>
              <span>${escapeHTML(mode.detail)}</span>
            </div>
          </div>
          <p class="panel-text">Tidak ada akun dan tidak ada server. Cadangkan data secara berkala lewat file JSON; rekaman suara ikut tersimpan di dalam file cadangan.</p>
          <div class="data-actions">
            <button class="btn white pressable" type="button" data-action="export-data">${icon('download')}CADANGKAN</button>
            <button class="btn white pressable" type="button" data-action="pick-import">${icon('upload')}IMPOR</button>
          </div>
          <button class="btn danger-outline block pressable" type="button" data-action="reset-data">${icon('trash')}HAPUS SEMUA DATA</button>
        </section>

        <section class="comic-panel settings-card" aria-labelledby="setAppTitle">
          <div class="panel-top">
            <div>
              <p class="panel-kicker">PONSEL &amp; BROWSER</p>
              <h2 class="panel-title" id="setAppTitle">APLIKASI &amp; SUARA</h2>
            </div>
            <span class="panel-tag blue">PWA</span>
          </div>
          <ul class="support-list">
            ${supportRow('Transkripsi suara', speechSupported, 'Tersedia', 'Tidak tersedia')}
            ${supportRow('Penyimpanan lokal', typeof indexedDB !== 'undefined', 'Aktif', 'Terbatas')}
          </ul>
          <p class="panel-text">${speechSupported
            ? 'Transkripsi memakai layanan pengenalan suara bawaan browser dan butuh koneksi. Suara hanya diubah jadi teks, rekamannya tidak disimpan. Tanpa sinyal, ketik saja transaksinya.'
            : 'Browser ini belum mendukung transkripsi suara. Kamu tetap bisa mengetik kalimat transaksinya.'}</p>
          <button class="btn ${canInstall ? 'yellow' : 'white'} block pressable" type="button" data-action="install-app">${icon('smartphone')}${canInstall ? 'PASANG APLIKASI' : 'CARA PASANG APLIKASI'}</button>
          <p class="field-hint install-hint">${canInstall ? 'Pasang Catang ke layar utama agar bisa dibuka seperti aplikasi biasa.' : 'Di Chrome atau Edge desktop, pakai menu "Instal aplikasi". Di iPhone Safari, ketuk Bagikan lalu "Tambah ke Layar Utama".'}</p>
        </section>

        <div class="settings-about">
          <span class="brand-mini">${icon('brand', 'brand-mini-svg')}<strong>CATANG</strong></span>
          <p>Versi ${APP_VERSION} - catatan keuangan yang cukup diucapkan. Suara jadi teks, tanpa simpan rekaman.</p>
        </div>
      </div>
    </div>`;
}

function renderTabs() {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const isTab = el.classList.contains('tab');
    if (!isTab) return;
    if (el.dataset.nav === state.view) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

function renderViews() {
  els.views.forEach((section) => {
    section.hidden = section.dataset.view !== state.view;
  });
  renderTabs();
}


function sheetHeader(kicker, title) {
  return `
    <div class="sheet-grip" aria-hidden="true"></div>
    <header class="sheet-head">
      <div>
        <p class="sheet-kicker">${escapeHTML(kicker)}</p>
        <h2 class="sheet-title" id="sheetTitle">${escapeHTML(title)}<span class="text-red">.</span></h2>
      </div>
      <button class="icon-btn shadow sheet-close pressable" type="button" data-action="close-sheet" aria-label="Tutup panel">${icon('x')}</button>
    </header>`;
}

function voiceSheetHtml() {
  const s = state.sheet;
  const recording = s.phase === 'recording';
  const processing = s.phase === 'processing';
  const canRecord = speechSupported;
  const live = recording ? [s.final, s.interim].filter(Boolean).join(' ') : '';
  const barHeights = [38, 62, 30, 84, 50, 96, 44, 70, 34, 78, 56, 90, 40, 66, 48];
  const bars = barHeights.map((h) => `<i style="--h:${h}%; height:18%"></i>`).join('');
  let liveLabel = 'Tekan tombol untuk mulai bicara';
  if (recording) liveLabel = live || 'Mendengarkan...';
  if (processing) liveLabel = 'Memproses...';

  return `
    ${sheetHeader('Catat cepat', 'Suara & Manual')}
    <div class="segmented type-segments" role="group" aria-label="Pilih cara mencatat" style="margin-bottom:14px">
      <button class="segment is-active" type="button" aria-pressed="true">${icon('mic')} Suara</button>
      <button class="segment" type="button" data-action="open-form" aria-pressed="false">${icon('plus')} Catat manual</button>
    </div>
    <p class="sheet-lead">Sebut nominal, jenis, dan dompetnya dalam satu kalimat. Contoh: &ldquo;Ngojek 5 ribu masuk gopay&rdquo;.</p>

    <div class="voice-recorder ${recording ? 'is-recording' : ''} ${processing ? 'is-processing' : ''}">
      <div class="voice-wave" aria-hidden="true">${bars}</div>
      <p class="voice-live"><span class="voice-live-text ${live ? 'has-text' : ''}" id="voiceLiveText" aria-live="polite">${escapeHTML(liveLabel)}</span></p>
      <p class="voice-timer" id="voiceTimer" aria-label="Durasi bicara">${escapeHTML(formatDuration(recording || processing ? s.elapsed : 0))}</p>
      ${recording
        ? `<button class="record-btn is-stop pressable" type="button" data-action="voice-stop">${icon('stop')}<span>SELESAI</span></button>`
        : `<button class="record-btn pressable" type="button" data-action="voice-start" ${(!canRecord || processing) ? 'disabled' : ''}>${icon('mic')}<span>${processing ? 'MEMPROSES...' : (s.error ? 'COBA LAGI' : 'MULAI BICARA')}</span></button>`}
      <p class="voice-hint">${canRecord
        ? `Maksimal ${MAX_RECORDING_SECONDS} detik. Suara langsung diubah jadi teks, rekamannya tidak disimpan.`
        : 'Browser ini belum mendukung transkripsi suara. Ketik saja transaksinya di bawah.'}</p>
    </div>
    ${s.error ? `<p class="form-error" role="alert">${icon('info')}<span>${escapeHTML(s.error)}</span></p>` : ''}

    <div class="voice-or" aria-hidden="true"><span>ATAU KETIK SAJA</span></div>

    <form class="voice-text-form" data-form="voice-text" novalidate>
      <label class="field-label" for="voiceTextInput">Tulis kalimat transaksi</label>
      <div class="voice-input-row">
        <input class="text-input" id="voiceTextInput" name="text" type="text" autocomplete="off" enterkeyhint="go" placeholder="Ngojek 5 ribu masuk gopay" value="${escapeHTML(s.text || '')}" aria-describedby="voiceTextHint">
        <button class="btn primary pressable voice-go" type="submit" aria-label="Baca kalimat">${icon('arrow-right')}</button>
      </div>
      <p class="field-hint" id="voiceTextHint">Tanpa tanda baca pun terbaca. Contoh lain ada di bawah.</p>
    </form>

    <div class="voice-examples">
      <p class="field-label">Coba contoh</p>
      <div class="example-list">
        ${VOICE_EXAMPLES.map((text) => `<button class="example-chip pressable" type="button" data-action="voice-example" data-text="${escapeHTML(text)}">${icon('bolt')}<span>${escapeHTML(text)}</span></button>`).join('')}
      </div>
    </div>`;
}

function transferPreviewText(draft) {
  const from = getWallet(draft.fromWallet);
  const to = getWallet(draft.toWallet);
  const amount = Number(draft.amount) || 0;
  if (amount > 0) return `${from.label} berkurang ${formatRupiah(amount)}, ${to.label} bertambah ${formatRupiah(amount)}.`;
  return `${from.label} ke ${to.label}. Isi nominal untuk melihat perubahan saldonya.`;
}

function walletOptionsHtml(field, selected) {
  return WALLETS.map((wallet) => {
    const active = selected === wallet.id;
    return `
      <button class="wallet-option ${active ? 'is-active' : ''}" type="button" data-action="draft-wallet" data-field="${field}" data-wallet="${wallet.id}" aria-pressed="${active}">
        <span class="wallet-option-icon tone-${wallet.tone}" aria-hidden="true">${icon(wallet.icon)}</span>
        <span class="wallet-option-name">${escapeHTML(wallet.label)}</span>
        ${active ? `<span class="wallet-option-check" aria-hidden="true">${icon('check')}</span>` : ''}
      </button>`;
  }).join('');
}

function fuelInfoText(draft) {
  const fuel = getFuelType(draft.fuelType || 'spbu');
  const amount = Number(draft.amount) || 0;
  if (amount <= 0) return `${fuel.label}: Pertalite Rp ${formatInputNumber(String(fuel.pricePerLiter))}/liter.`;
  const liters = amount / fuel.pricePerLiter;
  return `${fuel.label} (Pertalite Rp ${formatInputNumber(String(fuel.pricePerLiter))}/L) ≈ ${liters.toFixed(2).replace('.', ',')} liter.`;
}

function draftSheetHtml() {
  const sheet = state.sheet;
  const d = sheet.draft;
  const isTransfer = d.type === 'transfer';
  const isEdit = sheet.mode === 'edit';
  const amountValue = d.amount > 0 ? formatInputNumber(String(d.amount)) : '';
  const activeCat = isTransfer ? getCategory('transfer', 'transfer') : getCategory(d.category, d.type);
  const categoryOptions = isTransfer ? '' : categoriesFor(d.type).map((cat) => `<option value="${cat.id}" ${cat.id === d.category ? 'selected' : ''}>${escapeHTML(cat.label)}</option>`).join('');
  const quickNotes = QUICK_NOTES[d.type] || QUICK_NOTES.expense;
  const kicker = isEdit ? 'Edit' : (d.source === 'voice' ? 'Hasil suara' : 'Form manual');
  const title = isEdit ? 'Ubah catatan' : 'Catat transaksi';
  const notePlaceholder = isTransfer ? 'Tarik tunai, top up dompet...' : d.type === 'income' ? 'Ngojek pagi, bonus...' : 'Bensin, makan siang...';
  const amountPresets = [10000, 20000, 50000, 100000];

  return `
    ${sheetHeader(kicker, title)}
    ${sheet.notice ? `<div class="sheet-notice" role="status">${icon('info')}<span>${escapeHTML(sheet.notice)}</span></div>` : ''}
    ${d.transcript ? `<div class="transcript-box"><span class="transcript-label">${icon(d.source === 'voice' ? 'mic' : 'edit')}${d.source === 'voice' ? 'Ucapan' : 'Kalimat'}</span><p>&ldquo;${escapeHTML(d.transcript)}&rdquo;</p></div>` : ''}

    <form class="draft-form" data-form="draft" novalidate>
      <div class="segmented type-segments" role="group" aria-label="Jenis transaksi">
        ${DRAFT_TYPES.map((t) => `<button class="segment ${d.type === t.id ? 'is-active' : ''}" type="button" data-action="draft-type" data-type="${t.id}" aria-label="${escapeHTML(t.aria)}" aria-pressed="${d.type === t.id}">${escapeHTML(t.label)}</button>`).join('')}
      </div>

      <div class="field">
        <label class="field-label" for="draftAmount">Nominal</label>
        <div class="input-money big">
          <span>Rp</span>
          <input id="draftAmount" name="amount" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" placeholder="0" value="${escapeHTML(amountValue)}" aria-describedby="draftAmountHint">
        </div>
        <p class="field-hint" id="draftAmountHint">Ketuk nominal cepat untuk mengisi otomatis.</p>
        <div class="quick-amounts" role="group" aria-label="Nominal cepat">
          ${amountPresets.map((value) => `<button class="quick-chip ${d.amount === value ? 'is-active' : ''}" type="button" data-action="draft-amount-set" data-amount="${value}">${escapeHTML(formatRupiahShort(value))}</button>`).join('')}
        </div>
      </div>

      ${isTransfer ? `
        <div class="field">
          <span class="field-label" id="draftFromLabel">Dari dompet</span>
          <div class="wallet-options" role="group" aria-labelledby="draftFromLabel">${walletOptionsHtml('fromWallet', d.fromWallet)}</div>
        </div>
        <div class="field">
          <span class="field-label" id="draftToLabel">Ke dompet</span>
          <div class="wallet-options" role="group" aria-labelledby="draftToLabel">${walletOptionsHtml('toWallet', d.toWallet)}</div>
        </div>
        <p class="transfer-preview" id="draftPreview" role="status">${escapeHTML(transferPreviewText(d))}</p>
      ` : `
        <div class="field">
          <span class="field-label" id="draftWalletLabel">${d.type === 'income' ? 'Masuk ke dompet' : 'Bayar pakai'}</span>
          <div class="wallet-options" role="group" aria-labelledby="draftWalletLabel">${walletOptionsHtml('wallet', d.wallet)}</div>
        </div>
        <div class="field">
          <label class="field-label" for="draftCategory">Kategori</label>
          <div class="select-wrap">
            <span class="select-icon" id="draftCategoryIcon" aria-hidden="true">${icon(activeCat.icon)}</span>
            <select class="select-input" id="draftCategory" name="category">${categoryOptions}</select>
            <span class="select-caret" aria-hidden="true">${icon('chevron-down')}</span>
          </div>
        </div>
        ${d.type === 'expense' && d.category === 'bensin' ? `
          <div class="field" id="fuelTypeField">
            <span class="field-label">Jenis Bensin (Pertalite)</span>
            <div class="segmented type-segments" role="group" aria-label="Pilih jenis bensin">
              ${FUEL_TYPES.map((f) => `<button class="segment ${(d.fuelType || 'spbu') === f.id ? 'is-active' : ''}" type="button" data-action="draft-fuel-type" data-fuel-type="${f.id}" aria-pressed="${(d.fuelType || 'spbu') === f.id}">${escapeHTML(f.short)} · Rp ${escapeHTML(formatInputNumber(String(f.pricePerLiter)))}/L</button>`).join('')}
            </div>
            <div class="quick-amounts" role="group" aria-label="Pilih cepat liter bensin" style="margin-top:8px">
              ${[1, 2, 3, 4, 5].map((l) => {
                const price = getFuelType(d.fuelType || 'spbu').pricePerLiter * l;
                return `<button class="quick-chip ${d.amount === price ? 'is-active' : ''}" type="button" data-action="draft-fuel-liter" data-liter="${l}">${l} L</button>`;
              }).join('')}
            </div>
            <p class="field-hint" id="fuelInfoHint">${escapeHTML(fuelInfoText(d))}</p>
          </div>
        ` : ''}
      `}

      <div class="field">
        <label class="field-label" for="draftNote">Catatan</label>
        <input class="text-input" id="draftNote" name="note" type="text" maxlength="80" autocomplete="off" placeholder="${escapeHTML(notePlaceholder)}" value="${escapeHTML(d.note || '')}">
        <div class="quick-notes" role="group" aria-label="Catatan cepat">
          ${quickNotes.map((note) => `<button class="quick-chip ${d.note === note ? 'is-active' : ''}" type="button" data-action="draft-note" data-note="${escapeHTML(note)}">${escapeHTML(note)}</button>`).join('')}
        </div>
      </div>

      <div class="field">
        <label class="field-label" for="draftDate">Tanggal</label>
        <input class="text-input date-input" id="draftDate" name="date" type="date" value="${escapeHTML(d.date || '')}" max="${toISODate(new Date())}">
      </div>

      ${d.audioBlob ? `
        <div class="voice-note-box">
          <span class="voice-note-icon" aria-hidden="true">${icon('mic')}</span>
          <div class="voice-note-copy"><strong>Voice note</strong><span>Rekaman ${escapeHTML(formatDuration(d.audioDuration))}</span></div>
          ${audioButtonHtml('draft')}
        </div>` : ''}

      <p class="form-error" id="draftError" role="alert" ${sheet.error ? '' : 'hidden'}>${icon('info')}<span>${escapeHTML(sheet.error || '')}</span></p>

      <div class="sheet-actions">
        <button class="btn primary block btn-lg pressable" type="submit">${icon('check')}${isEdit ? 'SIMPAN PERUBAHAN' : 'SIMPAN TRANSAKSI'}</button>
        ${isEdit ? `<button class="btn danger-outline block pressable" type="button" data-action="delete-tx" data-id="${escapeHTML(sheet.txId)}">${icon('trash')}HAPUS CATATAN</button>` : ''}
      </div>
    </form>`;
}

function detailSheetHtml() {
  const sheet = state.sheet;
  const tx = state.txns.find((item) => item.id === sheet.txId);
  if (!tx) {
    return `
      ${sheetHeader('Detail', 'Tidak ditemukan')}
      <p class="sheet-lead">Catatan ini sudah tidak ada di perangkatmu.</p>
      <button class="btn primary block pressable" type="button" data-action="close-sheet">TUTUP</button>`;
  }
  const cat = categoryOf(tx);
  const isTransfer = tx.type === 'transfer';
  const amountLabel = isTransfer ? formatRupiah(tx.amount) : amountWithSign(tx);
  const typeLabel = tx.type === 'income' ? 'Pemasukan' : tx.type === 'expense' ? 'Pengeluaran' : 'Pindah saldo';
  const rows = [['Jenis', typeLabel]];
  if (isTransfer) {
    rows.push(['Dari dompet', walletLabel(tx.fromWallet)]);
    rows.push(['Ke dompet', walletLabel(tx.toWallet)]);
  } else {
    rows.push(['Dompet', walletLabel(tx.wallet)]);
    rows.push(['Kategori', cat.label]);
  }
  rows.push(['Tanggal', formatFullDate(tx.date)]);
  rows.push(['Waktu catat', formatTime(tx.createdAt)]);
  if (tx.sample) rows.push(['Sumber', 'Data contoh']);

  return `
    ${sheetHeader('Detail catatan', 'Struk')}
    <div class="detail-ticket">
      <div class="detail-ticket-head">
        <span class="cat-tile lg tone-${cat.tone}" aria-hidden="true">${icon(cat.icon)}</span>
        <div class="detail-ticket-copy">
          <h3>${escapeHTML(tx.note)}</h3>
          <p>${escapeHTML(isTransfer ? `${walletLabel(tx.fromWallet)} ke ${walletLabel(tx.toWallet)}` : cat.label)}</p>
        </div>
      </div>
      <p class="detail-amount ${escapeHTML(tx.type)}">${escapeHTML(amountLabel)}</p>
      <div class="detail-ticket-foot">
        <span class="detail-type">${escapeHTML(typeLabel)}</span>
        ${tx.sample ? '<span class="badge badge-sample">Contoh</span>' : ''}
        ${sourceBadges(tx)}
      </div>
    </div>
    <dl class="detail-list">
      ${rows.map(([label, value]) => `<div class="detail-row"><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}
    </dl>
    ${tx.transcript ? `<div class="transcript-box"><span class="transcript-label">${icon(tx.audioBlob ? 'mic' : 'edit')}${tx.audioBlob ? 'Ucapan' : 'Kalimat'}</span><p>&ldquo;${escapeHTML(tx.transcript)}&rdquo;</p></div>` : ''}
    ${tx.audioBlob ? `
      <div class="voice-note-box">
        <span class="voice-note-icon" aria-hidden="true">${icon('mic')}</span>
        <div class="voice-note-copy"><strong>Voice note</strong><span>Rekaman ${escapeHTML(formatDuration(tx.audioDuration))}</span></div>
        ${audioButtonHtml(`tx-${tx.id}`)}
      </div>` : ''}
    ${tx.sample ? `<p class="sheet-notice">${icon('info')}<span>Ini data contoh. Menyimpan perubahan menjadikannya data asli dan mengganti contoh lainnya.</span></p>` : ''}
    <div class="sheet-actions">
      <button class="btn yellow block pressable" type="button" data-action="edit-tx" data-id="${escapeHTML(tx.id)}">${icon('edit')}UBAH CATATAN</button>
      <button class="btn danger-outline block pressable" type="button" data-action="delete-tx" data-id="${escapeHTML(tx.id)}">${icon('trash')}HAPUS CATATAN</button>
    </div>`;
}

function installSheetHtml() {
  return `
    ${sheetHeader('Panduan', 'Pasang aplikasi')}
    <p class="sheet-lead">Catang bisa dipasang seperti aplikasi biasa, gratis dan tanpa akun.</p>
    <ol class="install-steps">
      <li><span class="step-num">01</span><div><strong>Chrome atau Edge di komputer</strong><span>Klik ikon pasang di bilah alamat, atau buka menu tiga titik lalu pilih &ldquo;Instal Catang&rdquo;.</span></div></li>
      <li><span class="step-num blue">02</span><div><strong>Android (Chrome)</strong><span>Buka menu tiga titik, pilih &ldquo;Instal aplikasi&rdquo; atau &ldquo;Tambahkan ke layar utama&rdquo;.</span></div></li>
      <li><span class="step-num red">03</span><div><strong>iPhone (Safari)</strong><span>Ketuk tombol Bagikan, lalu pilih &ldquo;Tambah ke Layar Utama&rdquo;.</span></div></li>
    </ol>
    <p class="field-hint">Setelah terpasang, Catang terbuka layar penuh dan tetap bisa dipakai tanpa sinyal.</p>
    <button class="btn primary block pressable" type="button" data-action="close-sheet">${icon('check')}MENGERTI</button>`;
}

function syncAudioButtons() {
  document.querySelectorAll('[data-action="toggle-audio"]').forEach((btn) => {
    const key = btn.dataset.audioKey;
    const active = Boolean(state.audio.el && state.audio.key === key && state.audio.playing);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.setAttribute('aria-label', active ? 'Jeda voice note' : 'Putar voice note');
    btn.innerHTML = `${icon(active ? 'pause' : 'play')}<span class="audio-btn-label">${active ? 'JEDA' : 'PUTAR'}</span>`;
  });
}

function sheetHtml() {
  const sheet = state.sheet;
  if (sheet.type === 'voice') return voiceSheetHtml();
  if (sheet.type === 'draft') return draftSheetHtml();
  if (sheet.type === 'detail') return detailSheetHtml();
  if (sheet.type === 'install') return installSheetHtml();
  return '';
}

function renderSheet() {
  if (!state.sheet) return;
  els.sheet.innerHTML = sheetHtml();
  els.sheet.dataset.sheet = state.sheet.type;
  syncAudioButtons();
}

function rerenderSheet() {
  if (!state.sheet) return;
  const scroll = els.sheet.scrollTop;
  renderSheet();
  els.sheet.scrollTop = scroll;
}

function sheetHistoryState() {
  return history.state && history.state.catangSheet ? history.state : null;
}

function focusSheetStart() {
  const sheet = state.sheet;
  if (!sheet) return;
  let target = null;
  if (sheet.focusSelector) target = els.sheet.querySelector(sheet.focusSelector);
  if (!target && sheet.autoFocus === 'amount') target = els.sheet.querySelector('#draftAmount');
  if (!target && sheet.autoFocus === 'note') target = els.sheet.querySelector('#draftNote');
  if (!target) target = els.sheet.querySelector('[data-autofocus]') || els.sheet;
  if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
}

function openSheet(nextSheet) {
  const firstOpen = !state.sheet;
  const prevType = state.sheet ? state.sheet.type : null;
  if (firstOpen) {
    state.lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  } else if (state.sheet !== nextSheet) {
    stopAudio();
  }
  state.sheet = nextSheet;
  clearTimeout(state.sheetHideTimer);
  els.sheetLayer.hidden = false;
  const keepScroll = firstOpen ? 0 : els.sheet.scrollTop;
  renderSheet();
  els.sheet.scrollTop = keepScroll;

  if (firstOpen) {
    els.sheetLayer.classList.remove('is-open');
    requestAnimationFrame(() => {
      if (state.sheet) els.sheetLayer.classList.add('is-open');
    });
    if (!sheetHistoryState()) history.pushState({ catangSheet: nextSheet.type }, '');
  } else {
    els.sheetLayer.classList.add('is-open');
    if (sheetHistoryState() && prevType !== nextSheet.type) {
      history.replaceState({ catangSheet: nextSheet.type }, '');
    }
  }
  focusSheetStart();
}

function closeSheet({ fromHistory = false } = {}) {
  if (!state.sheet) return;
  cleanupVoice();
  stopAudio();
  state.sheet = null;
  els.sheetLayer.classList.remove('is-open');
  els.sheet.dataset.sheet = '';
  clearTimeout(state.sheetHideTimer);
  const finish = () => {
    if (!state.sheet) {
      els.sheetLayer.hidden = true;
      els.sheet.innerHTML = '';
    }
  };
  if (prefersReducedMotion()) finish();
  else state.sheetHideTimer = setTimeout(finish, 200);
  if (!fromHistory && sheetHistoryState()) history.back();
  const last = state.lastFocused;
  state.lastFocused = null;
  const focusTarget = last && document.contains(last) && last !== document.body
    ? last
    : document.querySelector('.tab[aria-current="page"]') || document.querySelector('.tab-mic');
  if (focusTarget && typeof focusTarget.focus === 'function') {
    try { focusTarget.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
}

function stopAudio() {
  const current = state.audio;
  state.audio = { el: null, key: null, url: null, playing: false };
  if (current.el) {
    try {
      current.el.pause();
      current.el.src = '';
    } catch { /* ignore */ }
  }
  if (current.url) URL.revokeObjectURL(current.url);
  syncAudioButtons();
}

function toggleAudio(key, blob) {
  if (!blob) return;
  if (state.audio.el && state.audio.key === key) {
    const el = state.audio.el;
    if (state.audio.playing) el.pause();
    else {
      el.play().catch(() => {
        stopAudio();
        toast('Audio tidak bisa diputar di browser ini.', { tone: 'error' });
      });
    }
    return;
  }
  stopAudio();
  let url;
  let el;
  try {
    url = URL.createObjectURL(blob);
    el = new Audio(url);
  } catch {
    toast('Audio tidak bisa diputar di browser ini.', { tone: 'error' });
    return;
  }
  state.audio = { el, key, url, playing: false };
  el.addEventListener('play', () => {
    if (state.audio.el === el) {
      state.audio.playing = true;
      syncAudioButtons();
    }
  });
  el.addEventListener('pause', () => {
    if (state.audio.el === el) {
      state.audio.playing = false;
      syncAudioButtons();
    }
  });
  el.addEventListener('ended', () => {
    if (state.audio.el === el) stopAudio();
  });
  el.addEventListener('error', () => {
    if (state.audio.el === el) {
      stopAudio();
      toast('Audio tidak bisa diputar di browser ini.', { tone: 'error' });
    }
  });
  el.play().catch(() => {
    if (state.audio.el === el) {
      stopAudio();
      toast('Audio tidak bisa diputar di browser ini.', { tone: 'error' });
    }
  });
}

function hideToast(immediate = false) {
  clearTimeout(state.toastTimer);
  clearTimeout(state.toastHideTimer);
  els.toast.classList.remove('is-open');
  const finish = () => {
    if (!els.toast.classList.contains('is-open')) {
      els.toast.hidden = true;
      els.toast.innerHTML = '';
      state.toastAction = null;
    }
  };
  if (immediate || prefersReducedMotion()) finish();
  else state.toastHideTimer = setTimeout(finish, 180);
}

function toast(message, { tone = 'ink', action = null, duration = 4200 } = {}) {
  clearTimeout(state.toastTimer);
  clearTimeout(state.toastHideTimer);
  state.toastAction = action && typeof action.run === 'function' ? action.run : null;
  els.toast.className = `toast tone-${tone}`;
  els.toast.innerHTML = `<span class="toast-msg">${escapeHTML(message)}</span>${action ? `<button class="toast-action" type="button" data-toast-action>${escapeHTML(action.label || 'URUNGKAN')}</button>` : ''}`;
  els.toast.hidden = false;
  requestAnimationFrame(() => els.toast.classList.add('is-open'));
  state.toastTimer = setTimeout(() => hideToast(), duration + (action ? 1600 : 0));
}

function render() {
  renderViews();
  if (state.view === 'home') renderHome();
  else if (state.view === 'transaksi') renderTransactions();
  else if (state.view === 'laporan') renderReport();
  else if (state.view === 'atur') renderSettings();
}

function switchView(view) {
  if (!VIEWS.includes(view)) return;
  if (state.view !== view) {
    state.view = view;
    render();
  }
  els.appScroll.scrollTop = 0;
}

function showOnboarding() {
  els.onboarding.hidden = false;
  const first = els.onboarding.querySelector('[data-action="onboarding-sample"]');
  if (first) setTimeout(() => first.focus({ preventScroll: true }), 80);
}


function voiceErrorMessage(code) {
  if (code === 'permission') return 'Izin mikrofon ditolak. Izinkan akses mikrofon di pengaturan browser, atau ketik saja transaksinya di bawah.';
  if (code === 'mic') return 'Mikrofon tidak ditemukan. Coba lagi atau ketik saja transaksinya di bawah.';
  if (code === 'unsupported') return 'Browser ini belum bisa merekam suara. Ketik saja transaksinya di bawah.';
  return 'Gagal memulai rekaman. Coba lagi atau ketik saja transaksinya di bawah.';
}

function cleanupVoice() {
  clearInterval(state.voiceTimer);
  clearTimeout(state.voiceStopGuard);
  state.voiceTimer = null;
  state.voiceStopGuard = null;
  state.voiceBusy = false;
  if (state.voice) {
    const capture = state.voice;
    state.voice = null;
    try { capture.cancel(); } catch { /* ignore */ }
  }
}

function updateVoiceLive() {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'voice') return;
  const liveEl = document.getElementById('voiceLiveText');
  if (!liveEl) return;
  const text = [sheet.final, sheet.interim].filter(Boolean).join(' ');
  liveEl.textContent = text || 'Mendengarkan...';
  liveEl.classList.toggle('has-text', Boolean(text));
}

function openVoiceSheet() {
  openSheet({
    type: 'voice',
    phase: 'idle',
    text: '',
    error: '',
    interim: '',
    final: '',
    elapsed: 0,
  });
}

async function startVoice() {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'voice') return;
  if (sheet.phase === 'recording' || sheet.phase === 'processing' || state.voiceBusy) return;
  cleanupVoice();
  sheet.error = '';
  sheet.final = '';
  sheet.interim = '';
  sheet.elapsed = 0;
  sheet.phase = 'recording';
  state.voiceBusy = true;
  rerenderSheet();

  const capture = new VoiceCapture({
    onTranscript: ({ final, interim }) => {
      if (state.sheet !== sheet) return;
      sheet.final = final || '';
      sheet.interim = interim || '';
      updateVoiceLive();
    },
    onLevel: (level, bars) => {
      if (state.sheet !== sheet || sheet.phase !== 'recording') return;
      const barEls = els.sheet.querySelectorAll('.voice-wave i');
      barEls.forEach((el, idx) => {
        const v = bars && bars[idx] !== undefined ? bars[idx] : level;
        const pct = Math.max(16, Math.round(v * 100));
        el.style.height = `${pct}%`;
      });
    },
    onSpeechError: () => {},
    onError: ({ code }) => {
      cleanupVoice();
      if (state.sheet !== sheet) return;
      sheet.phase = 'idle';
      sheet.error = voiceErrorMessage(code);
      rerenderSheet();
    },
    onComplete: (result) => handleVoiceComplete(sheet, result),
  });
  state.voice = capture;
  state.voiceBusy = false;

  let started = false;
  try {
    started = await capture.start();
  } catch {
    started = false;
  }

  if (state.sheet !== sheet) {
    if (state.voice === capture) cleanupVoice();
    else {
      try { capture.cancel(); } catch { /* ignore */ }
    }
    return;
  }
  if (!started) {
    if (state.voice === capture) {
      cleanupVoice();
      sheet.phase = 'idle';
      if (!sheet.error) sheet.error = voiceErrorMessage('mic');
      rerenderSheet();
    }
    return;
  }
  if (state.voice !== capture) return;

  clearInterval(state.voiceTimer);
  state.voiceTimer = setInterval(() => {
    if (state.sheet !== sheet || sheet.phase !== 'recording') return;
    sheet.elapsed = capture.elapsed;
    const timerEl = document.getElementById('voiceTimer');
    if (timerEl) timerEl.textContent = formatDuration(sheet.elapsed);
    if (sheet.elapsed >= MAX_RECORDING_SECONDS) stopVoice();
  }, 200);
}

function stopVoice() {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'voice') return;
  if (sheet.phase !== 'recording' || !state.voice) return;
  sheet.phase = 'processing';
  rerenderSheet();
  const capture = state.voice;
  try { capture.stop(); } catch { /* ignore */ }
  clearTimeout(state.voiceStopGuard);
  state.voiceStopGuard = setTimeout(() => {
    if (state.sheet !== sheet || sheet.phase !== 'processing') return;
    cleanupVoice();
    sheet.phase = 'idle';
    sheet.error = 'Rekaman belum selesai diproses. Coba lagi atau ketik saja.';
    rerenderSheet();
  }, 5000);
}

function handleVoiceComplete(sheet, result) {
  clearTimeout(state.voiceStopGuard);
  state.voiceStopGuard = null;
  cleanupVoice();
  if (state.sheet !== sheet) return;

  const transcript = String(result.transcript || '').replace(/\s+/g, ' ').trim();
  const extra = {
    audioBlob: result.audioBlob || null,
    audioMime: result.audioMime || (result.audioBlob ? result.audioBlob.type : '') || '',
    audioDuration: Number(result.audioDuration) || 0,
    source: 'voice',
  };

  if (transcript) {
    const parsed = parseVoiceInput(transcript);
    const draft = draftFromParsed(parsed, { ...extra, transcript });
    const notice = parsed.amount > 0 ? '' : 'Nominal belum terbaca dari ucapan. Lengkapi di bawah ya.';
    openSheet({
      type: 'draft',
      mode: 'new',
      txId: null,
      draft,
      error: '',
      notice,
      autoFocus: parsed.amount > 0 ? null : 'amount',
    });
    return;
  }

  const draft = blankDraft({ ...extra, transcript: '' });
  let notice = 'Suara belum terbaca. Rekaman tetap tersimpan, isi detailnya di bawah.';
  if (!speechSupported) notice = 'Browser ini belum bisa mengubah suara jadi teks. Rekaman tetap tersimpan, isi detailnya di bawah.';
  else if (result.networkError) notice = 'Transkripsi butuh koneksi dan sedang gagal. Rekaman tetap tersimpan, isi detailnya di bawah.';
  openSheet({
    type: 'draft',
    mode: 'new',
    txId: null,
    draft,
    error: '',
    notice,
    autoFocus: 'amount',
  });
}

function submitVoiceText(form) {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'voice') return;
  const input = form.querySelector('[name="text"]');
  const text = String(input ? input.value : '').replace(/\s+/g, ' ').trim();
  if (!text) {
    sheet.error = 'Tulis dulu transaksinya. Contoh: "Bensin 20 ribu cash".';
    rerenderSheet();
    const nextInput = document.getElementById('voiceTextInput');
    if (nextInput) nextInput.focus();
    return;
  }
  const parsed = parseVoiceInput(text);
  const draft = draftFromParsed(parsed, { transcript: text, source: 'manual' });
  const notice = parsed.amount > 0 ? '' : 'Nominal belum terbaca dari kalimat itu. Lengkapi di bawah ya.';
  openSheet({
    type: 'draft',
    mode: 'new',
    txId: null,
    draft,
    error: '',
    notice,
    autoFocus: parsed.amount > 0 ? null : 'amount',
  });
}

function useVoiceExample(text) {
  const sentence = String(text || '').trim();
  if (!sentence) return;
  const parsed = parseVoiceInput(sentence);
  const draft = draftFromParsed(parsed, { transcript: sentence, source: 'manual' });
  openSheet({ type: 'draft', mode: 'new', txId: null, draft, error: '', notice: '', autoFocus: null });
}

function openNewDraft() {
  openSheet({
    type: 'draft',
    mode: 'new',
    txId: null,
    draft: blankDraft(),
    error: '',
    notice: '',
    autoFocus: 'amount',
  });
}

function openDetail(id) {
  const tx = state.txns.find((item) => item.id === id);
  if (!tx) return;
  openSheet({ type: 'detail', txId: id });
}

function openEditTx(id) {
  const tx = state.txns.find((item) => item.id === id);
  if (!tx) return;
  openSheet({
    type: 'draft',
    mode: 'edit',
    txId: tx.id,
    draft: draftFromTransaction(tx),
    error: '',
    notice: '',
    autoFocus: null,
  });
}

function syncDraftFromInputs() {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft') return;
  const d = sheet.draft;
  const amountEl = els.sheet.querySelector('#draftAmount');
  const noteEl = els.sheet.querySelector('#draftNote');
  const dateEl = els.sheet.querySelector('#draftDate');
  const catEl = els.sheet.querySelector('#draftCategory');
  if (amountEl) d.amount = digitsToNumber(amountEl.value);
  if (noteEl) d.note = noteEl.value.slice(0, 80);
  if (dateEl) d.date = dateEl.value;
  if (catEl) d.category = catEl.value;
}

function validateDraft(draft) {
  if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
    return { field: '#draftAmount', message: 'Nominal wajib diisi dan harus lebih dari 0.' };
  }
  if (draft.amount > 1e13) {
    return { field: '#draftAmount', message: 'Nominal terlalu besar. Periksa lagi jumlahnya.' };
  }
  if (!isValidISODate(draft.date)) {
    return { field: '#draftDate', message: 'Tanggal belum diisi atau tidak valid.' };
  }
  if (draft.type === 'transfer') {
    if (!isWalletId(draft.fromWallet) || !isWalletId(draft.toWallet)) {
      return { field: null, message: 'Pilih dompet asal dan dompet tujuan.' };
    }
    if (draft.fromWallet === draft.toWallet) {
      return { field: null, message: 'Dompet asal dan tujuan harus berbeda.' };
    }
    return null;
  }
  if (!isWalletId(draft.wallet)) {
    return { field: null, message: 'Pilih dompet untuk transaksi ini.' };
  }
  if (!isCategoryOfType(draft.category, draft.type)) {
    return { field: '#draftCategory', message: 'Pilih kategori yang sesuai.' };
  }
  return null;
}

function showDraftError(error) {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft') return;
  sheet.error = error.message;
  const box = document.getElementById('draftError');
  if (box) {
    box.hidden = false;
    const span = box.querySelector('span');
    if (span) span.textContent = error.message;
    else box.textContent = error.message;
  }
  const field = error.field ? els.sheet.querySelector(error.field) : null;
  if (field && typeof field.focus === 'function') {
    field.focus();
    if (typeof field.select === 'function') field.select();
  }
}

function stampForDate(date) {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${date}T${hh}:${mm}:${ss}`;
}

function changeDraftType(type) {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft' || !['expense', 'income', 'transfer'].includes(type)) return;
  syncDraftFromInputs();
  const draft = sheet.draft;
  draft.type = type;
  if (type === 'transfer') {
    draft.wallet = null;
    draft.category = 'transfer';
    if (!isWalletId(draft.fromWallet)) draft.fromWallet = 'gopay';
    if (!isWalletId(draft.toWallet) || draft.toWallet === draft.fromWallet) {
      draft.toWallet = draft.fromWallet === 'cash' ? 'gopay' : 'cash';
    }
  } else {
    if (draft.category === 'transfer' || !isCategoryOfType(draft.category, type)) {
      draft.category = categoriesFor(type)[0].id;
    }
    if (!isWalletId(draft.wallet)) draft.wallet = type === 'income' ? 'gopay' : 'cash';
    if (!isWalletId(draft.fromWallet)) draft.fromWallet = 'gopay';
    if (!isWalletId(draft.toWallet) || draft.toWallet === draft.fromWallet) {
      draft.toWallet = draft.fromWallet === 'cash' ? 'gopay' : 'cash';
    }
  }
  sheet.error = '';
  sheet.notice = '';
  sheet.focusSelector = `[data-action="draft-type"][data-type="${type}"]`;
  openSheet(sheet);
}

function changeDraftWallet(field, walletId) {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft' || !isWalletId(walletId)) return;
  if (!['wallet', 'fromWallet', 'toWallet'].includes(field)) return;
  syncDraftFromInputs();
  const draft = sheet.draft;
  const opposite = (id) => (id === 'cash' ? 'gopay' : 'cash');

  if (draft.type === 'transfer') {
    if (field === 'fromWallet') {
      if (draft.toWallet === walletId) draft.toWallet = draft.fromWallet;
      draft.fromWallet = walletId;
      if (draft.toWallet === draft.fromWallet) draft.toWallet = opposite(walletId);
    } else if (field === 'toWallet') {
      if (draft.fromWallet === walletId) draft.fromWallet = draft.toWallet;
      draft.toWallet = walletId;
      if (draft.toWallet === draft.fromWallet) draft.fromWallet = opposite(walletId);
    } else {
      return;
    }
  } else {
    if (field !== 'wallet') return;
    draft.wallet = walletId;
  }
  sheet.error = '';
  sheet.focusSelector = `[data-action="draft-wallet"][data-field="${field}"][data-wallet="${walletId}"]`;
  openSheet(sheet);
}

function setDraftAmount(raw) {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft') return;
  const amount = Math.max(0, Math.round(Number(raw) || 0));
  sheet.draft.amount = amount;
  const input = els.sheet.querySelector('#draftAmount');
  if (input) input.value = amount > 0 ? formatInputNumber(String(amount)) : '';
  els.sheet.querySelectorAll('[data-action="draft-amount-set"]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.amount) === amount);
  });
  updateDraftPreview();
}

function setDraftNote(note) {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft') return;
  const value = String(note || '').slice(0, 80);
  sheet.draft.note = value;
  const input = els.sheet.querySelector('#draftNote');
  if (input) input.value = value;
  els.sheet.querySelectorAll('[data-action="draft-note"]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.note === value);
  });
}

function updateDraftPreview() {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft') return;
  const preview = document.getElementById('draftPreview');
  if (preview && sheet.draft.type === 'transfer') {
    preview.textContent = transferPreviewText(sheet.draft);
  }
}

async function confirmDialog({ title, message, confirmLabel = 'HAPUS', cancelLabel = 'BATAL' }) {
  const dialog = els.confirmDialog;
  dialog.innerHTML = `
    <form method="dialog" class="confirm-box">
      <span class="confirm-icon" aria-hidden="true">${icon('trash')}</span>
      <h2 class="confirm-title" id="confirmTitle">${escapeHTML(title)}</h2>
      <p class="confirm-message" id="confirmMessage">${escapeHTML(message)}</p>
      <div class="confirm-actions">
        <button class="btn white pressable" type="submit" value="cancel">${escapeHTML(cancelLabel)}</button>
        <button class="btn danger pressable" type="submit" value="confirm">${escapeHTML(confirmLabel)}</button>
      </div>
    </form>`;
  dialog.returnValue = '';
  return new Promise((resolve) => {
    const onClose = () => {
      dialog.removeEventListener('close', onClose);
      resolve(dialog.returnValue === 'confirm');
    };
    dialog.addEventListener('close', onClose);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else {
      dialog.setAttribute('open', '');
      resolve(false);
    }
  });
}

async function submitDraft() {
  const sheet = state.sheet;
  if (!sheet || sheet.type !== 'draft' || sheet.busy) return;
  syncDraftFromInputs();
  const draft = sheet.draft;
  const error = validateDraft(draft);
  if (error) {
    showDraftError(error);
    return;
  }

  sheet.busy = true;
  const submitBtn = els.sheet.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const existing = sheet.mode === 'edit' && sheet.txId
      ? state.txns.find((tx) => tx.id === sheet.txId) || null
      : null;
    const isEdit = Boolean(existing);
    const now = new Date().toISOString();
    const createdAt = existing && existing.date === draft.date ? existing.createdAt : stampForDate(draft.date);
    const isTransfer = draft.type === 'transfer';
    const fallbackNote = isTransfer ? 'Pindah saldo' : getCategory(draft.category, draft.type).label;
    const tx = {
      id: isEdit ? existing.id : uid(),
      type: draft.type,
      amount: Math.round(draft.amount),
      category: isTransfer ? 'transfer' : draft.category,
      note: String(draft.note || '').trim().slice(0, 80) || fallbackNote,
      wallet: isTransfer ? null : draft.wallet,
      fromWallet: isTransfer ? draft.fromWallet : null,
      toWallet: isTransfer ? draft.toWallet : null,
      date: draft.date,
      createdAt,
      updatedAt: now,
      source: draft.source === 'voice' || draft.audioBlob ? 'voice' : 'manual',
      transcript: String(draft.transcript || '').slice(0, 500),
      audioBlob: draft.audioBlob || null,
      audioMime: draft.audioBlob ? (draft.audioMime || draft.audioBlob.type || 'audio/webm') : '',
      audioDuration: draft.audioBlob ? Math.max(0, Number(draft.audioDuration) || 0) : 0,
      sample: false,
    };

    const hadSamples = state.txns.some((item) => item.sample);
    await removeSamplesIfNeeded();
    await putTransaction(tx);
    if (state.settings.dataMode !== 'real') await saveSettings({ dataMode: 'real' });
    const index = state.txns.findIndex((item) => item.id === tx.id);
    if (index >= 0) state.txns.splice(index, 1, tx);
    else state.txns.push(tx);

    sheet.busy = false;
    state.month = startOfMonth(fromISODate(tx.date));
    closeSheet();
    render();
    const sampleNote = hadSamples ? ' Data contoh diganti data asli.' : '';
    toast(`${isEdit ? 'Perubahan tersimpan' : 'Transaksi tersimpan'}.${sampleNote}`);
  } catch (saveError) {
    console.error(saveError);
    sheet.busy = false;
    if (submitBtn) submitBtn.disabled = false;
    toast('Gagal menyimpan transaksi. Coba lagi.', { tone: 'error' });
  }
}

async function restoreTransactions(list) {
  if (!list.length) return;
  await putTransactions(list);
  const ids = new Set(list.map((tx) => tx.id));
  state.txns = [...state.txns.filter((tx) => !ids.has(tx.id)), ...list];
  render();
}

async function deleteTx(id) {
  const tx = state.txns.find((item) => item.id === id);
  if (!tx) return;
  const ok = await confirmDialog({
    title: 'Hapus catatan ini?',
    message: `${tx.note} sebesar ${formatRupiah(tx.amount)} akan dihapus dari perangkat ini.`,
    confirmLabel: 'HAPUS',
  });
  if (!ok) return;
  try {
    await deleteTransaction(id);
  } catch (error) {
    console.error(error);
    toast('Gagal menghapus catatan.', { tone: 'error' });
    return;
  }
  state.txns = state.txns.filter((item) => item.id !== id);
  if (state.sheet) closeSheet();
  if (state.view === 'laporan') state.reportMode = state.reportMode === 'income' ? 'income' : 'expense';
  render();
  toast('Catatan dihapus.', {
    tone: 'warn',
    action: {
      label: 'URUNGKAN',
      run: async () => {
        try {
          await restoreTransactions([tx]);
          toast('Catatan dikembalikan.');
        } catch {
          toast('Gagal mengembalikan catatan.', { tone: 'error' });
        }
      },
    },
  });
}

async function clearSamplesData() {
  const samples = state.txns.filter((tx) => tx.sample);
  if (!samples.length) return;
  try {
    await deleteTransactions(samples.map((tx) => tx.id));
  } catch (error) {
    console.error(error);
    toast('Gagal menghapus data contoh.', { tone: 'error' });
    return;
  }
  state.txns = state.txns.filter((tx) => !tx.sample);
  try { await saveSettings({ dataMode: 'real' }); } catch { /* state already updated */ }
  render();
  toast('Data contoh dihapus.', {
    tone: 'warn',
    action: {
      label: 'URUNGKAN',
      run: async () => {
        try {
          await restoreTransactions(samples);
          await saveSettings({ dataMode: 'sample' });
          render();
        } catch {
          toast('Gagal mengembalikan data contoh.', { tone: 'error' });
        }
      },
    },
  });
}

async function exportData() {
  try {
    const transactions = [];
    for (const tx of sortTxns(state.txns)) {
      const record = {
        id: tx.id,
        type: tx.type,
        amount: tx.amount,
        category: tx.category,
        note: tx.note,
        wallet: tx.wallet || null,
        fromWallet: tx.fromWallet || null,
        toWallet: tx.toWallet || null,
        date: tx.date,
        createdAt: tx.createdAt,
        updatedAt: tx.updatedAt || tx.createdAt,
        source: tx.source || 'manual',
        transcript: tx.transcript || '',
        audioMime: tx.audioMime || '',
        audioDuration: Number(tx.audioDuration) || 0,
        sample: Boolean(tx.sample),
      };
      if (tx.audioBlob) {
        try {
          record.audioBase64 = await blobToBase64(tx.audioBlob);
          record.audioMime = record.audioMime || tx.audioBlob.type || 'audio/webm';
        } catch { /* audio dilewati kalau gagal dibaca */ }
      }
      transactions.push(record);
    }

    const payload = {
      app: 'catang',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: {
        budget: Number(state.settings.budget) || 0,
        openingBalances: normalizeOpening(state.settings.openingBalances),
      },
      transactions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `catang-backup-${toISODate(new Date())}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    toast(`Cadangan berisi ${transactions.length} catatan diunduh.`);
  } catch (error) {
    console.error(error);
    toast('Gagal membuat cadangan.', { tone: 'error' });
  }
}

async function handleImportFile() {
  const file = els.importFile.files && els.importFile.files[0];
  els.importFile.value = '';
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) {
    toast('File cadangan terlalu besar (maksimal 25 MB).', { tone: 'error' });
    return;
  }
  let payload;
  try {
    payload = JSON.parse(await file.text());
  } catch {
    toast('File bukan cadangan Catang yang valid.', { tone: 'error' });
    return;
  }
  const rawList = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.transactions) ? payload.transactions : null;
  if (!rawList) {
    toast('File tidak berisi daftar transaksi Catang.', { tone: 'error' });
    return;
  }
  if (rawList.length > 50000) {
    toast('Isi cadangan terlalu banyak untuk dimuat sekaligus.', { tone: 'error' });
    return;
  }
  const transactions = rawList.map(normalizeImportedTransaction).filter(Boolean);
  if (!transactions.length) {
    toast('Tidak ada transaksi valid di file itu.', { tone: 'error' });
    return;
  }
  const ok = await confirmDialog({
    title: 'Impor cadangan?',
    message: `${transactions.length} catatan akan dimuat. Data yang ada di perangkat ini akan diganti.`,
    confirmLabel: 'IMPOR',
  });
  if (!ok) return;

  const settings = !Array.isArray(payload) && payload.settings && typeof payload.settings === 'object' ? payload.settings : {};
  const budgetRaw = Number(settings.budget);
  const budget = Number.isFinite(budgetRaw) && budgetRaw > 0 ? Math.round(Math.min(budgetRaw, 1e12)) : DEFAULT_BUDGET;
  const opening = normalizeOpening(settings.openingBalances);
  const hasSample = transactions.some((tx) => tx.sample);
  const dataMode = hasSample ? 'sample' : 'real';

  try {
    await clearAllData();
    await putTransactions(transactions);
    await setSetting('onboarded', true);
    await setSetting('budget', budget);
    await setSetting('openingBalances', opening);
    await setSetting('dataMode', dataMode);
  } catch (error) {
    console.error(error);
    toast('Gagal memuat cadangan.', { tone: 'error' });
    return;
  }

  state.txns = transactions;
  state.settings = { onboarded: true, budget, dataMode, openingBalances: opening };
  state.filter = { query: '', type: 'all', wallet: 'all' };
  state.month = startOfMonth(new Date());
  if (state.sheet) closeSheet();
  render();
  els.appScroll.scrollTop = 0;
  toast(`Cadangan dimuat: ${transactions.length} catatan.`);
}

async function resetAllData() {
  const ok = await confirmDialog({
    title: 'Hapus semua data?',
    message: 'Semua transaksi, saldo awal, dan anggaran di perangkat ini akan dihapus. Tindakan ini tidak bisa dibatalkan.',
    confirmLabel: 'HAPUS SEMUA',
  });
  if (!ok) return;
  try {
    await clearAllData();
    await setSetting('onboarded', true);
  } catch (error) {
    console.error(error);
    toast('Gagal menghapus data.', { tone: 'error' });
    return;
  }
  state.txns = [];
  state.settings = { onboarded: true, budget: DEFAULT_BUDGET, dataMode: null, openingBalances: emptyOpening() };
  state.filter = { query: '', type: 'all', wallet: 'all' };
  state.month = startOfMonth(new Date());
  if (state.sheet) closeSheet();
  state.view = 'home';
  render();
  els.appScroll.scrollTop = 0;
  toast('Semua data dihapus. Mulai dari nol.');
}

async function submitBudget(form) {
  const input = form.querySelector('[name="budget"]');
  const value = digitsToNumber(input ? input.value : '');
  if (value > 1e12) {
    toast('Anggaran terlalu besar. Periksa lagi jumlahnya.', { tone: 'error' });
    if (input) input.focus();
    return;
  }
  try {
    await saveSettings({ budget: value });
  } catch (error) {
    console.error(error);
    toast('Gagal menyimpan anggaran.', { tone: 'error' });
    return;
  }
  render();
  toast(value > 0 ? `Anggaran bulanan disimpan: ${formatRupiah(value)}.` : 'Anggaran bulanan dimatikan.');
}

async function submitDailyTarget(form) {
  const input = form.querySelector('[name="dailyTarget"]');
  const value = digitsToNumber(input ? input.value : '');
  if (value > 1e12) {
    toast('Target terlalu besar. Periksa lagi jumlahnya.', { tone: 'error' });
    if (input) input.focus();
    return;
  }
  try {
    await saveSettings({ dailyTarget: value });
  } catch (error) {
    console.error(error);
    toast('Gagal menyimpan target harian.', { tone: 'error' });
    return;
  }
  render();
  toast(value > 0 ? `Target pendapatan harian disimpan: ${formatRupiah(value)}.` : 'Target pendapatan harian dimatikan.');
}

async function submitOpening(form) {
  const opening = {};
  for (const wallet of WALLETS) {
    const input = form.querySelector(`[name="opening_${wallet.id}"]`);
    opening[wallet.id] = signedDigitsToNumber(input ? input.value : '');
  }
  try {
    await saveSettings({ openingBalances: opening });
  } catch (error) {
    console.error(error);
    toast('Gagal menyimpan saldo awal.', { tone: 'error' });
    return;
  }
  render();
  toast('Saldo awal dompet disimpan & tersinkron.');
}

async function finishOnboarding(useSample) {
  if (state.onboardingBusy) return;
  state.onboardingBusy = true;
  const buttons = [...els.onboarding.querySelectorAll('button')];
  buttons.forEach((btn) => { btn.disabled = true; });
  try {
    if (useSample) {
      await seedSampleData();
    } else {
      state.txns = [];
      state.month = startOfMonth(new Date());
      state.settings = { onboarded: true, budget: DEFAULT_BUDGET, dataMode: null, openingBalances: emptyOpening() };
      await saveSettings({
        onboarded: true,
        budget: DEFAULT_BUDGET,
        dataMode: null,
        openingBalances: emptyOpening(),
      });
    }
    els.onboarding.hidden = true;
    state.view = 'home';
    state.filter = { query: '', type: 'all', wallet: 'all' };
    render();
    els.appScroll.scrollTop = 0;
    try { els.appScroll.focus({ preventScroll: true }); } catch { /* ignore */ }
    toast(useSample
      ? 'Data contoh siap. Saldo tiap dompet sudah terisi.'
      : 'Siap. Catat transaksi pertamamu lewat suara atau ketik.');
  } catch (error) {
    console.error(error);
    toast('Gagal menyiapkan data. Coba lagi.', { tone: 'error' });
  } finally {
    state.onboardingBusy = false;
    buttons.forEach((btn) => { btn.disabled = false; });
  }
}

async function installApp() {
  const promptEvent = state.deferredPrompt;
  if (!promptEvent) {
    openSheet({ type: 'install' });
    return;
  }
  try {
    promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    state.deferredPrompt = null;
    toast(choice && choice.outcome === 'accepted'
      ? 'Catang dipasang di perangkatmu.'
      : 'Pemasangan dibatalkan. Bisa dicoba lagi kapan saja.');
  } catch (error) {
    console.error(error);
    state.deferredPrompt = null;
    toast('Pemasangan belum bisa dimulai dari sini. Ikuti langkah pemasangan manual.', { tone: 'warn' });
  }
  if (state.view === 'atur') renderSettings();
}

function handleToggleAudio(key) {
  if (!key) return;
  let blob = null;
  if (key === 'draft') {
    blob = state.sheet && state.sheet.type === 'draft' ? state.sheet.draft.audioBlob : null;
  } else if (key.startsWith('tx-')) {
    const tx = state.txns.find((item) => `tx-${item.id}` === key);
    blob = tx ? tx.audioBlob : null;
  }
  if (blob) toggleAudio(key, blob);
}

function focusSetting(id) {
  const el = document.getElementById(id);
  if (!el) return;
  try {
    el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  } catch { /* ignore */ }
  setTimeout(() => {
    if (document.contains(el)) el.focus({ preventScroll: true });
  }, prefersReducedMotion() ? 0 : 260);
}

function formatMoneyInput(el) {
  const raw = el.value;
  const selStart = el.selectionStart ?? raw.length;
  const digitsBefore = raw.slice(0, selStart).replace(/\D/g, '').length;
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  const formatted = formatInputNumber(digits);
  if (raw !== formatted) {
    el.value = formatted;
    if (document.activeElement === el && typeof el.setSelectionRange === 'function') {
      let pos = 0;
      let seen = 0;
      while (pos < formatted.length && seen < digitsBefore) {
        if (/\d/.test(formatted[pos])) seen += 1;
        pos += 1;
      }
      el.setSelectionRange(pos, pos);
    }
  }
  return digits;
}

function formatSignedMoneyInput(el) {
  const raw = el.value;
  const selStart = el.selectionStart ?? raw.length;
  const negative = raw.trim().startsWith('-');
  const digitsBefore = raw.slice(0, selStart).replace(/\D/g, '').length;
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  const formatted = digits ? `${negative ? '-' : ''}${formatInputNumber(digits)}` : (negative ? '-' : '');
  if (raw !== formatted) {
    el.value = formatted;
    if (document.activeElement === el && typeof el.setSelectionRange === 'function') {
      let pos = negative && formatted.startsWith('-') ? 1 : 0;
      let seen = 0;
      while (pos < formatted.length && seen < digitsBefore) {
        if (/\d/.test(formatted[pos])) seen += 1;
        pos += 1;
      }
      el.setSelectionRange(pos, pos);
    }
  }
  return digits;
}

async function runAction(action, target) {
  switch (action) {
    case 'open-voice':
      openVoiceSheet();
      break;
    case 'close-sheet':
      closeSheet();
      break;
    case 'open-form':
      openNewDraft();
      break;
    case 'open-detail':
      openDetail(target.dataset.id);
      break;
    case 'edit-tx':
      openEditTx(target.dataset.id);
      break;
    case 'delete-tx':
      await deleteTx(target.dataset.id);
      break;
    case 'open-wallet': {
      const wallet = target.dataset.wallet;
      state.filter = { query: '', type: 'all', wallet: isWalletId(wallet) ? wallet : 'all' };
      switchView('transaksi');
      break;
    }
    case 'set-filter':
      state.filter.type = FILTERS.some((f) => f.id === target.dataset.filter) ? target.dataset.filter : 'all';
      renderTransactions();
      break;
    case 'set-wallet-filter':
      state.filter.wallet = isWalletId(target.dataset.wallet) ? target.dataset.wallet : 'all';
      renderTransactions();
      break;
    case 'reset-wallet-filter':
      state.filter.wallet = 'all';
      renderTransactions();
      break;
    case 'reset-filter':
      state.filter = { query: '', type: 'all', wallet: 'all' };
      renderTransactions();
      break;
    case 'clear-search':
      state.filter.query = '';
      renderTransactions();
      els.txnSearch.focus();
      break;
    case 'month-prev':
      shiftMonth(-1);
      break;
    case 'month-next':
      shiftMonth(1);
      break;
    case 'see-all':
      switchView('transaksi');
      break;
    case 'report-mode':
      state.reportMode = target.dataset.mode === 'income' ? 'income' : 'expense';
      renderReport();
      break;
    case 'open-settings':
      switchView('atur');
      break;
    case 'go-budget':
      switchView('atur');
      focusSetting('budgetInput');
      break;
    case 'go-daily-target':
      switchView('atur');
      focusSetting('dailyTargetInput');
      break;
    case 'quick-daily-target': {
      const amount = Math.max(0, Number(target.dataset.amount) || 0);
      const input = document.getElementById('dailyTargetInput');
      if (input) {
        input.value = amount > 0 ? formatInputNumber(String(amount)) : '';
        input.focus();
      }
      break;
    }
    case 'draft-fuel-type': {
      const sheet = state.sheet;
      if (!sheet || sheet.type !== 'draft') break;
      syncDraftFromInputs();
      sheet.draft.fuelType = target.dataset.fuelType === 'eceran' ? 'eceran' : 'spbu';
      rerenderSheet();
      break;
    }
    case 'draft-fuel-liter': {
      const sheet = state.sheet;
      if (!sheet || sheet.type !== 'draft') break;
      syncDraftFromInputs();
      const liters = Math.max(1, Number(target.dataset.liter) || 1);
      const fuel = getFuelType(sheet.draft.fuelType || 'spbu');
      sheet.draft.amount = fuel.pricePerLiter * liters;
      rerenderSheet();
      break;
    }
    case 'edit-opening':
      switchView('atur');
      focusSetting('opening-cash');
      break;
    case 'quick-budget': {
      const amount = Math.max(0, Number(target.dataset.amount) || 0);
      const input = document.getElementById('budgetInput');
      if (input) {
        input.value = amount > 0 ? formatInputNumber(String(amount)) : '';
        input.focus();
      }
      break;
    }
    case 'export-data':
      await exportData();
      break;
    case 'pick-import':
      els.importFile.click();
      break;
    case 'reset-data':
      await resetAllData();
      break;
    case 'install-app':
      await installApp();
      break;
    case 'onboarding-sample':
      await finishOnboarding(true);
      break;
    case 'onboarding-fresh':
      await finishOnboarding(false);
      break;
    case 'clear-samples':
      await clearSamplesData();
      break;
    case 'voice-start':
      await startVoice();
      break;
    case 'voice-stop':
      stopVoice();
      break;
    case 'voice-example':
      useVoiceExample(target.dataset.text);
      break;
    case 'draft-type':
      changeDraftType(target.dataset.type);
      break;
    case 'draft-wallet':
      changeDraftWallet(target.dataset.field, target.dataset.wallet);
      break;
    case 'draft-amount-set':
      setDraftAmount(target.dataset.amount);
      break;
    case 'draft-note':
      setDraftNote(target.dataset.note);
      break;
    case 'toggle-audio':
      handleToggleAudio(target.dataset.audioKey);
      break;
    default:
      break;
  }
}

function runSafely(task) {
  Promise.resolve(task).catch((error) => {
    console.error(error);
    toast('Terjadi kendala. Coba lagi ya.', { tone: 'error' });
  });
}

function handleClick(event) {
  const target = event.target;
  if (!target || typeof target.closest !== 'function') return;

  const toastBtn = target.closest('[data-toast-action]');
  if (toastBtn) {
    const run = state.toastAction;
    hideToast(true);
    if (run) runSafely(run());
    return;
  }

  const navTarget = target.closest('[data-nav]');
  if (navTarget) {
    event.preventDefault();
    switchView(navTarget.dataset.nav);
    return;
  }

  const actionTarget = target.closest('[data-action]');
  if (!actionTarget || actionTarget.disabled) return;
  runSafely(runAction(actionTarget.dataset.action, actionTarget));
}

function handleSubmit(event) {
  const form = event.target;
  if (!form || typeof form.closest !== 'function') return;
  const formEl = form.closest('form[data-form]');
  if (!formEl) return;
  const kind = formEl.dataset.form;
  if (kind === 'draft') {
    event.preventDefault();
    runSafely(submitDraft());
  } else if (kind === 'budget') {
    event.preventDefault();
    runSafely(submitBudget(formEl));
  } else if (kind === 'daily-target') {
    event.preventDefault();
    runSafely(submitDailyTarget(formEl));
  } else if (kind === 'opening') {
    event.preventDefault();
    runSafely(submitOpening(formEl));
  } else if (kind === 'voice-text') {
    event.preventDefault();
    runSafely(submitVoiceText(formEl));
  }
}

function syncDraftCategoryIcon() {
  if (!state.sheet || state.sheet.type !== 'draft') return;
  const iconEl = els.sheet.querySelector('#draftCategoryIcon');
  if (!iconEl) return;
  const cat = getCategory(state.sheet.draft.category, state.sheet.draft.type);
  iconEl.innerHTML = icon(cat.icon);
}

function handleInput(event) {
  const el = event.target;
  if (!el || typeof el.id !== 'string') return;

  if (el === els.txnSearch) {
    state.filter.query = el.value;
    els.txnSearchClear.hidden = !el.value;
    renderTransactions();
    return;
  }
  if (el.id === 'budgetInput' || el.id === 'dailyTargetInput') {
    formatMoneyInput(el);
    return;
  }
  if (el.id.startsWith('opening-')) {
    formatSignedMoneyInput(el);
    return;
  }
  if (el.id === 'voiceTextInput') {
    if (state.sheet && state.sheet.type === 'voice') state.sheet.text = el.value;
    return;
  }
  if (el.id === 'draftAmount') {
    if (!state.sheet || state.sheet.type !== 'draft') return;
    formatMoneyInput(el);
    state.sheet.draft.amount = digitsToNumber(el.value);
    els.sheet.querySelectorAll('[data-action="draft-amount-set"]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.amount) === state.sheet.draft.amount);
    });
    updateDraftPreview();
    const fuelHint = document.getElementById('fuelInfoHint');
    if (fuelHint && state.sheet.draft.category === 'bensin') {
      fuelHint.textContent = fuelInfoText(state.sheet.draft);
    }
    return;
  }
  if (el.id === 'draftNote') {
    if (!state.sheet || state.sheet.type !== 'draft') return;
    state.sheet.draft.note = el.value.slice(0, 80);
    els.sheet.querySelectorAll('[data-action="draft-note"]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.note === state.sheet.draft.note);
    });
    return;
  }
  if (el.id === 'draftDate') {
    if (state.sheet && state.sheet.type === 'draft') state.sheet.draft.date = el.value;
    return;
  }
  if (el.id === 'draftCategory') {
    if (state.sheet && state.sheet.type === 'draft') {
      syncDraftFromInputs();
      const prevCat = state.sheet.draft.category;
      state.sheet.draft.category = el.value;
      if (el.value === 'bensin' && !state.sheet.draft.fuelType) state.sheet.draft.fuelType = 'spbu';
      syncDraftCategoryIcon();
      if ((prevCat === 'bensin') !== (el.value === 'bensin')) rerenderSheet();
    }
  }
}

function handleChange(event) {
  const el = event.target;
  if (!el || typeof el.id !== 'string') return;
  if (el.id === 'draftCategory' && state.sheet && state.sheet.type === 'draft') {
    syncDraftFromInputs();
    const prevCat = state.sheet.draft.category;
    state.sheet.draft.category = el.value;
    if (el.value === 'bensin' && !state.sheet.draft.fuelType) state.sheet.draft.fuelType = 'spbu';
    syncDraftCategoryIcon();
    if ((prevCat === 'bensin') !== (el.value === 'bensin')) rerenderSheet();
  }
}

function handleKeydown(event) {
  if (event.key === 'Escape' && state.sheet) {
    event.preventDefault();
    closeSheet();
    return;
  }
  const onboardingOpen = !els.onboarding.hidden;
  if (event.key === 'Tab') {
    if (state.sheet) trapFocus(event, els.sheet);
    else if (onboardingOpen) trapFocus(event, els.onboarding);
    return;
  }
  if (event.key === 'Enter' && event.target && event.target.id === 'txnSearch') {
    event.preventDefault();
    event.target.blur();
  }
}

function handlePopState() {
  if (state.sheet) closeSheet({ fromHistory: true });
}

function bindEvents() {
  document.addEventListener('click', handleClick);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('input', handleInput);
  document.addEventListener('change', handleChange);
  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('popstate', handlePopState);
  els.importFile.addEventListener('change', () => runSafely(handleImportFile()));

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredPrompt = event;
    if (state.view === 'atur') renderSettings();
  });
  window.addEventListener('appinstalled', () => {
    state.deferredPrompt = null;
    toast('Catang terpasang di perangkatmu.');
    if (state.view === 'atur') renderSettings();
  });
}


function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service worker tidak aktif:', error);
    });
  });
}

async function init() {
  bindEvents();
  registerServiceWorker();
  let storageFailed = false;
  try {
    await loadData();
  } catch (error) {
    console.error(error);
    storageFailed = true;
  }
  render();
  if (!state.settings.onboarded) showOnboarding();
  else els.onboarding.hidden = true;
  if (storageFailed) {
    toast('Penyimpanan lokal tidak tersedia di browser ini. Catatan baru tidak akan tersimpan permanen.', {
      tone: 'error',
      duration: 8000,
    });
  }
}

init().catch((error) => {
  console.error(error);
});
