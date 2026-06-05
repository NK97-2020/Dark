/**
 * Dark Mode — Content Script
 *
 * 核心引擎：负责在页面中注入/移除深色模式样式。
 *
 * 策略（优先级从高到低）：
 * 1. 站点在黑名单 → 不注入
 * 2. 站点在白名单 → 强制注入
 * 3. 全局开关关闭   → 不注入
 * 4. 注入 filter: invert(1) hue-rotate(180deg) + brightness(N)
 * 5. 对媒体元素二次反转（仅 invert+hue-rotate，不含 brightness），保护图片/视频颜色
 * 6. 加载站点专属补丁 CSS
 *
 * 关键设计：
 * - --dm-invert: 纯色彩反转（html + 媒体元素共用）
 * - --dm-brightness: 亮度调节（仅 html 使用）
 * - 媒体元素只引用 --dm-invert，不受亮度滑块影响
 */

// ============================================================
// 常量
// ============================================================
const DB_CLASS = 'dark-mode--applied';
const DB_ATTR = 'data-dark-mode';
const EXCLUDE_SELECTORS = [
  'img',
  'video',
  'canvas',
  'svg',
  '[style*="background-image"]',
  'iframe[src*="youtube.com/embed"]',
  'iframe[src*="player.vimeo.com"]',
  'iframe[src*="bilibili.com"]',
  '.dark-mode--skip',
];

// ============================================================
// 【修复1】闪电注入 — 在 document_start 立即生效，消灭白屏闪烁
// ============================================================
(function applyImmediate() {
  // 默认值：invert 立即上，brightness 先用 100%，等 storage 回调后精调
  document.documentElement.style.setProperty('--dm-invert', 'invert(1) hue-rotate(180deg)');
  document.documentElement.style.setProperty('--dm-brightness', 'brightness(1)');
  document.documentElement.style.setProperty('--dm-filter', 'var(--dm-invert) var(--dm-brightness)');
  document.documentElement.style.setProperty('--dm-transition', 'filter 0.3s ease');

  // 先用 transition: none 避免首次加载的动画闪烁，storage 回调后再加上
  document.documentElement.style.filter = 'var(--dm-filter)';
  document.documentElement.style.transition = 'none';
  document.documentElement.classList.add(DB_CLASS);
  document.documentElement.setAttribute(DB_ATTR, 'true');
})();

// ============================================================
// 状态缓存
// ============================================================
let cachedSettings = null;

// ============================================================
// 核心注入
// ============================================================
async function applySettings(settings) {
  const hostname = location.hostname.replace(/^www\./, '');
  const { enabled, excludedSites = [], forcedSites = [], brightness = 100 } = settings;

  // 黑名单优先
  if (excludedSites.some((s) => hostname.endsWith(s) || hostname === s)) {
    removeDarkMode();
    return;
  }

  // 白名单或全局开关 → 开启
  const shouldApply =
    forcedSites.some((s) => hostname.endsWith(s) || hostname === s) || enabled;

  if (shouldApply) {
    applyDarkMode(brightness);
  } else {
    removeDarkMode();
  }

  // 加载站点补丁
  if (shouldApply && settings.sitePatchesEnabled) {
    loadSitePatch(hostname);
  }
}

function applyDarkMode(brightness) {
  const br = brightness / 100;

  // 【修复3】分离 invert 和 brightness 两个 CSS 变量
  // --dm-invert:   纯色彩反转，html 和媒体元素都引用
  // --dm-brightness: 仅亮度，只在 html 的 --dm-filter 中叠加
  document.documentElement.style.setProperty('--dm-invert', 'invert(1) hue-rotate(180deg)');
  document.documentElement.style.setProperty('--dm-brightness', `brightness(${br})`);
  document.documentElement.style.setProperty('--dm-filter', 'var(--dm-invert) var(--dm-brightness)');
  document.documentElement.style.setProperty('--dm-transition', 'filter 0.3s ease');

  // 【修复2】先启用 transition（首次加载完后），再更新 filter 值
  document.documentElement.style.transition = 'var(--dm-transition)';
  document.documentElement.style.filter = 'var(--dm-filter)';
  document.documentElement.classList.add(DB_CLASS);
  document.documentElement.setAttribute(DB_ATTR, 'true');

  // 排除元素只引用 --dm-invert（不含 brightness）
  applyExcludeFilters();

  // 监听动态元素
  observeExcludedElements();
}

