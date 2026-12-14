import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APIErrorCode,
  TxSendErrorCode,
  TxSignErrorCode,
  UTXO_PAGE_LIMIT,
  WalletNotFoundError,
  WrongNetworkError,
  connectWallet,
  includesRewardAddress,
  isPaginateError,
  listWallets,
  normalizeWalletError,
  readUtxoRef,
  rewardAddressHex,
} from '../src/lib/wallet/index.js';
import {
  OTHER_REWARD_HEX,
  STAKE_ADDRESS,
  STAKE_ADDRESS_HEX,
  createFakeWallet,
  hash,
  install,
  uninstallAll,
  utxo,
  utxos,
} from './fakes.js';

afterEach(() => {
  uninstallAll();
  vi.useRealTimers();
});

describe('normalizeWalletError', () => {
  it.each([
    ['APIError InvalidRequest', { code: -1, info: 'bad input' }, -1, 'bad input'],
    ['APIError InternalError', { code: -2, info: 'internal' }, -2, 'internal'],
    ['APIError Refused', { code: -3, info: 'refused' }, -3, 'refused'],
    ['APIError AccountChange', { code: -4, info: 'account changed' }, -4, 'account changed'],
    ['TxSignError ProofGeneration', { code: 1, info: 'no key' }, 1, 'no key'],
    ['TxSignError UserDeclined', { code: 2, info: 'user declined' }, 2, 'user declined'],
    ['TxSendError Refused', { code: 1, info: 'rate limited' }, 1, 'rate limited'],
    ['TxSendError Failure', { code: 2, info: 'send failed' }, 2, 'send failed'],
  ])('reads %s as a plain object', (_name, thrown, code, info) => {
    expect(normalizeWalletError(thrown)).toEqual({ code, info });
  });

  it('keeps the CIP-0030 code values', () => {
    expect(APIErrorCode).toEqual({
      InvalidRequest: -1,
      InternalError: -2,
      Refused: -3,
      AccountChange: -4,
    });
    expect(TxSignErrorCode).toEqual({ ProofGeneration: 1, UserDeclined: 2 });
    expect(TxSendErrorCode).toEqual({ Refused: 1, Failure: 2 });
  });

  it('reads a PaginateError', () => {
    expect(normalizeWalletError({ maxSize: 20 })).toEqual({
      code: null,
      info: 'maxSize 20',
      maxSize: 20,
    });
    expect(isPaginateError({ maxSize: 20 })).toBe(true);
    expect(isPaginateError({ code: -2, info: 'x' })).toBe(false);
  });

  it('reads an Error carrying code and info', () => {
    const error = Object.assign(new Error('wrapper message'), { code: 2, info: 'declined' });
    expect(normalizeWalletError(error)).toEqual({ code: 2, info: 'declined' });
  });

  it('reads an Error carrying code and message only', () => {
    const error = Object.assign(new Error('user rejected'), { code: -3 });
    expect(normalizeWalletError(error)).toEqual({ code: -3, info: 'user rejected' });
  });

  it.each(['error', 'cause', 'data'])('reads a code nested under %s', (key) => {
    expect(normalizeWalletError({ [key]: { code: -4, info: 'switched' } })).toEqual({
      code: -4,
      info: 'switched',
    });
  });

  it('reads a numeric string code', () => {
    expect(normalizeWalletError({ code: ' -3 ', info: 'refused' })).toEqual({
      code: -3,
      info: 'refused',
    });
  });

  it('reads a bare string and empty throws', () => {
    expect(normalizeWalletError('user canceled')).toEqual({ code: null, info: 'user canceled' });
    expect(normalizeWalletError(undefined)).toEqual({ code: null, info: '' });
    expect(normalizeWalletError(null)).toEqual({ code: null, info: '' });
  });

  it('does not read a code that is not a number', () => {
    expect(normalizeWalletError({ code: 'ECONNRESET', message: 'socket' })).toEqual({
      code: null,
      info: 'socket',
    });
  });

  it('does not take a DOMException code for a wallet code', () => {
    const error = new DOMException('gone', 'NotFoundError');
    expect(normalizeWalletError(error).code).toBeNull();
  });
});

