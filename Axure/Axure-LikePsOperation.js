// ==UserScript==
// @name         Axure原型播放器 · F5 定位当前页
// @version      1.2.2
// @description  展开当前页的上级目录，并在左侧页面树中定位当前页
// @match        file:///Users/dyme/devProject/job/saas-docs/*/*.html*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const directory = '/Users/dyme/devProject/job/saas-docs/后台原型/运营商后台016/';
  const path = decodeURIComponent(location.pathname);
  if (!path.startsWith(directory)) return;

  const fileName = path.slice(directory.length);
  if (!/^[^/]+\.html$/.test(fileName)) return;

  const shortcut = 'F5';
  const locateMessage = 'axure-locate-current-page';
  const isPlayer = window === window.top && fileName === 'index.html';
  const isPageFrame = window !== window.top && window.parent === window.top;
  if (!isPlayer && !isPageFrame) return;

  window.addEventListener('keydown', (event) => {
    if (event.isComposing || event.key !== shortcut ||
        event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;

    event.preventDefault();
    if (event.repeat) return;
    if (isPlayer) locateCurrentPage();
    else window.parent.postMessage(locateMessage, '*');
  }, true);

  if (!isPlayer) return;

  console.info('[Axure 定位当前页] v1.2.2 已注入播放器');

  window.addEventListener('message', (event) => {
    if (event.data !== locateMessage) return;
    const frame = document.querySelector('#mainPanel iframe');
    if (frame && event.source === frame.contentWindow) locateCurrentPage();
  });

  let locating = false;
  let toast;
  let toastHideTimer;
  let toastRemoveTimer;

  async function locateCurrentPage() {
    if (locating) return;
    locating = true;
    try {
      showToast('正在滚动到当前页签');
      const deadline = performance.now() + 1000;
      let requestedSidebar = false;

      do {
        const tree = document.getElementById('sitemapTreeContainer');
        if (tree && tree.clientHeight && tree.clientWidth) {
          const row = findCurrentRow(tree);
          if (row && revealRow(tree, row)) return;
        } else if (!requestedSidebar) {
          const toggle = document.querySelector('#sitemapHostBtn a:not(.selected)');
          if (toggle) {
            requestedSidebar = true;
            // The Axure sidebar toggle listens for mousedown.
            toggle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          }
        }
        await new Promise(requestAnimationFrame);
      } while (performance.now() < deadline);

      showToast('未能定位当前页签');
      console.warn('[Axure 定位当前页] 未找到可滚动的页面树或当前页菜单项。');
    } catch (error) {
      showToast('未能定位当前页签');
      console.error('[Axure 定位当前页] 定位失败。', error);
    } finally {
      locating = false;
    }
  }

  function showToast(message) {
    try {
      if (!toast) {
        toast = document.createElement('div');
        toast.setAttribute('role', 'status');
        toast.style.cssText = [
          'position:fixed', 'top:20px', 'left:50%', 'transform:translateX(-50%)',
          'z-index:2147483647', 'pointer-events:none', 'max-width:calc(100vw - 32px)',
          'box-sizing:border-box', 'padding:10px 16px', 'border-radius:8px',
          'background:#182230', 'color:#fff', 'font:500 14px/20px system-ui,sans-serif',
          'text-align:center', 'box-shadow:0 4px 16px rgba(0,0,0,.18)',
        ].join(';');
      }

      clearTimeout(toastHideTimer);
      clearTimeout(toastRemoveTimer);

      const fadeDuration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200;
      toast.style.transition = `opacity ${fadeDuration}ms ease-in-out`;
      if (!toast.isConnected) {
        toast.style.opacity = '0';
        document.body.append(toast);
        // Apply the transparent starting style before starting the transition.
        toast.getBoundingClientRect();
      }
      toast.textContent = message;
      toast.style.opacity = '1';

      toastHideTimer = setTimeout(() => {
        toast.style.opacity = '0';
        toastRemoveTimer = setTimeout(() => toast.remove(), fadeDuration);
      }, fadeDuration + 2000);
    } catch (error) {
      console.warn('[Axure 定位当前页] 无法显示提示。', error);
    }
  }

  function findCurrentRow(tree) {
    // Axure stores the export filename without its extension in the p parameter.
    const params = new URLSearchParams(location.hash.slice(1).replace(/\+/g, '%2B'));
    const page = params.get('p');
    if (!page) return tree.querySelector('.sitemapHighlight');

    const file = CSS.escape(page + '.html');
    const link = tree.querySelector(`.sitemapPageLink[nodeurl="${file}"]`);
    const container = link && link.closest('.sitemapPageLinkContainer');
    return container && container.parentElement;
  }

  function revealRow(tree, row) {
    const currentNode = row.closest('.sitemapNode');
    const ancestors = [];
    let filteredOut = false;
    for (let node = currentNode; node; node = node.parentElement.closest('.sitemapNode')) {
      if (node.style.display === 'none') filteredOut = true;
      if (node !== currentNode) ancestors.unshift(node);
    }

    const searchBox = document.getElementById('searchBox');
    if (filteredOut && searchBox && searchBox.value) {
      searchBox.value = '';
      searchBox.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    }

    for (const node of ancestors) {
      const collapsed = node.querySelector(':scope > div > .sitemapPageLinkContainer > .sitemapPlusMinusLink > .sitemapPlus');
      if (collapsed) collapsed.parentElement.click();
    }
    if (!row.getClientRects().length) return false;

    const bounds = row.getBoundingClientRect();
    const offset = bounds.top - tree.getBoundingClientRect().top - tree.clientTop;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    tree.scrollTo({
      top: tree.scrollTop + offset - (tree.clientHeight - bounds.height) / 2,
      behavior: reducedMotion ? 'instant' : 'smooth',
    });

    row.animate([
      { boxShadow: 'inset 3px 0 #2463eb', backgroundColor: 'rgba(36, 99, 235, .23)' },
      { boxShadow: 'inset 3px 0 transparent', backgroundColor: 'rgba(36, 99, 235, 0)' },
    ], { duration: 1200, easing: 'ease-out' });
    return true;
  }

  function mountButton() {
    const toolbar = document.getElementById('sitemapToolbar');
    if (!toolbar) return false;

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '定位当前页';
    button.title = `定位当前页（${shortcut}）`;
    button.style.cssText = 'flex:none;margin:0 3px;padding:2px 6px;font:inherit;white-space:nowrap;cursor:pointer';
    button.addEventListener('click', locateCurrentPage);
    toolbar.append(button);
    return true;
  }

  if (!mountButton()) {
    const observer = new MutationObserver(() => {
      if (mountButton()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 10000);
  }
})();

