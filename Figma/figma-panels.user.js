// ==UserScript==
// @name         Figma Dev Mode · 面板自动收起
// @version      1.4.0
// @description  四种模式平移画布时收起左栏，Dev Mode 空闲时收起浮动检查栏。底部工具栏可分别设置。
// @match        https://www.figma.com/design/*
// @match        https://www.figma.com/file/*
// @run-at       document-idle
// @noframes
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
    #fp-settings, #fp-peek, #fp-options {
      box-sizing: border-box;
      color: var(--color-text, #202124);
      font: 12px/1.5 Inter, system-ui, sans-serif;
    }
    #fp-settings, #fp-peek {
      display: grid;
      place-items: center;
      padding: 0;
      border: 0;
      cursor: pointer;
    }
    #fp-settings {
      width: 32px;
      height: 32px;
      flex: none;
      margin-inline-start: 6px;
      border-radius: 6px;
      background: transparent;
    }
    #fp-settings:hover { background: var(--color-bg-hover, #f2f2f2); }
    #fp-settings[aria-expanded="true"] {
      background: var(--color-bg-selected, #e5f4ff);
      color: var(--color-text-brand, #007be5);
    }
    #fp-settings:focus-visible, #fp-options [role="switch"]:focus-visible,
    #fp-delay input:focus-visible + span, #fp-peek:focus-visible {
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
    #fp-delay {
      display: flex;
      gap: 2px;
      min-width: 0;
      margin: 0 8px 8px;
      padding: 2px;
      border: 0;
      border-radius: 7px;
      background: var(--color-bg-secondary, #f5f5f5);
    }
    #fp-delay:disabled { opacity: .45; }
    #fp-delay label { flex: 1; position: relative; }
    #fp-delay input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
    #fp-delay input:disabled { cursor: not-allowed; }
    #fp-delay span {
      display: block;
      text-align: center;
      line-height: 26px;
      border-radius: 5px;
      pointer-events: none;
    }
    #fp-delay input:enabled:hover + span { background: var(--color-bg-hover, #eee); }
    #fp-delay input:checked + span {
      background: var(--color-bg, #fff);
      box-shadow: 0 1px 3px #0002;
      font-weight: 600;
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

  const settings = makeButton('fp-settings', '面板自动收起设置');
  settings.setAttribute('aria-haspopup', 'dialog');
  settings.setAttribute('aria-controls', 'fp-options');
  settings.setAttribute('aria-expanded', 'false');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', 'M3 6h2m4 0h8M3 14h8m4 0h2M9 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M15 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  settings.append(svg);

  const options = document.createElement('div');
  options.id = 'fp-options';
  options.hidden = true;
  options.setAttribute('role', 'dialog');
  options.setAttribute('aria-label', settings.title);
  const heading = document.createElement('strong');
  heading.textContent = '面板自动收起';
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

  addSwitch(leftKey, autoLeft, '移动画布时收起左栏', '所有模式 · 滚动或拖动画布', on => {
    autoLeft = on;
    if (!on) cancelAnimationFrame(leftFrame);
    leftFrame = 0;
  });
  const delayPicker = document.createElement('fieldset');
  delayPicker.id = 'fp-delay';
  delayPicker.setAttribute('aria-label', '右栏空闲多久后收起');
  delayPicker.disabled = !autoRight;
  addSwitch(rightKey, autoRight, '空闲后收起右栏', 'Dev Mode · 浮动检查栏', on => {
    autoRight = on;
    delayPicker.disabled = !on;
    sync();
    revealRight();
  });

  for (const seconds of delays) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'fp-right-delay';
    radio.value = String(seconds);
    radio.checked = seconds === idleSeconds;
    radio.addEventListener('change', () => {
      if (!radio.checked || !autoRight) return;
      idleSeconds = seconds;
      GM_setValue(delayKey, seconds);
      scheduleHide();
    });
    const text = document.createElement('span');
    text.textContent = seconds + ' 秒';
    label.append(radio, text);
    delayPicker.append(label);
  }
  options.append(delayPicker);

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
    if (event.repeat) return;
    const keyboard = {
      key: '!', code: 'Digit1', keyCode: 49, which: 49, shiftKey: true,
      bubbles: true, cancelable: true, composed: true, view: window,
    };
    canvas.dispatchEvent(new KeyboardEvent('keydown', keyboard));
    canvas.dispatchEvent(new KeyboardEvent('keyup', keyboard));
  }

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
