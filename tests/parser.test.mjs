import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractAmount,
  detectType,
  detectCategory,
  detectTransfer,
  detectWalletId,
  buildNote,
  parseVoiceInput,
} from '../assets/js/parser.js';
import {
  formatRupiah,
  formatRupiahShort,
  formatInputNumber,
  digitsToNumber,
  formatDuration,
  formatMonthYear,
  toISODate,
  fromISODate,
  dateGroupLabel,
  formatShortDate,
} from '../assets/js/format.js';
import {
  getCategory,
  isCategoryOfType,
  categoriesFor,
  WALLETS,
  WALLET_MAP,
  getWallet,
  isWalletId,
  TRANSFER_CATEGORY,
} from '../assets/js/categories.js';

test('extractAmount membaca angka dengan format Indonesia', () => {
  const cases = [
    ['Beli kopi 30 ribu', 30000],
    ['Bayar listrik Rp 200.000', 200000],
    ['Gaji 8,5 juta', 8500000],
    ['Transfer 1.250.000', 1250000],
    ['Beli 2 kopi 30rb', 30000],
    ['Parkir 5000', 5000],
    ['Diskon 20 persen 50 ribu', 50000],
    ['Kopi 30.000,-', 30000],
    ['Rp 1.500.000', 1500000],
    ['1,5jt', 1500000],
    ['2.5 juta', 2500000],
    ['IDR 75000', 75000],
    ['Bonus 2,75 jt', 2750000],
    ['Token listrik Rp 100.000,00', 100000],
  ];
  for (const [text, expected] of cases) {
    assert.equal(extractAmount(text).amount, expected, text);
  }
});

test('extractAmount membaca angka dalam kata bahasa Indonesia', () => {
  const cases = [
    ['tiga puluh ribu', 30000],
    ['dua belas ribu lima ratus', 12500],
    ['seratus lima puluh ribu', 150000],
    ['dua juta lima ratus ribu', 2500000],
    ['satu setengah juta', 1500000],
    ['setengah juta', 500000],
    ['seribu', 1000],
    ['sejuta', 1000000],
    ['sembilan belas ribu', 19000],
    ['dua puluh', 20],
    ['tiga ratus dua puluh lima ribu', 325000],
    ['dua miliar lima ratus juta', 2500000000],
  ];
  for (const [text, expected] of cases) {
    assert.equal(extractAmount(text).amount, expected, text);
  }
});

test('extractAmount lebih memilih nominal utama daripada angka pendamping', () => {
  assert.equal(extractAmount('Beli 2 kopi tiga puluh ribu').amount, 30000);
  assert.equal(extractAmount('Bayar 2 tiket 150 ribu').amount, 150000);
  assert.equal(extractAmount('Gaji 8 juta dibagi 2').amount, 8000000);
  assert.equal(extractAmount('tidak ada nominal').amount, 0);
  assert.equal(extractAmount('').amount, 0);
});

test('detectType membedakan pemasukan dan pengeluaran', () => {
  assert.equal(detectType('Beli kopi 30 ribu'), 'expense');
  assert.equal(detectType('Gaji bulanan 8 juta'), 'income');
  assert.equal(detectType('Terima gaji 8 juta'), 'income');
  assert.equal(detectType('Dapat cashback 20 ribu'), 'income');
  assert.equal(detectType('Jual motor 5 juta'), 'income');
  assert.equal(detectType('Bayar gaji karyawan 3 juta'), 'expense');
  assert.equal(detectType('Transfer ke ibu 500 ribu'), 'expense');
  assert.equal(detectType('Pemasukan freelance 2 juta'), 'income');
  assert.equal(detectType('Pengeluaran harian 50 ribu'), 'expense');
  assert.equal(detectType('kira-kira 50 ribu'), 'expense');
  assert.equal(detectType('Ngojek 85 ribu masuk gopay'), 'income');
  assert.equal(detectType('Gaji 8,5 juta masuk dana'), 'income');
  assert.equal(detectType('Naik gojek 20 ribu cash'), 'expense');
  assert.equal(detectType('Tarik tunai gopay 100 ribu'), 'transfer');
  assert.equal(detectType('Top up gopay 50 ribu dari cash'), 'transfer');
  assert.equal(detectType('Top up game 50 ribu pakai gopay'), 'expense');
});

