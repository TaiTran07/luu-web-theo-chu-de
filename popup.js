const DATA_KEY = "lwtcd_data";
const SETTINGS_KEY = "lwtcd_settings";
const SYNC_META_KEY = "lwtcd_sync_meta";
const SYNC_CHUNK_PREFIX = "lwtcd_sync_chunk_";
const SYNC_CHUNK_SIZE = 7000;
const DEFAULT_DATA = { topics: [] };
const DEFAULT_SETTINGS = { syncEnabled: false, autoBackupEnabled: true };
const MESSAGE_TIMEOUT = 2600;

const elements = {
  currentFavicon: document.getElementById("currentFavicon"),
  currentTitle: document.getElementById("currentTitle"),
  currentUrl: document.getElementById("currentUrl"),
  currentStatus: document.getElementById("currentStatus"),
  topicSelect: document.getElementById("topicSelect"),
  newTopicInput: document.getElementById("newTopicInput"),
  noteInput: document.getElementById("noteInput"),
  saveForm: document.getElementById("saveForm"),
  saveCurrentBtn: document.getElementById("saveCurrentBtn"),
  quickCreateTopicBtn: document.getElementById("quickCreateTopicBtn"),
  saveWorkspaceBtn: document.getElementById("saveWorkspaceBtn"),
  searchInput: document.getElementById("searchInput"),
  topicsContainer: document.getElementById("topicsContainer"),
  totalCounter: document.getElementById("totalCounter"),
  messageBox: document.getElementById("messageBox"),
  openOptionsBtn: document.getElementById("openOptionsBtn"),
  syncStatusText: document.getElementById("syncStatusText")
};

let appData = { topics: [] };
let appSettings = { ...DEFAULT_SETTINGS };
let currentTab = null;
let selectedTopicId = "";
let messageTimer = null;

function storageGet(areaName, keys) {
  return new Promise((resolve, reject) => {
    chrome.storage[areaName].get(keys, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(result || {});
    });
  });
}

