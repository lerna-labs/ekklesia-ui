const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

/** @param {number[]} values */
function polymod(values) {
  let check = 1;
  for (const value of values) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) check ^= GENERATOR[i];
    }
  }
  return check;
}

/** @param {string} hrp */
function expandHrp(hrp) {
  const out = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

/**
 * Decodes a bech32 string and verifies its checksum. Returns null on any defect.
 *
 * @param {string} text
 * @returns {{ hrp: string, bytes: Uint8Array } | null}
 */
function decodeBech32(text) {
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return null;
  const lower = text.toLowerCase();
  const split = lower.lastIndexOf('1');
  if (split < 1 || split + 7 > lower.length) return null;
  const hrp = lower.slice(0, split);
  const data = [];
  for (const char of lower.slice(split + 1)) {
    const value = CHARSET.indexOf(char);
    if (value === -1) return null;
    data.push(value);
  }
  if (polymod([...expandHrp(hrp), ...data]) !== 1) return null;

  const bytes = [];
  let acc = 0;
  let bits = 0;
  for (const value of data.slice(0, -6)) {
    acc = ((acc << 5) | value) & 0xfff;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff) !== 0) return null;
  return { hrp, bytes: Uint8Array.from(bytes) };
}

/** @param {Uint8Array} bytes */
function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Returns a reward address as lowercase hex, from bech32 (`stake` or `stake_test`) or hex, or null
 * when it is not a 29-byte reward address of header type 14 or 15 (CIP-0019, section Stake
 * Addresses). Wallets return hex and accept either form (CIP-0030, section Address).
 *
 * @param {unknown} address
 * @returns {string | null}
 */
export function rewardAddressHex(address) {
  if (typeof address !== 'string') return null;
  let hex;
  if (/^[0-9a-fA-F]+$/.test(address)) {
    hex = address.toLowerCase();
  } else {
    const decoded = decodeBech32(address);
    if (!decoded || (decoded.hrp !== 'stake' && decoded.hrp !== 'stake_test')) return null;
    hex = toHex(decoded.bytes);
  }
  if (hex.length !== 58) return null;
  const type = parseInt(hex[0], 16);
  return type === 14 || type === 15 ? hex : null;
}

/**
 * True when `stakeAddress` is one of `rewardAddresses`. It checks membership, never the first
 * entry, because a wallet may return several (CIP-0030, section `api.getRewardAddresses`).
 *
 * @param {unknown} rewardAddresses
 * @param {string} stakeAddress
 */
export function includesRewardAddress(rewardAddresses, stakeAddress) {
  const target = rewardAddressHex(stakeAddress);
  if (target === null || !Array.isArray(rewardAddresses)) return false;
  return rewardAddresses.some((address) => rewardAddressHex(address) === target);
}
