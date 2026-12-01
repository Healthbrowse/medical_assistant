// The mobile top bar moves the actual controls. Model selection and focus have one owner.
const byId = id => document.getElementById(id);
const compact = matchMedia('(max-width: 767px)');
const utilities = document.querySelector('.desk-utilities');
const account = byId('deskAccount');
const model = byId('browserModelMenu');
const help = byId('deskHelp');
const toggler = byId('railToggle');
const launcher = byId('buddyLauncher');
const research = byId('deskResearch');
const library = byId('railLibrary');
const groups = [model, help, account];
const homes = [model, help].map(group => {
  const marker = document.createComment(group.id);
  group.before(marker);
  return marker;
});

function syncViewport() {
  const active = document.activeElement;
  groups.forEach(group => { group.open = false; });
  if (compact.matches) {
    byId('accountMenu').prepend(model, help);
    research.after(launcher);
  } else {
    homes[0].after(model);
    homes[1].after(help);
    research.before(launcher);
  }
  if (active === launcher) launcher.focus({preventScroll: true});
  if (groups.some(group => group.contains(active))) {
    (compact.matches ? account : model).querySelector('summary').focus({preventScroll: true});
  }
}
compact.addEventListener('change', syncViewport);
syncViewport();

let collapsed = false;
try { collapsed = localStorage.getItem('hb-rail-collapsed') === 'true'; } catch {}
function applyRail() {
  document.body.classList.toggle('rail-collapsed', collapsed);
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  toggler.setAttribute('aria-expanded', String(!collapsed));
  toggler.setAttribute('aria-label', label);
  toggler.title = label;
}
applyRail();
toggler.addEventListener('click', () => {
  collapsed = !collapsed;
  applyRail();
  try { localStorage.setItem('hb-rail-collapsed', String(collapsed)); } catch {}
});

function selectDestination() {
  const atLibrary = location.hash === '#readingLibrary';
  for (const link of [research, library]) {
    if (link === (atLibrary ? library : research)) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', selectDestination);
selectDestination();

function dismissOutside(event) {
  for (const group of groups) {
    if (group.open && !group.contains(event.target)) group.open = false;
  }
}
document.addEventListener('click', dismissOutside);
document.addEventListener('focusin', dismissOutside);
utilities.addEventListener('keydown', event => {
  const group = event.target.closest('details[open]');
  if (event.key !== 'Escape' || !group) return;
  event.preventDefault();
  group.open = false;
  group.querySelector('summary').focus();
});

const query = byId('query');
const apple = /Mac|iPhone|iPad/i.test(navigator.platform);
byId('searchShortcut').textContent = apple ? '⌘ K' : 'Ctrl K';
query.setAttribute('aria-keyshortcuts', 'Meta+K Control+K');
document.addEventListener('keydown', event => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey ||
      event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  query.focus();
});
