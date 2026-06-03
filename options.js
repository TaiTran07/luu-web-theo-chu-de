const DATA_KEY = "lwtcd_data";
const SETTINGS_KEY = "lwtcd_settings";
const BACKUPS_KEY = "lwtcd_backups";
const SYNC_META_KEY = "lwtcd_sync_meta";
const SYNC_CHUNK_PREFIX = "lwtcd_sync_chunk_";
const SYNC_CHUNK_SIZE = 7000;
const DEFAULT_DATA = { topics: [] };
const DEFAULT_SETTINGS = { syncEnabled: false, autoBackupEnabled: true };

const elements = {
  stats: document.getElementById("stats"),
  storageModeBadge: document.getElementById("storageModeBadge"),
  messageBox: document.getElementById("messageBox"),
  toggleSyncBtn: document.getElementById("toggleSyncBtn"),
  exportBtn: document.getElementById("exportBtn"),
  importFile: document.getElementById("importFile"),
  clearDataBtn: document.getElementById("clearDataBtn"),
  createSnapshotBtn: document.getElementById("createSnapshotBtn"),
  restoreSnapshotBtn: document.getElementById("restoreSnapshotBtn"),
  snapshotList: document.getElementById("snapshotList")
};

let appData = { topics: [] };
let appSettings = { ...DEFAULT_SETTINGS };
let backups = [];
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
  await saveSettings();
}

async function saveSettings() {
  await Promise.allSettled([
    storageSet("local", { [SETTINGS_KEY]: appSettings }),
    storageSet("sync", { [SETTINGS_KEY]: appSettings })
  ]);
}

function validateImportedData(rawData) {
  if (!rawData || typeof rawData !== "object" || !Array.isArray(rawData.topics)) {
    throw new Error("File JSON phải có cấu trúc { topics: [...] }.");
  }

  const topicNameSet = new Set();
  const topics = rawData.topics.map((topic, topicIndex) => {
    if (!topic || typeof topic !== "object") {
      throw new Error(`Chủ đề số ${topicIndex + 1} không hợp lệ.`);
    }

    const name = normalizeText(topic.name).slice(0, 60);
    if (!name) {
      throw new Error(`Chủ đề số ${topicIndex + 1} đang thiếu tên.`);
    }

    const key = name.toLowerCase();
    if (topicNameSet.has(key)) {
      throw new Error(`Tên chủ đề “${name}” bị trùng.`);
    }
    topicNameSet.add(key);

    if (!Array.isArray(topic.items)) {
      throw new Error(`Chủ đề “${name}” phải có mảng items.`);
    }

    const urlSet = new Set();
    const items = topic.items.map((item, itemIndex) => {
      if (!item || typeof item !== "object") {
        throw new Error(`Website số ${itemIndex + 1} trong “${name}” không hợp lệ.`);
      }

      const url = normalizeUrl(item.url);
      if (!url || !isSupportedWebUrl(url)) {
        throw new Error(`Website số ${itemIndex + 1} trong “${name}” có URL không hợp lệ.`);
      }
      if (urlSet.has(url)) {
        throw new Error(`Website “${url}” bị trùng trong chủ đề “${name}”.`);
      }
      urlSet.add(url);

      return {
        id: typeof item.id === "string" && item.id ? item.id : generateId("item"),
        title: normalizeText(item.title || getDomain(url)).slice(0, 180),
        url,
        domain: getDomain(url),
        note: String(item.note || "").slice(0, 300),
        pinned: Boolean(item.pinned),
        createdAt: isIsoLikeDate(item.createdAt) ? item.createdAt : new Date().toISOString()
      };
    });

    return {
      id: typeof topic.id === "string" && topic.id ? topic.id : generateId("topic"),
      name,
      createdAt: isIsoLikeDate(topic.createdAt) ? topic.createdAt : new Date().toISOString(),
      isWorkspace: Boolean(topic.isWorkspace),
      items
    };
  });

  return { topics };
}

function sanitizeStoredData(data) {
  try {
    return validateImportedData(data || DEFAULT_DATA);
  } catch (error) {
    return { topics: [] };
  }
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
      showMessage("Không đọc được dữ liệu Sync, đang dùng bản local nếu có.", "info");
    }
  }

  const localResult = await storageGet("local", [DATA_KEY]);
  return localResult[DATA_KEY] || DEFAULT_DATA;
}

