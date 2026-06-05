/**
 * Dark Mode — Content Script
 *
 * 核心引擎：负责在页面中注入/移除深色模式样式。
 *
 * 策略（优先级从高到低）：
 * 1. 站点在黑名单 → 不注入
 * 2. 站点在白名单 → 强制注入
 * 3. 全局开关关闭   → 不注入
 * 4. 注入 filter: invert(1) hue-rotate(180deg)
 * 5. 对媒体元素二次反转，保护图片/视频颜色
 * 6. 加载站点专属补丁 CSS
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
  '.dark-mode--skip', // 手动标记跳过
];

// ============================================================
// 状态缓存（避免频繁读 storage）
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
  if (document.documentElement.classList.contains(DB_CLASS)) return;

  const br = brightness / 100;
  document.documentElement.style.setProperty(
    '--dm-filter',
    `invert(1) hue-rotate(180deg) brightness(${br})`
  );
  document.documentElement.style.setProperty('--dm-transition', 'filter 0.3s ease');
  document.documentElement.style.filter = 'var(--dm-filter)';
  document.documentElement.style.transition = 'var(--dm-transition)';
  document.documentElement.classList.add(DB_CLASS);
  document.documentElement.setAttribute(DB_ATTR, 'true');

  // 排除元素添加反向 filter
  applyExcludeFilters();

  // 监听动态元素
  observeExcludedElements();
}

function removeDarkMode() {
  document.documentElement.style.filter = '';
  document.documentElement.style.transition = '';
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
// 媒体保护：对图片/视频等元素二次反转
// ============================================================
function applyExcludeFilters() {
  EXCLUDE_SELECTORS.forEach((sel) => {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        if (!el.hasAttribute(`${DB_ATTR}-exclude`)) {
          el.setAttribute(`${DB_ATTR}-exclude`, 'true');
          el.style.filter = 'var(--dm-filter)';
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
  await applySettings(cachedSettings);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'REFRESH') {
    chrome.storage.sync.get(null).then((settings) => {
      cachedSettings = settings;
      applySettings(settings).then(() => sendResponse({ ok: true }));
    });
    return true;
  }
});

// 尽早执行（run_at: document_start，可能 body 还未就绪）
if (document.body) {
  init();
} else {
  document.addEventListener('DOMContentLoaded', init);
}
