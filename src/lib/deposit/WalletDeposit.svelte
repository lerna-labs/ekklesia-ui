<script>
  import { onMount, tick, untrack } from 'svelte';
  import { createDepositController } from './controller.js';
  import { defaultLabels } from './labels.js';
  import { formatAda, formatLabel } from './format.js';

  /**
   * @typedef {object} Props
   * @property {import('./controller.js').RequestFn} [request] Required unless `controller` is given.
   * @property {import('./controller.js').UrlFor} [urlFor] Required unless `controller` is given.
   * @property {number} [networkId] Required unless `controller` is given: 0 for a test network, 1 for mainnet.
   * @property {string} [stakeAddress] The session's stake address. Required unless `controller` is given.
   * @property {string} [preferredWallet] The `window.cardano` key of the wallet to select first, such as the one the proposer signed in with. Used when it is installed and the user has not chosen a wallet.
   * @property {string} [value] The deposit transaction hash. Bindable.
   * @property {boolean} [disabled]
   * @property {Partial<import('./labels.js').DepositLabels>} [labels]
   * @property {(snapshot: import('./controller.js').Snapshot) => void} [onStateChange]
   * @property {(result: { state: 'confirmed', txHash: string } | { state: 'expired', txId: string | null }) => void} [onSettled]
   * @property {import('./controller.js').DepositController} [controller] A controller shared with a parent, which then starts and destroys it.
   */

  /** @type {Props} */
  let {
    request,
    urlFor,
    networkId,
    stakeAddress,
    preferredWallet = undefined,
    value = $bindable(''),
    disabled = false,
    labels = {},
    onStateChange,
    onSettled,
    controller = undefined,
  } = $props();

  const uid = $props.id();

  function setup() {
    if (controller) return { ctl: controller, owned: false };
    const ctl = createDepositController({
      get request() {
        return /** @type {import('./controller.js').RequestFn} */ (request);
      },
      get urlFor() {
        return /** @type {import('./controller.js').UrlFor} */ (urlFor);
      },
      get networkId() {
        return /** @type {number} */ (networkId);
      },
      get stakeAddress() {
        return /** @type {string} */ (stakeAddress);
      },
      get preferredWallet() {
        return preferredWallet;
      },
      onStateChange: (snapshot) => onStateChange?.(snapshot),
      onSettled: (result) => onSettled?.(result),
    });
    return { ctl, owned: true };
  }

  const { ctl, owned } = setup();

  let snap = $state.raw(ctl.snapshot);
  let now = $state(Date.now());
  /** @type {HTMLDialogElement | null} */
  let dialog = $state(null);
  /** @type {HTMLButtonElement | null} */
  let opener = $state(null);
  let dialogOpen = $state(false);
  /** @type {HTMLDialogElement | null} */
  let walletDialog = $state(null);
  /** @type {HTMLButtonElement | null} */
  let changeButton = $state(null);
  /** @type {HTMLElement | null} */
  let statusLine = $state(null);

  const L = $derived({ ...defaultLabels, ...labels });
  const busy = $derived(snap.phase === 'busy');
  const acknowledgement = $derived(snap.deposit?.acknowledgement ?? null);
  const donation = $derived(snap.deposit?.requirement.treasuryDonation ?? null);
  const payment = $derived(
    snap.deposit?.requirement.depositAmount && snap.deposit.requirement.depositAddress
      ? {
          amount: snap.deposit.requirement.depositAmount,
          address: snap.deposit.requirement.depositAddress,
        }
      : null,
  );
  const selected = $derived(snap.wallets.find((wallet) => wallet.key === snap.wallet) ?? null);
  const showWalletPath = $derived(snap.walletPath.available || snap.intentLive || busy);
  const canOpen = $derived(
    !disabled &&
      snap.phase === 'ready' &&
      snap.walletPath.available &&
      snap.value === '' &&
      (!snap.intentLive || snap.intent?.state === 'prepared'),
  );
  const showTxId = $derived(
    !!snap.intent?.txId &&
      (snap.step === 'signing' || snap.step === 'witnessing' || snap.phase === 'settling'),
  );
  const minutesLeft = $derived(
    snap.retryAt === null ? null : Math.ceil((snap.retryAt - now) / 60_000),
  );

  /** @param {string} key */
  function text(key) {
    return /** @type {Record<string, string>} */ (L)[key] ?? '';
  }

  const status = $derived.by(() => {
    if (snap.message) return text(snap.message.key);
    if (snap.phase === 'loading') return L.loading;
    if (busy && snap.step) return text(snap.step);
    if (snap.phase === 'settling' && snap.intent) {
      return formatLabel(L.intentState, {
        state: text(`state_${snap.intent.state}`) || snap.intent.state,
      });
    }
    if (snap.intent?.state === 'prepared') return L.prepared;
    if (!snap.walletPath.available && snap.walletPath.reason) return text(snap.walletPath.reason);
    return '';
  });

  onMount(() => {
    ctl.setValue(value ?? '');
    let synced = ctl.snapshot.value;
    const unsubscribe = ctl.subscribe((next) => {
      snap = next;
      if (next.value !== synced) {
        synced = next.value;
        value = next.value;
      }
    });
    if (owned) ctl.start();
    return () => {
      unsubscribe();
      if (owned) ctl.destroy();
    };
  });

  $effect(() => {
    const next = value ?? '';
    untrack(() => ctl.setValue(next));
  });

  $effect(() => {
    // The controller reads these on use; a change re-derives what it offers.
    void networkId;
    void stakeAddress;
    void preferredWallet;
    if (owned) untrack(() => ctl.refresh());
  });

  $effect(() => {
    if (snap.retryAt === null) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 15_000);
    return () => clearInterval(timer);
  });

  async function openDialog() {
    if (!dialog) return;
    if (snap.acknowledged) ctl.setAcknowledged(false);
    dialog.showModal();
    dialogOpen = true;
    await tick();
    dialog?.querySelector('input')?.focus();
  }

  async function openWalletDialog() {
    if (!walletDialog) return;
    walletDialog.showModal();
    await tick();
    const current = walletDialog.querySelector('[aria-current="true"]');
    /** @type {HTMLElement | null} */ (current ?? walletDialog.querySelector('button'))?.focus();
  }

  async function restoreWalletFocus() {
    await tick();
    const target = changeButton?.isConnected && !changeButton.disabled ? changeButton : null;
    (target ?? dialog?.querySelector('input, button'))?.focus();
  }

  async function restoreFocus() {
    await tick();
    // The button is gone once the intent is submitted; the status line then says where things stand.
    const target = opener?.isConnected && !opener.disabled ? opener : statusLine;
    target?.focus();
  }

  $effect(() => {
    // Once the intent is submitted the form shows the state; the dialog has nothing left to say.
    if (snap.phase === 'settling' && dialog?.open) dialog.close();
  });
