/**
 * Dark Mode — Popup 交互逻辑
 */

// ============================================================
// DOM 引用
// ============================================================
const masterCheckbox = document.getElementById('masterCheckbox');
const siteHint = document.getElementById('siteHint');
const brightnessSlider = document.getElementById('brightnessSlider');
const brightnessValue = document.getElementById('brightnessValue');
const currentHost = document.getElementById('currentHost');
const btnExclude = document.getElementById('btnExclude');
const btnForce = document.getElementById('btnForce');
const patchesCheckbox = document.getElementById('patchesCheckbox');
const scheduleRow = document.getElementById('scheduleRow');
const scheduleStart = document.getElementById('scheduleStart');
const scheduleEnd = document.getElementById('scheduleEnd');
const btnReset = document.getElementById('btnReset');

let state = {};

// ============================================================
// 初始化：从 background 拉取状态
// ============================================================
async function loadState() {
  state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });

  // 主开关
  masterCheckbox.checked = state.enabled;

  // 站点信息
  currentHost.textContent = state.currentHost || '—';
  updateSiteHint();

  // 亮度
  brightnessSlider.value = state.brightness ?? 100;
  brightnessValue.textContent = `${state.brightness ?? 100}%`;

  // 自动模式
  const modeRadio = document.querySelector(`input[name="autoMode"][value="${state.autoMode || 'off'}"]`);
  if (modeRadio) modeRadio.checked = true;
  scheduleRow.style.display = state.autoMode === 'schedule' ? 'flex' : 'none';
  scheduleStart.value = state.scheduleStart || '18:00';
  scheduleEnd.value = state.scheduleEnd || '07:00';

  // 补丁开关
  patchesCheckbox.checked = state.sitePatchesEnabled !== false;

  // 站点操作按钮
  btnExclude.textContent = state.isExcluded ? '取消排除' : '排除';
  btnForce.textContent = state.isForced ? '取消强制' : '强制';
}

function updateSiteHint() {
  if (state.isExcluded) {
    siteHint.textContent = '⛔ 此站点在黑名单中，深色模式已关闭';
    siteHint.className = 'hint hint-warn';
  } else if (state.isForced) {
    siteHint.textContent = '✅ 此站点在白名单中，深色模式强制开启';
    siteHint.className = 'hint hint-ok';
  } else if (state.enabled) {
    siteHint.textContent = '深色模式已开启';
    siteHint.className = 'hint hint-ok';
  } else {
    siteHint.textContent = '深色模式已关闭';
    siteHint.className = 'hint';
  }
}

// ============================================================
// 事件绑定
// ============================================================

// 主开关
masterCheckbox.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: 'SET_STATE',
    payload: { enabled: masterCheckbox.checked },
  });
  state.enabled = masterCheckbox.checked;
  updateSiteHint();
  refreshActiveTab();
});

// 亮度滑块
brightnessSlider.addEventListener('input', () => {
  brightnessValue.textContent = `${brightnessSlider.value}%`;
});

brightnessSlider.addEventListener('change', async () => {
  const val = parseInt(brightnessSlider.value, 10);
  await chrome.runtime.sendMessage({
    type: 'SET_STATE',
    payload: { brightness: val },
  });
  state.brightness = val;
  refreshActiveTab();
});

// 自动模式
document.querySelectorAll('input[name="autoMode"]').forEach((radio) => {
  radio.addEventListener('change', async () => {
    const mode = radio.value;
    scheduleRow.style.display = mode === 'schedule' ? 'flex' : 'none';
    await chrome.runtime.sendMessage({
      type: 'SET_STATE',
      payload: { autoMode: mode },
    });
    state.autoMode = mode;
    loadState(); // 刷新以获取 background 重新计算的结果
  });
});

// 定时时间
[scheduleStart, scheduleEnd].forEach((input) => {
  input.addEventListener('change', async () => {
    await chrome.runtime.sendMessage({
      type: 'SET_STATE',
      payload: { scheduleStart: scheduleStart.value, scheduleEnd: scheduleEnd.value },
    });
  });
});

// 排除站点
btnExclude.addEventListener('click', async () => {
  const host = state.currentHost;
  if (!host) return;

  let excludedSites = state.excludedSites || [];
  let forcedSites = state.forcedSites || [];

  if (state.isExcluded) {
    excludedSites = excludedSites.filter((s) => s !== host);
  } else {
    excludedSites.push(host);
    forcedSites = forcedSites.filter((s) => s !== host); // 移除冲突的白名单
  }

  await chrome.runtime.sendMessage({
    type: 'SET_STATE',
    payload: { excludedSites, forcedSites },
  });
  refreshActiveTab();
  window.close();
});

// 强制开启站点
btnForce.addEventListener('click', async () => {
  const host = state.currentHost;
  if (!host) return;

  let forcedSites = state.forcedSites || [];
  let excludedSites = state.excludedSites || [];

  if (state.isForced) {
    forcedSites = forcedSites.filter((s) => s !== host);
  } else {
    forcedSites.push(host);
    excludedSites = excludedSites.filter((s) => s !== host); // 移除冲突的黑名单
  }

  await chrome.runtime.sendMessage({
    type: 'SET_STATE',
    payload: { forcedSites, excludedSites },
  });
  refreshActiveTab();
  window.close();
});

// 补丁开关
patchesCheckbox.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: 'SET_STATE',
    payload: { sitePatchesEnabled: patchesCheckbox.checked },
  });
  refreshActiveTab();
});

// 恢复默认
btnReset.addEventListener('click', async (e) => {
  e.preventDefault();
  if (!confirm('确定恢复所有设置为默认值？')) return;

  await chrome.runtime.sendMessage({
    type: 'SET_STATE',
    payload: {
      enabled: true,
      autoMode: 'system',
      brightness: 100,
      scheduleStart: '18:00',
      scheduleEnd: '07:00',
      excludedSites: [],
      forcedSites: [],
      sitePatchesEnabled: true,
    },
  });
  refreshActiveTab();
  window.close();
});

// ============================================================
// 辅助
// ============================================================
function refreshActiveTab() {
  chrome.runtime.sendMessage({ type: 'REFRESH_ACTIVE_TAB' }).catch(() => {});
}

// ============================================================
// 启动
// ============================================================
loadState();
