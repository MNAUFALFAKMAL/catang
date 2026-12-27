import { isCategoryOfType } from './categories.js';

const SCALE_VALUES = {
  ribu: 1e3, rb: 1e3, rbu: 1e3, rebu: 1e3, k: 1e3,
  juta: 1e6, jt: 1e6, jut: 1e6, jutaan: 1e6,
  miliar: 1e9, milyar: 1e9,
};

const DIGIT_WORDS = {
  satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5,
  enam: 6, tujuh: 7, delapan: 8, sembilan: 9,
};

const NUMBER_WORDS = new Set([
  ...Object.keys(DIGIT_WORDS),
  ...Object.keys(SCALE_VALUES),
  'sepuluh', 'sebelas', 'puluh', 'belas', 'ratus', 'seratus',
  'seribu', 'sejuta', 'semiliar', 'setengah', 'se',
]);

const DIGIT_AMOUNT_RE = /(?:\b(?:rp|idr)\.?\s*)?(\d+(?:[.,]\d+)*)(?:\s*(ribu|rb|rbu|rebu|k|juta|jt|jut|jutaan|miliar|milyar))?(?![a-z0-9])/gi;

function parseNumericLiteral(literal) {
  const hasDot = literal.includes('.');
  const hasComma = literal.includes(',');
  let clean = literal;
  let decimal = false;
  let grouping = false;

  if (hasDot && hasComma) {
    const decimalSep = literal.lastIndexOf('.') > literal.lastIndexOf(',') ? '.' : ',';
    const groupSep = decimalSep === '.' ? ',' : '.';
    clean = literal.split(groupSep).join('').replace(decimalSep, '.');
    decimal = true;
    grouping = true;
  } else if (hasDot || hasComma) {
    const sep = hasDot ? '.' : ',';
    const parts = literal.split(sep);
    if (parts.length > 2) {
      clean = parts.join('');
      grouping = true;
    } else {
      const after = parts[1] || '';
      if (after.length === 3) {
        clean = parts[0] + after;
        grouping = true;
      } else {
        clean = `${parts[0]}.${after}`;
        decimal = true;
      }
    }
  }

  const value = Number(clean);
  return { value: Number.isFinite(value) ? value : 0, grouping, decimal };
}

function extractDigitCandidates(raw) {
  const candidates = [];
  const text = String(raw ?? '');
  DIGIT_AMOUNT_RE.lastIndex = 0;
  let match;
  while ((match = DIGIT_AMOUNT_RE.exec(text)) !== null) {
    const [full, literal, scaleWord = ''] = match;
    const scaleKey = scaleWord.toLowerCase();
    const scale = SCALE_VALUES[scaleKey] || 1;
    const parsed = parseNumericLiteral(literal);
    const value = Math.round(parsed.value * scale);
    if (!Number.isFinite(value) || value <= 0) continue;

    const hasCurrency = /^(?:rp|idr)/i.test(full.trim());
    const digitCount = literal.replace(/\D/g, '').length;
    let score = 0;
    if (hasCurrency) score += 3;
    if (scale > 1) score += 4;
    if (parsed.grouping || digitCount >= 4) score += 3;
    if (value >= 1000) score += 2;
    else if (value >= 100) score += 1;

    candidates.push({
      value,
      score,
      start: match.index,
      end: match.index + full.length,
      kind: 'digit',
    });
  }
  return candidates;
}

function extractWordCandidates(raw) {
  const text = String(raw ?? '').toLowerCase();
  const tokenRe = /[a-z]+/g;
  const candidates = [];
  let state = createWordState();

  const flush = () => {
    if (state.has) {
      const value = state.total + state.group;
      if (value > 0) {
        let score = 0;
        if (state.sawScale) score += 4;
        if (value >= 1000) score += 2;
        else if (value >= 100) score += 1;
        candidates.push({
          value: Math.round(value),
          score,
          start: state.start,
          end: state.end,
          kind: 'word',
        });
      }
    }
    state = createWordState();
  };

  let match;
  while ((match = tokenRe.exec(text)) !== null) {
    const token = match[0];
    if (!NUMBER_WORDS.has(token)) {
      flush();
      continue;
    }

    const nextState = processNumberWord(state, token);
    if (!nextState) {
      flush();
      continue;
    }
    if (!state.has) nextState.start = match.index;
    nextState.end = match.index + token.length;
    state = nextState;
  }
  flush();
  return candidates;
}

