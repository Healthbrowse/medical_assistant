// Independent, dependency-free fallback: the account module may never execute
// if a bundled asset fails to load or an early initialization error is thrown.
(() => {
  const loading = document.getElementById('accountLoading');
  const notice = document.getElementById('accountStartupNotice');
  const status = document.getElementById('accountStartupStatus');
  const retry = document.getElementById('authRetry');
  const reload = document.getElementById('authReload');
  const authPanel = document.getElementById('authPanel');
  const settings = document.getElementById('settingsShell');
  if (![loading, notice, status, retry, reload, authPanel, settings].every(Boolean)) return;

  // Reload is a distinct recovery path from retrying an existing SDK operation.
  // Never auto-reload, clear sessions, or replay OAuth exchanges.
  reload.addEventListener('click', event => {
    event.preventDefault();
    location.reload();
  });
  let timer;
  function arm() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const busy = loading.getAttribute('aria-busy') === 'true';
      if (!busy && (!authPanel.hidden || !settings.hidden || !notice.hidden)) return;
      loading.hidden = true;
      loading.setAttribute('aria-busy', 'false');
      status.textContent = 'Sign-in could not finish loading. Reload the page to try again.';
      retry.hidden = true;
      notice.hidden = false;
    }, 12000);
  }
  arm();
  window.addEventListener('pageshow', event => { if (event.persisted) arm(); });
})();
