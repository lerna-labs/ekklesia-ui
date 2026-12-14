import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushSync, mount, unmount } from 'svelte';
import { parse } from 'svelte/compiler';
import { reactiveProps } from './reactive.svelte.js';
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

/** @param {HTMLElement} target */
function walletDialogOf(target) {
  return /** @type {HTMLDialogElement} */ (
    [...target.querySelectorAll('dialog')].find(
      (d) => d.querySelector('h2')?.textContent === defaultLabels.chooseWallet,
    )
  );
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

  it('opens the pay dialog with the acknowledgement box unticked after it was ticked and closed', async () => {
    install('fake', createFakeWallet().wallet);
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    const dialog = await openDialog(target);
    const box = /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]'));
    box.click();
    flushSync();
    expect(box.checked).toBe(true);
    button(dialog, defaultLabels.closeDialog)?.click();
    flushSync();
    expect(dialog.open).toBe(false);
    await openDialog(target);
    expect(dialog.open).toBe(true);
    expect(box.checked).toBe(false);
    expect(button(dialog, defaultLabels.pay)?.disabled).toBe(true);
  });

  it('keeps the outdated acknowledgement message when the pay dialog is opened again', async () => {
    install('fake', createFakeWallet().wallet);
    const backend = createBackend();
    backend.refuse.prepare = { status: 409, code: 'ACKNOWLEDGEMENT_OUTDATED' };
    const target = render(DepositField, props(backend));
    await settled(target);
    const dialog = await openDialog(target);
    const box = /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]'));
    box.click();
    flushSync();
    button(dialog, defaultLabels.pay)?.click();
    await vi.waitFor(() => {
      flushSync();
      expect(dialog.querySelector('[role="status"]')?.textContent?.trim()).toBe(
        defaultLabels.acknowledgementOutdated,
      );
    });
    expect(box.checked).toBe(false);
    button(dialog, defaultLabels.closeDialog)?.click();
    flushSync();
    await openDialog(target);
    expect(box.checked).toBe(false);
    expect(dialog.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      defaultLabels.acknowledgementOutdated,
    );
  });

  it('shows only the wallet line when one wallet is installed', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    const target = render(DepositField, props(createBackend()));
    await settled(target);
    const dialog = await openDialog(target);
    expect(dialog.textContent).toContain('Wallet: Alpha');
    expect(button(dialog, defaultLabels.changeWallet)).toBeUndefined();
    expect(button(dialog, defaultLabels.chooseWallet)).toBeUndefined();
  });

  it('shows the preferred wallet selected with a change button when several are installed', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const target = render(DepositField, props(createBackend(), { preferredWallet: 'b' }));
    await settled(target);
    const dialog = await openDialog(target);
    expect(dialog.textContent).toContain('Wallet: Beta');
    expect(button(dialog, defaultLabels.changeWallet)).toBeDefined();
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    expect(button(dialog, defaultLabels.pay)?.disabled).toBe(false);
  });

  it('asks for a choice, and keeps paying disabled, when several are installed and none is preferred', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const target = render(DepositField, props(createBackend(), { preferredWallet: 'missing' }));
    await settled(target);
    const dialog = await openDialog(target);
    expect(dialog.textContent).toContain(defaultLabels.noWalletChosen);
    expect(button(dialog, defaultLabels.chooseWallet)).toBeDefined();
    expect(button(dialog, defaultLabels.changeWallet)).toBeUndefined();
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    expect(button(dialog, defaultLabels.pay)?.disabled).toBe(true);
  });

  it('chooses a wallet in a second dialog that closes alone, with focus moving in and back', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const target = render(DepositField, props(createBackend(), { preferredWallet: 'a' }));
    await settled(target);
    const dialog = await openDialog(target);
    const change = /** @type {HTMLButtonElement} */ (button(dialog, defaultLabels.changeWallet));
    change.focus();
    change.click();
    await flush();
    flushSync();
    const second = walletDialogOf(target);
    expect(second.open).toBe(true);
    const heading = second.querySelector(`#${second.getAttribute('aria-labelledby')}`);
    expect(heading?.textContent).toBe(defaultLabels.chooseWallet);
    const items = [...second.querySelectorAll('li button')];
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Alpha', 'Beta']);
    expect(items.map((i) => i.getAttribute('aria-current'))).toEqual(['true', null]);
    expect(items[0].className).toContain('aria-[current=true]:font-semibold');
    expect(items[0].className).toContain('aria-[current=true]:ring-1');
    expect(document.activeElement).toBe(items[0]);
    /** @type {HTMLButtonElement} */ (items[1]).click();
    flushSync();
    await flush();
    expect(second.open).toBe(false);
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('Wallet: Beta');
    expect(document.activeElement).toBe(button(dialog, defaultLabels.changeWallet));
  });

  it('disables the change button and the wallet list while a payment is in progress', async () => {
    const fake = createFakeWallet({ name: 'Alpha' });
    fake.api.signTx.mockImplementation(() => new Promise(() => {}));
    install('a', fake.wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const target = render(DepositField, props(createBackend(), { preferredWallet: 'a' }));
    await settled(target);
    const dialog = await openDialog(target);
    const change = /** @type {HTMLButtonElement} */ (button(dialog, defaultLabels.changeWallet));
    expect(change.disabled).toBe(false);
    change.click();
    await flush();
    flushSync();
    const second = walletDialogOf(target);
    expect([...second.querySelectorAll('li button')].some((b) => b.disabled)).toBe(false);
    /** @type {HTMLInputElement} */ (dialog.querySelector('input[type="checkbox"]')).click();
    flushSync();
    button(dialog, defaultLabels.pay)?.click();
    await vi.waitFor(() => expect(fake.api.signTx).toHaveBeenCalled());
    flushSync();
    expect(change.disabled).toBe(true);
    const items = [...second.querySelectorAll('li button')];
    expect(items.length).toBe(2);
    expect(items.every((b) => /** @type {HTMLButtonElement} */ (b).disabled)).toBe(true);
  });

  it('leaves the pay dialog open and the choice unchanged when the second dialog is closed', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const target = render(DepositField, props(createBackend(), { preferredWallet: 'a' }));
    await settled(target);
    const dialog = await openDialog(target);
    const change = /** @type {HTMLButtonElement} */ (button(dialog, defaultLabels.changeWallet));
    const second = walletDialogOf(target);
    change.click();
    await flush();
    button(second, defaultLabels.closeDialog)?.click();
    flushSync();
    await flush();
    expect(second.open).toBe(false);
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('Wallet: Alpha');
    expect(document.activeElement).toBe(change);
  });

  it('starts with the preferred wallet selected and follows a changed preference until the user chooses', async () => {
    install('a', createFakeWallet({ name: 'Alpha' }).wallet);
    install('b', createFakeWallet({ name: 'Beta' }).wallet);
    const p = reactiveProps(props(createBackend(), { preferredWallet: 'a' }));
    const target = render(DepositField, p);
    await settled(target);
    expect(target.textContent).toContain('Wallet: Alpha');
    p.preferredWallet = 'b';
    flushSync();
    await flush();
    flushSync();
    expect(target.textContent).toContain('Wallet: Beta');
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

  describe('confirmed payments and clearing', () => {
    /** @param {Record<string, any>[]} entries */
    const withConfirmed = (entries) => {
      const backend = createBackend();
      backend.state.confirmedDeposits = entries;
      return backend;
    };
    /** @param {HTMLElement} target */
    const input = (target) =>
      /** @type {HTMLInputElement} */ (target.querySelector('input[type="text"]'));
    /** @param {HTMLElement} target */
    const listDialog = (target) =>
      /** @type {HTMLDialogElement} */ (
        target.querySelector('dialog[aria-labelledby$="-confirmed"]')
      );

    it('offers the confirmed payments only when the hash is empty, no intent is live and the field is enabled', async () => {
      const entries = [{ txHash: hash(0x31) }];
      const label = defaultLabels.useConfirmedPayment;

      let target = render(DepositField, props(withConfirmed(entries)));
      await settled(target);
      expect(button(target, label)).toBeDefined();
      input(target).value = hash(0x12);
      input(target).dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      expect(button(target, label)).toBeUndefined();

      target = render(DepositField, props(withConfirmed([])));
      await settled(target);
      expect(button(target, label)).toBeUndefined();

      target = render(DepositField, props(withConfirmed(entries), { disabled: true }));
      await settled(target);
      expect(button(target, label)).toBeUndefined();

      const live = withConfirmed(entries);
      live.state.intent = { id: 'intent-1', state: 'prepared', txId: TX_ID };
      target = render(DepositField, props(live));
      await settled(target);
      expect(button(target, label)).toBeUndefined();
    });

    it('tags a payment on this proposal, on another draft proposal, or on none', async () => {
      const backend = withConfirmed([
        { txHash: hash(0x31), draftProposalIds: ['p-1'] },
        { txHash: hash(0x32), draftProposalIds: ['p-2'] },
        { txHash: hash(0x33), draftProposalIds: [] },
        { txHash: hash(0x34) },
        { txHash: hash(0x35), draftProposalIds: 'p-1' },
        { txHash: hash(0x36), draftProposalIds: ['p-2', 'p-1'] },
      ]);
      const target = render(DepositField, props(backend, { proposalId: 'p-1' }));
      await settled(target);
      const rows = [...listDialog(target).querySelectorAll('li button')].map((b) =>
        [...b.querySelectorAll('span')].map((span) => span.textContent?.trim()),
      );
      expect(rows).toEqual([
        [hash(0x31), 'This proposal'],
        [hash(0x32), 'In use'],
        [hash(0x33)],
        [hash(0x34)],
        [hash(0x35)],
        [hash(0x36), 'This proposal'],
      ]);
    });

    it('tags a payment on any draft proposal as in use for a new proposal', async () => {
      const backend = withConfirmed([{ txHash: hash(0x31), draftProposalIds: ['p-2'] }]);
      const target = render(DepositField, props(backend));
      await settled(target);
      expect(listDialog(target).querySelector('li button')?.textContent).toContain(
        defaultLabels.tagInUse,
      );
    });

    it('opens a labelled dialog with focus inside, and dismissing it returns focus to the button', async () => {
      const target = render(DepositField, props(withConfirmed([{ txHash: hash(0x31) }])));
      await settled(target);
      const opener = /** @type {HTMLButtonElement} */ (
        button(target, defaultLabels.useConfirmedPayment)
      );
      opener.focus();
      opener.click();
      await flush();
      flushSync();
      const dialog = listDialog(target);
      expect(dialog.open).toBe(true);
      expect(dialog.querySelector('h2')?.textContent).toBe(defaultLabels.confirmedDepositsHeading);
      expect(dialog.contains(document.activeElement)).toBe(true);
      button(/** @type {any} */ (dialog), defaultLabels.closeDialog)?.click();
      flushSync();
      await flush();
      expect(dialog.open).toBe(false);
      expect(document.activeElement).toBe(opener);
      expect(input(target).value).toBe('');
    });

    it('fills the hash and closes the dialog when a payment is chosen, moving focus to the field', async () => {
      const target = render(DepositField, props(withConfirmed([{ txHash: hash(0x31) }])));
      await settled(target);
      button(target, defaultLabels.useConfirmedPayment)?.click();
      await flush();
      flushSync();
      const dialog = listDialog(target);
      /** @type {HTMLButtonElement} */ (dialog.querySelector('li button')).click();
      flushSync();
      await flush();
      flushSync();
      expect(dialog.open).toBe(false);
      expect(input(target).value).toBe(hash(0x31));
      expect(button(target, defaultLabels.useConfirmedPayment)).toBeUndefined();
      expect(document.activeElement).toBe(input(target));
    });

    describe('clearing the hash', () => {
      /** @param {HTMLElement} target */
      const clearDialog = (target) =>
        /** @type {HTMLDialogElement} */ (
          target.querySelector('dialog[aria-labelledby$="-clear"]')
        );
      /** @param {HTMLElement} target */
      async function openClear(target) {
        button(target, defaultLabels.clearHash)?.click();
        await flush();
        flushSync();
        return clearDialog(target);
      }

      it('asks first, showing the hash and the warning, with focus on Cancel', async () => {
        const backend = createBackend();
        const target = render(DepositField, props(backend, { value: hash(0x12) }));
        await settled(target);
        expect(clearDialog(target).open).toBe(false);
        const dialog = await openClear(target);
        expect(dialog.open).toBe(true);
        expect(input(target).value).toBe(hash(0x12));
        expect(dialog.querySelector('h2')?.textContent).toBe(defaultLabels.clearTitle);
        expect(dialog.querySelector('code')?.textContent).toBe(hash(0x12));
        expect(dialog.textContent).toContain(defaultLabels.clearWarning);
        expect(document.activeElement?.textContent?.trim()).toBe(defaultLabels.clearCancel);
      });

      it('leaves the value unchanged on Cancel and on Escape, and returns focus to Clear', async () => {
        const target = render(DepositField, props(createBackend(), { value: hash(0x12) }));
        await settled(target);
        const opener = /** @type {HTMLButtonElement} */ (button(target, defaultLabels.clearHash));
        let dialog = await openClear(target);
        button(/** @type {any} */ (dialog), defaultLabels.clearCancel)?.click();
        flushSync();
        await flush();
        expect(dialog.open).toBe(false);
        expect(input(target).value).toBe(hash(0x12));
        expect(document.activeElement).toBe(opener);

        dialog = await openClear(target);
        // Escape closes a modal dialog through close(); happy-dom has no key handling of its own.
        dialog.close();
        flushSync();
        await flush();
        expect(input(target).value).toBe(hash(0x12));
        expect(document.activeElement).toBe(opener);
      });

      it('clears the hash only on confirming, without calling the backend, and focuses the field', async () => {
        const backend = createBackend();
        const target = render(DepositField, props(backend, { value: hash(0x12) }));
        await settled(target);
        const calls = backend.calls.length;
        const dialog = await openClear(target);
        button(/** @type {any} */ (dialog), defaultLabels.clearConfirm)?.click();
        flushSync();
        await flush();
        flushSync();
        expect(dialog.open).toBe(false);
        expect(input(target).value).toBe('');
        expect(document.activeElement).toBe(input(target));
        expect(button(target, defaultLabels.clearHash)).toBeUndefined();
        expect(backend.calls.length).toBe(calls);
      });
    });

    it('changes nothing when a payment is chosen after the field has been filled by other means', async () => {
      const target = render(DepositField, props(withConfirmed([{ txHash: hash(0x31) }])));
      await settled(target);
      button(target, defaultLabels.useConfirmedPayment)?.click();
      await flush();
      flushSync();
      const dialog = listDialog(target);
      input(target).value = hash(0x12);
      input(target).dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      /** @type {HTMLButtonElement} */ (dialog.querySelector('li button')).click();
      flushSync();
      await flush();
      expect(dialog.open).toBe(false);
      expect(input(target).value).toBe(hash(0x12));
    });

    it('changes nothing when the clear is confirmed after the field has become disabled', async () => {
      const shared = reactiveProps({
        ...props(createBackend()),
        value: hash(0x12),
        disabled: false,
      });
      const target = render(DepositField, shared);
      await settled(target);
      button(target, defaultLabels.clearHash)?.click();
      await flush();
      flushSync();
      const dialog = /** @type {HTMLDialogElement} */ (
        target.querySelector('dialog[aria-labelledby$="-clear"]')
      );
      expect(dialog.open).toBe(true);
      shared.disabled = true;
      flushSync();
      button(/** @type {any} */ (dialog), defaultLabels.clearConfirm)?.click();
      flushSync();
      await flush();
      expect(dialog.open).toBe(false);
      expect(input(target).value).toBe(hash(0x12));
    });

    it('keeps showing the hash being cleared while the dialog closes', async () => {
      const target = render(DepositField, props(createBackend(), { value: hash(0x12) }));
      await settled(target);
      button(target, defaultLabels.clearHash)?.click();
      await flush();
      flushSync();
      const dialog = /** @type {HTMLDialogElement} */ (
        target.querySelector('dialog[aria-labelledby$="-clear"]')
      );
      button(/** @type {any} */ (dialog), defaultLabels.clearConfirm)?.click();
      flushSync();
      await flush();
      flushSync();
      expect(input(target).value).toBe('');
      expect(dialog.querySelector('code')?.textContent).toBe(hash(0x12));
    });

    it('shows Clear only for a value, with no live intent and an enabled field', async () => {
      let target = render(DepositField, props(createBackend()));
      await settled(target);
      expect(button(target, defaultLabels.clearHash)).toBeUndefined();

      target = render(DepositField, props(createBackend(), { value: hash(0x12), disabled: true }));
      await settled(target);
      expect(button(target, defaultLabels.clearHash)).toBeUndefined();

      const live = createBackend();
      live.state.intent = { id: 'intent-1', state: 'submitted', txId: TX_ID };
      target = render(DepositField, props(live, { value: hash(0x12) }));
      await settled(target);
      expect(button(target, defaultLabels.clearHash)).toBeUndefined();
    });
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

  it.each([
    [
      'a treasury donation',
      { treasuryDonation: '1000000000', depositAmount: null, depositAddress: null },
      ['1000 ada'],
    ],
    [
      'a payment',
      { treasuryDonation: null, depositAmount: '5500000', depositAddress: 'addr_test1payee' },
      ['5.5 ada', 'addr_test1payee'],
    ],
  ])(
    'shows the transaction id, the comparison note and %s in the dialog when the wallet is asked to sign',
    async (_name, requirement, shown) => {
      const fake = createFakeWallet();
      install('fake', fake.wallet);
      /** @type {string | null} */
      let onScreen = null;
      const backend = createBackend();
      backend.state.requirement = requirement;
      const target = render(WalletDeposit, props(backend));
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
      for (const text of shown) expect(onScreen).toContain(text);
    },
  );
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
      defaultLabels.chooseWallet,
      defaultLabels.closeDialog,
    ]);
    const box = /** @type {HTMLInputElement} */ (document.activeElement);
    box.click();
    flushSync();
    expect(box.checked).toBe(true);
    // A wallet is not chosen yet, so the confirm button stays out of the order.
    /** @type {HTMLElement} */ (tab()).click();
    await flush();
    flushSync();
    /** @type {HTMLButtonElement} */ (walletDialogOf(target).querySelector('li button')).click();
    flushSync();
    await flush();
    expect(tabOrder().map(describeControl)).toEqual([
      'input:checkbox',
      defaultLabels.changeWallet,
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
