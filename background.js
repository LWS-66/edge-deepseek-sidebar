const PANEL_PAGE = 'sidepanel.html';

function openPopupWindow() {
  chrome.windows
    .create({
      url: chrome.runtime.getURL(PANEL_PAGE),
      type: 'popup',
      width: 480,
      height: 860
    })
    .catch((error) => console.error('[DeepSeek] Failed to open fallback window', error));
}

async function openPanelOnActionClick(tab) {
  try {
    if (chrome.sidePanel && chrome.sidePanel.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      return;
    }
  } catch (error) {
    console.warn('[DeepSeek] sidePanel.open failed, using popup fallback', error);
  }
  openPopupWindow();
}

async function configurePanelBehavior() {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    try {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
      return true;
    } catch (error) {
      console.warn('[DeepSeek] setPanelBehavior failed', error);
    }
  }
  return false;
}

// Configure automatic opening when supported. Chromium does not dispatch
// action.onClicked while openPanelOnActionClick is active, so keeping this
// manual listener registered is safe and covers Edge builds that ignore the
// behavior (or lack sidePanel.open altogether).
configurePanelBehavior();
chrome.action.onClicked.addListener(openPanelOnActionClick);