test('detectCategory memetakan kategori pengeluaran', () => {
  const cases = [
    ['Beli kopi 30 ribu', 'food'],
    ['Isi bensin 50 ribu', 'transport'],
    ['Parkir motor 5 ribu', 'transport'],
    ['Beli sepatu 300 ribu', 'shopping'],
    ['Belanja bulanan di minimarket 250 ribu', 'shopping'],
    ['Bayar listrik 200 ribu', 'bills'],
    ['Beli pulsa 50 ribu', 'bills'],
    ['Nonton bioskop 75 ribu', 'fun'],
    ['Beli obat di apotek 80 ribu', 'health'],
    ['Bayar kursus online 149 ribu', 'education'],
    ['Beli buku 90 ribu', 'education'],
    ['Kasih uang bulanan adik 300 ribu', 'family'],
    ['Transfer ke ibu 500 ribu', 'family'],
    ['Pengeluaran tak terduga 40 ribu', 'other-expense'],
  ];
  for (const [text, expected] of cases) {
    assert.equal(detectCategory(text, 'expense'), expected, text);
  }
});

test('detectCategory memetakan kategori pemasukan', () => {
  const cases = [
    ['Gaji bulanan 8 juta', 'salary'],
    ['Ngojek 85 ribu masuk gopay', 'ojek'],
    ['Narik penumpang 40 ribu dapet cash', 'ojek'],
    ['Orderan gojek 25 ribu masuk gopay', 'ojek'],
    ['Terima cashback 25 ribu', 'bonus'],
    ['Jual motor 5 juta', 'business'],
    ['Dividen saham 200 ribu', 'investment'],
    ['Dapat hadiah 100 ribu', 'gift'],
    ['Pemasukan lain 50 ribu', 'other-income'],
  ];
  for (const [text, expected] of cases) {
    assert.equal(detectCategory(text, 'income'), expected, text);
  }
});

test('parseVoiceInput menghasilkan transaksi terstruktur', () => {
  const coffee = parseVoiceInput('Beli kopi tiga puluh ribu');
  assert.deepEqual(coffee, {
    transcript: 'Beli kopi tiga puluh ribu',
    type: 'expense',
    amount: 30000,
    category: 'food',
    note: 'Beli kopi',
    wallet: 'cash',
    fromWallet: null,
    toWallet: null,
  });

  const salary = parseVoiceInput('Gaji bulanan delapan juta lima ratus ribu');
  assert.equal(salary.type, 'income');
  assert.equal(salary.amount, 8500000);
  assert.equal(salary.category, 'salary');
  assert.equal(salary.note, 'Gaji bulanan');
  assert.equal(salary.wallet, 'gopay');

  const withoutAmount = parseVoiceInput('Beli kopi');
  assert.equal(withoutAmount.amount, 0);
  assert.equal(withoutAmount.category, 'food');
  assert.equal(withoutAmount.wallet, 'cash');

  const empty = parseVoiceInput('');
  assert.equal(empty.amount, 0);
  assert.equal(empty.type, 'expense');
  assert.equal(empty.wallet, 'cash');
  assert.equal(isCategoryOfType(empty.category, 'expense'), true);
});

