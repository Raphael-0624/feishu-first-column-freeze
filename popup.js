const supportedUrl = /^https:\/\/([^/]+\.)?(feishu\.cn|larksuite\.com)\//i;

const elements = {
  content: document.querySelector('#content'),
  unsupported: document.querySelector('#unsupported'),
  statusDot: document.querySelector('#statusDot'),
  minus: document.querySelector('#minus'),
  plus: document.querySelector('#plus'),
  columns: document.querySelector('#columns'),
  remember: document.querySelector('#remember'),
  apply: document.querySelector('#apply'),
  message: document.querySelector('#message')
};

let activeTab = null;
let currentColumns = 1;

const clampColumns = (value) => Math.max(0, Math.min(6, Math.round(Number(value) || 0)));

const setMessage = (text, type = '') => {
  elements.message.textContent = text;
  elements.message.className = `message ${type}`.trim();
};

const setStatus = (state) => {
  elements.statusDot.className = `status-dot ${state}`.trim();
  elements.statusDot.title = state === 'ready' ? '当前页面可用' : state === 'error' ? '当前页面不可用' : '检测中';
};

const updateColumns = (value) => {
  currentColumns = clampColumns(value);
  elements.columns.value = String(currentColumns);
  elements.minus.disabled = currentColumns <= 0;
  elements.plus.disabled = currentColumns >= 6;
};

const showUnsupported = () => {
  elements.content.hidden = true;
  elements.unsupported.hidden = false;
  elements.apply.disabled = true;
  setStatus('error');
};

const sendToTab = (message) => new Promise((resolve, reject) => {
  chrome.tabs.sendMessage(activeTab.id, message, (response) => {
    if (chrome.runtime.lastError) {
      reject(new Error(chrome.runtime.lastError.message));
      return;
    }
    if (!response || !response.ok) {
      reject(new Error(response?.error || '没有收到页面响应'));
      return;
    }
    resolve(response);
  });
});

const loadState = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab;

  if (!tab?.url || !supportedUrl.test(tab.url)) {
    showUnsupported();
    return;
  }

  try {
    const state = await sendToTab({ type: 'FZ_GET_STATE' });
    updateColumns(state.columns);
    elements.remember.checked = Boolean(state.remembered);
    elements.apply.disabled = false;
    setStatus('ready');
    setMessage('当前文档可用');
  } catch (_error) {
    elements.apply.disabled = true;
    setStatus('error');
    setMessage('请刷新飞书文档页面后重试', 'error');
  }
};

elements.minus.addEventListener('click', () => updateColumns(currentColumns - 1));
elements.plus.addEventListener('click', () => updateColumns(currentColumns + 1));
elements.columns.addEventListener('input', () => {
  currentColumns = clampColumns(elements.columns.value);
  elements.minus.disabled = currentColumns <= 0;
  elements.plus.disabled = currentColumns >= 6;
});
elements.columns.addEventListener('change', () => updateColumns(elements.columns.value));

elements.apply.addEventListener('click', async () => {
  updateColumns(elements.columns.value);
  elements.apply.disabled = true;
  setMessage('正在应用…');

  try {
    const state = await sendToTab({
      type: 'FZ_APPLY',
      columns: currentColumns,
      remember: elements.remember.checked
    });
    updateColumns(state.columns);
    setMessage(state.columns > 0 ? `已冻结前 ${state.columns} 列` : '已取消冻结', 'success');
  } catch (_error) {
    setMessage('应用失败，请刷新页面后重试', 'error');
  } finally {
    elements.apply.disabled = false;
  }
});

elements.columns.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') elements.apply.click();
});

loadState();
