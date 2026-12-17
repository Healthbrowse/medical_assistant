const accountSections = new Set([
  '#workspace', '#help', '#saved', '#settings', '#history', '#profile', '#chats',
  '#security', '#notifications', '#privacy', '#clinician-review', '#clinician-access',
]);
const supportPages = new Set(['/feedback.html', '/contact.html']);
export const accountReturnKey = 'hb-account-return';
export const supportReturnKey = 'hb-support-return';

const read = (storage, key) => { try { return storage?.getItem(key); } catch { return null; } };
const save = (storage, key, value) => {
  try { if (value) storage?.setItem(key, value); else storage?.removeItem(key); } catch { /* Keep this page's destination in memory. */ }
};

// Only named account sections and the two existing support pages may be restored.
// OAuth keeps its configured callback URL; the original destination stays in this tab.
export function createAccountNavigation(entry, storage) {
  const fragment = new URLSearchParams(entry.hash.slice(1));
  const callback = entry.searchParams.has('code') || entry.searchParams.has('error') || fragment.has('error');
  const explicitSection = accountSections.has(entry.hash) ? entry.hash : '';
  const requestedSupport = entry.searchParams.get('returnTo');
  let returnTo = supportPages.has(requestedSupport) ? requestedSupport : null;
  if (!entry.searchParams.has('returnTo') && callback && !explicitSection) {
    const saved = read(storage, supportReturnKey);
    if (supportPages.has(saved)) returnTo = saved;
  }
  let target = explicitSection;
  if (!target && !returnTo && callback) {
    const saved = read(storage, accountReturnKey);
    if (accountSections.has(saved)) target = saved;
  }
  if (target) returnTo = null;
  save(storage, accountReturnKey, target);
  save(storage, supportReturnKey, returnTo);

  function remember(hash) {
    if (accountSections.has(hash)) {
      target = hash;
      returnTo = null;
      save(storage, accountReturnKey, target);
      save(storage, supportReturnKey, null);
    }
    return target;
  }
  return {
    get returnTo() { return returnTo; },
    section(hash) { return accountSections.has(hash) ? hash : target; },
    remember,
    view(href, hash) {
      const url = new URL(href, entry.origin);
      if (url.origin !== entry.origin || url.pathname !== '/account.html') throw new Error('Invalid account destination.');
      const section = remember(hash);
      if (returnTo) url.searchParams.set('returnTo', returnTo);
      else url.searchParams.delete('returnTo');
      url.hash = section;
      return url.pathname + url.search + url.hash;
    },
    complete() {
      target = '';
      returnTo = null;
      save(storage, accountReturnKey, null);
      save(storage, supportReturnKey, null);
    },
  };
}
