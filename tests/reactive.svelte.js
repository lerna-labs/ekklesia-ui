/* global $state */
/**
 * Props a test can change after mounting.
 *
 * @template {Record<string, any>} T
 * @param {T} initial
 * @returns {T}
 */
export function reactiveProps(initial) {
  const props = $state(initial);
  return props;
}
