/** 生成 webview CSP nonce。 */
export function getNonce(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

/** 价格小数位：基金与可转债（沪 5xx/11x / 深 1xx）最小变动 0.001 元，恒 3 位；股票、指数 2 位。接受 sh510300 或 510300。 */
export function priceDecimals(codeOrSymbol: string): number {
  const c = codeOrSymbol.replace(/^(sh|sz|bj)/, '');
  const isFund = c.startsWith('5') || c.startsWith('1');
  return isFund ? 3 : 2;
}

/** 按标的精度格式化价格类数值（现价、涨跌额、开高低、均价、涨跌停等）。精度只由代码决定。 */
export function fmtPrice(v: number, codeOrSymbol: string): string {
  return v.toFixed(priceDecimals(codeOrSymbol));
}

/** 超出上限时按插入顺序淘汰最旧条目（轻量 FIFO，足以约束长时间会话的内存）。 */
export function trimCache<K, V>(cache: Map<K, V>, max: number): void {
  for (const key of cache.keys()) {
    if (cache.size <= max) {
      return;
    }
    cache.delete(key);
  }
}
