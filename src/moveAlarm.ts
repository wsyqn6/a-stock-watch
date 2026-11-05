import * as vscode from 'vscode';
import { RefreshManager, QuoteSink } from './refreshManager';
import { StockQuote, beijingDateStr, isTradingTime } from './dataSource';
import { Store } from './store';
import { MinuteDetailPanel } from './minuteDetailPanel';
import {
  AlarmRule,
  MoveAlarmState,
  VOLUME_COOLDOWN_MS,
  VOLUME_RATIO_THRESHOLD,
  hitDirection,
  hitDoubleTop,
  hitVolumeRatio,
} from './moveAlarmCore';
import { fetchQuotesCached } from './quoteCache';
import { config } from './config';
import { fmtPrice, priceDecimals } from './util';

/** 告警后台轮询间隔：独立于侧边栏刷新频率，异动检测无需秒级，拉长降开销。 */
const ALARM_INTERVAL_SEC = 15;
/** 大幅波动默认阈值与冷却，配置缺失时兜底。 */
const DEFAULT_MOVE_PCT = 5;
const DEFAULT_COOLDOWN_MIN = 30;
/** 通知正文最多列出的股票数，避免消息过长。 */
const NOTIFY_MAX = 5;

interface AlarmHit {
  quote: StockQuote;
  lines: string[];
}

interface AlarmPick extends vscode.QuickPickItem {
  symbol: string;
  quote: StockQuote;
}

/**
 * 异动提醒：后台常驻（不依赖侧边栏可见性），交易时段轮询全量自选股。
 * 大幅波动按涨跌幅阈值，成交量异动按量比，对子顶按当日最高价形态。
 * 默认关闭，开启且至少选中一条规则才产生请求。
 */
export class MoveAlarm implements QuoteSink, vscode.Disposable {
  private manager: RefreshManager;
  private state = new MoveAlarmState();
  private rules: AlarmRule[] = ['bigMove'];
  private enabled = false;
  private thresholdPct = DEFAULT_MOVE_PCT;
  private cooldownMs = DEFAULT_COOLDOWN_MIN * 60_000;
  private boss = false;
  private configSub: vscode.Disposable;

  constructor(private readonly store: Store) {
    this.applyConfig();
    this.manager = new RefreshManager(this, undefined, ALARM_INTERVAL_SEC);
    this.configSub = vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('aStockWatch')) {
        this.applyConfig();
      }
    });
  }

  start(): void {
    this.manager.start();
  }

  private applyConfig(): void {
    this.rules = config.alarmRules();
    // 规则为空等同全关，避免总开关打开后仍空转请求。
    this.enabled = config.bigMoveAlert() && this.rules.length > 0;
    this.thresholdPct = config.bigMoveAlertPct();
    this.cooldownMs = Math.max(1, config.bigMoveAlertCooldownMin()) * 60_000;
    this.boss = config.bossMode();
  }

  getSymbols(): string[] {
    return this.store.getAll();
  }

  async refresh(symbols: string[]): Promise<void> {
    // start() 的首次 refresh 不经过 RefreshManager 的交易时段判断，这里必须自己兜底，
    // 否则收盘后启动扩展会按当日收盘涨幅误报。
    if (!this.enabled || this.boss || symbols.length === 0 || !isTradingTime()) {
      return;
    }
    let quotes: StockQuote[];
    try {
      quotes = await fetchQuotesCached(symbols);
    } catch {
      return;
    }
    const now = Date.now();
    this.state.setDay(beijingDateStr());
    const hits: AlarmHit[] = [];
    for (const q of quotes) {
      // 停牌/退市不参与提醒；价格缺失也跳过。
      if (q.state === 'S' || q.state === 'D' || !(q.price > 0)) {
        continue;
      }
      const lines = this.evaluate(q, now);
      if (lines.length > 0) {
        hits.push({ quote: q, lines });
      }
    }
    if (hits.length > 0) {
      this.notify(hits);
    }
  }

  /** 只负责命中判定和文案，冷却/每日一次统一交给 state。 */
  private evaluate(q: StockQuote, now: number): string[] {
    const lines: string[] = [];
    if (this.rules.includes('bigMove')) {
      const dir = hitDirection(q.changePct, this.thresholdPct);
      if (dir && this.state.shouldNotify(`${q.symbol}|bigMove|${dir}`, now, this.cooldownMs)) {
        const sign = dir === 'up' ? '+' : '';
        lines.push(`大幅波动 ${sign}${q.changePct.toFixed(2)}%`);
      }
    }
    if (this.rules.includes('volume')) {
      const volRatio = q.volRatio;
      if (
        hitVolumeRatio(volRatio, VOLUME_RATIO_THRESHOLD) &&
        this.state.shouldNotify(`${q.symbol}|volume`, now, VOLUME_COOLDOWN_MS)
      ) {
        lines.push(`成交量异动 量比 ${volRatio.toFixed(2)}`);
      }
    }
    if (this.rules.includes('doubleTop')) {
      const decimals = priceDecimals(q.symbol, q.price);
      const high = hitDoubleTop(q.price, q.high, q.prevClose, decimals);
      const key = `${q.symbol}|doubleTop|${high?.toFixed(decimals) ?? ''}`;
      if (high !== null && this.state.shouldNotifyOnce(key)) {
        lines.push(`对子顶 ${fmtPrice(high, q.symbol.slice(2), q.price)}`);
      }
    }
    return lines;
  }

  private notify(hits: AlarmHit[]): void {
    const sorted = [...hits].sort(
      (a, b) => Math.abs(b.quote.changePct || 0) - Math.abs(a.quote.changePct || 0),
    );
    const shown = sorted.slice(0, NOTIFY_MAX);
    const body = shown.map(({ quote, lines }) => {
      const code = quote.symbol.slice(2);
      return `${quote.name} ${code} ${lines.join('；')}`;
    });
    const more = sorted.length > shown.length ? `\n… 等 ${sorted.length} 只` : '';
    const msg = `异动提醒 ${sorted.length} 只\n${body.join('\n')}${more}`;
    void vscode.window.showWarningMessage(msg, '查看走势').then((action) => {
      if (action !== '查看走势') {
        return;
      }
      if (sorted.length === 1) {
        MinuteDetailPanel.open(sorted[0].quote.symbol, sorted[0].quote);
        return;
      }
      const items: AlarmPick[] = sorted.map(({ quote, lines }) => ({
        label: `${quote.name} ${quote.symbol.slice(2)}`,
        description: lines.join('；'),
        symbol: quote.symbol,
        quote,
      }));
      void vscode.window
        .showQuickPick(items, { placeHolder: '选择要查看的股票' })
        .then((picked) => {
          if (picked) {
            MinuteDetailPanel.open(picked.symbol, picked.quote);
          }
        });
    });
  }

  dispose(): void {
    this.configSub.dispose();
    this.manager.dispose();
  }
}
