import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushSync, mount, unmount } from 'svelte';
import { parse } from 'svelte/compiler';
import {
  DepositField,
  RETRY_MARGIN_MS,
  WalletDeposit,
  defaultLabels,
} from '../src/lib/deposit/index.js';
import {
  ACK,
  PATHS,
  STAKE_ADDRESS,
  TX_ID,
  createBackend,
  createFakeWallet,
  flush,
  hash,
  install,
  uninstallAll,
  urlFor,
} from './fakes.js';

/** @type {Array<Record<string, any>>} */
let mounted = [];

/**
 * @param {any} Component
 * @param {Record<string, any>} props
 */
function render(Component, props) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const component = mount(Component, { target, props });
  mounted.push(component);
  return target;
}

/** @param {HTMLElement} target */
async function settled(target) {
  await vi.waitFor(() => {
    flushSync();
    expect(target.querySelector('[role="status"]')?.textContent?.trim()).not.toBe(
      defaultLabels.loading,
    );
  });
  await flush();
  flushSync();
}

/** @param {ReturnType<typeof createBackend>} backend */
function props(backend, extra = {}) {
  return {
    request: backend.request,
    urlFor,
    networkId: 0,
    stakeAddress: STAKE_ADDRESS,
    ...extra,
  };
}

/**
 * @param {HTMLElement} target
 * @param {string} text
 */
