/**
 * Dark Mode — Background Service Worker
 *
 * 职责：
 * 1. 管理全局开关状态，供 content script 查询
 * 2. 定时检查（alarms）实现"日落后自动开启"
 * 3. 监听系统 prefers-color-scheme 变化
 * 4. 中转 popup ↔ content script 消息
 */

// ============================================================
// 安装 / 更新
// ============================================================
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    // 首次安装：写入默认配置
    await chrome.storage.sync.set({
      enabled: true,
      autoMode: 'system',       // 'off' | 'system' | 'schedule'
      brightness: 100,           // 50–150 (对应 CSS brightness 0.5–1.5)
      scheduleStart: '18:00',    // 自动开启时间
      scheduleEnd: '07:00',      // 自动关闭时间
      excludedSites: [],         // 黑名单（这些站点不开启）
      forcedSites: [],           // 白名单（这些站点强制开启）
      sitePatchesEnabled: true,  // 是否启用站点专属补丁
    });
  }

  // 启动定时 alarm（每分钟检查一次时间）
  await chrome.alarms.create('scheduleCheck', { periodInMinutes: 1 });
});

// ============================================================
// 定时器：按时间段自动切换
// ============================================================
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'scheduleCheck') return;

  const { autoMode, scheduleStart, scheduleEnd } =
    await chrome.storage.sync.get(['autoMode', 'scheduleStart', 'scheduleEnd']);

  if (autoMode !== 'schedule') return;

  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const [sh, sm] = scheduleStart.split(':').map(Number);
  const [eh, em] = scheduleEnd.split(':').map(Number);
  const startMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;

  // 跨天区间（例如 18:00 → 07:00）
  const inDarkPeriod =
    startMinutes > endMinutes
      ? currentMinutes >= startMinutes || currentMinutes < endMinutes
      : currentMinutes >= startMinutes && currentMinutes < endMinutes;

  await chrome.storage.sync.set({ enabled: inDarkPeriod });
});

// ============================================================
// 监听系统深色模式变化
// ============================================================
if (typeof matchMedia !== 'undefined') {
  const darkModeMediaQuery = matchMedia('(prefers-color-scheme: dark)');

  darkModeMediaQuery.addEventListener('change', async (e) => {
    const { autoMode } = await chrome.storage.sync.get('autoMode');
    if (autoMode !== 'system') return;
    await chrome.storage.sync.set({ enabled: e.matches });
  });
}

// ============================================================
// 消息路由
// ============================================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Popup 查询当前状态
  if (message.type === 'GET_STATE') {
    (async () => {
      const data = await chrome.storage.sync.get(null);
      const currentTab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
      if (!currentTab) { sendResponse({ ...data }); return; }

      const url = new URL(currentTab.url);
      const hostname = url.hostname;
      const { excludedSites = [], forcedSites = [] } = data;

      sendResponse({
        ...data,
        currentHost: hostname,
        isExcluded: excludedSites.includes(hostname),
        isForced: forcedSites.includes(hostname),
      });
    })();
    return true; // 保持通道开启
  }

  // Popup 更新状态
  if (message.type === 'SET_STATE') {
    chrome.storage.sync.set(message.payload).then(() => sendResponse({ ok: true }));
    return true;
  }

  // Popup 通知 content script 刷新
  if (message.type === 'REFRESH_ACTIVE_TAB') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id) {
        chrome.tabs.sendMessage(tabs[0].id, { type: 'REFRESH' }).catch(() => {});
      }
    });
    sendResponse({ ok: true });
    return true;
  }
});
