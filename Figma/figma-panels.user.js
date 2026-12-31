// ==UserScript==
// @name         Figma Dev Mode · 面板自动收起
// @version      1.5.0
// @description  面板自动收起、画布小地图与一键显示全部，支持四种编辑模式。
// @match        https://www.figma.com/design/*
// @match        https://www.figma.com/file/*
// @run-at       document-idle
// @noframes
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';

  const canvasSelector = '#fullscreen-root .gpu-view-content canvas';
  const modeSelector = '[data-testid="toolbelt-mode-segmented-control"]';
  const panelSelector = '[data-testid="dev-handoff-right-panel"]';
  const minimizeSelector = [
    'button[data-onboarding-key="minimize-ui-onboarding-key"]',
    'button[data-tooltip-shortcut-key="toggle-sidebar"][aria-label="Minimize UI"]',
    'button[data-tooltip-shortcut-key="toggle-sidebar"][data-tooltip="Minimize UI"]',
  ].join(',');
  const leftKey = 'autoHideLeftOnCanvasScroll'; // 沿用 1.2.1 的设置
  const rightKey = 'autoHideRightOnIdle';
  const delayKey = 'autoHideRightDelaySeconds';
  const mapKey = 'showCanvasMinimap';
  const cornerKey = 'canvasMinimapCorner';
  const corners = { 'top-left': '左上', 'top-right': '右上', 'bottom-left': '左下', 'bottom-right': '右下' };
  const savedCorner = GM_getValue(cornerKey, 'bottom-right');
  let corner = Object.hasOwn(corners, savedCorner) ? savedCorner : 'bottom-right';
  let showMap = GM_getValue(mapKey, false);
  const delays = [3, 5, 8];
  const savedDelay = GM_getValue(delayKey, delays[0]);
  let idleSeconds = delays.includes(savedDelay) ? savedDelay : delays[0];
  let autoLeft = GM_getValue(leftKey, true);
  let autoRight = GM_getValue(rightKey, true);

  let canvas, modes, panel, shell, panelEvents;
  let rightTimer, syncFrame, leftFrame, press;
  let spaceDown = false;
  let floating = false;
  let collapsed = false;

  const style = document.createElement('style');
  style.textContent = `
    /* 作用于包含阴影、背景和拖拽边界的外框，保留 Figma 自己的 transform。 */
    [data-fp-inspector] {
      transition: translate 180ms ease, opacity 150ms ease;
    }
    [data-fp-inspector="hidden"] {
      translate: calc(100% + 48px) 0 !important;
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
      transition: translate 180ms ease, opacity 150ms ease, visibility 0s 180ms;
    }
    [data-fp-inspector="hidden"] * { pointer-events: none !important; }
    #fp-fit, #fp-settings, #fp-peek, #fp-options {
      box-sizing: border-box;
      color: var(--color-text, #202124);
      font: 12px/1.5 Inter, system-ui, sans-serif;
    }
    #fp-fit, #fp-settings, #fp-peek {
      display: grid;
      place-items: center;
      padding: 0;
      border: 0;
      cursor: pointer;
    }
    #fp-fit, #fp-settings {
      width: 32px;
      height: 32px;
      flex: none;
      border-radius: 6px;
      background: transparent;
    }
    #fp-fit { margin-inline-start: 8px; align-self: center; }
    #fp-settings { margin-inline-start: 6px; }
    #fp-fit:hover, #fp-settings:hover { background: var(--color-bg-hover, #f2f2f2); }
    #fp-settings[aria-expanded="true"] {
      background: var(--color-bg-selected, #e5f4ff);
      color: var(--color-text-brand, #007be5);
    }
    #fp-fit:focus-visible, #fp-settings:focus-visible, #fp-options [role="switch"]:focus-visible,
    #fp-options fieldset input:focus-visible + span, #fp-peek:focus-visible {
      outline: 2px solid var(--color-border-selected, #0d99ff);
      outline-offset: 1px;
    }
    #fp-peek {
      position: fixed;
      z-index: 1000;
      top: 50%;
      right: 0;
      transform: translateY(-50%);
      width: 18px;
      height: 52px;
      border-radius: 8px 0 0 8px;
      background: var(--color-bg, white);
      font-size: 20px;
      opacity: 0;
      pointer-events: none;
    }
    #fp-peek:focus-visible { opacity: 1; }
    @media (hover: none) {
      #fp-peek { opacity: 1; pointer-events: auto; }
    }
    #fp-options {
      position: fixed;
      z-index: 2147483647;
      width: min(258px, calc(100vw - 16px));
      max-height: calc(100vh - 16px);
      overflow: auto;
      padding: 8px;
      border-radius: 12px;
      background: var(--color-bg, #fff);
      box-shadow: 0 0 0 1px #0001, 0 4px 18px #0002;
    }
    #fp-options[hidden], #fp-peek[hidden] { display: none !important; }
    #fp-options strong { display: block; padding: 4px 8px 6px; font-weight: 600; }
    #fp-options > label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    #fp-options > label:hover { background: var(--color-bg-hover, #f5f5f5); }
    #fp-options small { display: block; font-size: 11px; color: var(--color-text-secondary, #666); }
    #fp-options [role="switch"] {
      appearance: none;
      position: relative;
      flex: none;
      width: 28px;
      height: 16px;
      padding: 0;
      border: 0;
      margin: 0;
      border-radius: 12px;
      background: var(--color-bg-disabled, #aaa);
      cursor: pointer;
    }
    #fp-options [role="switch"]::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: white;
      box-shadow: 0 1px 2px #0003;
    }
    #fp-options [role="switch"]:checked { background: var(--color-bg-brand, #0d99ff); }
    #fp-options [role="switch"]:checked::after { left: 14px; }
    #fp-options fieldset {
      display: flex;
      gap: 2px;
      min-width: 0;
      margin: 0 8px 8px;
      padding: 2px;
      border: 0;
      border-radius: 7px;
      background: var(--color-bg-secondary, #f5f5f5);
    }
    #fp-options fieldset:disabled { opacity: .45; }
    #fp-options fieldset label { flex: 1; position: relative; }
    #fp-options fieldset input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
    #fp-options fieldset input:disabled { cursor: not-allowed; }
    #fp-options fieldset span {
      display: block;
      text-align: center;
      line-height: 26px;
      border-radius: 5px;
      pointer-events: none;
    }
    #fp-options fieldset input:enabled:hover + span { background: var(--color-bg-hover, #eee); }
    #fp-options fieldset input:checked + span {
      background: var(--color-bg, #fff);
      box-shadow: 0 1px 3px #0002;
      font-weight: 600;
    }
    #fp-map {
      position: fixed;
      z-index: 1001;
      box-sizing: border-box;
      width: clamp(116px, 19vw, 208px);
      aspect-ratio: 5 / 3;
      border-radius: 10px;
      background: var(--color-bg, #fff);
      color: var(--color-text, #202124);
      box-shadow: 0 0 0 1px #0002, 0 2px 10px #0002;
      opacity: .9;
      overflow: hidden;
      user-select: none;
    }
    #fp-map[hidden], #fp-map [hidden] { display: none !important; }
    #fp-map:hover { opacity: 1; }
    #fp-map canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; touch-action: none; }
    #fp-map span {
      position: absolute;
      inset: 0;
      display: grid;
      place-content: center;
      font: 12px/1.5 system-ui, sans-serif;
      pointer-events: none;
    }
    @media (prefers-reduced-motion: reduce) {
      [data-fp-inspector] { transition: none !important; }
    }
  `;
  document.head.append(style);

  function makeButton(id, name) {
    const button = document.createElement('button');
    button.id = id;
    button.type = 'button';
    button.title = name;
    button.setAttribute('aria-label', name);
    return button;
  }

  const settings = makeButton('fp-settings', '画布与面板设置');
  settings.setAttribute('aria-haspopup', 'dialog');
  settings.setAttribute('aria-controls', 'fp-options');
  settings.setAttribute('aria-expanded', 'false');
  const fit = makeButton('fp-fit', '显示全部画板（Shift + 1）');
  setIcon(fit, 'M3 7V4a1 1 0 0 1 1-1h3m6 0h3a1 1 0 0 1 1 1v3m0 6v3a1 1 0 0 1-1 1h-3m-6 0H4a1 1 0 0 1-1-1v-3M6.5 7.5h7v5h-7z');
  setIcon(settings, 'M3 6h2m4 0h8M3 14h8m4 0h2M9 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M15 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0');

  function setIcon(button, icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', icon);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-linecap', 'round');
    svg.append(path);
    button.append(svg);
  }

  const options = document.createElement('div');
  options.id = 'fp-options';
  options.hidden = true;
  options.setAttribute('role', 'dialog');
  options.setAttribute('aria-label', settings.title);
  const heading = document.createElement('strong');
  heading.textContent = '画布与面板';
  options.append(heading);
  const peek = makeButton('fp-peek', '展开右侧检查栏');
  peek.textContent = '‹';
  peek.hidden = true;
  document.body.append(options, peek);

  function addSwitch(key, checked, title, hint, apply) {
    const label = document.createElement('label');
    const text = document.createElement('span');
    const detail = document.createElement('small');
    detail.textContent = hint;
    text.append(title, detail);
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.checked = checked;
    input.addEventListener('change', () => {
      apply(input.checked);
      GM_setValue(key, input.checked);
    });
    label.append(text, input);
    options.append(label);
  }

  function addPicker(id, title, choices, current, enabled, select) {
    const picker = document.createElement('fieldset');
    picker.id = id;
    picker.setAttribute('aria-label', title);
    picker.disabled = !enabled;
    for (const [value, caption] of choices) {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = id;
      radio.value = String(value);
      radio.checked = value === current;
      radio.addEventListener('change', () => {
        if (radio.checked && !picker.disabled) select(value);
      });
      const text = document.createElement('span');
      text.textContent = caption;
      label.append(radio, text);
      picker.append(label);
    }
    options.append(picker);
    return picker;
  }

  addSwitch(leftKey, autoLeft, '移动画布时收起左栏', '所有模式 · 滚动或拖动画布', on => {
    autoLeft = on;
    if (!on) cancelAnimationFrame(leftFrame);
    leftFrame = 0;
  });
  addSwitch(rightKey, autoRight, '空闲后收起右栏', 'Dev Mode · 浮动检查栏', on => {
    autoRight = on;
    delayPicker.disabled = !on;
    sync();
    revealRight();
  });
  const delayPicker = addPicker('fp-delay', '右栏空闲多久后收起',
    delays.map(seconds => [seconds, seconds + ' 秒']), idleSeconds, autoRight, seconds => {
      idleSeconds = seconds;
      GM_setValue(delayKey, seconds);
      scheduleHide();
    });

  addSwitch(mapKey, showMap, '显示画布小地图', '点击定位 · 拖动方框平移', on => {
    showMap = on;
    cornerPicker.disabled = !on;
    syncMap();
  });
  const cornerPicker = addPicker('fp-corner', '小地图位置',
    Object.entries(corners), corner, showMap, position => {
      corner = position;
      GM_setValue(cornerKey, position);
      positionMap();
    });

  function placeOptions() {
    if (options.hidden) return;
    const box = settings.getBoundingClientRect();
    const x = box.width ? box.right - options.offsetWidth : (innerWidth - options.offsetWidth) / 2;
    const y = (box.height ? box.top : innerHeight - 56) - options.offsetHeight - 14;
    options.style.left = Math.max(8, Math.min(x, innerWidth - options.offsetWidth - 8)) + 'px';
    options.style.top = Math.max(8, y) + 'px';
  }

  function showOptions(open) {
    options.hidden = !open;
    settings.setAttribute('aria-expanded', String(open));
    if (!open) return;
    placeOptions();
    options.querySelector('input').focus({ preventScroll: true });
  }

  settings.addEventListener('click', event => {
    event.stopPropagation();
    showOptions(options.hidden);
  });
  GM_registerMenuCommand('Figma 面板设置', () => showOptions(true));
  peek.addEventListener('click', () => {
    revealRight();
    panel?.querySelector('button:not([disabled]), [tabindex="0"]')?.focus({ preventScroll: true });
  });

  function isCanvasTarget(target) {
    return canvas?.isConnected && target instanceof Element &&
      target.closest('.gpu-view-content') === canvas.closest('.gpu-view-content');
  }

  function minimizeLeft() {
    if (!autoLeft || leftFrame) return;
    leftFrame = requestAnimationFrame(() => {
      leftFrame = 0;
      if (!autoLeft || !canvas?.isConnected || !canvas.getClientRects().length) return;
      // 只点击收起按钮，连续滚轮事件不能触发反向展开。
      const button = document.querySelector(minimizeSelector);
      if (button && !button.disabled && button.getClientRects().length &&
          button.dataset.tooltip !== 'Expand UI') button.click();
    });
  }

  function onKey(event) {
    if (!options.hidden && event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      showOptions(false);
      settings.focus({ preventScroll: true });
      return;
    }
    const target = event.composedPath()[0];
    // Figma 把画布键盘焦点放在一个透明 input 上。
    if (target instanceof Element && !target.matches('input.focus-target') &&
        (target.isContentEditable || target.closest(
          'input, textarea, select, [role="textbox"], [role="combobox"], [role="dialog"], [role="menu"]'
        ))) return;
    if (event.code === 'Space' && !event.repeat) spaceDown = true;
    if (event.key !== 'F5' || event.isComposing || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || !canvas?.getClientRects().length) return;

    // 保留旧版 Dev Mode 的 F5 适配画布，其他模式沿用浏览器快捷键。
    const mode = modes?.querySelector('input:checked');
    if (mode ? mode.value !== 'handoff' : new URL(location.href).searchParams.get('m') !== 'dev') return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) fitWithShortcut();
  }

  function fitWithShortcut() {
    if (!canvas?.isConnected) return;
    const keyboard = {
      key: '!', code: 'Digit1', keyCode: 49, which: 49, shiftKey: true,
      bubbles: true, cancelable: true, composed: true, view: window,
    };
    canvas.dispatchEvent(new KeyboardEvent('keydown', keyboard));
    canvas.dispatchEvent(new KeyboardEvent('keyup', keyboard));
  }

  // 优先点击原生「显示全部」菜单项。缩放菜单随检查栏隐藏时回退到 Shift + 1。
  let fitting = false;
  fit.addEventListener('click', async event => {
    event.stopPropagation();
    if (fitting || !canvas?.isConnected) return;
    showOptions(false);
    const zoom = Array.from(document.querySelectorAll(
      'button[data-tooltip="Zoom/view options"], button[aria-label*="zoom and view options" i]'
    )).find(button => {
      const box = button.getBoundingClientRect();
      return !button.disabled && box.width && box.left < innerWidth && box.right > 0 &&
        !button.closest('[data-fp-inspector="hidden"]') &&
        (!button.checkVisibility || button.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    });
    if (!zoom) return fitWithShortcut();

    fitting = true;
    try {
      const initial = canvas;
      const opened = zoom.getAttribute('aria-expanded') !== 'true';
      if (opened) zoom.click();
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        if (canvas !== initial || !initial.isConnected) return;
        const item = document.querySelector('[role="menuitem"][aria-keyshortcuts="Shift+1"]');
        if (item?.getClientRects().length) {
          item.click();
          return;
        }
      } while (performance.now() - start < 250);
      if (opened && zoom.getAttribute('aria-expanded') === 'true') zoom.click();
      fitWithShortcut();
    } finally {
      fitting = false;
    }
  });

  function onDown(event) {
    if (!options.hidden && !event.composedPath().includes(settings) &&
        !event.composedPath().includes(options)) showOptions(false);
    if (!event.isPrimary || !isCanvasTarget(event.target) || ![0, 1].includes(event.button)) return;
    const pan = event.button === 1 || spaceDown || !!document.querySelector(
      '[data-testid="Hand-tool"][aria-pressed="true"], [data-testid="Hand tool-tool"][aria-pressed="true"]'
    ) || /^(grab|grabbing)$/.test(getComputedStyle(event.target).cursor);
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, pan };
  }

  function moved(event) {
    return Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6;
  }

  function onMove(event) {
    if (press && event.pointerId === press.id && moved(event)) {
      if (press.pan) minimizeLeft();
      press = null;
    }
    if (collapsed && !event.buttons && event.pointerType !== 'touch' &&
        event.clientX >= innerWidth - 16) revealRight();
  }

  function onUp(event) {
    if (!press || event.pointerId !== press.id) return;
    const click = !press.pan && !moved(event) && isCanvasTarget(event.target);
    press = null;
    if (click && autoRight && panel) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        sync();
        if (floating) revealRight();
      }));
    }
  }

  // Esc 会把检查栏高度归零，原来的 DOM 和右上角工具仍在。
  // 停靠时 Figma 会给右栏留出一块不属于 canvas 的区域，不能只移走面板。
  function isFloating() {
    return !!(panel?.isConnected && canvas?.isConnected && panel.offsetHeight > 0 &&
      !shell.matches('[class*="propertiesPanelCollapsed--"], [class*="withInsetEditorEnabled--"]') &&
      canvas.getBoundingClientRect().right >= innerWidth - 2);
  }

  function busy() {
    return shell.matches(':hover') || shell.contains(document.activeElement);
  }

  function scheduleHide() {
    clearTimeout(rightTimer);
    if (!autoRight || !floating || collapsed || busy()) return;
    rightTimer = setTimeout(() => {
      if (!autoRight || !floating || !isFloating() || busy()) return;
      shell.dataset.fpInspector = 'hidden';
      collapsed = true;
      peek.hidden = false;
    }, idleSeconds * 1000);
  }

  function revealRight() {
    collapsed = false;
    peek.hidden = true;
    if (shell) {
      if (autoRight && floating) shell.dataset.fpInspector = 'shown';
      else delete shell.dataset.fpInspector;
    }
    scheduleHide();
  }

  function bindPanel(next, outer) {
    panelEvents?.abort();
    if (panel) sizes.unobserve(panel);
    if (shell) delete shell.dataset.fpInspector;
    panel = next;
    shell = outer;
    if (!panel) return;
    sizes.observe(panel);
    panelEvents = new AbortController();
    const opts = { signal: panelEvents.signal };
    shell.addEventListener('pointerenter', revealRight, opts);
    shell.addEventListener('pointerleave', scheduleHide, opts);
    shell.addEventListener('focusin', revealRight, opts);
    shell.addEventListener('focusout', () => queueMicrotask(scheduleHide), opts);
  }

  // 只从当前画布的 React 上下文读取几何数据，不缓存图层对象或截图。
  // 这些是编辑器内部接口，结构变化时只暂停小地图。
  function findMapAPI() {
    const pageWindow = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
    let fiber, view, store;
    for (let el = pageWindow.document.querySelector(canvasSelector); el && !fiber; el = el.parentElement) {
      const key = Object.getOwnPropertyNames(el).find(name => name.startsWith('__reactFiber$'));
      if (key) fiber = el[key];
    }
    for (let f = fiber; f; f = f.return) {
      const value = f.memoizedProps?.value;
      if (typeof value?.getViewportInfo === 'function' && typeof value.getRawViewportInfo === 'function') {
        view = value;
      }
      if (typeof value?.store?.getState === 'function' &&
          typeof value.store.getState()?.mirror?.sceneGraph?.getCurrentPage === 'function') {
        store = value.store;
      }
      if (view && store) return { view, store };
    }
    return null;
  }

  function readBoards(page) {
    const boards = [];
    const children = page.childrenNodes;
    function add(node, depth) {
      if (node.visible === false) return;
      const box = node.absoluteBoundingBox;
      if (!box) return;
      const { x, y, w, h } = box;
      if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return;
      const section = node.type === 'SECTION';
      boards.push({ x, y, w, h, section });
      // 保留分区内的画板。单画板页面多显示一层内容，避免整张图只有一块底色。
      if ((section && depth < 4) || (!depth && children.length === 1 && node.type === 'FRAME')) {
        for (const child of node.childrenNodes || []) add(child, depth + 1);
      }
    }
    for (const node of children) add(node, 0);
    return boards;
  }

  const map = document.createElement('div');
  map.id = 'fp-map';
  map.hidden = true;
  const preview = document.createElement('canvas');
  preview.setAttribute('aria-label', '画布小地图');
  const mapNote = document.createElement('span');
  map.append(preview, mapNote);
  document.body.append(map);

  let source, api, mapTimer, projection, drag, lastView;
  let boards = [], pageId, generation, lastRead = 0, nextLookup = 0, nextLayout = 0;

  function positionMap() {
    if (map.hidden || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const left = corner.endsWith('left');
    const top = corner.startsWith('top');
    let rightEdge = rect.right;
    if (!left && panel?.offsetHeight && !collapsed) {
      const edge = panel.getBoundingClientRect().left;
      if (edge > rect.left + map.offsetWidth + 32) rightEdge = Math.min(edge, rightEdge);
    }
    const x = left ? rect.left + 16 : rightEdge - map.offsetWidth - 16;
    const y = top ? Math.max(72, rect.top + 16) : Math.min(innerHeight - 60, rect.bottom - 16) - map.offsetHeight;
    map.style.left = Math.round(Math.max(8, Math.min(x, innerWidth - map.offsetWidth - 8))) + 'px';
    map.style.top = Math.round(Math.max(8, Math.min(y, innerHeight - map.offsetHeight - 8))) + 'px';
  }

  function drawMap(view, width, height, ratio) {
    const { offsetX: cx, offsetY: cy, zoomScale: zoom } = view;
    const w = view.width / zoom, h = view.height / zoom;
    const x = cx - w / 2, y = cy - h / 2;
    let minX = x, minY = y, maxX = x + w, maxY = y + h;
    for (const b of boards) {
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    // 画板与视口取并集，平移到空白处也能看见相对位置。拖动期间固定比例。
    const scale = Math.min((width - 16) / (maxX - minX), (height - 16) / (maxY - minY));
    projection = drag?.projection || {
      scale, ox: (width - (maxX + minX) * scale) / 2, oy: (height - (maxY + minY) * scale) / 2,
    };
    const { scale: k, ox, oy } = projection;
    const pw = Math.round(width * ratio), ph = Math.round(height * ratio);
    if (preview.width !== pw || preview.height !== ph) {
      preview.width = pw;
      preview.height = ph;
    }
    const ctx = preview.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const theme = getComputedStyle(map);
    ctx.fillStyle = theme.color;
    for (const b of boards) {
      ctx.globalAlpha = b.section ? .09 : .26;
      ctx.fillRect(ox + b.x * k, oy + b.y * k, Math.max(1, b.w * k), Math.max(1, b.h * k));
    }
    const accent = theme.getPropertyValue('--color-bg-brand').trim() || '#0d99ff';
    ctx.fillStyle = ctx.strokeStyle = accent;
    const fw = Math.max(4, w * k), fh = Math.max(4, h * k);
    const fx = ox + cx * k - fw / 2, fy = oy + cy * k - fh / 2;
    ctx.globalAlpha = .14;
    ctx.fillRect(fx, fy, fw, fh);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(fx, fy, fw, fh);
    projection.frame = { fx, fy, fw, fh, cx, cy };
  }

  function mapStatus(message) {
    if (mapNote.textContent !== message) mapNote.textContent = message;
    mapNote.hidden = !message;
    preview.hidden = !!message;
  }

  function updateMap() {
    if (!showMap || !source?.isConnected || document.hidden) return;
    const now = performance.now();
    if (now >= nextLayout && !drag) {
      positionMap();
      nextLayout = now + 250;
    }
    if (!api && now < nextLookup) return;
    try {
      if (!api || (now >= nextLookup && !drag)) {
        api = findMapAPI();
        if (!api) throw new Error('No viewport');
        nextLookup = now + 4000;
      }
      const v = api.view.getViewportInfo();
      if (![v.offsetX, v.offsetY, v.zoomScale, v.width, v.height].every(Number.isFinite) ||
          v.zoomScale <= 0 || v.width <= 0 || v.height <= 0) throw new Error('Invalid viewport');

      const { sceneGraph, appModel } = api.store.getState().mirror;
      const page = sceneGraph.getCurrentPage();
      if (!page?.id) throw new Error('No current page');
      const changed = pageId !== page.id;
      if (changed) drag = null;
      // 视口高频跟随，几何只在切页、内容变化或定期校准时读取。
      const dirty = generation !== appModel?.sceneGeneration;
      if (changed || now - lastRead >= (dirty ? 350 : 2000)) {
        boards = readBoards(page);
        generation = appModel?.sceneGeneration;
        pageId = page.id;
        lastView = null;
        lastRead = now;
      }
      const width = map.clientWidth, height = map.clientHeight;
      if (width <= 16 || height <= 16) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const current = [v.offsetX, v.offsetY, v.width, v.height, v.zoomScale, width, height, ratio];
      if (lastView && current.every((n, i) => n === lastView[i])) return;
      mapStatus(boards.length ? '' : '当前页暂无可见内容');
      preview.style.cursor = typeof api.view.setCanvasSpaceCenter === 'function' ? (drag ? 'grabbing' : 'grab') : 'default';
      if (boards.length) drawMap(v, width, height, ratio);
      else projection = null;
      lastView = current;
    } catch {
      api = projection = drag = lastView = pageId = null;
      boards = [];
      nextLookup = now + 1500;
      mapStatus('暂时无法读取画布');
    }
  }

  function syncMap() {
    const next = showMap ? canvas : null;
    if (source === next) return;
    clearInterval(mapTimer);
    source = next;
    api = projection = drag = lastView = pageId = null;
    boards = [];
    lastRead = nextLookup = nextLayout = 0;
    map.hidden = !source;
    if (!source) return;
    updateMap();
    mapTimer = setInterval(updateMap, 40);
  }

  function moveMap(event) {
    if (!drag || drag.id !== event.pointerId || !api) return;
    const rect = preview.getBoundingClientRect();
    const { scale, ox, oy } = drag.projection;
    const x = (Math.max(0, Math.min(rect.width, event.clientX - rect.left)) - ox) / scale + drag.dx;
    const y = (Math.max(0, Math.min(rect.height, event.clientY - rect.top)) - oy) / scale + drag.dy;
    try {
      api.view.setCanvasSpaceCenter({ x, y });
    } catch {
      drag = null;
      lastView = null;
      preview.style.cursor = 'default';
    }
  }

  preview.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !projection ||
        typeof api?.view.setCanvasSpaceCenter !== 'function') return;
    event.preventDefault();
    event.stopPropagation();
    const rect = preview.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const { scale, ox, oy, frame: { fx, fy, fw, fh, cx, cy } } = projection;
    const inside = x >= fx && x <= fx + fw && y >= fy && y <= fy + fh;
    preview.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId, projection,
      dx: inside ? cx - (x - ox) / scale : 0,
      dy: inside ? cy - (y - oy) / scale : 0,
    };
    preview.style.cursor = 'grabbing';
    if (!inside) moveMap(event);
  });
  preview.addEventListener('pointermove', moveMap);
  function endMapDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    lastView = null;
    preview.style.cursor = 'grab';
  }
  preview.addEventListener('pointerup', endMapDrag);
  preview.addEventListener('pointercancel', endMapDrag);
  preview.addEventListener('lostpointercapture', endMapDrag);

  function sync() {
    const inFile = /^\/(?:design|file)\/[^/]+(?:\/|$)/.test(location.pathname);
    const surface = inFile ? document.querySelector(canvasSelector) : null;
    if (surface !== canvas) {
      if (canvas) sizes.unobserve(canvas);
      canvas = surface;
      if (canvas) sizes.observe(canvas);
      press = null;
    }
    const group = canvas && document.querySelector(modeSelector);
    if (modes !== group || (group && settings.parentElement !== group.parentElement)) {
      modes = group;
      // 与 fieldset 并排，避免成为 Figma 模式单选组的第五个选项。
      if (modes) modes.after(settings);
      else settings.remove();
      if (!canvas) showOptions(false);
      placeOptions();
    }

    const toolbar = group?.closest('[role="toolbar"]');
    if (!toolbar) fit.remove();
    else if (toolbar.firstElementChild !== fit) toolbar.prepend(fit);
    syncMap();

    const next = canvas && document.querySelector(panelSelector);
    const outer = next?.closest('[class*="properties_panel--drillDownContainer--"]') || next;
    const changed = panel !== next || shell !== outer;
    if (changed) bindPanel(next, outer);
    const active = autoRight && isFloating();
    if (changed || active !== floating) {
      floating = active;
      revealRight();
    }
  }

  function requestSync() {
    if (syncFrame) return;
    syncFrame = requestAnimationFrame(() => {
      syncFrame = 0;
      sync();
    });
  }

  const sizes = new ResizeObserver(requestSync);
  const capture = { capture: true, passive: true };
  window.addEventListener('wheel', event => {
    if (autoLeft && !event.ctrlKey && !event.metaKey && (event.deltaX || event.deltaY) &&
        isCanvasTarget(event.target)) minimizeLeft();
  }, capture);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', event => {
    if (event.code === 'Space') spaceDown = false;
  }, true);
  window.addEventListener('blur', () => { press = null; spaceDown = false; });
  window.addEventListener('pointerdown', onDown, capture);
  window.addEventListener('pointermove', onMove, capture);
  window.addEventListener('pointerup', onUp, capture);
  window.addEventListener('pointercancel', event => {
    if (event.pointerId === press?.id) press = null;
  }, capture);
  window.addEventListener('resize', () => { requestSync(); placeOptions(); });
  window.addEventListener('popstate', requestSync);
  new MutationObserver(requestSync).observe(document.body, { childList: true, subtree: true });
  sync();
})();
