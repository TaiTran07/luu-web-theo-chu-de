const STORAGE_KEY = "lwtcd_data";

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get([STORAGE_KEY], (result) => {
    if (!result[STORAGE_KEY] || !Array.isArray(result[STORAGE_KEY].topics)) {
      chrome.storage.local.set({ [STORAGE_KEY]: { topics: [] } });
    }
  });
});
