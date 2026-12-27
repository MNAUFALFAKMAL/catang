export const CATEGORIES = {
  expense: [
    { id: 'food', label: 'Makan & Minum', icon: 'food', tone: 'red', chart: '#dc341e' },
    { id: 'bensin', label: 'Bensin', icon: 'transport', tone: 'blue', chart: '#1e40c9' },
    { id: 'parents', label: 'Orang tua', icon: 'family', tone: 'yellow', chart: '#e67e22' },
    { id: 'shopping', label: 'Belanja', icon: 'shopping', tone: 'yellow', chart: '#ffc900' },
    { id: 'bills', label: 'Tagihan', icon: 'bills', tone: 'ink', chart: '#0f0d0a' },
    { id: 'fun', label: 'Hiburan', icon: 'fun', tone: 'blue', chart: '#6c8cf0' },
    { id: 'health', label: 'Kesehatan', icon: 'health', tone: 'red', chart: '#9e2415' },
    { id: 'education', label: 'Pendidikan', icon: 'education', tone: 'paper', chart: '#b9ad97' },
    { id: 'family', label: 'Keluarga', icon: 'family', tone: 'yellow', chart: '#f07a1a' },
    { id: 'other-expense', label: 'Lainnya', icon: 'other', tone: 'paper', chart: '#6b655c' },
  ],
  income: [
    { id: 'ojek', label: 'Ojek online', icon: 'ojek', tone: 'blue', chart: '#1e40c9' },
    { id: 'salary', label: 'Gaji', icon: 'salary', tone: 'ink', chart: '#0f766e' },
    { id: 'bonus', label: 'Bonus', icon: 'bonus', tone: 'yellow', chart: '#ffc900' },
    { id: 'business', label: 'Usaha', icon: 'business', tone: 'red', chart: '#dc341e' },
    { id: 'investment', label: 'Investasi', icon: 'invest', tone: 'ink', chart: '#0f0d0a' },
    { id: 'gift', label: 'Hadiah', icon: 'gift', tone: 'yellow', chart: '#f07a1a' },
    { id: 'other-income', label: 'Lainnya', icon: 'other', tone: 'paper', chart: '#6b655c' },
  ],
};

export const TRANSFER_CATEGORY = {
  id: 'transfer',
  label: 'Pindah saldo',
  icon: 'transfer',
  tone: 'blue',
  chart: '#1e40c9',
  type: 'transfer',
};

const FALLBACKS = {
  expense: { id: 'other-expense', label: 'Lainnya', icon: 'other', type: 'expense', tone: 'paper', chart: '#6b655c' },
  income: { id: 'other-income', label: 'Lainnya', icon: 'other', type: 'income', tone: 'paper', chart: '#6b655c' },
};

export const CATEGORY_MAP = {};

for (const type of ['expense', 'income']) {
  for (const category of CATEGORIES[type]) {
    CATEGORY_MAP[category.id] = { ...category, type };
  }
}

export function categoriesFor(type) {
  return CATEGORIES[type === 'income' ? 'income' : 'expense'];
}

export const FUEL_TYPES = [
  { id: 'spbu', label: 'Bensin SPBU', short: 'SPBU', fuel: 'Pertalite', pricePerLiter: 10000 },
  { id: 'eceran', label: 'Bensin Eceran', short: 'Eceran', fuel: 'Pertalite', pricePerLiter: 13000 },
];

export function getFuelType(id) {
  return FUEL_TYPES.find((item) => item.id === id) || FUEL_TYPES[0];
}

export function getCategory(id, type) {
  if (id === 'transfer' || type === 'transfer') return TRANSFER_CATEGORY;
  if (id === 'transport') id = 'bensin';
  if (CATEGORY_MAP[id] && (!type || CATEGORY_MAP[id].type === type)) return CATEGORY_MAP[id];
  if (CATEGORY_MAP[id] && !type) return CATEGORY_MAP[id];
  return FALLBACKS[type === 'income' ? 'income' : 'expense'];
}

export function isCategoryOfType(id, type) {
  return Boolean(CATEGORY_MAP[id] && CATEGORY_MAP[id].type === type);
}

export const WALLETS = [
  { id: 'cash', label: 'Cash', icon: 'cash', tone: 'yellow', chart: '#ffc900', description: 'Uang tunai di tangan' },
  { id: 'gopay', label: 'GoPay', icon: 'wallet', tone: 'blue', chart: '#1e40c9', description: 'Saldo GoPay' },
  { id: 'dana', label: 'Dana', icon: 'wallet', tone: 'red', chart: '#dc341e', description: 'Saldo Dana' },
];

export const WALLET_MAP = Object.fromEntries(WALLETS.map((wallet) => [wallet.id, wallet]));

export function getWallet(id) {
  return WALLET_MAP[id] || WALLET_MAP.cash;
}

export function isWalletId(id) {
  return Boolean(WALLET_MAP[id]);
}
