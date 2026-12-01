/**
 * Modal özellik modüllerinin paylaştığı küçük yardımcılar.
 */
export function escapeAttrValue(val) {
  return String(val ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