function storageSet(areaName, data) {
  return new Promise((resolve, reject) => {
    chrome.storage[areaName].set(data, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

function storageRemove(areaName, keys) {
  return new Promise((resolve, reject) => {
    chrome.storage[areaName].remove(keys, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

function queryActiveTab() {
  return new Promise((resolve, reject) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(tabs && tabs[0] ? tabs[0] : null);
    });
  });
}

function queryCurrentWindowTabs() {
  return new Promise((resolve, reject) => {
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(Array.isArray(tabs) ? tabs : []);
    });
  });
}

function createTab(url, active = false) {
  return new Promise((resolve, reject) => {
    chrome.tabs.create({ url, active }, (tab) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(tab);
    });
  });
}

function openOptionsPage() {
  if (chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
    return;
  }
  createTab(chrome.runtime.getURL("options.html"), true).catch(() => {
    showMessage("Không mở được trang tùy chọn.", "error");
  });
}

function cloneDefaultData() {
  return { topics: [] };
}

function generateId(prefix) {
  const random = new Uint32Array(2);
  crypto.getRandomValues(random);
  return `${prefix}_${Date.now().toString(36)}_${random[0].toString(36)}${random[1].toString(36)}`;
}

function normalizeText(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function normalizeUrl(url) {
  try {
    return new URL(url).href;
  } catch (error) {
    return "";
  }
}

function isSupportedWebUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch (error) {
    return false;
  }
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch (error) {
    return "Không rõ domain";
  }
}

function isIsoLikeDate(value) {
  return Boolean(value) && !Number.isNaN(new Date(value).getTime());
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Không rõ thời gian";
  }
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(date);
}

function shortenUrl(url, maxLength = 62) {
  if (!url || url.length <= maxLength) {
    return url || "";
  }
  const head = Math.max(22, Math.floor(maxLength * 0.58));
  const tail = Math.max(12, maxLength - head - 3);
  return `${url.slice(0, head)}...${url.slice(-tail)}`;
}

function fallbackIconDataUrl(domain) {
  const letter = (domain || "W").replace(/^www\./i, "").charAt(0).toUpperCase() || "W";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#dbeafe"/><text x="16" y="21" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="700" fill="#1d4ed8">${letter}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function faviconUrlFor(url) {
  return `chrome://favicon2/?size=32&scaleFactor=1x&pageUrl=${encodeURIComponent(url)}`;
}

function sanitizeSettings(rawSettings) {
  return {
    syncEnabled: Boolean(rawSettings && rawSettings.syncEnabled),
    autoBackupEnabled: rawSettings && typeof rawSettings.autoBackupEnabled === "boolean" ? rawSettings.autoBackupEnabled : true
  };
}

async function loadSettings() {
  const [localResult, syncResult] = await Promise.allSettled([
    storageGet("local", [SETTINGS_KEY]),
    storageGet("sync", [SETTINGS_KEY])
  ]);
  const localSettings = localResult.status === "fulfilled" ? localResult.value[SETTINGS_KEY] : null;
  const syncSettings = syncResult.status === "fulfilled" ? syncResult.value[SETTINGS_KEY] : null;
  appSettings = sanitizeSettings(syncSettings || localSettings || DEFAULT_SETTINGS);
  await Promise.allSettled([
    storageSet("local", { [SETTINGS_KEY]: appSettings }),
    storageSet("sync", { [SETTINGS_KEY]: appSettings })
  ]);
  renderSyncStatus();
}

function renderSyncStatus() {
  elements.syncStatusText.textContent = appSettings.syncEnabled ? "Đang dùng Chrome Sync" : "Lưu cục bộ trên máy";
}

function isValidDataShape(data) {
  return data && typeof data === "object" && Array.isArray(data.topics);
}

function sanitizeStoredData(data) {
  if (!isValidDataShape(data)) {
    return cloneDefaultData();
  }

  const topicNameSet = new Set();
  const topics = [];

  data.topics.forEach((topic) => {
    const name = normalizeText(topic && topic.name).slice(0, 60);
    const key = name.toLowerCase();
    if (!name || topicNameSet.has(key)) {
      return;
    }
    topicNameSet.add(key);

    const seenUrls = new Set();
    const rawItems = Array.isArray(topic.items) ? topic.items : [];
    const items = rawItems.reduce((list, item) => {
      const url = normalizeUrl(item && item.url);
      if (!url || !isSupportedWebUrl(url) || seenUrls.has(url)) {
        return list;
      }
      seenUrls.add(url);
      list.push({
        id: typeof item.id === "string" && item.id ? item.id : generateId("item"),
        title: normalizeText(item.title || getDomain(url)).slice(0, 180),
        url,
        domain: getDomain(url),
        note: String(item.note || "").slice(0, 300),
        pinned: Boolean(item.pinned),
        createdAt: isIsoLikeDate(item.createdAt) ? item.createdAt : new Date().toISOString()
      });
      return list;
    }, []);

    topics.push({
      id: typeof topic.id === "string" && topic.id ? topic.id : generateId("topic"),
      name,
      createdAt: isIsoLikeDate(topic.createdAt) ? topic.createdAt : new Date().toISOString(),
      isWorkspace: Boolean(topic.isWorkspace),
      items
    });
  });

  return { topics };
}

async function readSyncData() {
  const metaResult = await storageGet("sync", [SYNC_META_KEY]);
  const meta = metaResult[SYNC_META_KEY];
  if (meta && Number.isInteger(meta.chunks) && meta.chunks > 0) {
    const keys = Array.from({ length: meta.chunks }, (_, index) => `${SYNC_CHUNK_PREFIX}${index}`);
    const chunkResult = await storageGet("sync", keys);
    const json = keys.map((key) => chunkResult[key] || "").join("");
    return JSON.parse(json);
  }

  const legacyResult = await storageGet("sync", [DATA_KEY]);
  return legacyResult[DATA_KEY] || null;
}

async function writeSyncData(data) {
  const json = JSON.stringify(data);
  const chunks = [];
  for (let index = 0; index < json.length; index += SYNC_CHUNK_SIZE) {
    chunks.push(json.slice(index, index + SYNC_CHUNK_SIZE));
  }

  const oldMetaResult = await storageGet("sync", [SYNC_META_KEY]);
  const oldCount = oldMetaResult[SYNC_META_KEY] && Number.isInteger(oldMetaResult[SYNC_META_KEY].chunks)
    ? oldMetaResult[SYNC_META_KEY].chunks
    : 0;

  const payload = {
    [SYNC_META_KEY]: {
      chunks: chunks.length,
      updatedAt: new Date().toISOString(),
      version: "1.0.1"
    },
    [SETTINGS_KEY]: appSettings
  };

  chunks.forEach((chunk, index) => {
    payload[`${SYNC_CHUNK_PREFIX}${index}`] = chunk;
  });

  await storageSet("sync", payload);

  if (oldCount > chunks.length) {
    const removeKeys = [];
    for (let index = chunks.length; index < oldCount; index += 1) {
      removeKeys.push(`${SYNC_CHUNK_PREFIX}${index}`);
    }
    await storageRemove("sync", removeKeys);
  }
}

async function readData() {
  if (appSettings.syncEnabled) {
    try {
      const syncData = await readSyncData();
      if (syncData) {
        return syncData;
      }
    } catch (error) {
      showMessage("Không đọc được dữ liệu Sync, đang dùng bản cục bộ.", "info");
    }
  }

  const localResult = await storageGet("local", [DATA_KEY]);
  return localResult[DATA_KEY] || DEFAULT_DATA;
}

async function writeData(data) {
  await storageSet("local", { [DATA_KEY]: data });
  if (appSettings.syncEnabled) {
    try {
      await writeSyncData(data);
    } catch (error) {
      showMessage("Đã lưu trên máy, nhưng Chrome Sync chưa cập nhật được.", "info");
    }
  }
}

async function loadData() {
  const stored = await readData();
  appData = sanitizeStoredData(stored);
  await writeData(appData);
}

async function saveData() {
  await writeData(appData);
}

async function loadCurrentTab() {
  try {
    currentTab = await queryActiveTab();
  } catch (error) {
    currentTab = null;
  }
  renderCurrentTab();
}

function renderCurrentTab() {
  if (!currentTab) {
    elements.currentTitle.textContent = "Không đọc được tab hiện tại";
    elements.currentUrl.textContent = "Vui lòng thử lại trên một tab website thông thường.";
    elements.currentStatus.textContent = "Không khả dụng";
    elements.currentStatus.className = "status-pill warn";
    elements.currentFavicon.src = "icons/icon32.png";
    elements.saveCurrentBtn.disabled = true;
    return;
  }

  const title = normalizeText(currentTab.title || "Trang chưa có tiêu đề");
  const url = currentTab.url || "";
  elements.currentTitle.textContent = title;
  elements.currentUrl.textContent = url;
  elements.currentFavicon.src = isSupportedWebUrl(url) ? faviconUrlFor(url) : "icons/icon32.png";
  elements.currentFavicon.addEventListener("error", () => {
    elements.currentFavicon.src = "icons/icon32.png";
  }, { once: true });

  if (isSupportedWebUrl(url)) {
    elements.currentStatus.textContent = "Có thể lưu";
    elements.currentStatus.className = "status-pill ok";
    elements.saveCurrentBtn.disabled = false;
  } else {
    elements.currentStatus.textContent = "Không hỗ trợ";
    elements.currentStatus.className = "status-pill warn";
    elements.saveCurrentBtn.disabled = true;
  }
}

function renderTopicSelect() {
  const previous = selectedTopicId || elements.topicSelect.value;
  elements.topicSelect.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = appData.topics.length ? "-- Chọn chủ đề --" : "Chưa có chủ đề nào";
  elements.topicSelect.appendChild(placeholder);

  appData.topics.forEach((topic) => {
    const option = document.createElement("option");
    option.value = topic.id;
    option.textContent = topic.isWorkspace ? `🗂 ${topic.name}` : topic.name;
    elements.topicSelect.appendChild(option);
  });

  const exists = appData.topics.some((topic) => topic.id === previous);
  elements.topicSelect.value = exists ? previous : "";
  selectedTopicId = elements.topicSelect.value;
  elements.topicSelect.disabled = appData.topics.length === 0;
}

function showMessage(text, type = "info") {
  clearTimeout(messageTimer);
  elements.messageBox.textContent = text;
  elements.messageBox.className = `message ${type}`;
  elements.messageBox.hidden = false;
  messageTimer = setTimeout(() => {
    elements.messageBox.hidden = true;
  }, MESSAGE_TIMEOUT);
}

function countAllItems() {
  return appData.topics.reduce((total, topic) => total + topic.items.length, 0);
}

function topicNameExists(name, exceptId = "") {
  const key = normalizeText(name).toLowerCase();
  return appData.topics.some((topic) => topic.id !== exceptId && topic.name.toLowerCase() === key);
}

function createTopicObject(name, isWorkspace = false) {
  return {
    id: generateId("topic"),
    name,
    createdAt: new Date().toISOString(),
    isWorkspace: Boolean(isWorkspace),
    items: []
  };
}

async function createTopicFromInput({ silent = false } = {}) {
  const name = normalizeText(elements.newTopicInput.value).slice(0, 60);
  if (!name) {
    if (!silent) {
      showMessage("Vui lòng nhập tên chủ đề.", "error");
    }
    return null;
  }
  if (topicNameExists(name)) {
    if (!silent) {
      showMessage("Tên chủ đề đã tồn tại. Vui lòng nhập tên khác.", "error");
    }
    return null;
  }

  const topic = createTopicObject(name, false);
  appData.topics.unshift(topic);
  selectedTopicId = topic.id;
  elements.newTopicInput.value = "";
  await saveData();
  renderAll();
  if (!silent) {
    showMessage("Đã tạo chủ đề mới.", "success");
  }
  return topic;
}

function getSelectedOrNewTopic() {
  const newName = normalizeText(elements.newTopicInput.value).slice(0, 60);
  if (newName) {
    if (topicNameExists(newName)) {
      throw new Error("Tên chủ đề đã tồn tại. Vui lòng chọn chủ đề đó hoặc nhập tên khác.");
    }
    const topic = createTopicObject(newName, false);
    appData.topics.unshift(topic);
    selectedTopicId = topic.id;
    elements.newTopicInput.value = "";
    return topic;
  }

  const selected = appData.topics.find((topic) => topic.id === elements.topicSelect.value);
  if (!selected) {
    throw new Error("Vui lòng chọn hoặc tạo chủ đề mới.");
  }
  return selected;
}

async function handleSaveCurrent(event) {
  event.preventDefault();
  if (!currentTab || !isSupportedWebUrl(currentTab.url)) {
    showMessage("Chỉ có thể lưu các trang web http hoặc https.", "error");
    return;
  }

  try {
    const topic = getSelectedOrNewTopic();
    const url = normalizeUrl(currentTab.url);
    if (!url || !isSupportedWebUrl(url)) {
      showMessage("URL không hợp lệ, không thể lưu.", "error");
      return;
    }

    const exists = topic.items.some((item) => item.url === url);
    if (exists) {
      showMessage("Trang này đã được lưu trong chủ đề này.", "error");
      return;
    }

    topic.items.unshift({
      id: generateId("item"),
      title: normalizeText(currentTab.title || getDomain(url)).slice(0, 180),
      url,
      domain: getDomain(url),
      note: String(elements.noteInput.value || "").trim().slice(0, 300),
      pinned: false,
      createdAt: new Date().toISOString()
    });

    elements.noteInput.value = "";
    await saveData();
    renderAll();
    showMessage("Đã lưu website vào chủ đề.", "success");
  } catch (error) {
    showMessage(error.message || "Không thể lưu website.", "error");
  }
}

function makeWorkspaceDefaultName() {
  const date = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date());
  return `Workspace ${date}`;
}

