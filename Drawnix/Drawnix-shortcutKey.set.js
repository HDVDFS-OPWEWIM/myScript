// ==UserScript==
// @name         Drawnix · Shift 快捷按键扩展
// @namespace    https://drawnix.com/
// @version      1.2.1
// @description  Shift 画笔锁轴、空格平移、M 选择与 V 思维导图、F 键工具、Command+Z 撤销
// @match        https://drawnix.com/*
// @run-at       document-start
// @sandbox      raw
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const boardViewport = '.plait-board-container > .viewport-container';
  const penViewport = '.pointer-feltTipPen:not(.readonly) > .viewport-container';
  const toolbarTools = '.draw-toolbar > .stack_horizontal > .tool-icon';
  const appToolbarButtons = '.app-toolbar > .stack_horizontal > button.tool-icon';
  // Indices follow the visible creation toolbar from left to right.
  const functionTools = new Map([
    ['F1', 2], // Mind map
    ['F2', 1], // Selection
    ['F3', 0], // Hand
    ['F4', 6], // Shape
    ['F6', 4], // Pen
    ['F7', 5], // Arrow
    ['F8', 3], // Text
    ['F9', 7], // Image
    ['F10', 8], // More tools
  ]);
  const letterToolKeys = new Map([
    ['m', 'F2'], // Selection
    ['v', 'F1'], // Mind map
  ]);
  const textControls = 'input:not([type=radio]):not([type=checkbox]), textarea, select, [role="textbox"], [role="combobox"]';
  const panAttribute = 'data-drawnix-space-pan';
  const directionThreshold = 4;
  const fitPadding = 24;
  const zoomStep = 0.1;
  const maxZoom = 4;
  let stroke = null;
  let spaceViewport = null;
  let pan = null;
  let panStyleAdded = false;

  function pressTool(element) {
    const rect = element.getBoundingClientRect();
    const options = {
      bubbles: true, cancelable: true, composed: true, button: 0,
      pointerId: 1, pointerType: 'mouse', isPrimary: true,
      clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2,
    };
    element.dispatchEvent(new PointerEvent('pointerdown', { ...options, buttons: 1 }));
    element.dispatchEvent(new PointerEvent('pointerup', options));
  }

  function enlargeSmallFit(trigger, viewport) {
    // Drawnix's native Fit stops at 100% when the board already fits at actual size.
    if (Number.parseFloat(trigger.textContent) !== 100) return;
    const objects = viewport.querySelector('svg.board-host-svg > .element-host');
    const zoomIn = trigger.closest('.zoom-toolbar')?.querySelector('.zoom-in-button');
    if (!objects?.children.length || !zoomIn) return;

    const view = viewport.getBoundingClientRect();
    const bounds = objects.getBoundingClientRect();
    const centerX = view.left + view.width / 2;
    const centerY = view.top + view.height / 2;
    const fitZoom = Math.min(
      maxZoom,
      (view.width / 2 - fitPadding) / Math.max(centerX - bounds.left, bounds.right - centerX),
      (view.height / 2 - fitPadding) / Math.max(centerY - bounds.top, bounds.bottom - centerY),
    );
    const stepsToFit = Math.floor((fitZoom - 1) / zoomStep + 1e-6);
    for (let step = 0; step < stepsToFit; step++) pressTool(zoomIn);
  }

  function fitObjects(trigger, viewport) {
    // The zoom trigger and the native Fit menu item share the same translated label.
    const target = `button.menu-item[aria-label="${CSS.escape(trigger.getAttribute('aria-label'))}"]`;
    if (!document.querySelector(target)) pressTool(trigger);
    requestAnimationFrame(() => {
      const fitItem = document.querySelector(target);
      if (!fitItem) return;
      fitItem.click();
      requestAnimationFrame(() => enlargeSmallFit(trigger, viewport));
    });
  }

  function consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function getViewport(target) {
    return target instanceof Element ? target.closest(boardViewport) : null;
  }

  function showHandCursor(viewport, mode) {
    if (!panStyleAdded) {
      const style = document.createElement('style');
      style.textContent = `
        [${panAttribute}="ready"], [${panAttribute}="ready"] * { cursor: grab !important; }
        [${panAttribute}="dragging"], [${panAttribute}="dragging"] * { cursor: grabbing !important; }
      `;
      document.head.append(style);
      panStyleAdded = true;
    }
    viewport.setAttribute(panAttribute, mode);
  }

  window.addEventListener('keydown', (event) => {
    if (event.isComposing || event.altKey) return;

    const target = event.composedPath()[0];
    if (target instanceof Element && (target.isContentEditable || target.closest(textControls))) return;
    const viewport = getViewport(target) ?? document.querySelector(boardViewport);
    if (!viewport) return;

    const functionKey = /^F(?:[1-9]|1[0-2])$/.test(event.code) ? event.code : event.key;
    const hasCommand = event.metaKey || event.ctrlKey;
    const historyShortcut = hasCommand
      ? event.key.toLowerCase() === 'z'
      : !event.shiftKey && (functionKey === 'F11' || functionKey === 'F12');

    if (historyShortcut) {
      const redo = hasCommand ? event.shiftKey : functionKey === 'F12';
      const button = document.querySelectorAll(appToolbarButtons)[redo ? 2 : 1];
      if (!button) return;
      consume(event);
      if (!event.repeat && !button.disabled) pressTool(button);
      return;
    }

    if (hasCommand || event.shiftKey) return;

    if (event.code === 'Space' || event.key === ' ') {
      consume(event);
      if (!event.repeat && !spaceViewport && !pan && !stroke) {
        spaceViewport = viewport;
        showHandCursor(viewport, 'ready');
      }
      return;
    }

    if (functionKey === 'F5') {
      const trigger = document.querySelector('.zoom-toolbar .zoom-menu-trigger[aria-label]');
      if (!trigger) return;
      consume(event);
      if (!event.repeat) fitObjects(trigger, viewport);
      return;
    }

    const toolKey = letterToolKeys.get(event.key.toLowerCase()) ?? functionKey;
    const toolIndex = functionTools.get(toolKey);
    if (toolIndex === undefined) return;
    const tools = document.querySelectorAll(toolbarTools);
    if (tools.length !== functionTools.size) return;
    const tool = tools[toolIndex];
    if (!tool.getClientRects().length || tool.matches(':disabled')) return;
    consume(event);
    if (!event.repeat) pressTool(tool);
  }, true);

  window.addEventListener('keyup', (event) => {
    if (!spaceViewport || (event.code !== 'Space' && event.key !== ' ')) return;
    consume(event);
    if (!pan) spaceViewport.removeAttribute(panAttribute);
    spaceViewport = null;
  }, true);

  window.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === 'touch') return;

    const host = event.target instanceof Element && event.target.closest('svg.board-host-svg');
    if (spaceViewport && host && getViewport(host) === spaceViewport) {
      consume(event);
      pan = { viewport: spaceViewport, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      pan.viewport.setPointerCapture(event.pointerId);
      showHandCursor(pan.viewport, 'dragging');
      return;
    }

    const viewport = host && host.closest(penViewport);
    stroke = viewport ? {
      pointerId: event.pointerId,
      viewport,
      lastX: event.clientX,
      lastY: event.clientY,
      lock: null,
    } : null;
  }, true);

  window.addEventListener('pointermove', (event) => {
    if (pan?.pointerId === event.pointerId) {
      if (!(event.buttons & 1)) {
        finishPan();
        return;
      }
      consume(event);
      pan.viewport.scrollLeft -= event.clientX - pan.x;
      pan.viewport.scrollTop -= event.clientY - pan.y;
      pan.x = event.clientX;
      pan.y = event.clientY;
      return;
    }

    if (!stroke || event.pointerId !== stroke.pointerId) return;
    if (!(event.buttons & 1) || !stroke.viewport.matches(penViewport)) {
      stroke = null;
      return;
    }
    if (!stroke.viewport.contains(event.target)) return;

    let { clientX: x, clientY: y } = event;
    if (event.shiftKey) {
      const lock = stroke.lock ??= { x: stroke.lastX, y: stroke.lastY, axis: null };
      if (lock.axis === null) {
        const dx = Math.abs(x - lock.x);
        const dy = Math.abs(y - lock.y);
        if (Math.max(dx, dy) >= directionThreshold) lock.axis = dx >= dy ? 'x' : 'y';
      }
      if (lock.axis !== 'x') x = lock.x;
      if (lock.axis !== 'y') y = lock.y;

      // Drawnix reads x/y from this event in its native freehand handler.
      Object.defineProperties(event, {
        x: { value: x, configurable: true },
        y: { value: y, configurable: true },
        clientX: { value: x, configurable: true },
        clientY: { value: y, configurable: true },
      });
    } else {
      stroke.lock = null;
    }
    stroke.lastX = x;
    stroke.lastY = y;
  }, true);

  function finishPan() {
    const { viewport, pointerId } = pan;
    pan = null;
    if (viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
    if (spaceViewport === viewport) showHandCursor(viewport, 'ready');
    else viewport.removeAttribute(panAttribute);
  }

  function finishGesture(event) {
    if (pan?.pointerId === event.pointerId) {
      consume(event);
      finishPan();
    }
    if (stroke?.pointerId === event.pointerId) stroke = null;
  }

  window.addEventListener('pointerup', finishGesture, true);
  window.addEventListener('pointercancel', finishGesture, true);
  window.addEventListener('lostpointercapture', finishGesture, true);
  window.addEventListener('blur', () => {
    spaceViewport?.removeAttribute(panAttribute);
    spaceViewport = null;
    if (pan) finishPan();
    stroke = null;
  });
})();

