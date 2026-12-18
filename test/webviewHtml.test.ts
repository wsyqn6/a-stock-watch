import { describe, expect, it } from 'bun:test';
import { renderSidebarHtml } from '../src/webviewHtml';

describe('renderSidebarHtml', () => {
  it('注入 nonce 且包含关键挂载点', () => {
    const html = renderSidebarHtml();
    const nonce = /script-src 'nonce-([^']+)'/.exec(html)?.[1];
    expect(nonce).toBeTruthy();
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html).toContain('id="market"');
    expect(html).toContain('id="app"');
    expect(html).toContain('id="ipo"');
    expect(html).toContain("postMessage({type:'ready'})");
  });

  it('每次渲染使用不同 nonce', () => {
    expect(renderSidebarHtml()).not.toBe(renderSidebarHtml());
  });

  it('非编辑态删除按钮不可见也不占键盘焦点', () => {
    const html = renderSidebarHtml();
    expect(html).toMatch(/\.del\{[^}]*visibility:hidden/);
    expect(html).toMatch(/body\.editing \.del\{[^}]*visibility:visible/);
  });

  it('打新折叠头只响应自身键盘操作，刷新按钮冒泡不切换折叠', () => {
    expect(renderSidebarHtml()).toContain('if(e.target!==ipoFold)return;');
  });

  it('拖拽落点用内阴影标记，不改变行高', () => {
    const html = renderSidebarHtml();
    expect(html).toContain('.row.drop{box-shadow:inset 0 2px 0 var(--vscode-focusBorder)}');
  });

  it('减少动态效果覆盖所有过渡', () => {
    expect(renderSidebarHtml()).toContain(
      '.row,.spark,.del,.pin,.top,.ipofold-title::before{transition:none}',
    );
  });

  it('大盘指数行可键盘打开详情', () => {
    const html = renderSidebarHtml();
    expect(html).toContain('class="midx" data-ix="\'+it.sym+\'" role="button" tabindex="0"');
    expect(html).toContain("if(e.key!=='Enter'&&e.key!==' ')return;");
    expect(html).toContain('.midx:focus-visible{');
  });

  it('打新折叠态透出未来申购总数，刷新有加载反馈', () => {
    const html = renderSidebarHtml();
    expect(html).toContain("todayInfo='未来'+days.length+'日 '+total+' 项';");
    expect(html).toContain("ipoRefreshBtn.classList.add('loading');");
    expect(html).toContain("ipoRefreshBtn.classList.remove('loading');");
    expect(html).toContain('.ipofold-refresh.loading svg{animation:ipospin');
  });
});
