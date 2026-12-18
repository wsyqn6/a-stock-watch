import { describe, expect, it } from 'bun:test';
import { renderDetailHtml } from '../src/detailHtml';

describe('renderDetailHtml', () => {
  it('注入 nonce 且包含关键挂载点', () => {
    const html = renderDetailHtml();
    const nonce = /script-src 'nonce-([^']+)'/.exec(html)?.[1];
    expect(nonce).toBeTruthy();
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html).toContain('id="app"');
    expect(html).toContain('id="chart"');
    expect(html).toContain('id="related"');
    expect(html).toContain("postMessage({type:'ready'})");
    expect(html).toContain("type:'needKline'");
  });

  it('每次渲染使用不同 nonce', () => {
    expect(renderDetailHtml()).not.toBe(renderDetailHtml());
  });

  it('内联图表几何函数且脚本可解析', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    // 几何函数必须是自包含的纯源码：出现模块引用会让 webview 侧直接报错
    expect(code).toContain('function buildChartScale');
    expect(code).toContain('function layoutMinuteView');
    expect(code).toContain('function layoutKlineView');
    expect(code).not.toContain('exports.');
    expect(code).not.toContain('require(');
    expect(() => new Function(code)).not.toThrow();
  });

  it('统计区固定两行主格加一行紧凑补充', () => {
    const html = renderDetailHtml();
    expect(html).toContain('id="row3"');
    expect(html).toContain('class="stats3"');
    expect(html).toContain('涨停');
    expect(html).toContain('跌停');
  });

  it('挂载缩放与复位交互', () => {
    const html = renderDetailHtml();
    expect(html).toContain("addEventListener('wheel'");
    expect(html).toContain("addEventListener('dblclick'");
    expect(html).toContain('KLINE_MIN_POINTS');
    // 缩放只改视窗，数据仍由 host 下发
    expect(html).toContain('layoutKlineView(K,viewFor(p,K)');
  });

  it('用常驻工具条暴露缩放与复位，而不是只靠双击', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(html).toContain('class="kctrl"');
    expect(html).toContain('data-kz="in"');
    expect(html).toContain('data-kz="out"');
    expect(html).toContain('data-kz="reset"');
    // 未缩放时复位按钮置灰；不再弹文字提示，避免占住时间轴压住日期
    expect(code).toContain("(zoomed?'':' disabled')");
    expect(code).not.toContain('khint');
    // 按钮与滚轮走同一条缩放路径，锚点都交给内联的纯函数
    expect(code).toContain('function zoomKlineView');
    expect(code).toContain('zoomKlineView(v,total,next,px,g.plotW)');
  });

  it('头部挂交易状态角标，文案由 host 下发的阶段决定', () => {
    const html = renderDetailHtml();
    expect(html).toContain('class="badge"');
    expect(html).toContain('PHASE_TEXT[m.phase]');
    for (const text of ['停牌', '退市', '已收盘', '未开盘', '午休']) {
      expect(html).toContain(text);
    }
  });

  it('K 线阳线空心、阴线实心', () => {
    const html = renderDetailHtml();
    expect(html).toContain('.chart .candle rect.up{fill:var(--vscode-editor-background);stroke:var(--up)');
    expect(html).toContain('.chart .candle rect.down{fill:var(--down);stroke:var(--down)}');
  });

  it('鼠标移出图表时取消排队中的十字线绘制', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    // 分时与 K 线两个 bind 都要取消待执行的 rAF，否则快速移出会残留提示
    expect(code.match(/mouseleave',\(\)=>\{ lastIdx=-1; cancelAnimationFrame\(raf\)/g)).toHaveLength(2);
  });

  it('价格小数位只信 host 下发的 digits，不按价格猜', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(code).toContain("if(m.digits)pd=m.digits;");
    expect(code).not.toContain('m.price<=10');
  });

  it('K 线悬停提示带相对前收的涨跌幅', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(html).toContain('c.prevClose');
    expect(code).toContain("'<div class=\"row\"><span>涨跌幅</span>");
  });

  it('K 线加载失败提供重试入口', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(code).toContain('class="retry" data-retry');
    expect(html).toContain('.msg .retry{');
    expect(code).toContain("t.closest('[data-retry]')");
    expect(code).toContain('delete state.klines[c.p]');
  });

  it('相关资讯与图表具备键盘与无障碍语义', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(code).toContain('role="button" tabindex="0" data-url=');
    expect(code).toContain("app.addEventListener('keydown'");
    expect(code).toContain('role="img" aria-label="分时走势图"');
    expect(code).toContain("'K线图\" viewBox=\"0 0 '");
    expect(html).toContain('.ritem:focus-visible{');
    expect(html).toContain('.kbtn:focus-visible{');
  });

  it('成交量子图右轴标出窗口峰值刻度', () => {
    const html = renderDetailHtml();
    expect(html).toContain('class="volax"');
    expect(html).toContain('const fmtVolAxis=');
    expect(html).toContain('fmtVolAxis(g.volMax)');
  });

  it('十字光标在价格轴与时间轴浮出读数气泡', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(html).toContain('id="pmark"');
    expect(html).toContain('id="tmark"');
    expect(code).toContain('function placeMarks');
    // K 线与分时共用同一组气泡，只在各自 show 里喂坐标
    expect(code).toContain("placeMarks(g,closeY,pf(c.close),cxPos,c.date.slice(5))");
    expect(code).toContain('placeMarks(g,p.y,pf(p.price),p.x,hm(p.time))');
  });

  it('切 tab 只重绘图表区，不重建整页外壳', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    // 外壳指纹只含标的与资讯开关，tab 指纹只进图表 key
    expect(code).toContain('const shellKey=(m.symbol');
    expect(code).toContain('const needShell=');
    // 高亮在点击时同步，因为外壳不再重建
    expect(code).toContain("classList.toggle('on',b===btn)");
    expect(code).not.toContain('sameTab');
  });

  it('挂载拖动平移交互', () => {
    const html = renderDetailHtml();
    const code = /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(html)![1];
    // 平移几何同样是内联的纯函数，缺了会让拖动在 webview 侧报错
    expect(code).toContain('function panKlineView');
    expect(code).toContain("addEventListener('pointerdown'");
    expect(code).toContain("addEventListener('pointermove'");
    expect(code).toContain("classList.add('dragging')");
    // 拖动只改视窗起点，不发消息
    expect(code).toContain('panKlineView(drag.v,c.K.points.length,delta)');
    expect(() => new Function(code)).not.toThrow();
  });
});