describe('listWallets', () => {
  it('detects wallets by the shape of their registration, not the key', () => {
    const a = createFakeWallet({ name: 'Alpha' });
    install('zz-unknown-key', a.wallet);
    install('eternl', { name: 'Not a wallet' });
    install('nami', { enable: () => {}, name: 'No isEnabled' });
    install('flag', true);
    const { wallets } = listWallets();
    expect(wallets).toEqual([{ key: 'zz-unknown-key', name: 'Alpha', icon: a.wallet.icon }]);
  });

  it('lists a wallet registered under two keys once', () => {
    const a = createFakeWallet();
    install('eternl', a.wallet);
    install('ccvault', a.wallet);
    expect(listWallets().wallets.map((w) => w.key)).toEqual(['eternl']);
  });

  it('drops an icon that is not a data image or https URI', () => {
    const a = createFakeWallet();
    install('w', { ...a.wallet, icon: 'javascript:alert(1)' });
    expect(listWallets().wallets[0].icon).toBeNull();
  });

  it('skips a registration whose getters throw', () => {
    const a = createFakeWallet();
    install('good', a.wallet);
    Object.defineProperty(/** @type {any} */ (globalThis).cardano, 'broken', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    expect(listWallets().wallets.map((w) => w.key)).toEqual(['good']);
  });

  it('finds a wallet that registers after the page has loaded, then stops polling', async () => {
    vi.useFakeTimers();
    const seen = vi.fn();
    const list = listWallets(seen, { interval: 100, settle: 1_000 });
    expect(seen).toHaveBeenLastCalledWith([]);

    await vi.advanceTimersByTimeAsync(300);
    const late = createFakeWallet({ name: 'Late' });
    install('late', late.wallet);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen).toHaveBeenLastCalledWith([{ key: 'late', name: 'Late', icon: late.wallet.icon }]);
    expect(list.wallets.map((w) => w.key)).toEqual(['late']);

    await vi.advanceTimersByTimeAsync(2_000);
    install('later', createFakeWallet({ name: 'Later' }).wallet);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(list.wallets.map((w) => w.key)).toEqual(['late']);
  });

  it('stops on stop()', async () => {
    vi.useFakeTimers();
    const seen = vi.fn();
    const list = listWallets(seen, { interval: 100 });
    list.stop();
    install('w', createFakeWallet().wallet);
    await vi.advanceTimersByTimeAsync(500);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('connectWallet', () => {
  it('calls enable() with no extensions and returns exactly the five methods, frozen', async () => {
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    const wallet = await connectWallet('fake', { networkId: 0 });
    expect(fake.wallet.enable).toHaveBeenCalledTimes(1);
    expect(fake.wallet.enable.mock.calls[0]).toHaveLength(0);
    expect(Object.isFrozen(wallet)).toBe(true);
    expect(Object.keys(wallet).sort()).toEqual([
      'getNetworkId',
      'getRewardAddresses',
      'getUtxos',
      'signTx',
      'submitTx',
    ]);
    expect(/** @type {any} */ (wallet).signData).toBeUndefined();
  });

  it('refuses a wallet on another network', async () => {
    const fake = createFakeWallet({ networkId: 1 });
    install('fake', fake.wallet);
    await expect(connectWallet('fake', { networkId: 0 })).rejects.toBeInstanceOf(WrongNetworkError);
  });

  it('needs networkId and enables nothing without it', async () => {
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    await expect(connectWallet('fake', /** @type {any} */ ({}))).rejects.toBeInstanceOf(TypeError);
    expect(fake.wallet.enable).not.toHaveBeenCalled();
  });

  it('reports a missing wallet', async () => {
    await expect(connectWallet('none', { networkId: 0 })).rejects.toBeInstanceOf(
      WalletNotFoundError,
    );
  });

  it('passes partialSign to signTx as given', async () => {
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    const wallet = await connectWallet('fake', { networkId: 0 });
    await wallet.signTx('84a0', true);
    expect(fake.api.signTx).toHaveBeenCalledWith('84a0', true);
  });
});

describe('getUtxos paging', () => {
  /** @param {(amount: unknown, paginate: any) => any} impl */
  async function connectWith(impl) {
    const fake = createFakeWallet();
    fake.api.getUtxos.mockImplementation(impl);
    install('fake', fake.wallet);
    const wallet = await connectWallet('fake', { networkId: 0 });
    return { wallet, fake };
  }

  const full = utxos(UTXO_PAGE_LIMIT * 3);

  it('asks for pages with no amount and stops on a short page', async () => {
    const list = full.slice(0, UTXO_PAGE_LIMIT + 7);
    const { wallet, fake } = await connectWith(async (_a, p) =>
      list.slice(p.page * p.limit, (p.page + 1) * p.limit),
    );
    expect(await wallet.getUtxos()).toEqual(list);
    expect(fake.api.getUtxos.mock.calls).toEqual([
      [undefined, { page: 0, limit: UTXO_PAGE_LIMIT }],
      [undefined, { page: 1, limit: UTXO_PAGE_LIMIT }],
    ]);
  });

  it('stops on null', async () => {
    const { wallet, fake } = await connectWith(async (_a, p) =>
      p.page === 0 ? full.slice(0, UTXO_PAGE_LIMIT) : null,
    );
    expect(await wallet.getUtxos()).toHaveLength(UTXO_PAGE_LIMIT);
    expect(fake.api.getUtxos).toHaveBeenCalledTimes(2);
  });

  it('stops on an empty page', async () => {
    const list = full.slice(0, UTXO_PAGE_LIMIT * 2);
    const { wallet, fake } = await connectWith(async (_a, p) =>
      list.slice(p.page * p.limit, (p.page + 1) * p.limit),
    );
    expect(await wallet.getUtxos()).toEqual(list);
    expect(fake.api.getUtxos).toHaveBeenCalledTimes(3);
  });

  it('stops on a PaginateError', async () => {
    const { wallet, fake } = await connectWith(async (_a, p) => {
      if (p.page >= 2) throw { maxSize: UTXO_PAGE_LIMIT * 2 };
      return full.slice(p.page * p.limit, (p.page + 1) * p.limit);
    });
    expect(await wallet.getUtxos()).toEqual(full.slice(0, UTXO_PAGE_LIMIT * 2));
    expect(fake.api.getUtxos).toHaveBeenCalledTimes(3);
  });

  it('asks again with a smaller limit when the first page is over maxSize', async () => {
    const list = full.slice(0, 15);
    const { wallet, fake } = await connectWith(async (_a, p) => {
      if (p.limit > 10) throw { maxSize: 10 };
      return list.slice(p.page * p.limit, (p.page + 1) * p.limit);
    });
    expect(await wallet.getUtxos()).toEqual(list);
    expect(fake.api.getUtxos.mock.calls.map((c) => c[1])).toEqual([
      { page: 0, limit: UTXO_PAGE_LIMIT },
      { page: 0, limit: 10 },
      { page: 1, limit: 10 },
    ]);
  });

  it('stops when the wallet ignores paginate', async () => {
    const { wallet, fake } = await connectWith(async () => full);
    expect(await wallet.getUtxos()).toEqual(full);
    expect(fake.api.getUtxos).toHaveBeenCalledTimes(1);
  });

  it('stops when a full page repeats', async () => {
    const { wallet, fake } = await connectWith(async () => full.slice(0, UTXO_PAGE_LIMIT));
    expect(await wallet.getUtxos()).toHaveLength(UTXO_PAGE_LIMIT);
    expect(fake.api.getUtxos).toHaveBeenCalledTimes(2);
  });

  it('passes any other error on', async () => {
    const { wallet } = await connectWith(async () => {
      throw { code: -2, info: 'internal' };
    });
    await expect(wallet.getUtxos()).rejects.toEqual({ code: -2, info: 'internal' });
  });
});

describe('readUtxoRef', () => {
  const OUTPUT = '82581d60' + 'ab'.repeat(28) + '1a000f4240';
  /** @param {string} indexHex */
  const withIndex = (indexHex) => `82825820${hash(1)}${indexHex}${OUTPUT}`;

  it.each([
    ['direct', '00', '0'],
    ['direct', '17', '23'],
    ['one-byte', '1818', '24'],
    ['one-byte', '18ff', '255'],
    ['two-byte', '190100', '256'],
    ['two-byte', '19ffff', '65535'],
    ['four-byte', '1a00010000', '65536'],
    ['four-byte', '1affffffff', '4294967295'],
    ['eight-byte', '1b0000000100000000', '4294967296'],
    ['eight-byte', '1b0020000000000001', '9007199254740993'],
    ['eight-byte', '1bffffffffffffffff', '18446744073709551615'],
    ['one-byte, not shortest', '1805', '5'],
    ['eight-byte, not shortest', '1b0000000000000001', '1'],
  ])('reads a %s index %s as %s', (_width, indexHex, index) => {
    expect(readUtxoRef(withIndex(indexHex))).toBe(`${hash(1)}#${index}`);
  });

  it('reads the fakes and uppercase hex', () => {
    expect(readUtxoRef(utxo(hash(2), 65536))).toBe(`${hash(2)}#65536`);
    expect(readUtxoRef(utxo(hash(0xab), 3).toUpperCase())).toBe(`${hash(0xab)}#3`);
  });

  it.each([
    ['a number', 1],
    ['null', null],
    ['an empty string', ''],
    ['not hex', 'zz'],
    ['an odd length', '8282582'],
    ['another outer array', `83825820${hash(1)}00${OUTPUT}`],
    ['an indefinite-length outer array', `9f825820${hash(1)}00${OUTPUT}ff`],
    ['an indefinite-length input', `829f5820${hash(1)}00ff${OUTPUT}`],
    ['a tag on the UTxO', `d81882825820${hash(1)}00${OUTPUT}`],
    ['a tag on the hash', `8282d8185820${hash(1)}00${OUTPUT}`],
    ['a 31-byte hash', `8282581f${'aa'.repeat(31)}00${OUTPUT}`],
    ['a 33-byte hash', `82825821${'aa'.repeat(33)}00${OUTPUT}`],
    ['a 16-byte hash', `82825810${'aa'.repeat(16)}00${OUTPUT}`],
    ['a hash length in a two-byte head', `8282590020${hash(1)}00${OUTPUT}`],
    ['an indefinite-length hash', `82825f5820${hash(1)}ff00${OUTPUT}`],
    ['a hash cut short', `82825820${'aa'.repeat(20)}`],
    ['a negative index', `82825820${hash(1)}20${OUTPUT}`],
    ['a text index', `82825820${hash(1)}6130${OUTPUT}`],
    ['a reserved index width', `82825820${hash(1)}1c${'00'.repeat(16)}${OUTPUT}`],
    ['an indefinite index', `82825820${hash(1)}1f${OUTPUT}`],
    ['a two-byte index cut short', `82825820${hash(1)}19ff`],
    ['an eight-byte index cut short', `82825820${hash(1)}1b${'00'.repeat(7)}`],
    ['no output after the input', `82825820${hash(1)}00`],
    ['no output after an eight-byte index', `82825820${hash(1)}1b${'00'.repeat(8)}`],
  ])('refuses %s', (_name, input) => {
    expect(readUtxoRef(input)).toBeNull();
  });
});

describe('reward addresses', () => {
  it('decodes the CIP-0019 reward address vector', () => {
    expect(rewardAddressHex(STAKE_ADDRESS)).toBe(STAKE_ADDRESS_HEX);
    expect(rewardAddressHex(STAKE_ADDRESS.toUpperCase())).toBe(STAKE_ADDRESS_HEX);
  });

  it('refuses a bad checksum, another prefix and a non-reward header', () => {
    expect(rewardAddressHex(STAKE_ADDRESS.slice(0, -1) + 'q')).toBeNull();
    expect(rewardAddressHex('addr_test1qqqqqqqq')).toBeNull();
    expect(rewardAddressHex(`00${'11'.repeat(28)}`)).toBeNull();
  });

  it('checks membership, not the first entry', () => {
    expect(includesRewardAddress([OTHER_REWARD_HEX, STAKE_ADDRESS_HEX], STAKE_ADDRESS)).toBe(true);
    expect(includesRewardAddress([STAKE_ADDRESS], STAKE_ADDRESS)).toBe(true);
    expect(includesRewardAddress([OTHER_REWARD_HEX], STAKE_ADDRESS)).toBe(false);
    expect(includesRewardAddress(null, STAKE_ADDRESS)).toBe(false);
  });
});