function createWordState() {
  return {
    total: 0,
    group: 0,
    pending: 0,
    has: false,
    sawScale: false,
    start: null,
    end: null,
  };
}

function processNumberWord(state, token) {
  const next = { ...state };

  if (Object.hasOwn(DIGIT_WORDS, token)) {
    const value = DIGIT_WORDS[token];
    next.group += value;
    next.pending = value;
    next.has = true;
    return next;
  }

  if (token === 'sepuluh') {
    next.group += 10;
    next.pending = 0;
    next.has = true;
    return next;
  }

  if (token === 'sebelas') {
    next.group += 11;
    next.pending = 0;
    next.has = true;
    return next;
  }

  if (token === 'puluh') {
    next.group += next.pending > 0 ? next.pending * 9 : 10;
    next.pending = 0;
    next.has = true;
    return next;
  }

  if (token === 'belas') {
    next.group += 10;
    next.pending = 0;
    next.has = true;
    return next;
  }

  if (token === 'ratus') {
    next.group += next.pending > 0 ? next.pending * 99 : 100;
    next.pending = 0;
    next.has = true;
    return next;
  }

  if (token === 'seratus') {
    next.group += 100;
    next.pending = 0;
    next.has = true;
    return next;
  }

  if (token === 'setengah') {
    next.group += 0.5;
    next.pending = 0;
    next.has = true;
    return next;
  }

  if (token === 'seribu' || token === 'sejuta' || token === 'semiliar') {
    const scale = token === 'seribu' ? 1e3 : token === 'sejuta' ? 1e6 : 1e9;
    next.total += (next.group || 1) * scale;
    next.group = 0;
    next.pending = 0;
    next.has = true;
    next.sawScale = true;
    return next;
  }

  if (Object.hasOwn(SCALE_VALUES, token)) {
    next.total += (next.group || 1) * SCALE_VALUES[token];
    next.group = 0;
    next.pending = 0;
    next.has = true;
    next.sawScale = true;
    return next;
  }

  return null;
}

export function extractAmount(raw) {
  const candidates = [...extractDigitCandidates(raw), ...extractWordCandidates(raw)];
  if (!candidates.length) return { amount: 0, start: -1, end: -1, kind: null };

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.value !== a.value) return b.value - a.value;
    return b.start - a.start;
  });

  const best = candidates[0];
  if (!Number.isFinite(best.value) || best.value <= 0 || best.value > 1e13) {
    return { amount: 0, start: -1, end: -1, kind: null };
  }
  return {
    amount: best.value,
    start: best.start,
    end: best.end,
    kind: best.kind,
  };
}

const INCOME_HINTS = [
  'pemasukan', 'uang masuk', 'masuk', 'terima', 'diterima',
  'dapat', 'dapet', 'gaji', 'gajian', 'upah', 'honor', 'bonus', 'thr', 'hadiah',
  'menang', 'cashback', 'refund', 'reimburse', 'dividen', 'bunga', 'profit', 'laba',
  'jual', 'jualan', 'penjualan', 'omzet', 'omset', 'pendapatan', 'bayaran', 'freelance',
  'freelancer', 'proyek', 'project', 'klien', 'client', 'komisi', 'insentif',
  'tunjangan', 'warisan', 'kiriman', 'transferan', 'uang saku', 'saku', 'beasiswa',
  'cuan', 'return', 'kupon', 'imbal hasil', 'capital gain', 'orderan',
  'ngojek', 'ojek', 'ojol', 'narik', 'penumpang', 'gojek', 'goride', 'gocar', 'grab',
  'tarik penumpang', 'antar penumpang', 'jasa antar', 'order',
];