async function saveCurrentWorkspace() {
  try {
    const tabs = await queryCurrentWindowTabs();
    const usableTabs = tabs.filter((tab) => isSupportedWebUrl(tab.url));
    if (usableTabs.length === 0) {
      showMessage("Cửa sổ hiện tại chưa có website http/https để lưu workspace.", "info");
      return;
    }

    const input = prompt("Nhập tên workspace:", makeWorkspaceDefaultName());
    if (input === null) {
      return;
    }

    const name = normalizeText(input).slice(0, 60);
    if (!name) {
      showMessage("Tên workspace không được để trống.", "error");
      return;
    }
    if (topicNameExists(name)) {
      showMessage("Tên workspace/chủ đề đã tồn tại. Vui lòng nhập tên khác.", "error");
      return;
    }

    const urlSet = new Set();
    const items = usableTabs.reduce((list, tab) => {
      const url = normalizeUrl(tab.url);
      if (!url || urlSet.has(url)) {
        return list;
      }
      urlSet.add(url);
      list.push({
        id: generateId("item"),
        title: normalizeText(tab.title || getDomain(url)).slice(0, 180),
        url,
        domain: getDomain(url),
        note: "",
        pinned: false,
        createdAt: new Date().toISOString()
      });
      return list;
    }, []);

    const workspaceTopic = createTopicObject(name, true);
    workspaceTopic.items = items;
    appData.topics.unshift(workspaceTopic);
    selectedTopicId = workspaceTopic.id;
    await saveData();
    renderAll();
    showMessage(`Đã lưu workspace gồm ${items.length} website.`, "success");
  } catch (error) {
    showMessage("Không lưu được workspace hiện tại.", "error");
  }
}

