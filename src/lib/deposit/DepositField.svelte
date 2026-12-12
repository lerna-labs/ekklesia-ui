<script>
  import { onMount, untrack } from 'svelte';
  import WalletDeposit from './WalletDeposit.svelte';
  import { createDepositController } from './controller.js';
  import { defaultLabels } from './labels.js';
  import { formatUtc } from './format.js';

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

<div class="text-foreground space-y-4 text-sm">
  <WalletDeposit {controller} bind:value {disabled} {labels} />

  <fieldset class="border-border space-y-2 rounded-lg border p-4" {disabled}>
    <legend class="px-1 font-medium">{L.hashLegend}</legend>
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

    {#if deposit}
      <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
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
      {#if deposit.invalidBefore !== null && deposit.invalidHereafter !== null}
        <p class="text-muted-foreground">{L.hashHelp}</p>
      {/if}
    {/if}
  </fieldset>
</div>