const EXPENSE_HINTS = [
  'pengeluaran', 'keluar', 'uang keluar', 'beli', 'membeli',
  'dibeli', 'bayar', 'membayar', 'dibayar', 'belanja', 'jajan', 'makan', 'minum', 'kopi',
  'parkir', 'bensin', 'isi', 'tagihan', 'listrik', 'pulsa', 'sewa', 'kos', 'kontrakan',
  'cicilan', 'langganan', 'kirim', 'kasih', 'habis', 'pakai', 'pake', 'ongkos', 'tarif',
  'biaya', 'donasi', 'sumbang', 'servis', 'service', 'perbaiki', 'traktir', 'mentraktir',
  'top up', 'topup', 'isi ulang', 'arisan', 'setor', 'tf', 'beliin', 'belikan', 'bayarin',
  'jajanin', 'kado', 'sumbangan', 'denda', 'tilang', 'pajak', 'asuransi', 'premi',
  'naik', 'numpang', 'bakar', 'oli', 'tambal',
];

const EXPENSE_CATEGORY_HINTS = {
  bills: [
    'listrik', 'token', 'pln', 'air', 'pdam', 'pam', 'internet', 'wifi', 'indihome',
    'biznet', 'first media', 'pulsa', 'paket data', 'kuota', 'telkomsel', 'indosat', 'xl',
    'by u', 'bpjs', 'asuransi', 'premi', 'cicilan', 'kredit', 'sewa', 'kos', 'kosan',
    'kontrakan', 'iuran', 'iuran warga', 'langganan', 'netflix', 'spotify', 'youtube',
    'icloud', 'google one', 'hosting', 'vps', 'domain', 'pajak', 'pbb', 'stnk', 'sim',
    'utang', 'hutang', 'pinjaman', 'tagihan', 'air bersih', 'kebersihan', 'satpam',
    'kost', 'bayar kost', 'bayar kos', 'token listrik', 'biaya admin', 'admin bank',
  ],
  bensin: [
    'bensin', 'pertalite', 'pertamax', 'bbm', 'spbu', 'pom', 'pom bensin', 'eceran',
    'bensin spbu', 'bensin eceran', 'bensin motor', 'isi bensin', 'full tank',
  ],
  parents: [
    'orang tua', 'ortu', 'ayah', 'ibu', 'mama', 'papa', 'bunda', 'bapak', 'emak',
    'uang orang tua', 'kiriman orang tua', 'kasih ibu', 'kasih ayah', 'kasih ortu',
    'kasih mama', 'kasih papa', 'kasih bunda', 'buat ibu', 'buat ayah', 'buat ortu',
  ],
  food: [
    'makan', 'makanan', 'minum', 'minuman', 'kopi', 'es teh', 'teh', 'boba', 'jajan',
    'jajanan', 'camilan', 'snack', 'nasi', 'ayam', 'bakso', 'mie', 'mi', 'indomie', 'soto',
    'sate', 'warung', 'resto', 'restoran', 'cafe', 'kafe', 'kedai', 'gofood', 'go food',
    'grabfood', 'grab food', 'shopeefood', 'shopee food', 'pizza', 'burger', 'roti', 'buah',
    'sayur', 'sarapan', 'lunch', 'dinner', 'traktir', 'mentraktir', 'galon', 'air mineral',
    'aqua', 'jus', 'susu', 'seblak', 'martabak', 'gorengan', 'kue', 'es krim', 'eskrim',
    'coklat', 'cokelat', 'bebek', 'pecel', 'bubur', 'siomay', 'dimsum', 'ramen', 'sushi',
    'makan siang', 'makan malam', 'makan pagi', 'jajan pasar', 'kopi susu', 'kantin',
  ],
  health: [
    'obat', 'apotek', 'apotik', 'dokter', 'rumah sakit', 'klinik', 'puskesmas', 'vitamin',
    'suplemen', 'terapi', 'fisioterapi', 'gigi', 'dokter gigi', 'lab', 'laboratorium',
    'cek darah', 'medical check up', 'mcu', 'halodoc', 'alodokter', 'kacamata', 'lensa',
    'operasi', 'rawat inap', 'vaksin', 'imunisasi', 'psikolog', 'psikiater', 'kesehatan',
    'konsultasi dokter', 'obat flu', 'masker', 'hand sanitizer', 'skincare dokter',
  ],
  education: [
    'kursus', 'les', 'les privat', 'bimbel', 'bimbingan belajar', 'kuliah', 'ukt', 'spp',
    'sekolah', 'uang sekolah', 'buku', 'buku tulis', 'novel', 'komik', 'seminar', 'workshop',
    'bootcamp', 'udemy', 'coursera', 'skillshare', 'pelatihan', 'sertifikasi', 'ujian',
    'skripsi', 'tugas akhir', 'pendidikan', 'alat tulis', 'fotokopi', 'print', 'kursus online',
    'biaya kuliah', 'uang pangkal', 'daftar ulang',
  ],
  fun: [
    'nonton', 'bioskop', 'film', 'xxi', 'cgv', 'cinepolis', 'konser', 'musik', 'game',
    'steam', 'playstation', 'karaoke', 'liburan', 'libur', 'wisata', 'jalan jalan',
    'staycation', 'hotel', 'penginapan', 'villa', 'tiket', 'tiket konser', 'tiket masuk',
    'museum', 'kebun binatang', 'dufan', 'ancol', 'bowling', 'biliar', 'hobi', 'pesta',
    'nongkrong', 'gym', 'fitness', 'olahraga', 'futsal', 'badminton', 'renang', 'yoga',
    'sewa lapangan', 'top up game', 'top up ml', 'top up ff', 'diamond', 'voucher game',
    'netflix', 'spotify', 'rekreasi', 'hiburan', 'karaokean', 'nonton film',
  ],
  family: [
    'keluarga', 'adik', 'kakak', 'orang tua', 'ortu', 'ayah', 'ibu', 'mama', 'papa', 'bunda',
    'istri', 'suami', 'anak', 'anak anak', 'pampers', 'popok', 'susu anak', 'mainan',
    'uang bulanan', 'uang saku', 'uang jajan anak', 'biaya keluarga', 'keluarga besar',
    'nenek', 'kakek', 'om', 'tante', 'sepupu', 'kondangan', 'nikahan', 'pernikahan',
    'sumbangan keluarga', 'uang bulanan adik', 'uang bulanan orang tua', 'anak sekolah',
  ],
  shopping: [
    'baju', 'pakaian', 'kemeja', 'kaos', 'celana', 'jaket', 'sepatu', 'sandal', 'tas',
    'dompet', 'jam tangan', 'kacamata', 'belanja', 'belanjaan', 'minimarket', 'indomaret',
    'alfamart', 'alfamidi', 'supermarket', 'hypermart', 'transmart', 'shopee', 'tokopedia',
    'lazada', 'blibli', 'zalora', 'skincare', 'kosmetik', 'makeup', 'parfum', 'elektronik',
    'gadget', 'laptop', 'komputer', 'tv', 'televisi', 'kulkas', 'mesin cuci', 'perabot',
    'furniture', 'furnitur', 'dekorasi', 'tanaman', 'pot', 'pasar', 'mall', 'baju olahraga',
    'peralatan', 'aksesoris', 'handphone', 'hp baru', 'earphone', 'headset', 'charger',
    'belanja bulanan', 'belanja online', 'belanja baju', 'beli baju', 'beli sepatu',
  ],
};

