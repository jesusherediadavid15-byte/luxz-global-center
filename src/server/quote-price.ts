export function findPrice(value: unknown, depth = 0): number | null {
  if (depth > 6 || value == null) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const price = Number(value.replace(/,/g, ''));
    return Number.isFinite(price) && price > 0 ? price : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const price = findPrice(item, depth + 1);
      if (price !== null) return price;
    }
    return null;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['price', 'quotePrice', 'rate', 'unitPrice', 'referencePrice']) {
      if (record[key] != null) {
        const price = findPrice(record[key], depth + 1);
        if (price !== null) return price;
      }
    }
    for (const child of Object.values(record)) {
      if (child && typeof child === 'object') {
        const price = findPrice(child, depth + 1);
        if (price !== null) return price;
      }
    }
  }
  return null;
}