function getFilteredTopics() {
  const term = normalizeText(elements.searchInput.value).toLowerCase();
  if (!term) {
    return appData.topics.map((topic) => ({ topic, items: topic.items.slice() }));
  }

  return appData.topics.reduce((result, topic) => {
    const topicLabel = topic.isWorkspace ? `${topic.name} workspace` : topic.name;
    const topicMatches = topicLabel.toLowerCase().includes(term);
    const items = topicMatches
      ? topic.items.slice()
      : topic.items.filter((item) => {
        const haystack = `${item.title} ${item.url} ${item.domain} ${item.note || ""}`.toLowerCase();
        return haystack.includes(term);
      });

    if (topicMatches || items.length > 0) {
      result.push({ topic, items });
    }
    return result;
  }, []);
}

function sortItems(items) {
  return items.slice().sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

function buildButton(label, className, title = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  if (title) {
    button.title = title;
  }
  return button;
}

function renderTopics() {
  elements.topicsContainer.replaceChildren();
  const total = countAllItems();
  elements.totalCounter.textContent = `${total} website`;

  if (appData.topics.length === 0) {
    elements.topicsContainer.appendChild(createEmptyState(
      "Chưa có dữ liệu",
      "Hãy tạo chủ đề đầu tiên, lưu trang hiện tại hoặc lưu workspace."
    ));
    return;
  }

  const filtered = getFilteredTopics();
  if (filtered.length === 0) {
    elements.topicsContainer.appendChild(createEmptyState(
      "Không tìm thấy kết quả",
      "Thử tìm bằng tên chủ đề, workspace, tiêu đề website hoặc URL khác."
    ));
    return;
  }

  filtered.forEach(({ topic, items }) => {
    const card = document.createElement("article");
    card.className = "topic-card";

    const header = document.createElement("div");
    header.className = "topic-header";

    const titleRow = document.createElement("div");
    titleRow.className = "topic-title-row";

    const titleWrap = document.createElement("div");
    const nameLine = document.createElement("div");
    nameLine.className = "topic-name-line";
    const name = document.createElement("div");
    name.className = "topic-name";
    name.textContent = topic.name;
    nameLine.appendChild(name);

    if (topic.isWorkspace) {
      const badge = document.createElement("span");
      badge.className = "topic-badge workspace";
      badge.textContent = "Workspace";
      nameLine.appendChild(badge);
    }

    const meta = document.createElement("div");
    meta.className = "topic-meta";
    meta.textContent = `${topic.items.length} website • Tạo ${formatDateTime(topic.createdAt)}`;
    titleWrap.append(nameLine, meta);

    const actions = document.createElement("div");
    actions.className = "topic-actions";

    const openAllBtn = buildButton(topic.isWorkspace ? "Mở workspace" : "Mở tất cả", "small-button", "Mở toàn bộ website trong chủ đề");
    openAllBtn.addEventListener("click", () => openAllInTopic(topic.id));

    const renameBtn = buildButton("Sửa", "text-button", "Đổi tên chủ đề");
    renameBtn.addEventListener("click", () => renameTopic(topic.id));

    const deleteBtn = buildButton("Xóa", "danger-button", "Xóa chủ đề");
    deleteBtn.addEventListener("click", () => deleteTopic(topic.id));

    actions.append(openAllBtn, renameBtn, deleteBtn);
    titleRow.append(titleWrap, actions);
    header.appendChild(titleRow);
    card.appendChild(header);

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = topic.items.length === 0 ? "Chủ đề này chưa có website." : "Không có website phù hợp với từ khóa.";
      card.appendChild(empty);
    } else {
      const list = document.createElement("div");
      list.className = "item-list";
      sortItems(items).forEach((item) => list.appendChild(createItemNode(topic.id, item)));
      card.appendChild(list);
    }

    elements.topicsContainer.appendChild(card);
  });
}