const INCOME_CATEGORY_HINTS = {
  ojek: [
    'ngojek', 'ojek', 'ojol', 'narik', 'tarik penumpang', 'antar penumpang', 'penumpang',
    'gojek', 'goride', 'gocar', 'grab', 'orderan ojek', 'orderan gojek', 'orderan grab',
    'jasa antar', 'antar jemput', 'ojek online',
  ],
  salary: [
    'gaji', 'gajian', 'upah', 'honor', 'tunjangan', 'insentif', 'uang lembur', 'lembur',
    'gaji bulanan', 'gaji pokok', 'take home pay', 'penghasilan', 'pendapatan tetap',
  ],
  bonus: [
    'bonus', 'thr', 'komisi', 'tip', 'cashback', 'refund', 'reimburse', 'insentif',
    'hadiah proyek', 'bonus proyek', 'reward', 'poin', 'cash back', 'pengembalian dana',
    'komisi penjualan', 'uang lembur', 'tunjangan hari raya',
  ],
  investment: [
    'dividen', 'bunga', 'investasi', 'saham', 'reksadana', 'deposito', 'obligasi', 'kupon',
    'cuan', 'profit', 'return', 'staking', 'crypto', 'kripto', 'bitcoin', 'bunga bank',
    'imbal hasil', 'capital gain', 'hasil investasi', 'bunga deposito', 'deviden',
  ],
  business: [
    'usaha', 'jual', 'jualan', 'penjualan', 'omzet', 'omset', 'dagang', 'dagangan',
    'freelance', 'freelancer', 'proyek', 'project', 'klien', 'client', 'order', 'orderan',
    'pesanan', 'jasa', 'hasil jualan', 'untung', 'laba', 'bisnis', 'toko', 'warung',
    'bayaran proyek', 'bayaran freelance', 'komisi', 'marketplace',
  ],
  gift: [
    'hadiah', 'menang', 'undian', 'angpao', 'amplop', 'kiriman', 'uang saku', 'dari mama',
    'dari ibu', 'dari ayah', 'dari ortu', 'dari orang tua', 'dari nenek', 'dari kakek',
    'dari keluarga', 'uang dari', 'parcel', 'bingkisan', 'sumbangan', 'donasi masuk',
    'warisan', 'hibah',
  ],
};

