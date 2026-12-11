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

  const L = $derived({ ...defaultLabels, ...labels });
  const busy = $derived(snap.phase === 'busy');
  const acknowledgement = $derived(snap.deposit?.acknowledgement ?? null);
  const requirement = $derived(snap.deposit?.requirement ?? null);
  const selected = $derived(snap.wallets.find((wallet) => wallet.key === snap.wallet) ?? null);
  const showWalletPath = $derived(snap.walletPath.available || snap.intentLive || busy);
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
    if (owned) untrack(() => ctl.refresh());
  });

  $effect(() => {
    if (snap.retryAt === null) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 15_000);
    return () => clearInterval(timer);
  });

  async function openPicker() {
    if (!dialog) return;
    dialog.showModal();
    await tick();
    /** @type {HTMLButtonElement | null} */
    const target =
      dialog.querySelector('button[aria-pressed="true"]') ?? dialog.querySelector('button');
    target?.focus();
  }

  /** @param {string} key */
  function choose(key) {
    ctl.selectWallet(key);
    dialog?.close();
  }
</script>

<div class="text-foreground space-y-3 text-sm">
  {#if showWalletPath}
    <fieldset class="border-border space-y-3 rounded-lg border p-4" {disabled}>
      <legend class="px-1 font-medium">{L.walletLegend}</legend>

      {#if requirement && (requirement.treasuryDonation || (requirement.depositAmount && requirement.depositAddress))}
        <div>
          <p class="font-medium">{L.requirementHeading}</p>
          <ul class="list-disc pl-5">
            {#if requirement.treasuryDonation}
              <li>
                {formatLabel(L.treasuryDonation, { ada: formatAda(requirement.treasuryDonation) })}
              </li>
            {/if}
            {#if requirement.depositAmount && requirement.depositAddress}
              <li class="break-all">
                {formatLabel(L.depositPayment, {
                  ada: formatAda(requirement.depositAmount),
                  address: requirement.depositAddress,
                })}
              </li>
            {/if}
          </ul>
        </div>
      {/if}

      {#if showTxId}
        <div>
          <p class="font-medium">{L.txId}</p>
          <code class="block font-mono break-all select-all">{snap.intent?.txId}</code>
          {#if snap.step === 'signing'}
            <p class="mt-1">{L.compareInWallet}</p>
          {/if}
        </div>
      {/if}

      {#if snap.phase === 'settling'}
        {#if minutesLeft !== null}
          <p>{minutesLeft > 0 ? formatLabel(L.retryIn, { minutes: minutesLeft }) : L.retrySoon}</p>
        {/if}
      {:else}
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
          {#if selected}
            <span>{formatLabel(L.selectedWallet, { name: selected.name })}</span>
          {/if}
          <button
            type="button"
            bind:this={opener}
            class="border-border hover:bg-accent rounded-md border px-3 py-1.5 disabled:opacity-50"
            disabled={disabled || busy || snap.wallets.length === 0}
            onclick={openPicker}
          >
            {selected ? L.changeWallet : L.chooseWallet}
          </button>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="bg-primary text-primary-foreground rounded-md px-3 py-1.5 font-medium disabled:opacity-50"
            disabled={disabled || !snap.canPay}
            onclick={() => ctl.pay()}
          >
            {L.pay}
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
    </fieldset>
  {/if}

  {#if snap.deposit && snap.deposit.confirmedDeposits.length > 0}
    <div>
      <p class="font-medium">{L.confirmedDepositsHeading}</p>
      <ul class="mt-1 space-y-1">
        {#each snap.deposit.confirmedDeposits as txHash (txHash)}
          <li>
            <button
              type="button"
              class="border-border hover:bg-accent aria-pressed:border-primary rounded-md border px-3 py-1.5 text-left font-mono break-all disabled:opacity-50"
              aria-pressed={snap.value === txHash}
              disabled={disabled || snap.intentLive}
              onclick={() => ctl.useDeposit(txHash)}
            >
              {formatLabel(snap.value === txHash ? L.depositInUse : L.useDeposit, { txHash })}
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  <p
    id="{uid}-status"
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

<dialog
  bind:this={dialog}
  aria-labelledby="{uid}-picker"
  class="border-border bg-popover text-popover-foreground m-auto w-full max-w-sm rounded-lg border p-4 text-sm backdrop:bg-black/50"
  onclose={() => opener?.focus()}
>
  <p id="{uid}-picker" class="mb-3 font-medium">{L.walletPickerTitle}</p>
  <ul class="space-y-1">
    {#each snap.wallets as wallet (wallet.key)}
      <li>
        <button
          type="button"
          class="border-border hover:bg-accent aria-pressed:border-primary flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left"
          aria-pressed={snap.wallet === wallet.key}
          onclick={() => choose(wallet.key)}
        >
          {#if wallet.icon}
            <img src={wallet.icon} alt="" class="size-6" />
          {/if}
          <span
            >{snap.wallet === wallet.key
              ? formatLabel(L.walletSelected, { name: wallet.name })
              : wallet.name}</span
          >
        </button>
      </li>
    {/each}
  </ul>
  <button
    type="button"
    class="border-border hover:bg-accent mt-3 rounded-md border px-3 py-1.5"
    onclick={() => dialog?.close()}
  >
    {L.closePicker}
  </button>
</dialog>