function createEmptyState(title, description) {
  const empty = document.createElement("div");
  empty.className = "empty-state";
  const strong = document.createElement("strong");
  strong.textContent = title;
  const desc = document.createElement("span");
  desc.textContent = description;
  empty.append(strong, desc);
  return empty;
}

function createItemNode(topicId, item) {
  const node = document.createElement("article");
  node.className = item.pinned ? "site-item pinned" : "site-item";

  const icon = document.createElement("img");
  icon.className = "favicon";
  icon.alt = "";
  icon.width = 30;
  icon.height = 30;
  icon.src = faviconUrlFor(item.url);
  icon.addEventListener("error", () => {
    icon.src = fallbackIconDataUrl(item.domain);
  }, { once: true });

  const main = document.createElement("div");
  main.className = "item-main";

  const titleLine = document.createElement("div");
  titleLine.className = "item-title-line";
  const title = document.createElement("div");
  title.className = "item-title";
  title.textContent = item.title || item.domain || "Website chưa có tiêu đề";
  titleLine.appendChild(title);

  if (item.pinned) {
    const badge = document.createElement("span");
    badge.className = "pin-badge";
    badge.textContent = "Ghim";
    titleLine.appendChild(badge);
  }

  const domain = document.createElement("div");
  domain.className = "item-domain";
  domain.textContent = item.domain || getDomain(item.url);

  const shortUrl = document.createElement("div");
  shortUrl.className = "short-url";
  shortUrl.textContent = shortenUrl(item.url);
  shortUrl.title = item.url;

  main.append(titleLine, domain, shortUrl);

  if (item.note) {
    const note = document.createElement("div");
    note.className = "item-note";
    note.textContent = item.note;
    main.appendChild(note);
  }

  const footer = document.createElement("div");
  footer.className = "item-footer";

  const time = document.createElement("div");
  time.className = "item-time";
  time.textContent = `Lưu lúc ${formatDateTime(item.createdAt)}`;

  const actions = document.createElement("div");
  actions.className = "item-actions";

  const openBtn = buildButton("Mở", "small-button", "Mở website");
  openBtn.addEventListener("click", () => openSingleUrl(item.url));

  const copyBtn = buildButton("Copy", "text-button", "Sao chép URL");
  copyBtn.addEventListener("click", () => copyUrl(item.url));

  const pinBtn = buildButton(item.pinned ? "Bỏ ghim" : "Ghim", "text-button", "Ghim hoặc bỏ ghim website");
  pinBtn.addEventListener("click", () => togglePin(topicId, item.id));

  const noteBtn = buildButton("Ghi chú", "text-button", "Sửa ghi chú website");
  noteBtn.addEventListener("click", () => editNote(topicId, item.id));

  const deleteBtn = buildButton("Xóa", "danger-button", "Xóa website");
  deleteBtn.addEventListener("click", () => deleteItem(topicId, item.id));

  actions.append(openBtn, copyBtn, pinBtn, noteBtn, deleteBtn);
  footer.append(time, actions);
  main.appendChild(footer);

  node.append(icon, main);
  return node;
}