async function writeData(data) {
  await storageSet("local", { [DATA_KEY]: data });
  if (appSettings.syncEnabled) {
    await writeSyncData(data);
  }
}

async function loadData() {
  const stored = await readData();
  appData = sanitizeStoredData(stored);
  await writeData(appData);
}

async function loadBackups() {
  const result = await storageGet("local", [BACKUPS_KEY]);
  backups = Array.isArray(result[BACKUPS_KEY]) ? result[BACKUPS_KEY] : [];
}

async function saveBackups() {
  backups = backups.slice(0, 5);
  await storageSet("local", { [BACKUPS_KEY]: backups });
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

function showMessage(text, type = "info") {
  clearTimeout(messageTimer);
  elements.messageBox.textContent = text;
  elements.messageBox.className = `message ${type}`;
  elements.messageBox.hidden = false;
  messageTimer = setTimeout(() => {
    elements.messageBox.hidden = true;
  }, 3600);
}

function renderStats() {
  const topicCount = appData.topics.length;
  const itemCount = appData.topics.reduce((sum, topic) => sum + topic.items.length, 0);
  const pinnedCount = appData.topics.reduce((sum, topic) => sum + topic.items.filter((item) => item.pinned).length, 0);
  const workspaceCount = appData.topics.filter((topic) => topic.isWorkspace).length;
  const values = [
    [topicCount, "Chủ đề"],
    [itemCount, "Website"],
    [pinnedCount, "Đã ghim"],
    [workspaceCount, "Workspace"]
  ];

  elements.stats.replaceChildren();
  values.forEach(([number, label]) => {
    const box = document.createElement("div");
    box.className = "stat-box";
    const strong = document.createElement("strong");
    strong.textContent = String(number);
    const span = document.createElement("span");
    span.textContent = label;
    box.append(strong, span);
    elements.stats.appendChild(box);
  });
}

function renderStorageMode() {
  elements.storageModeBadge.textContent = appSettings.syncEnabled ? "Chrome Sync" : "Local";
  elements.storageModeBadge.className = appSettings.syncEnabled ? "mode-badge sync" : "mode-badge local";
  elements.toggleSyncBtn.textContent = appSettings.syncEnabled ? "Tắt Sync" : "Bật Sync";
}

function renderSnapshots() {
  elements.snapshotList.replaceChildren();
  if (backups.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-snapshot";
    empty.textContent = "Chưa có backup nội bộ nào.";
    elements.snapshotList.appendChild(empty);
    return;
  }

  backups.forEach((backup, index) => {
    const topicCount = backup.data && Array.isArray(backup.data.topics) ? backup.data.topics.length : 0;
    const itemCount = backup.data && Array.isArray(backup.data.topics)
      ? backup.data.topics.reduce((sum, topic) => sum + (Array.isArray(topic.items) ? topic.items.length : 0), 0)
      : 0;
    const item = document.createElement("div");
    item.className = "snapshot-item";
    const info = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = index === 0 ? "Backup mới nhất" : `Backup #${index + 1}`;
    const meta = document.createElement("span");
    meta.textContent = `${formatDateTime(backup.createdAt)} • ${topicCount} chủ đề • ${itemCount} website`;
    info.append(title, meta);
    item.appendChild(info);
    elements.snapshotList.appendChild(item);
  });
}

function renderAll() {
  renderStats();
  renderStorageMode();
  renderSnapshots();
}

function exportJson() {
  const content = JSON.stringify(appData, null, 2);
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const date = new Date().toISOString().slice(0, 10);
  const link = document.createElement("a");
  link.href = url;
  link.download = `luu-web-theo-chu-de-backup-${date}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showMessage("Đã xuất dữ liệu JSON.", "success");
}

async function createSnapshot(reason = "manual") {
  backups.unshift({
    id: generateId("backup"),
    createdAt: new Date().toISOString(),
    reason,
    data: JSON.parse(JSON.stringify(appData))
  });
  backups = backups.slice(0, 5);
  await saveBackups();
  renderSnapshots();
}

async function importJson(file) {
  if (!file) {
    return;
  }

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const validated = validateImportedData(parsed);
    const ok = confirm("Nhập file này sẽ ghi đè toàn bộ dữ liệu hiện tại. Extension sẽ tạo backup nội bộ trước khi ghi đè. Bạn có chắc chắn không?");
    if (!ok) {
      elements.importFile.value = "";
      return;
    }

    await createSnapshot("before_import");
    appData = validated;
    await writeData(appData);
    renderAll();
    showMessage("Đã nhập dữ liệu thành công.", "success");
  } catch (error) {
    showMessage(error.message || "File JSON không hợp lệ. Dữ liệu cũ vẫn được giữ nguyên.", "error");
  } finally {
    elements.importFile.value = "";
  }
}

async function clearAllData() {
  const ok = confirm("Bạn có chắc chắn muốn xóa toàn bộ chủ đề và website đã lưu không? Extension sẽ tạo backup nội bộ trước khi xóa.");
  if (!ok) {
    return;
  }

  await createSnapshot("before_clear");
  appData = { topics: [] };
  await writeData(appData);
  renderAll();
  showMessage("Đã xóa toàn bộ dữ liệu.", "success");
}

async function restoreLatestSnapshot() {
  if (backups.length === 0) {
    showMessage("Chưa có backup nội bộ để khôi phục.", "info");
    return;
  }

  const latest = backups[0];
  const ok = confirm(`Khôi phục backup mới nhất lúc ${formatDateTime(latest.createdAt)}? Dữ liệu hiện tại sẽ được backup trước khi khôi phục.`);
  if (!ok) {
    return;
  }

  await createSnapshot("before_restore");
  appData = validateImportedData(latest.data);
  await writeData(appData);
  renderAll();
  showMessage("Đã khôi phục backup mới nhất.", "success");
}

async function toggleSyncMode() {
  if (!appSettings.syncEnabled) {
    const ok = confirm("Bật Chrome Sync sẽ sao chép dữ liệu hiện tại lên chrome.storage.sync để đồng bộ giữa các máy đăng nhập cùng tài khoản Chrome. Bạn muốn bật không?");
    if (!ok) {
      return;
    }
    appSettings.syncEnabled = true;
    await saveSettings();
    try {
      await writeData(appData);
      showMessage("Đã bật Chrome Sync và đồng bộ dữ liệu hiện tại.", "success");
    } catch (error) {
      appSettings.syncEnabled = false;
      await saveSettings();
      showMessage("Không bật được Sync. Dữ liệu có thể quá lớn hoặc Chrome Sync đang bị giới hạn.", "error");
    }
  } else {
    const ok = confirm("Tắt Chrome Sync? Dữ liệu hiện tại vẫn được giữ trong bộ nhớ local của máy này.");
    if (!ok) {
      return;
    }
    appSettings.syncEnabled = false;
    await saveSettings();
    await storageSet("local", { [DATA_KEY]: appData });
    showMessage("Đã tắt Chrome Sync. Extension đang dùng dữ liệu local.", "success");
  }

  renderAll();
}

function bindEvents() {
  elements.toggleSyncBtn.addEventListener("click", () => {
    toggleSyncMode().catch(() => showMessage("Không thay đổi được chế độ Sync.", "error"));
  });
  elements.exportBtn.addEventListener("click", exportJson);
  elements.importFile.addEventListener("change", (event) => importJson(event.target.files[0]));
  elements.clearDataBtn.addEventListener("click", () => {
    clearAllData().catch(() => showMessage("Không xóa được dữ liệu.", "error"));
  });
  elements.createSnapshotBtn.addEventListener("click", () => {
    createSnapshot("manual")
      .then(() => showMessage("Đã tạo backup nội bộ.", "success"))
      .catch(() => showMessage("Không tạo được backup nội bộ.", "error"));
  });
  elements.restoreSnapshotBtn.addEventListener("click", () => {
    restoreLatestSnapshot().catch(() => showMessage("Không khôi phục được backup.", "error"));
  });
}

async function init() {
  bindEvents();
  try {
    await loadSettings();
    await loadData();
    await loadBackups();
    renderAll();
  } catch (error) {
    appData = { topics: [] };
    backups = [];
    renderAll();
    showMessage("Không tải được dữ liệu hiện tại.", "error");
  }
}

init();