test('parseVoiceInput mengenali dompet pada pemasukan dan pengeluaran', () => {
  const ojek = parseVoiceInput('Ngojek 85 ribu masuk gopay');
  assert.equal(ojek.type, 'income');
  assert.equal(ojek.category, 'ojek');
  assert.equal(ojek.wallet, 'gopay');
  assert.equal(ojek.amount, 85000);

  const dana = parseVoiceInput('Ngojek 50 ribu masuk dana');
  assert.equal(dana.wallet, 'dana');
  assert.equal(dana.category, 'ojek');

  const bensin = parseVoiceInput('Bensin 20 ribu cash');
  assert.equal(bensin.type, 'expense');
  assert.equal(bensin.category, 'transport');
  assert.equal(bensin.wallet, 'cash');

  const goPayExpense = parseVoiceInput('Bayar bensin 30rb pakai gopay');
  assert.equal(goPayExpense.type, 'expense');
  assert.equal(goPayExpense.wallet, 'gopay');
  assert.equal(goPayExpense.note, 'Bayar bensin');

  const danaExpense = parseVoiceInput('Beli pulsa 50 ribu dari dana');
  assert.equal(danaExpense.wallet, 'dana');
  assert.equal(danaExpense.category, 'bills');
  assert.equal(detectWalletId('Ngojek 85 ribu masuk gopay'), 'gopay');
  assert.equal(detectWalletId('Tanpa dompet disebut'), null);
});

test('parseVoiceInput mengenali pindah saldo antar dompet dua arah', () => {
  const tarik = parseVoiceInput('Tarik tunai gopay 100 ribu');
  assert.deepEqual(tarik, {
    transcript: 'Tarik tunai gopay 100 ribu',
    type: 'transfer',
    amount: 100000,
    category: 'transfer',
    note: 'Tarik tunai',
    wallet: null,
    fromWallet: 'gopay',
    toWallet: 'cash',
  });

  const tarikDefault = parseVoiceInput('Tarik tunai 50 ribu');
  assert.equal(tarikDefault.type, 'transfer');
  assert.equal(tarikDefault.fromWallet, 'gopay');
  assert.equal(tarikDefault.toWallet, 'cash');

  const topup = parseVoiceInput('Top up gopay 50 ribu dari cash');
  assert.equal(topup.type, 'transfer');
  assert.equal(topup.fromWallet, 'cash');
  assert.equal(topup.toWallet, 'gopay');
  assert.equal(topup.note, 'Top up dompet');

  const tukar = parseVoiceInput('Dana tuker cash 100 ribu');
  assert.equal(tukar.type, 'transfer');
  assert.equal(tukar.fromWallet, 'dana');
  assert.equal(tukar.toWallet, 'cash');

  const cashBertambah = parseVoiceInput('cash dapat 10 ribu gopay berkurang');
  assert.equal(cashBertambah.type, 'transfer');
  assert.equal(cashBertambah.fromWallet, 'gopay');
  assert.equal(cashBertambah.toWallet, 'cash');
  assert.equal(cashBertambah.amount, 10000);

  const saldoMengalir = parseVoiceInput('cash berkurang 100 ribu dana bertambah');
  assert.equal(saldoMengalir.fromWallet, 'cash');
  assert.equal(saldoMengalir.toWallet, 'dana');

  const pindah = parseVoiceInput('Pindah dana ke gopay 75 ribu');
  assert.equal(pindah.fromWallet, 'dana');
  assert.equal(pindah.toWallet, 'gopay');

  const transferKe = parseVoiceInput('Transfer gopay ke cash 50 ribu');
  assert.equal(transferKe.fromWallet, 'gopay');
  assert.equal(transferKe.toWallet, 'cash');

  const bukanTransfer = parseVoiceInput('Transfer ke ibu 500 ribu');
  assert.equal(bukanTransfer.type, 'expense');
  assert.equal(bukanTransfer.category, 'family');

  const terima = parseVoiceInput('Terima transfer 100 ribu ke gopay');
  assert.equal(terima.type, 'income');
  assert.equal(terima.wallet, 'gopay');

  assert.deepEqual(detectTransfer('Beli kopi 30 ribu'), null);
  assert.deepEqual(detectTransfer('Tarik tunai gopay 100 ribu'), { fromWallet: 'gopay', toWallet: 'cash' });
});

