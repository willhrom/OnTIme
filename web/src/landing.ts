import './fonts.css';
import './landing.css';

/** Points each button at the newest release, so this page never needs editing. */
const repo = __REPO__ || (location.hostname.endsWith('.github.io') ? `${location.hostname.split('.')[0]}/${location.pathname.split('/')[1]}` : '');
const links = document.querySelectorAll<HTMLAnchorElement>('[data-asset]');
if (repo) {
  for (const a of links) a.href = `https://github.com/${repo}/releases/latest`;
  fetch(`https://api.github.com/repos/${repo}/releases/latest`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((rel: { tag_name: string; assets: { name: string; browser_download_url: string }[] }) => {
    for (const a of links) {
      const hit = rel.assets.find((x) => x.name.endsWith('.' + a.dataset.asset) && x.browser_download_url.startsWith(`https://github.com/`));
      if (hit) a.href = hit.browser_download_url;
    }
    document.getElementById('release')!.prepend(`Latest release: ${rel.tag_name.replace(/^v/, '')}. `);
  }).catch(() => { /* the plain releases link still works */ });
}
