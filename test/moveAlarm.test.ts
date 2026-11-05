import { describe, expect, it } from 'bun:test';
import {
  MoveAlarmState,
  hitDirection,
  hitDoubleTop,
  hitVolumeRatio,
  isPairPrice,
  selectAlarmRules,
} from '../src/moveAlarmCore';

describe('hitDirection', () => {
  it('up above threshold', () => {
    expect(hitDirection(5.2, 5)).toBe('up');
  });

  it('threshold boundary counts as hit', () => {
    expect(hitDirection(5, 5)).toBe('up');
    expect(hitDirection(-5, 5)).toBe('down');
  });

  it('down below negative threshold', () => {
    expect(hitDirection(-5.2, 5)).toBe('down');
  });

  it('null inside threshold', () => {
    expect(hitDirection(4.9, 5)).toBeNull();
    expect(hitDirection(-4.9, 5)).toBeNull();
  });

  it('null on flat', () => {
    expect(hitDirection(0, 5)).toBeNull();
  });
});

describe('hitVolumeRatio', () => {
  it('fires at or above threshold', () => {
    expect(hitVolumeRatio(3)).toBe(true);
    expect(hitVolumeRatio(3.01)).toBe(true);
  });

  it('does not fire below threshold or on missing value', () => {
    expect(hitVolumeRatio(2.99)).toBe(false);
    expect(hitVolumeRatio(undefined)).toBe(false);
    expect(hitVolumeRatio(Number.NaN)).toBe(false);
  });
});

describe('isPairPrice', () => {
  it('matches repeated and symmetric two-decimal prices', () => {
    expect(isPairPrice(88.88)).toBe(true);
    expect(isPairPrice(12.12)).toBe(true);
    expect(isPairPrice(12.33)).toBe(true);
    expect(isPairPrice(11.0)).toBe(true);
    expect(isPairPrice(6.66)).toBe(true);
    expect(isPairPrice(111.11)).toBe(true);
    expect(isPairPrice(20.2)).toBe(true);
  });

  it('rejects ordinary and round prices', () => {
    expect(isPairPrice(10.0)).toBe(false);
    expect(isPairPrice(1437.04)).toBe(false);
    expect(isPairPrice(100.01)).toBe(false);
    expect(isPairPrice(0.12)).toBe(false);
    expect(isPairPrice(12.13)).toBe(false);
  });

  it('supports three-decimal instruments', () => {
    expect(isPairPrice(1.111, 3)).toBe(true);
    expect(isPairPrice(4.4, 3)).toBe(false);
    expect(isPairPrice(123.123, 3)).toBe(true);
    expect(isPairPrice(4.194, 3)).toBe(false);
  });
});

describe('hitDoubleTop', () => {
  it('fires when high is a pair price, price stays near high, and gain is enough', () => {
    expect(hitDoubleTop(88.7, 88.88, 80)).toBe(88.88);
  });

  it('requires price to stay near the high', () => {
    expect(hitDoubleTop(88, 88.88, 80)).toBeNull();
  });

  it('requires the high itself to be a pair price', () => {
    expect(hitDoubleTop(10, 10, 8)).toBeNull();
  });

  it('requires the high to gain at least 3 percent', () => {
    expect(hitDoubleTop(88.7, 88.88, 87)).toBeNull();
    expect(hitDoubleTop(88.7, 88.88, 86)).toBe(88.88);
  });

  it('ignores missing or invalid data', () => {
    expect(hitDoubleTop(88.7, undefined, 80)).toBeNull();
    expect(hitDoubleTop(0, 88.88, 80)).toBeNull();
    expect(hitDoubleTop(88.7, 88.88, 0)).toBeNull();
  });
});

describe('selectAlarmRules', () => {
  it('maps each switch to its rule', () => {
    expect(selectAlarmRules({ bigMove: true, volume: false, doubleTop: false })).toEqual([
      'bigMove',
    ]);
    expect(selectAlarmRules({ bigMove: false, volume: true, doubleTop: false })).toEqual([
      'volume',
    ]);
    expect(selectAlarmRules({ bigMove: false, volume: false, doubleTop: true })).toEqual([
      'doubleTop',
    ]);
  });

  it('returns every enabled rule in stable order', () => {
    expect(selectAlarmRules({ bigMove: true, volume: true, doubleTop: true })).toEqual([
      'bigMove',
      'volume',
      'doubleTop',
    ]);
  });

  it('returns an empty list when all switches are off', () => {
    expect(selectAlarmRules({ bigMove: false, volume: false, doubleTop: false })).toEqual([]);
  });
});

describe('MoveAlarmState', () => {
  const now = 1_000_000_000_000;
  const cooldown = 30 * 60_000;

  it('fires first hit', () => {
    const s = new MoveAlarmState();
    expect(s.shouldNotify('sh600519|bigMove|up', now, cooldown)).toBe(true);
  });

  it('suppresses within cooldown', () => {
    const s = new MoveAlarmState();
    s.shouldNotify('sh600519|bigMove|up', now, cooldown);
    expect(s.shouldNotify('sh600519|bigMove|up', now + 10_000, cooldown)).toBe(false);
  });

  it('fires again after cooldown', () => {
    const s = new MoveAlarmState();
    s.shouldNotify('sh600519|bigMove|up', now, cooldown);
    expect(s.shouldNotify('sh600519|bigMove|up', now + cooldown, cooldown)).toBe(true);
  });

  it('uses the cooldown passed for each call', () => {
    const s = new MoveAlarmState();
    s.shouldNotify('sh600519|volume', now, 60 * 60_000);
    expect(s.shouldNotify('sh600519|volume', now + 30 * 60_000, 60 * 60_000)).toBe(false);
    expect(s.shouldNotify('sh600519|volume', now + 30 * 60_000, 10 * 60_000)).toBe(true);
  });

  it('tracks keys separately', () => {
    const s = new MoveAlarmState();
    s.shouldNotify('sh600519|bigMove|up', now, cooldown);
    expect(s.shouldNotify('sh600519|bigMove|down', now + 1000, cooldown)).toBe(true);
    expect(s.shouldNotify('sz000001|bigMove|up', now + 1000, cooldown)).toBe(true);
  });

  it('fires once per day for pattern rules', () => {
    const s = new MoveAlarmState();
    s.setDay('20261105');
    expect(s.shouldNotifyOnce('sh600519|doubleTop|88.88')).toBe(true);
    expect(s.shouldNotifyOnce('sh600519|doubleTop|88.88')).toBe(false);
    expect(s.shouldNotifyOnce('sh600519|doubleTop|99.99')).toBe(true);
  });

  it('resets once-per-day records on a new day', () => {
    const s = new MoveAlarmState();
    s.setDay('20261105');
    expect(s.shouldNotifyOnce('sh600519|doubleTop|88.88')).toBe(true);
    s.setDay('20261106');
    expect(s.shouldNotifyOnce('sh600519|doubleTop|88.88')).toBe(true);
  });
});