test('buildNote membersihkan nominal dan kata bilangan', () => {
  assert.equal(buildNote('Beli kopi Rp 30.000', 'Makan & Minum'), 'Beli kopi');
  assert.equal(buildNote('tiga puluh ribu', 'Makan & Minum'), 'Makan & Minum');
  assert.equal(buildNote('Tadi pagi beli 2 kopi 30 ribu', 'Makan & Minum'), 'Tadi pagi beli kopi');
  assert.equal(buildNote('Bayar bensin 30rb pakai dana', 'Bensin & Transport'), 'Bayar bensin');
  assert.equal(buildNote('Ngojek 85 ribu masuk gopay', 'Ojek online'), 'Ngojek');
});

test('format rupiah dan angka', () => {
  assert.equal(formatRupiah(30000), 'Rp 30.000');
  assert.equal(formatRupiah(-1250000), '-Rp 1.250.000');
  assert.equal(formatRupiah(0), 'Rp 0');
  assert.equal(formatRupiahShort(8500000), 'Rp 8,5 jt');
  assert.equal(formatRupiahShort(125000), 'Rp 125 rb');
  assert.equal(formatRupiahShort(2000000000), 'Rp 2 M');
  assert.equal(formatInputNumber('28000'), '28.000');
  assert.equal(formatInputNumber('000'), '');
  assert.equal(digitsToNumber('Rp 28.000'), 28000);
  assert.equal(formatDuration(4.2), '0:04');
  assert.equal(formatDuration(65), '1:05');
});

test('helper tanggal bekerja dengan tanggal lokal', () => {
  const date = new Date(2026, 11, 25, 9, 5);
  assert.equal(toISODate(date), '2026-12-25');
  assert.equal(toISODate(fromISODate('2026-12-25')), '2026-12-25');
  assert.equal(formatMonthYear(date), 'Desember 2026');
  assert.equal(dateGroupLabel('2026-12-25', date), 'Hari ini');
  assert.equal(dateGroupLabel('2026-12-24', date), 'Kemarin');
  assert.equal(dateGroupLabel('2026-12-20', date), '20 Des');
  assert.equal(dateGroupLabel('2025-12-20', date), '20 Des 2025');
  assert.equal(formatShortDate('2026-01-05'), '5 Jan 2026');
});

test('kategori memiliki metadata lengkap', () => {
  for (const type of ['expense', 'income']) {
    for (const category of categoriesFor(type)) {
      assert.equal(category.id, getCategory(category.id).id);
      assert.equal(isCategoryOfType(category.id, type), true);
      assert.match(category.chart, /^#[0-9a-f]{6}$/);
      assert.ok(['red', 'blue', 'yellow', 'ink', 'paper'].includes(category.tone));
    }
  }
  assert.equal(getCategory('tidak-ada', 'income').id, 'other-income');
  assert.equal(getCategory('transfer').id, 'transfer');
  assert.equal(getCategory('transfer', 'transfer').label, TRANSFER_CATEGORY.label);
  assert.equal(isCategoryOfType('transfer', 'expense'), false);
});

test('katalog dompet mencakup Cash, GoPay, dan Dana', () => {
  assert.deepEqual(WALLETS.map((wallet) => wallet.id), ['cash', 'gopay', 'dana']);
  assert.deepEqual(WALLETS.map((wallet) => wallet.label), ['Cash', 'GoPay', 'Dana']);
  for (const wallet of WALLETS) {
    assert.equal(WALLET_MAP[wallet.id], wallet);
    assert.equal(isWalletId(wallet.id), true);
    assert.ok(['red', 'blue', 'yellow'].includes(wallet.tone));
    assert.match(wallet.chart, /^#[0-9a-f]{6}$/);
  }
  assert.equal(isWalletId('bitcoin'), false);
  assert.equal(getWallet('tidak-ada').id, 'cash');
  assert.ok(categoriesFor('income').some((category) => category.id === 'ojek'));
});