</script>

<div class="text-foreground space-y-3 text-sm">
  {#if showTxId && !dialogOpen}
    {@render transactionId()}
  {/if}

  {#if snap.phase === 'settling'}
    {#if minutesLeft !== null}
      <p>{minutesLeft > 0 ? formatLabel(L.retryIn, { minutes: minutesLeft }) : L.retrySoon}</p>
    {/if}
  {:else if showWalletPath}
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        bind:this={opener}
        class="bg-primary text-primary-foreground rounded-md px-3 py-1.5 font-medium disabled:opacity-50"
        disabled={!canOpen}
        onclick={openDialog}
      >
        {L.payWithWallet}
      </button>
      {#if snap.intent?.state === 'prepared' && snap.phase === 'ready'}
        <button
          type="button"
          class="border-border hover:bg-accent rounded-md border px-3 py-1.5 disabled:opacity-50"
          {disabled}
          onclick={() => ctl.cancel()}
        >
          {L.cancel}
        </button>
      {/if}
    </div>

    {#if snap.value !== '' && !snap.intentLive}
      <p class="text-muted-foreground">{L.hashSet}</p>
    {/if}
  {/if}

  <p
    id="{uid}-status"
    bind:this={statusLine}
    tabindex="-1"
    role="status"
    aria-live="polite"
    class={snap.message?.kind === 'error'
      ? 'text-destructive font-medium'
      : 'text-muted-foreground'}
  >
    {status}
  </p>

  {#if snap.phase === 'loadFailed'}
    <button
      type="button"
      class="border-border hover:bg-accent rounded-md border px-3 py-1.5"
      onclick={() => ctl.reload()}
    >
      {L.retryLoad}
    </button>
  {/if}
</div>
{#snippet transactionId()}
  <div>
    <p class="font-medium">{L.txId}</p>
    <code class="block font-mono break-all select-all">{snap.intent?.txId}</code>
    {#if snap.step === 'signing'}
      <p class="mt-1">{L.compareInWallet}</p>
    {/if}
  </div>
{/snippet}

<dialog
  bind:this={dialog}
  aria-labelledby="{uid}-dialog"
  class="border-border bg-popover text-popover-foreground m-auto w-full max-w-2xl space-y-3 rounded-lg border p-4 text-sm backdrop:bg-black/50"
  onclose={() => {
    dialogOpen = false;
    void restoreFocus();
  }}
>
  <h2 id="{uid}-dialog" class="font-medium">{L.dialogTitle}</h2>

  {#if donation || payment}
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
    </dl>
  {/if}

  {#if showTxId}
    {@render transactionId()}
  {/if}

  {#if acknowledgement}
    <div
      class="border-border bg-muted max-h-64 overflow-y-auto rounded-md border p-3 whitespace-pre-line"
    >
      {acknowledgement.text}
    </div>
    <label class="flex items-start gap-2">
      <input
        type="checkbox"
        class="accent-primary mt-0.5 size-4"
        checked={snap.acknowledged}
        disabled={disabled || busy}
        onchange={(event) => ctl.setAcknowledged(event.currentTarget.checked)}
      />
      <span>{acknowledgement.label}</span>
    </label>
  {/if}

  <div class="flex flex-wrap items-center gap-2">
    <p class="flex items-center gap-2">
      {#if selected}
        {#if selected.icon}
          <img src={selected.icon} alt="" class="size-6" />
        {/if}
        <span>{formatLabel(L.selectedWallet, { name: selected.name })}</span>
      {:else if snap.wallets.length > 1}
        <span>{L.noWalletChosen}</span>
      {/if}
    </p>
    {#if snap.wallets.length > 1}
      <button
        type="button"
        bind:this={changeButton}
        class="border-border hover:bg-accent rounded-md border px-3 py-1.5 disabled:opacity-50"
        disabled={disabled || busy}
        onclick={openWalletDialog}
      >
        {selected ? L.changeWallet : L.chooseWallet}
      </button>
    {/if}
  </div>

  <p
    role="status"
    aria-live="polite"
    class={snap.message?.kind === 'error'
      ? 'text-destructive font-medium'
      : 'text-muted-foreground'}
  >
    {status}
  </p>

  <div class="flex flex-wrap gap-2">
    <button
      type="button"
      class="bg-primary text-primary-foreground rounded-md px-3 py-1.5 font-medium disabled:opacity-50"
      disabled={disabled || !snap.canPay}
      onclick={() => ctl.pay()}
    >
      {L.pay}
    </button>
    <button
      type="button"
      class="border-border hover:bg-accent rounded-md border px-3 py-1.5"
      onclick={() => dialog?.close()}
    >
      {L.closeDialog}
    </button>
  </div>
</dialog>

<dialog
  bind:this={walletDialog}
  aria-labelledby="{uid}-wallets"
  class="border-border bg-popover text-popover-foreground m-auto w-full max-w-md space-y-3 rounded-lg border p-4 text-sm backdrop:bg-black/50"
  onclose={() => void restoreWalletFocus()}
>
  <h2 id="{uid}-wallets" class="font-medium">{L.chooseWallet}</h2>
  <ul class="space-y-1">
    {#each snap.wallets as wallet (wallet.key)}
      <li>
        <button
          type="button"
          class="border-border hover:bg-accent aria-[current=true]:border-primary aria-[current=true]:ring-primary flex w-full items-center gap-2 rounded-md border px-3 py-1.5 text-left disabled:opacity-50 aria-[current=true]:font-semibold aria-[current=true]:ring-1"
          aria-current={snap.wallet === wallet.key ? 'true' : undefined}
          disabled={disabled || busy}
          onclick={() => {
            ctl.selectWallet(wallet.key);
            walletDialog?.close();
          }}
        >
          {#if wallet.icon}
            <img src={wallet.icon} alt="" class="size-6" />
          {/if}
          <span>{wallet.name}</span>
        </button>
      </li>
    {/each}
  </ul>
  <button
    type="button"
    class="border-border hover:bg-accent rounded-md border px-3 py-1.5"
    onclick={() => walletDialog?.close()}
  >
    {L.closeDialog}
  </button>
</dialog>