async function openSingleUrl(url) {
  try {
    await createTab(url, true);
  } catch (error) {
    showMessage("Không mở được website này.", "error");
  }
}

async function openAllInTopic(topicId) {
  const topic = appData.topics.find((entry) => entry.id === topicId);
  if (!topic) {
    showMessage("Không tìm thấy chủ đề.", "error");
    return;
  }
  if (topic.items.length === 0) {
    showMessage("Chủ đề này chưa có website để mở.", "info");
    return;
  }

  try {
    const urls = sortItems(topic.items).map((item) => item.url);
    for (const url of urls) {
      await createTab(url, false);
    }
    showMessage(`Đã mở ${urls.length} website trong “${topic.name}”.`, "success");
  } catch (error) {
    showMessage("Có lỗi khi mở toàn bộ website.", "error");
  }
}

async function copyUrl(url) {
  try {
    await navigator.clipboard.writeText(url);
    showMessage("Đã sao chép URL.", "success");
  } catch (error) {
    const input = document.createElement("textarea");
    input.value = url;
    document.body.appendChild(input);
    input.select();
    const success = document.execCommand("copy");
    input.remove();
    showMessage(success ? "Đã sao chép URL." : "Không sao chép được URL.", success ? "success" : "error");
  }
}

async function togglePin(topicId, itemId) {
  const item = findItem(topicId, itemId);
  if (!item) {
    showMessage("Không tìm thấy website.", "error");
    return;
  }
  item.pinned = !item.pinned;
  await saveData();
  renderAll();
  showMessage(item.pinned ? "Đã ghim website." : "Đã bỏ ghim website.", "success");
}