function removeDarkMode() {
  document.documentElement.style.filter = '';
  document.documentElement.style.transition = 'none';
  document.documentElement.classList.remove(DB_CLASS);
  document.documentElement.removeAttribute(DB_ATTR);

  // 移除所有反向 filter
  document.querySelectorAll(`[${DB_ATTR}-exclude]`).forEach((el) => {
    el.style.filter = '';
    el.removeAttribute(`${DB_ATTR}-exclude`);
  });

  // 移除补丁 CSS
  document.getElementById('dm-site-patch')?.remove();
}

// ============================================================
// 【修复3】媒体保护 — 仅反转色彩，不叠加亮度
// ============================================================
function applyExcludeFilters() {
  EXCLUDE_SELECTORS.forEach((sel) => {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        if (!el.hasAttribute(`${DB_ATTR}-exclude`)) {
          el.setAttribute(`${DB_ATTR}-exclude`, 'true');
          // 关键：只引用 --dm-invert，不引用 --dm-brightness
          el.style.filter = 'var(--dm-invert)';
        }
      });
    } catch (_) {
      // 复杂选择器可能报错，忽略
    }
  });
}

// ============================================================
// MutationObserver：处理 SPA / 动态内容
// ============================================================
let observer = null;

function observeExcludedElements() {
  if (observer) observer.disconnect();

  observer = new MutationObserver((mutations) => {
    let hasNewNodes = false;
    for (const m of mutations) {
      if (m.addedNodes.length > 0) { hasNewNodes = true; break; }
    }
    if (hasNewNodes) applyExcludeFilters();
  });

  observer.observe(document.body || document.documentElement, {
    childList: true,
    subtree: true,
  });
}

// ============================================================
// 站点专属补丁
// ============================================================
async function loadSitePatch(hostname) {
  try {
    const res = await fetch(chrome.runtime.getURL('patches/sites.json'));
    const patches = await res.json();

    const matched = patches.find((p) =>
      p.hosts.some((h) => hostname.endsWith(h) || hostname === h)
    );

    if (!matched) return;

    const existing = document.getElementById('dm-site-patch');
    if (existing) existing.remove();

    const style = document.createElement('style');
    style.id = 'dm-site-patch';
    style.textContent = matched.css;
    document.head.appendChild(style);
  } catch (_) {
    // 补丁加载失败不阻塞核心功能
  }
}

// ============================================================
// 初始化 & 消息监听
// ============================================================
async function init() {
  cachedSettings = await chrome.storage.sync.get(null);

  const hostname = location.hostname.replace(/^www\./, '');
  const { enabled, excludedSites = [], forcedSites = [] } = cachedSettings;

  // 判断是否应该开启（与 applySettings 逻辑一致）
  const isExcluded = excludedSites.some((s) => hostname.endsWith(s) || hostname === s);
  const isForced = forcedSites.some((s) => hostname.endsWith(s) || hostname === s);
  const shouldApply = isForced || (enabled && !isExcluded);

  if (shouldApply) {
    // 已由闪电注入开启，这里只需精调 brightness + 应用 transition
    applyDarkMode(cachedSettings.brightness ?? 100);
    if (cachedSettings.sitePatchesEnabled !== false) {
      loadSitePatch(hostname);
    }
  } else {
    // 不应该开启，撤销闪电注入的 filter
    removeDarkMode();
  }
}

// 消息：popup 调整亮度 / 切换开关后触发
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'REFRESH') {
    chrome.storage.sync.get(null).then((settings) => {
      cachedSettings = settings;
      applySettings(settings).then(() => sendResponse({ ok: true }));
    });
    return true;
  }
});

// ============================================================
// 启动
// ============================================================
// 已经通过 IIFE 闪电注入了默认 filter，这里立即异步校验并精调
init();
