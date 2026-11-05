export type MoveDir = 'up' | 'down';

/** 异动提醒规则。新增规则时同步 config 与 package.json 的独立开关。 */
export type AlarmRule = 'bigMove' | 'volume' | 'doubleTop';

export interface AlarmRuleFlags {
  bigMove: boolean;
  volume: boolean;
  doubleTop: boolean;
}

/** 成交量异动阈值：量比达到 3 倍视为放量。 */
export const VOLUME_RATIO_THRESHOLD = 3;
/** 成交量异动冷却：放量状态可能持续，60 分钟内只提醒一次。 */
export const VOLUME_COOLDOWN_MS = 60 * 60_000;
/** 对子顶要求当日最高价相对昨收至少上涨该幅度。 */
export const DOUBLE_TOP_GAIN_PCT = 3;
/** 现价距当日最高价不超过该比例，避免顶部已回落才提醒。 */
export const DOUBLE_TOP_NEAR_HIGH = 0.997;

/** 按独立开关拼出启用的规则；全部关闭时返回空数组。 */
export function selectAlarmRules(flags: AlarmRuleFlags): AlarmRule[] {
  const out: AlarmRule[] = [];
  if (flags.bigMove) {
    out.push('bigMove');
  }
  if (flags.volume) {
    out.push('volume');
  }
  if (flags.doubleTop) {
    out.push('doubleTop');
  }
  return out;
}

/** 涨跌幅是否命中阈值；返回异动方向，未命中返回 null。 */
export function hitDirection(changePct: number, thresholdPct: number): MoveDir | null {
  if (changePct >= thresholdPct) {
    return 'up';
  }
  if (changePct <= -thresholdPct) {
    return 'down';
  }
  return null;
}

/** 量比是否达到放量阈值；类型守卫便于调用方直接读数值。 */
export function hitVolumeRatio(
  volRatio: number | undefined,
  threshold = VOLUME_RATIO_THRESHOLD,
): volRatio is number {
  return volRatio !== undefined && Number.isFinite(volRatio) && volRatio >= threshold;
}

/**
 * 对子数判定。
 * 2 位小数覆盖 AA.AA、AB.AB、AB.BB；3 位小数覆盖 A.AAA。
 * x.00 仅在整数部分也是对子时命中，避免 10.00、20.00 这类常见整数价误报。
 */
export function isPairPrice(price: number, decimals = 2): boolean {
  if (!Number.isFinite(price) || price <= 0 || decimals < 1) {
    return false;
  }
  const [intPart, fracPart] = price.toFixed(decimals).split('.');
  if (!fracPart) {
    return false;
  }
  const intSame = intPart.length >= 2 && [...intPart].every((c) => c === intPart[0]);
  const fracSame = [...fracPart].every((c) => c === fracPart[0]);
  const fracAllZero = fracSame && fracPart[0] === '0';
  if (intSame) {
    return true;
  }
  if (fracSame && !fracAllZero) {
    return true;
  }
  return intPart === fracPart;
}

/**
 * 对子顶判定：当日最高价是对子数、现价仍贴近高点、且高点已有涨幅。
 * 返回命中的最高价（用于同日同价去重），未命中返回 null。
 */
export function hitDoubleTop(
  price: number,
  high: number | undefined,
  prevClose: number,
  decimals = 2,
): number | null {
  if (high === undefined || !Number.isFinite(high) || high <= 0) {
    return null;
  }
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }
  if (!Number.isFinite(prevClose) || prevClose <= 0) {
    return null;
  }
  if (!isPairPrice(high, decimals)) {
    return null;
  }
  if (price < high * DOUBLE_TOP_NEAR_HIGH) {
    return null;
  }
  if (high < prevClose * (1 + DOUBLE_TOP_GAIN_PCT / 100)) {
    return null;
  }
  return high;
}

/**
 * 冷却状态机。
 * 普通规则按 key 冷却；对子顶等形态用 shouldNotifyOnce 做每日一次。
 * 跨日由 setDay 清空每日记录，避免长期运行内存增长。
 */
export class MoveAlarmState {
  private last = new Map<string, number>();
  private once = new Set<string>();
  private day = '';

  setDay(day: string): void {
    if (day === this.day) {
      return;
    }
    this.day = day;
    this.once.clear();
  }

  /** 应触发返回 true 并记录本次触发时间；冷却期内返回 false。 */
  shouldNotify(key: string, now: number, cooldownMs: number): boolean {
    const ts = this.last.get(key);
    if (ts !== undefined && now - ts < cooldownMs) {
      return false;
    }
    this.last.set(key, now);
    if (this.last.size > 2000) {
      const recent = [...this.last.entries()].sort((a, b) => b[1] - a[1]).slice(0, 1000);
      this.last = new Map(recent);
    }
    return true;
  }

  /** 每日一次：key 含股票、规则、方向或价格；当天已触发返回 false。 */
  shouldNotifyOnce(key: string): boolean {
    const scoped = `${this.day}|${key}`;
    if (this.once.has(scoped)) {
      return false;
    }
    this.once.add(scoped);
    // 极端情况下宁可当天重复一次，也不让集合无限增长。
    if (this.once.size > 2000) {
      this.once.clear();
      this.once.add(scoped);
    }
    return true;
  }
}
