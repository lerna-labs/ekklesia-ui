<script>
  import { onMount, tick, untrack } from 'svelte';
  import WalletDeposit from './WalletDeposit.svelte';
  import { createDepositController } from './controller.js';
  import { defaultLabels } from './labels.js';
  import { formatAda, formatLabel, formatUtc } from './format.js';

  /**
   * @typedef {object} Props
   * @property {import('./controller.js').RequestFn} request
   * @property {import('./controller.js').UrlFor} urlFor
   * @property {number} networkId 0 for a test network, 1 for mainnet.
   * @property {string} stakeAddress The session's stake address.
   * @property {string} [value] The deposit transaction hash: entered, chosen from the confirmed deposits, or a wallet deposit's transaction id, set once the intent is submitted or on chain and when it is confirmed. Bindable.
   * @property {string} [proposalId] The proposal being edited; absent for a new proposal. A confirmed payment on it is tagged "This proposal", and one on another draft proposal "In use".
   * @property {boolean} [disabled]
   * @property {Partial<import('./labels.js').DepositLabels>} [labels]
   * @property {(snapshot: import('./controller.js').Snapshot) => void} [onStateChange]
   * @property {(result: { state: 'confirmed', txHash: string } | { state: 'expired', txId: string | null }) => void} [onSettled]
   */

  /** @type {Props} */
  let {
    request,
    urlFor,
    networkId,
    stakeAddress,
    value = $bindable(''),
    proposalId = undefined,
    disabled = false,
    labels = {},
    onStateChange,
    onSettled,
  } = $props();

  const uid = $props.id();

  const controller = createDepositController({
    get request() {
      return request;
    },
    get urlFor() {
      return urlFor;
    },
    get networkId() {
      return networkId;
    },
    get stakeAddress() {
      return stakeAddress;
    },
    onStateChange: (snapshot) => onStateChange?.(snapshot),
    onSettled: (result) => onSettled?.(result),
  });

  let snap = $state.raw(controller.snapshot);
  const L = $derived({ ...defaultLabels, ...labels });
  const deposit = $derived(snap.deposit);
  const donation = $derived(deposit?.requirement.treasuryDonation ?? null);
  const payment = $derived(
    deposit?.requirement.depositAmount && deposit.requirement.depositAddress
      ? { amount: deposit.requirement.depositAmount, address: deposit.requirement.depositAddress }
      : null,
  );
  const lead = $derived(
    donation && payment ? L.leadBoth : donation ? L.leadDonation : payment ? L.leadPayment : '',
  );

  /** @type {HTMLInputElement | null} */
  let hashInput = $state(null);
  /** @type {HTMLDialogElement | null} */
  let dialog = $state(null);
  /** @type {HTMLButtonElement | null} */
  let opener = $state(null);
  /** @type {HTMLDialogElement | null} */
  let clearDialog = $state(null);
  /** @type {HTMLButtonElement | null} */
  let clearOpener = $state(null);
  /** @type {HTMLButtonElement | null} */
  let clearCancel = $state(null);

  const editable = $derived(!disabled && !snap.intentLive && snap.phase !== 'busy');
  const canUse = $derived(editable && !value && (deposit?.confirmedDeposits.length ?? 0) > 0);
  const canClear = $derived(editable && !!value);

  /** @param {string} txHash */
  function tagFor(txHash) {
    const ids = deposit?.confirmedDepositDrafts[txHash];
    if (!ids) return '';
    if (proposalId !== undefined && ids.includes(proposalId)) return L.tagThisProposal;
    return ids.some((id) => id !== proposalId) ? L.tagInUse : '';
  }

  async function openDialog() {
    if (!dialog) return;
    dialog.showModal();
    await tick();
    dialog?.querySelector('button')?.focus();
  }

  let focusFieldAfterChoose = false;

  async function restoreFocus() {
    await tick();
    // Choosing a payment hides the button, so focus goes to the field it filled.
    const target =
      !focusFieldAfterChoose && opener?.isConnected && !opener.disabled ? opener : hashInput;
    focusFieldAfterChoose = false;
    target?.focus();
  }

  /** @param {string} txHash */
  function choose(txHash) {
    if (canUse) {
      focusFieldAfterChoose = true;
      controller.useDeposit(txHash);
    }
    dialog?.close();
  }

  let clearing = $state('');
  let focusFieldAfterClear = false;

  async function openClear() {
    clearing = value;
    clearDialog?.showModal();
    await tick();
    clearCancel?.focus();
  }

  async function restoreClearFocus() {
    await tick();
    // Clearing hides the button, so focus goes to the field that was emptied.
    const target =
      !focusFieldAfterClear && clearOpener?.isConnected && !clearOpener.disabled
        ? clearOpener
        : hashInput;
    focusFieldAfterClear = false;
    target?.focus();
  }

  function clear() {
    if (canClear) {
      focusFieldAfterClear = true;
      value = '';
    }
    clearDialog?.close();
  }

  onMount(() => {
    const unsubscribe = controller.subscribe((next) => (snap = next));
    controller.start();
    return () => {
      unsubscribe();
      controller.destroy();
    };
  });

  $effect(() => {
    // The controller reads these on use; a change re-derives what it offers.
    void networkId;
    void stakeAddress;
    untrack(() => controller.refresh());
  });
</script>