function button(target, text) {
  return /** @type {HTMLButtonElement | undefined} */ (
    [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  );
}

/** @param {HTMLElement} target */
async function openDialog(target) {
  button(target, defaultLabels.payWithWallet)?.click();
  await flush();
  flushSync();
  return /** @type {HTMLDialogElement} */ (target.querySelector('dialog'));
}

afterEach(() => {
  vi.useRealTimers();
  for (const component of mounted) unmount(component);
  mounted = [];
  document.body.innerHTML = '';
  uninstallAll();
});

describe('DepositField', () => {
  it('shows each bound of the deposit window as a UTC time with its slot after it, as copyable text', async () => {
    const backend = createBackend();
    const target = render(DepositField, props(backend));
    await settled(target);
    const codes = [...target.querySelectorAll('dd code')].map((c) => c.textContent);
    expect(codes).toEqual([
      backend.state.depositCode,
      '2026-12-11 00:00:00 UTC',
      '2026-12-18 00:00:00 UTC',
    ]);
    const slots = [...target.querySelectorAll('dd code + span')];
    expect(slots.map((s) => s.textContent)).toEqual(['(slot 141264000)', '(slot 141868800)']);
    const numbers = [...target.querySelectorAll('dd code + span span')];
    expect(numbers.map((n) => n.textContent)).toEqual(['141264000', '141868800']);
    expect(numbers[0].className).toContain('select-all');
    expect(slots[0].className).not.toContain('select-all');
    expect(target.querySelector(`label[for]`)?.textContent).toBe(defaultLabels.hashInput);
  });

  it('shows the slot alone for a bound whose time is null', async () => {
    const backend = createBackend();
    backend.state.invalidBeforeTime = null;
    backend.state.invalidHereafterTime = null;
    const target = render(DepositField, props(backend));
    await settled(target);
    const codes = [...target.querySelectorAll('dd code')].map((c) => c.textContent);
    expect(codes).toEqual([backend.state.depositCode, '141264000', '141868800']);
    expect(target.querySelector('dd code + span')).toBeNull();
  });

  it('describes the deposit window as the one shown above', async () => {
    const backend = createBackend();
    const target = render(DepositField, props(backend));
    await settled(target);
    const terms = [...target.querySelectorAll('dt')].map((dt) => dt.textContent);
    expect(terms).toContain('Start of the payment window');
    expect(terms).toContain('End of the payment window');
    expect(target.textContent ?? '').toContain('in a block inside the window shown above.');
  });

  it.each([
    ['a treasury donation', { treasuryDonation: '1000000000' }, 'leadDonation'],
    ['a payment', { depositAmount: '5000000', depositAddress: 'addr_test1payee' }, 'leadPayment'],
    [
      'a treasury donation and a payment',
      {
        treasuryDonation: '1000000000',
        depositAmount: '5000000',
        depositAddress: 'addr_test1payee',
      },
      'leadBoth',
    ],
  ])('leads with the sentence for %s', async (_name, requirement, key) => {
    const backend = createBackend();
    backend.state.requirement = {
      treasuryDonation: null,
      depositAddress: null,
      depositAmount: null,
      ...requirement,
    };
    const target = render(DepositField, props(backend));
    await settled(target);
    const lead = target.firstElementChild?.firstElementChild;
    expect(lead?.textContent).toBe(
      /** @type {Record<string, string>} */ (defaultLabels)[/** @type {string} */ (key)],
    );
    expect(lead?.textContent?.startsWith('This ballot requires a ')).toBe(true);
    expect(lead?.textContent?.endsWith(' to submit your proposal.')).toBe(true);
  });

  it('shows the payment criteria as copyable text, before the hash input and the pay button', async () => {
    const backend = createBackend();
    backend.state.requirement = {
      treasuryDonation: '1000000000',
      depositAmount: '5500000',
      depositAddress: 'addr_test1payee',
    };
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(backend));
    await settled(target);
    const rows = [...target.querySelectorAll('dl dt')].map((dt) => [
      dt.textContent,
      dt.nextElementSibling?.querySelector('.select-all')?.textContent,
    ]);
    expect(rows.slice(0, 4)).toEqual([
      [defaultLabels.donationAmount, '1000 ada'],
      [defaultLabels.paymentAmount, '5.5 ada'],
      [defaultLabels.paymentAddress, 'addr_test1payee'],
      [defaultLabels.depositCode, backend.state.depositCode],
    ]);
    const order = [...target.querySelectorAll('dl, input[type="text"], button')].map((el) =>
      el.tagName === 'DL' ? 'criteria' : el.tagName === 'INPUT' ? 'hash' : el.textContent?.trim(),
    );
    expect(order.slice(0, 3)).toEqual(['criteria', 'hash', defaultLabels.payWithWallet]);
  });

  it('shows only the hash option, with the reason, when no wallet is found', async () => {
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    expect(button(target, defaultLabels.payWithWallet)).toBeUndefined();
    expect(target.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      defaultLabels.noWallet,
    );
    expect(target.querySelector('input[type="text"]')).not.toBeNull();
  });

  it('shows only the hash option, with the reason, for a session that cannot use the wallet path', async () => {
    const backend = createBackend();
    backend.state.walletPath = { available: false, reason: 'SESSION_TYPE_UNSUPPORTED' };
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(backend));
    await settled(target);
    expect(button(target, defaultLabels.payWithWallet)).toBeUndefined();
    expect(target.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      defaultLabels.sessionUnsupported,
    );
  });

  it('opens a modal dialog from the pay button and moves focus into it', async () => {
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    const opener = /** @type {HTMLButtonElement} */ (button(target, defaultLabels.payWithWallet));
    expect(target.querySelector('dialog')?.open).toBe(false);
    opener.focus();
    const dialog = await openDialog(target);
    expect(dialog.open).toBe(true);
    const heading = dialog.querySelector(`#${dialog.getAttribute('aria-labelledby')}`);
    expect(heading?.textContent).toBe(defaultLabels.dialogTitle);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('renders the acknowledgement as given in the dialog and enables paying only once it is ticked', async () => {
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    const dialog = await openDialog(target);
    expect(dialog.textContent).toContain(ACK.text);
    const box = /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]'));
    expect(box.closest('label')?.textContent?.trim()).toBe(ACK.label);
    expect(box.checked).toBe(false);
    expect(button(dialog, defaultLabels.pay)?.disabled).toBe(true);
    box.click();
    flushSync();
    expect(button(dialog, defaultLabels.pay)?.disabled).toBe(false);
  });

  it('offers a choice of wallets in the dialog when there is more than one', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    const dialog = await openDialog(target);
    const radios = [...dialog.querySelectorAll('input[type="radio"]')];
    expect(radios.map((r) => r.closest('label')?.textContent?.trim())).toEqual(['Alpha', 'Beta']);
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    expect(button(dialog, defaultLabels.pay)?.disabled).toBe(true);
    /** @type {HTMLInputElement} */ (radios[1]).click();
    flushSync();
    expect(button(dialog, defaultLabels.pay)?.disabled).toBe(false);
  });

  it('dismisses the dialog before confirming with nothing started, and returns focus to the button', async () => {
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    const backend = createBackend();
    const target = render(DepositField, props(backend));
    await settled(target);
    const opener = /** @type {HTMLButtonElement} */ (button(target, defaultLabels.payWithWallet));
    opener.focus();
    const dialog = await openDialog(target);
    button(dialog, defaultLabels.closeDialog)?.click();
    flushSync();
    await flush();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(fake.api.signTx).not.toHaveBeenCalled();
    expect(backend.calls.map((c) => `${c.method} ${c.path}`)).toEqual([`GET ${PATHS.state}`]);
  });

  it('closes the dialog once the intent is submitted, showing progress while it builds and signs', async () => {
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    /** @type {(value: string) => void} */
    let sign = () => {};
    fake.api.signTx.mockImplementation(() => new Promise((resolve) => (sign = resolve)));
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    const dialog = await openDialog(target);
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    button(dialog, defaultLabels.pay)?.click();
    await vi.waitFor(() => expect(fake.api.signTx).toHaveBeenCalled());
    flushSync();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      defaultLabels.signing,
    );
    expect(dialog.textContent).toContain(TX_ID);
    sign('a100');
    await vi.waitFor(() => {
      flushSync();
      expect(dialog.open).toBe(false);
    });
    await flush();
    flushSync();
    expect(button(target, defaultLabels.payWithWallet)).toBeUndefined();
    expect(document.activeElement).toBe(target.querySelector('[role="status"]'));
  });

  it('keeps the dialog open with the error when the request is refused', async () => {
    install('fake', createFakeWallet().wallet);
    const backend = createBackend();
    backend.refuse.prepare = { status: 503, code: 'PROVIDER_UNAVAILABLE' };
    const target = render(DepositField, props(backend));
    await settled(target);
    const dialog = await openDialog(target);
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    button(dialog, defaultLabels.pay)?.click();
    await vi.waitFor(() => {
      flushSync();
      expect(dialog.querySelector('[role="status"]')?.textContent?.trim()).toBe(
        defaultLabels.providerUnavailable,
      );
    });
    expect(dialog.open).toBe(true);
  });

  it('does not cancel or alter the intent when the dialog is closed after signing has started', async () => {
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    /** @type {(value: string) => void} */
    let sign = () => {};
    fake.api.signTx.mockImplementation(() => new Promise((resolve) => (sign = resolve)));
    const backend = createBackend();
    const target = render(DepositField, props(backend));
    await settled(target);
    const dialog = await openDialog(target);
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    button(dialog, defaultLabels.pay)?.click();
    await vi.waitFor(() => expect(fake.api.signTx).toHaveBeenCalled());
    dialog.close();
    flushSync();
    expect(target.textContent).toContain(TX_ID);
    expect(target.textContent).toContain(defaultLabels.compareInWallet);
    sign('a100');
    await vi.waitFor(() => expect(backend.state.intent.state).toBe('submitting'));
    await flush();
    flushSync();
    expect(target.querySelector('input[type="text"]')?.hasAttribute('disabled')).toBe(true);
    expect(backend.calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(backend.state.intent.state).toBe('submitting');
    expect(target.textContent).toContain(TX_ID);
  });

  it('disables the hash input while an intent is live', async () => {
    const backend = createBackend();
    backend.state.intent = { id: 'intent-1', state: 'submitted', txId: TX_ID };
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(backend));
    await settled(target);
    const input = /** @type {HTMLInputElement} */ (target.querySelector('input[type="text"]'));
    expect(input.disabled).toBe(true);
    expect(target.textContent).toContain(defaultLabels.hashLocked);
    expect(target.textContent).toContain(TX_ID);
  });

  it('disables the wallet path once a hash is set', async () => {
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    expect(button(target, defaultLabels.payWithWallet)?.disabled).toBe(false);
    const input = /** @type {HTMLInputElement} */ (target.querySelector('input[type="text"]'));
    input.value = hash(0x12);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(button(target, defaultLabels.payWithWallet)?.disabled).toBe(true);
    expect(target.textContent).toContain(defaultLabels.hashSet);
  });

  it('puts a chosen confirmed deposit into the value', async () => {
    const backend = createBackend();
    backend.state.confirmedDeposits = [{ txHash: hash(0x31) }];
    const target = render(DepositField, props(backend));
    await settled(target);
    button(target, `Use ${hash(0x31)}`)?.click();
    flushSync();
    const input = /** @type {HTMLInputElement} */ (target.querySelector('input[type="text"]'));
    expect(input.value).toBe(hash(0x31));
    const chosen = button(target, `${hash(0x31)} (in use)`);
    expect(chosen?.getAttribute('aria-pressed')).toBe('true');
  });

  it('uses the labels it is given', async () => {
    const target = render(
      DepositField,
      props(createBackend(), { labels: { hashInput: 'Hash der Transaktion' } }),
    );
    await settled(target);
    expect(target.querySelector('label[for]')?.textContent).toBe('Hash der Transaktion');
  });
});

