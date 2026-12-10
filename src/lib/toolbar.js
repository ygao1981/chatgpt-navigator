export function installToolbar(api) {
  const {default_popup: popup, default_title: title} = api.runtime.getManifest().action;
  const reportFailure = error => console.error('Navigator toolbar recovery failed:', error);

  async function restore(tabId) {
    const details = Number.isInteger(tabId) ? {tabId} : {};
    await api.action.setPopup({...details, popup});
    await api.action.enable(tabId);
  }
  async function initialize() {
    await restore();
    await api.action.setTitle({title});
  }
  const start = () => initialize().catch(reportFailure);

  api.runtime.onInstalled.addListener(start);
  api.runtime.onStartup.addListener(start);
  // Chrome sends this event only when the current tab has no popup binding.
  api.action.onClicked.addListener(tab => (async () => {
    await initialize();
    if (Number.isInteger(tab?.id)) await restore(tab.id);
    try {
      if (typeof api.action.openPopup !== 'function') throw new Error('Native popup opening is unavailable in this Chrome version.');
      await api.action.openPopup(Number.isInteger(tab?.windowId) ? {windowId: tab.windowId} : {});
    } catch (error) {
      console.warn('Navigator toolbar binding restored; native popup did not open:', error);
      // Chrome 114–126 still uses the restored default_popup on the next click.
      await api.action.setTitle({title: '入口已恢复，请再次点击打开导航'});
    }
  })().catch(reportFailure));

  return start();
}
