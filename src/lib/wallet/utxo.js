/** Hex digits that follow each CBOR unsigned-integer head of major type 0 (RFC 8949, 3.1). */
const UINT_WIDTH = Object.freeze({ 0x18: 2, 0x19: 4, 0x1a: 8, 0x1b: 16 });

/**
 * Reads the `txhash#index` reference from the head of a CIP-0030 `TransactionUnspentOutput`,
 * which is `[transaction_input, transaction_output]` with the input as `[bytes .size 32, uint]`
 * (CIP-0030, section TransactionUnspentOutput). Only that fixed-shape head is read, with the
 * index in any unsigned-integer width; the output, and any transaction, are never decoded.
 * Returns null for anything else, including indefinite lengths, tags, a hash that is not 32
 * bytes, and a buffer that ends before an output.
 *
 * @param {unknown} utxo Hex string as the wallet returned it.
 * @returns {string | null}
 */
export function readUtxoRef(utxo) {
  if (typeof utxo !== 'string' || !/^[0-9a-fA-F]+$/.test(utxo) || utxo.length % 2 !== 0) {
    return null;
  }
  const hex = utxo.toLowerCase();
  // 0x82 array(2), 0x82 array(2), 0x58 0x20 bytes(32)
  if (!hex.startsWith('82825820') || hex.length < 8 + 64 + 2) return null;
  const txHash = hex.slice(8, 72);
  const head = parseInt(hex.slice(72, 74), 16);
  let index;
  let end = 74;
  if (head <= 0x17) {
    index = String(head);
  } else if (head in UINT_WIDTH) {
    const width = UINT_WIDTH[/** @type {keyof typeof UINT_WIDTH} */ (head)];
    const digits = hex.slice(end, end + width);
    if (digits.length !== width) return null;
    index = BigInt(`0x${digits}`).toString();
    end += width;
  } else {
    return null;
  }
  // The output must follow the input.
  if (hex.length === end) return null;
  return `${txHash}#${index}`;
}
