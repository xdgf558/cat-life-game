/**
 * 分层约束（设计文档 4.3）：
 * - core/ 不出现 DOM、引擎调用，也不引用 platform/ 和 app/
 * - 微信代码已全部移除，源码里不再出现 wx.
 * - render/ 不直接调用 document、window，只用 platform 提供的 IDisplay
 */
import { describe, expect, it } from 'vitest';

declare global {
  interface ImportMeta {
    /** Vite/Vitest 在编译时展开，必须原样写 import.meta.glob(...) */
    glob(pattern: string, opts: { query: string; import: string; eager: true }): Record<string, string>;
  }
}

const core = import.meta.glob('../src/core/**/*.ts', { query: '?raw', import: 'default', eager: true });
const all = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });

/** 去掉注释，避免注释里提到 wx. 时误报 */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('分层约束', () => {
  it('能读到源码', () => {
    expect(Object.keys(core).length).toBeGreaterThan(10);
  });

  it('core/ 不调用 wx、DOM、引擎', () => {
    for (const [file, src] of Object.entries(core)) {
      expect(code(src), file).not.toMatch(/\bwx\.|\bdocument\.|\bwindow\.|\bcc\.|\bsetTimeout\(/);
    }
  });

  it('core/ 不引用 platform/ 和 app/', () => {
    for (const [file, src] of Object.entries(core)) {
      expect(src, file).not.toMatch(/from ['"]\.\.\/(platform|app)/);
    }
  });

  it('render/ 只通过 IDisplay 画图和收触摸，不直接调用 wx、DOM', () => {
    const render = Object.entries(all).filter(([file]) => file.includes('/src/render/'));
    expect(render.length).toBeGreaterThan(0);
    for (const [file, src] of render) {
      expect(code(src), file).not.toMatch(/\bwx\.|\bdocument\.|\bwindow\./);
    }
  });

  it('网页版不再有微信代码：源码里不出现 wx.', () => {
    for (const [file, src] of Object.entries(all)) {
      expect(code(src), file).not.toMatch(/\bwx\./);
    }
  });
});