function normalizeWords(raw) {
  return ` ${String(raw ?? '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

function countHints(padded, hints) {
  let count = 0;
  const seen = new Set();
  for (const hint of hints) {
    if (seen.has(hint)) continue;
    seen.add(hint);
    if (padded.includes(` ${hint} `)) count += 1;
  }
  return count;
}

function findWalletMentions(raw) {
  const padded = normalizeWords(raw);
  const mentions = [];
  const patterns = [
    ['gopay', /\b(?:gopay|go pay)\b/g],
    ['dana', /\bdana\b/g],
    ['cash', /\b(?:cash|tunai|kontan)\b/g],
  ];
  for (const [id, regex] of patterns) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(padded)) !== null) {
      mentions.push({ id, index: match.index, end: match.index + match[0].length });
    }
  }
  mentions.sort((a, b) => a.index - b.index);
  return { padded, mentions };
}

const RE_TARIK = /\b(?:tarik tunai|tarik saldo|penarikan|withdraw)\b/;
const RE_TOPUP = /\btop ?up\b(?!\s+(?:game|ml|ff|free fire|diamond|voucher|pulsa|kuota|paket|akun|steam|valorant|genshin))|\bisi saldo\b|\bisi dompet\b/;
const RE_MOVE = /\b(?:pindah(?:kan)?|tuker(?:an)?|tukar(?:an)?|mutasi)\b/;
const RE_CASH_IN = /\bcash (?:dapat|dapet|bertambah|masuk|plus)\b|\b(?:dapat|dapet) cash\b/;
const RE_BALANCE_FLOW = /\b(?:berkurang|bertambah|terpotong)\b/;

/**
 * Mendeteksi perpindahan saldo antar dompet (mis. tarik tunai GoPay ke Cash,
 * top up Dana dari Cash, atau Cash bertambah sementara GoPay berkurang).
 */
export function detectTransfer(raw) {
  const { padded, mentions } = findWalletMentions(raw);
  const ids = [...new Set(mentions.map((mention) => mention.id))];
  const count = mentions.length;

  const isTarik = RE_TARIK.test(padded);
  const isTopup = RE_TOPUP.test(padded);
  const isMove = RE_MOVE.test(padded) && count >= 1;
  const isCashIn = RE_CASH_IN.test(padded) && count >= 1;
  const isBalanceFlow = RE_BALANCE_FLOW.test(padded) && ids.length >= 2;
  const isWeakTransfer = !/\b(?:terima|diterima|dapat|dapet|kiriman|transferan)\b/.test(padded)
    && /\b(?:transfer|tf)\b/.test(padded)
    && count >= 1
    && /\b(?:ke|dari)\s+(?:gopay|go pay|dana|cash|tunai)\b/.test(padded);

  if (!isTarik && !isTopup && !isMove && !isCashIn && !isBalanceFlow && !isWeakTransfer) {
    return null;
  }

  if (isTarik) {
    const fromWallet = ids.find((id) => id !== 'cash') || 'gopay';
    return { fromWallet, toWallet: 'cash' };
  }

  if (isTopup) {
    const toWallet = ids.find((id) => id !== 'cash') || 'gopay';
    const fromWallet = ids.find((id) => id !== toWallet) || 'cash';
    return { fromWallet, toWallet };
  }

  let fromWallet = null;
  let toWallet = null;
  const sequence = [];
  for (const mention of mentions) {
    if (!sequence.includes(mention.id)) sequence.push(mention.id);
    const before = padded.slice(Math.max(0, mention.index - 18), mention.index);
    const after = padded.slice(mention.end, mention.end + 24);
    const looksFrom = /\b(?:dari|potong|pakai|pake|via)\s*$/.test(before)
      || /^\s*(?:berkurang|kurang|terpotong|keluar|minus)\b/.test(after);
    const looksTo = /\b(?:ke|masuk|jadi|tambah(?:kan)?|top up|topup|isi)\s*$/.test(before)
      || /^\s*(?:bertambah|tambah|dapat|dapet|masuk|terima|nerima|plus)\b/.test(after);
    if (looksFrom && !fromWallet) fromWallet = mention.id;
    else if (looksTo && !toWallet) toWallet = mention.id;
  }

  if (!fromWallet && !toWallet) {
    if (sequence.length >= 2) {
      [fromWallet, toWallet] = sequence;
    } else {
      fromWallet = sequence[0] || 'gopay';
      toWallet = otherWallet(fromWallet);
    }
  } else if (!fromWallet) {
    fromWallet = sequence.find((id) => id !== toWallet) || otherWallet(toWallet);
  } else if (!toWallet) {
    toWallet = sequence.find((id) => id !== fromWallet) || otherWallet(fromWallet);
  }

  if (fromWallet === toWallet) {
    toWallet = otherWallet(fromWallet);
  }
  return { fromWallet, toWallet };
}

function otherWallet(id) {
  return id === 'cash' ? 'gopay' : 'cash';
}

function detectWallet(raw, type) {
  const { mentions } = findWalletMentions(raw);
  if (mentions.length) return mentions[0].id;
  return type === 'income' ? 'gopay' : 'cash';
}

export function detectType(raw) {
  if (detectTransfer(raw)) return 'transfer';
  const padded = normalizeWords(raw);
  const income = countHints(padded, INCOME_HINTS);
  const expense = countHints(padded, EXPENSE_HINTS);
  return income > expense ? 'income' : 'expense';
}

export function detectCategory(raw, type) {
  if (type === 'transfer') return 'transfer';
  const padded = normalizeWords(raw);
  if (type === 'income') {
    for (const [category, hints] of Object.entries(INCOME_CATEGORY_HINTS)) {
      if (countHints(padded, hints) > 0) return category;
    }
    return 'other-income';
  }
  for (const [category, hints] of Object.entries(EXPENSE_CATEGORY_HINTS)) {
    if (countHints(padded, hints) > 0) return category;
  }
  return 'other-expense';
}

export function detectWalletId(raw) {
  const { mentions } = findWalletMentions(raw);
  return mentions[0]?.id || null;
}

const NOTE_STOP_WORDS = new Set([
  ...Object.keys(DIGIT_WORDS),
  ...Object.keys(SCALE_VALUES),
  'sepuluh', 'sebelas', 'puluh', 'belas', 'ratus', 'seratus',
  'seribu', 'sejuta', 'semiliar', 'setengah', 'se',
  'rp', 'idr', 'rupiah', 'k', 'rb', 'rbu', 'rebu', 'jt', 'jut', 'jutaan',
  'miliar', 'milyar',
  'gopay', 'go', 'pay', 'dana', 'cash', 'tunai', 'kontan', 'masuk',
  'dari', 'ke', 'pakai', 'pake', 'via', 'lewat',
]);

export function buildNote(raw, categoryLabel = 'Transaksi') {
  let text = String(raw ?? '').toLowerCase();
  text = text.replace(/\d+(?:[.,]\d+)*/g, ' ');
  text = text.replace(/[^a-z\s]/g, ' ');
  const words = text
    .split(/\s+/)
    .filter((word) => word && !NOTE_STOP_WORDS.has(word));

  let note = words.join(' ').trim();
  if (!note) note = categoryLabel;
  note = note.charAt(0).toUpperCase() + note.slice(1);
  if (note.length > 64) note = `${note.slice(0, 61).trimEnd()}...`;
  return note;
}

function transferNote(transcript) {
  const padded = normalizeWords(transcript);
  if (RE_TARIK.test(padded)) return 'Tarik tunai';
  if (RE_TOPUP.test(padded)) return 'Top up dompet';
  if (/\btu(?:ker|kar)(?:an)?\b/.test(padded)) return 'Tukar saldo';
  return 'Pindah saldo';
}

export function parseVoiceInput(raw) {
  const transcript = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const type = detectType(transcript);
  const { amount } = extractAmount(transcript);

  if (type === 'transfer') {
    const transfer = detectTransfer(transcript);
    return {
      transcript,
      type,
      amount,
      category: 'transfer',
      note: transferNote(transcript),
      wallet: null,
      fromWallet: transfer.fromWallet,
      toWallet: transfer.toWallet,
    };
  }

  const category = detectCategory(transcript, type);
  const resolvedCategory = isCategoryOfType(category, type) ? category : type === 'income' ? 'other-income' : 'other-expense';
  const padded = normalizeWords(transcript);
  let fuelType = null;
  if (resolvedCategory === 'bensin') {
    fuelType = /\b(?:eceran|botol|warung)\b/.test(padded) ? 'eceran' : 'spbu';
  }
  return {
    transcript,
    type,
    amount,
    category: resolvedCategory,
    fuelType,
    note: buildNote(transcript, categoryLabelFor(type, category)),
    wallet: detectWallet(transcript, type),
    fromWallet: null,
    toWallet: null,
  };
}

function categoryLabelFor(type, category) {
  const tables = {
    expense: {
      food: 'Makan & Minum', bensin: 'Bensin', parents: 'Orang tua', shopping: 'Belanja', bills: 'Tagihan',
      fun: 'Hiburan', health: 'Kesehatan', education: 'Pendidikan', family: 'Keluarga',
      'other-expense': 'Pengeluaran lain',
    },
    income: {
      ojek: 'Ojek online', salary: 'Gaji', bonus: 'Bonus', business: 'Usaha', investment: 'Investasi',
      gift: 'Hadiah', 'other-income': 'Pemasukan lain',
    },
  };
  return tables[type]?.[category] || 'Transaksi';
}
