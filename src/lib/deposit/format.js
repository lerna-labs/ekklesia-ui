/**
 * Replaces each `{name}` in a label with `values.name`. Unknown names are left as written.
 *
 * @param {string} template
 * @param {Record<string, unknown>} [values]
 */
export function formatLabel(template, values = {}) {
  return String(template).replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match,
  );
}

/**
 * Formats a lovelace amount, given as a string of digits, in ada without rounding.
 *
 * @param {string} lovelace
 */
export function formatAda(lovelace) {
  const digits = lovelace.replace(/^0+(?=\d)/, '').padStart(7, '0');
  const whole = digits.slice(0, -6);
  const fraction = digits.slice(-6).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

/**
 * Returns a lovelace amount as a string of digits, or null when it is not a whole number of
 * lovelace above zero.
 *
 * @param {unknown} value
 */
export function readLovelace(value) {
  let text;
  if (typeof value === 'number' && Number.isSafeInteger(value)) text = String(value);
  else if (typeof value === 'bigint') text = value.toString();
  else if (typeof value === 'string') text = value.trim();
  else return null;
  if (!/^\d+$/.test(text) || /^0+$/.test(text)) return null;
  return text.replace(/^0+/, '');
}

/** @param {unknown} value */
export function isTxHash(value) {
  return typeof value === 'string' && /^[0-9a-fA-F]{64}$/.test(value);
}
