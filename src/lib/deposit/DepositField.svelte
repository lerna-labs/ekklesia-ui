<script>
  import { onMount, untrack } from 'svelte';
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
    <input
      id="{uid}-hash"
      type="text"
      class="border-input bg-background w-full rounded-md border px-3 py-2 font-mono disabled:opacity-50"
      autocomplete="off"
      spellcheck="false"
      aria-describedby={snap.intentLive ? `${uid}-locked` : undefined}
      disabled={disabled || snap.intentLive || snap.phase === 'busy'}
      bind:value
    />
    {#if snap.intentLive}
      <p id="{uid}-locked" class="text-muted-foreground">{L.hashLocked}</p>
    {/if}
    {#if deposit && deposit.invalidBefore !== null && deposit.invalidHereafter !== null}
      <p class="text-muted-foreground">{L.hashHelp}</p>
    {/if}
  </div>

  {#if deposit && deposit.confirmedDeposits.length > 0}
    <div>
      <p class="font-medium">{L.confirmedDepositsHeading}</p>
      <ul class="mt-1 space-y-1">
        {#each deposit.confirmedDeposits as txHash (txHash)}
          <li>
            <button
              type="button"
              class="border-border hover:bg-accent aria-pressed:border-primary rounded-md border px-3 py-1.5 text-left font-mono break-all disabled:opacity-50"
              aria-pressed={snap.value === txHash}
              disabled={disabled || snap.intentLive}
              onclick={() => controller.useDeposit(txHash)}
            >
              {formatLabel(snap.value === txHash ? L.depositInUse : L.useDeposit, { txHash })}
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  <WalletDeposit {controller} bind:value {disabled} {labels} />
</div>