async function editNote(topicId, itemId) {
  const item = findItem(topicId, itemId);
  if (!item) {
    showMessage("Không tìm thấy website.", "error");
    return;
  }

  const newNote = prompt("Nhập ghi chú mới cho website:", item.note || "");
  if (newNote === null) {
    return;
  }
  item.note = String(newNote).trim().slice(0, 300);
  await saveData();
  renderAll();
  showMessage("Đã cập nhật ghi chú.", "success");
}

async function deleteItem(topicId, itemId) {
  const topic = appData.topics.find((entry) => entry.id === topicId);
  if (!topic) {
    showMessage("Không tìm thấy chủ đề.", "error");
    return;
  }

  const item = topic.items.find((entry) => entry.id === itemId);
  if (!item) {
    showMessage("Không tìm thấy website.", "error");
    return;
  }

  if (!confirm(`Xóa website “${item.title || item.domain}” khỏi chủ đề này?`)) {
    return;
  }

  topic.items = topic.items.filter((entry) => entry.id !== itemId);
  await saveData();
  renderAll();
  showMessage("Đã xóa website.", "success");
}

function findItem(topicId, itemId) {
  const topic = appData.topics.find((entry) => entry.id === topicId);
  if (!topic) {
    return null;
  }
  return topic.items.find((entry) => entry.id === itemId) || null;
}

async function renameTopic(topicId) {
  const topic = appData.topics.find((entry) => entry.id === topicId);
  if (!topic) {
    showMessage("Không tìm thấy chủ đề.", "error");
    return;
  }

  const input = prompt(topic.isWorkspace ? "Nhập tên workspace mới:" : "Nhập tên chủ đề mới:", topic.name);
  if (input === null) {
    return;
  }
  const newName = normalizeText(input).slice(0, 60);
  if (!newName) {
    showMessage("Tên không được để trống.", "error");
    return;
  }
  if (topicNameExists(newName, topicId)) {
    showMessage("Tên đã tồn tại.", "error");
    return;
  }

  topic.name = newName;
  await saveData();
  renderAll();
  showMessage("Đã đổi tên.", "success");
}

async function deleteTopic(topicId) {
  const topic = appData.topics.find((entry) => entry.id === topicId);
  if (!topic) {
    showMessage("Không tìm thấy chủ đề.", "error");
    return;
  }
  if (!confirm(`Xóa ${topic.isWorkspace ? "workspace" : "chủ đề"} “${topic.name}” và toàn bộ website bên trong?`)) {
    return;
  }

  appData.topics = appData.topics.filter((entry) => entry.id !== topicId);
  if (selectedTopicId === topicId) {
    selectedTopicId = "";
  }
  await saveData();
  renderAll();
  showMessage("Đã xóa.", "success");
}

function renderAll() {
  renderSyncStatus();
  renderTopicSelect();
  renderTopics();
}

function bindEvents() {
  elements.saveForm.addEventListener("submit", handleSaveCurrent);
  elements.quickCreateTopicBtn.addEventListener("click", () => {
    createTopicFromInput().catch(() => showMessage("Không tạo được chủ đề.", "error"));
  });
  elements.saveWorkspaceBtn.addEventListener("click", () => {
    saveCurrentWorkspace().catch(() => showMessage("Không lưu được workspace.", "error"));
  });
  elements.topicSelect.addEventListener("change", () => {
    selectedTopicId = elements.topicSelect.value;
  });
  elements.searchInput.addEventListener("input", renderTopics);
  elements.openOptionsBtn.addEventListener("click", openOptionsPage);
}

async function init() {
  bindEvents();
  try {
    await loadSettings();
    await loadData();
    await loadCurrentTab();
    renderAll();
  } catch (error) {
    appData = cloneDefaultData();
    renderAll();
    showMessage("Không tải được dữ liệu. Vui lòng mở lại popup.", "error");
  }
}

init();