describe('WalletDeposit', () => {
  it('announces state changes through a polite live region', async () => {
    install('fake', createFakeWallet().wallet);
    const target = render(WalletDeposit, props(createBackend()));
    await settled(target);
    const region = target.querySelector('[role="status"]');
    expect(region?.getAttribute('aria-live')).toBe('polite');
  });

  it('shows the transaction id and the comparison note in the dialog while the wallet signs', async () => {
    const fake = createFakeWallet();
    install('fake', fake.wallet);
    /** @type {string | null} */
    let onScreen = null;
    const target = render(WalletDeposit, props(createBackend()));
    await settled(target);
    fake.api.signTx.mockImplementation(async () => {
      flushSync();
      onScreen = target.querySelector('dialog')?.textContent ?? null;
      return 'a100';
    });
    const dialog = await openDialog(target);
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    button(dialog, defaultLabels.pay)?.click();
    await vi.waitFor(() => expect(fake.api.signTx).toHaveBeenCalled());
    expect(onScreen).toContain(TX_ID);
    expect(onScreen).toContain(defaultLabels.compareInWallet);
  });
});

describe('retry countdown', () => {
  /** @param {number} minutes */
  const retryIn = (minutes) => defaultLabels.retryIn.replace('{minutes}', String(minutes));

  it('counts down to zero while a signed intent is pending, then offers a new attempt once it expires', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(new Date('2026-12-11T20:20:00.000Z'));
    const backend = createBackend();
    backend.state.intent = {
      id: 'intent-1',
      state: 'submitted',
      txId: TX_ID,
      validityEndTime: backend.validityEndTime,
    };
    const retryAt = Date.parse(backend.validityEndTime) + RETRY_MARGIN_MS;
    const onSettled = vi.fn();
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(backend, { onSettled }));
    /** @param {number} ms */
    const after = async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
      flushSync();
    };
    const hashInput = () =>
      /** @type {HTMLInputElement} */ (target.querySelector('input[type="text"]'));

    await after(0);
    expect(target.textContent).toContain(retryIn(16));
    expect(button(target, defaultLabels.payWithWallet)).toBeUndefined();
    expect(hashInput().disabled).toBe(true);

    await after(60_000);
    expect(target.textContent).toContain(retryIn(15));

    await after(retryAt - 30_000 - Date.now());
    expect(target.textContent).toContain(retryIn(1));
    expect(target.textContent).not.toContain(defaultLabels.retrySoon);

    await after(retryAt - Date.now());
    expect(Date.now()).toBe(retryAt);
    expect(target.textContent).toContain(defaultLabels.retrySoon);
    expect(target.textContent).not.toContain(retryIn(1));
    expect(button(target, defaultLabels.payWithWallet)).toBeUndefined();
    expect(hashInput().disabled).toBe(true);

    // The backend settles the intent as expired; the next state read ends the wait.
    backend.state.intent = { ...backend.state.intent, state: 'expired' };
    await after(10_000);
    expect(target.textContent).not.toContain(defaultLabels.retrySoon);
    expect(target.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      defaultLabels.expired,
    );
    expect(onSettled).toHaveBeenCalledWith({ state: 'expired', txId: TX_ID });
    expect(hashInput().disabled).toBe(false);
    expect(button(target, defaultLabels.payWithWallet)?.disabled).toBe(false);
  });
});