{#snippet bound(/** @type {string | null} */ time, /** @type {number} */ slot)}
  {#if time !== null}
    <code class="font-mono select-all">{formatUtc(time)}</code>
    {@const [before, after = ''] = L.slot.split('{slot}')}
    <span class="text-muted-foreground text-xs"
      >{before}<span class="select-all">{slot}</span>{after}</span
    >
  {:else}
    <code class="font-mono select-all">{slot}</code>
  {/if}
{/snippet}

<div class="text-foreground border-border space-y-3 rounded-lg border p-4 text-sm">
  {#if lead}
    <p class="font-medium">{lead}</p>
  {/if}

  {#if deposit}
    <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      {#if donation}
        <dt>{L.donationAmount}</dt>
        <dd>
          <span class="select-all">{formatLabel(L.amountAda, { ada: formatAda(donation) })}</span>
        </dd>
      {/if}
      {#if payment}
        <dt>{L.paymentAmount}</dt>
        <dd>
          <span class="select-all"
            >{formatLabel(L.amountAda, { ada: formatAda(payment.amount) })}</span
          >
        </dd>
        <dt>{L.paymentAddress}</dt>
        <dd><code class="font-mono break-all select-all">{payment.address}</code></dd>
      {/if}
      {#if deposit.depositCode}
        <dt>{L.depositCode}</dt>
        <dd><code class="font-mono break-all select-all">{deposit.depositCode}</code></dd>
      {/if}
      {#if deposit.invalidBefore !== null}
        <dt>{L.invalidBefore}</dt>
        <dd>{@render bound(deposit.invalidBeforeTime, deposit.invalidBefore)}</dd>
      {/if}
      {#if deposit.invalidHereafter !== null}
        <dt>{L.invalidHereafter}</dt>
        <dd>{@render bound(deposit.invalidHereafterTime, deposit.invalidHereafter)}</dd>
      {/if}
    </dl>
  {/if}

  <div class="space-y-2">
    <label for="{uid}-hash" class="block font-medium">{L.hashInput}</label>
    <div class="flex gap-2">
      <input
        id="{uid}-hash"
        type="text"
        class="border-input bg-background w-full rounded-md border px-3 py-2 font-mono disabled:opacity-50"
        autocomplete="off"
        spellcheck="false"
        aria-describedby={snap.intentLive ? `${uid}-locked` : undefined}
        disabled={disabled || snap.intentLive || snap.phase === 'busy'}
        bind:this={hashInput}
        bind:value
      />
      {#if canClear}
        <button
          type="button"
          class="border-border hover:bg-accent rounded-md border px-3 py-1.5"
          bind:this={clearOpener}
          onclick={openClear}
        >
          {L.clearHash}
        </button>
      {/if}
    </div>
    {#if snap.intentLive}
      <p id="{uid}-locked" class="text-muted-foreground">{L.hashLocked}</p>
    {/if}
    {#if deposit && deposit.invalidBefore !== null && deposit.invalidHereafter !== null}
      <p class="text-muted-foreground">{L.hashHelp}</p>
    {/if}
  </div>

  {#if canUse}
    <div>
      <button
        type="button"
        bind:this={opener}
        class="border-border hover:bg-accent rounded-md border px-3 py-1.5"
        onclick={openDialog}
      >
        {L.useConfirmedPayment}
      </button>
    </div>
  {/if}

  <WalletDeposit {controller} bind:value {disabled} {labels} />
</div>

<dialog
  bind:this={dialog}
  aria-labelledby="{uid}-confirmed"
  class="border-border bg-popover text-popover-foreground m-auto w-full max-w-lg space-y-3 rounded-lg border p-4 text-sm backdrop:bg-black/50"
  onclose={() => void restoreFocus()}
>
  <h2 id="{uid}-confirmed" class="font-medium">{L.confirmedDepositsHeading}</h2>
  <ul class="space-y-1">
    {#each deposit?.confirmedDeposits ?? [] as txHash (txHash)}
      {@const tag = tagFor(txHash)}
      <li>
        <button
          type="button"
          class="border-border hover:bg-accent w-full rounded-md border px-3 py-1.5 text-left"
          onclick={() => choose(txHash)}
        >
          <span class="font-mono break-all">{txHash}</span>
          {#if tag}
            <span class="text-muted-foreground text-xs">{tag}</span>
          {/if}
        </button>
      </li>
    {/each}
  </ul>
  <button
    type="button"
    class="border-border hover:bg-accent rounded-md border px-3 py-1.5"
    onclick={() => dialog?.close()}
  >
    {L.closeDialog}
  </button>
</dialog>

<dialog
  bind:this={clearDialog}
  aria-labelledby="{uid}-clear"
  class="border-border bg-popover text-popover-foreground m-auto w-full max-w-lg space-y-3 rounded-lg border p-4 text-sm backdrop:bg-black/50"
  onclose={() => void restoreClearFocus()}
>
  <h2 id="{uid}-clear" class="font-medium">{L.clearTitle}</h2>
  <code class="block font-mono break-all select-all">{clearing}</code>
  <p>{L.clearWarning}</p>
  <div class="flex flex-wrap gap-2">
    <button
      type="button"
      bind:this={clearCancel}
      class="border-border hover:bg-accent rounded-md border px-3 py-1.5"
      onclick={() => clearDialog?.close()}
    >
      {L.clearCancel}
    </button>
    <button
      type="button"
      class="bg-primary text-primary-foreground rounded-md px-3 py-1.5 font-medium"
      onclick={clear}
    >
      {L.clearConfirm}
    </button>
  </div>
</dialog>