describe('keyboard operation', () => {
  const NATIVE = ['button', 'input', 'a'];

  /** @param {string} file */
  function elementsOf(file) {
    const source = readFileSync(resolve('src/lib/deposit', file), 'utf8');
    /** @type {any[]} */
    const found = [];
    const seen = new WeakSet();
    /** @param {any} node */
    (function walk(node) {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) return node.forEach(walk);
      if (node.type === 'RegularElement') found.push(node);
      for (const [key, value] of Object.entries(node)) if (key !== 'attributes') walk(value);
    })(parse(source, { modern: true }).fragment);
    return found;
  }

  /** @param {any} attribute */
  const textOf = (attribute) =>
    Array.isArray(attribute.value) &&
    attribute.value.every((/** @type {any} */ v) => v.type === 'Text')
      ? attribute.value.map((/** @type {any} */ v) => v.data).join('')
      : null;

  it.each(['WalletDeposit.svelte', 'DepositField.svelte'])(
    '%s handles events only on native controls and sets no positive tabindex',
    (file) => {
      const handlers = [];
      for (const element of elementsOf(file)) {
        for (const attribute of element.attributes) {
          const event =
            attribute.type === 'OnDirective'
              ? attribute.name
              : attribute.type === 'Attribute' && /^on/.test(attribute.name)
                ? attribute.name.slice(2)
                : null;
          if (event) handlers.push(`${element.name}:${event}`);
          if (attribute.type === 'Attribute' && attribute.name === 'tabindex') {
            expect(Number(textOf(attribute))).toBeLessThanOrEqual(0);
          }
          if (attribute.type === 'Attribute' && attribute.name === 'role') {
            expect(textOf(attribute)).toBe('status');
          }
        }
      }
      for (const handler of handlers) {
        const [name, event] = handler.split(':');
        const allowed =
          (NATIVE.includes(name) && ['click', 'change', 'input'].includes(event)) ||
          (name === 'dialog' && event === 'close');
        expect(allowed, handler).toBe(true);
      }
      if (file === 'WalletDeposit.svelte') {
        expect(handlers).toEqual(
          expect.arrayContaining(['input:change', 'button:click', 'dialog:close']),
        );
      }
    },
  );

  /**
   * The controls Tab reaches, in order. With no positive tabindex this is document order,
   * limited to an open modal dialog while one is open.
   */
  function tabOrder() {
    const scope = document.querySelector('dialog[open]') ?? document.body;
    return /** @type {HTMLElement[]} */ ([
      ...scope.querySelectorAll('button, input, select, textarea, a[href], [tabindex]'),
    ]).filter(
      (el) =>
        el.tabIndex >= 0 &&
        !(/** @type {any} */ (el).disabled) &&
        !el.closest('fieldset[disabled]') &&
        (el.closest('dialog') === null ||
          /** @type {HTMLDialogElement} */ (el.closest('dialog')).open),
    );
  }

  /** Moves focus as Tab does. */
  function tab() {
    const order = tabOrder();
    const next = order[order.indexOf(/** @type {HTMLElement} */ (document.activeElement)) + 1];
    next?.focus();
    return next;
  }

  /** @param {Element | null | undefined} el */
  const describeControl = (el) =>
    el instanceof HTMLInputElement ? `input:${el.type}` : el?.textContent?.trim();

  it('renders only native controls, in page order, and reaches and activates the main action from the keyboard', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const backend = createBackend();
    const target = render(DepositField, props(backend));
    await settled(target);

    const focusable = target.querySelectorAll(
      'button, input, select, textarea, a, [tabindex], [contenteditable], [role]',
    );
    for (const el of focusable) {
      if (el.getAttribute('role') === 'status') continue;
      expect(NATIVE).toContain(el.tagName.toLowerCase());
      expect(Number(el.getAttribute('tabindex') ?? 0)).toBeLessThanOrEqual(0);
    }
    for (const el of target.querySelectorAll('[class]')) {
      expect(el.getAttribute('class')).not.toMatch(/(^|\s)(-?order-|flex-(row|col)-reverse)/);
    }

    // The page offers the hash input and the button that opens the dialog.
    const hashInput = /** @type {HTMLInputElement} */ (target.querySelector('input[type="text"]'));
    hashInput.focus();
    expect(tabOrder().map(describeControl)).toEqual(['input:text', defaultLabels.payWithWallet]);
    const opener = tab();
    expect(describeControl(opener)).toBe(defaultLabels.payWithWallet);
    opener?.click();
    await flush();
    flushSync();

    // Focus is inside the dialog, and Tab is limited to it, in order.
    expect(describeControl(document.activeElement)).toBe('input:checkbox');
    expect(tabOrder().map(describeControl)).toEqual([
      'input:checkbox',
      'input:radio',
      'input:radio',
      defaultLabels.closeDialog,
    ]);
    const box = /** @type {HTMLInputElement} */ (document.activeElement);
    box.click();
    flushSync();
    expect(box.checked).toBe(true);
    // A wallet is not chosen yet, so the confirm button stays out of the order.
    /** @type {HTMLInputElement} */ (tab()).click();
    flushSync();
    expect(tabOrder().map(describeControl)).toEqual([
      'input:checkbox',
      'input:radio',
      'input:radio',
      defaultLabels.pay,
      defaultLabels.closeDialog,
    ]);
    const confirm = tabOrder().find((el) => el.textContent?.trim() === defaultLabels.pay);
    confirm?.focus();
    confirm?.click();
    await vi.waitFor(() =>
      expect(backend.calls.map((c) => `${c.method} ${c.path}`)).toContain(`POST ${PATHS.prepare}`),
    );
  });
});
