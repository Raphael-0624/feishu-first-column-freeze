(() => {
  const DEFAULT_COLUMNS = 1;
  const MAX_COLUMNS = 6;
  const DOC_KEY_PREFIX = 'fz:doc:';
  const GLOBAL_KEY = 'fz:defaultColumns';
  const STYLE_ID = 'fz-style';

  const markedCells = new WeakMap();
  const scrollerCells = new Map();
  const boundScrollers = new WeakSet();

  let columns = 0;
  let remembered = false;
  let activePath = location.pathname;
  let frameId = 0;
  let scanTimer = 0;
  let lastSignature = '';

  const normalizeColumns = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return DEFAULT_COLUMNS;
    return Math.max(0, Math.min(MAX_COLUMNS, Math.round(number)));
  };

  const docKey = (path = location.pathname) => DOC_KEY_PREFIX + location.origin + path;

  const findHorizontalScrollers = (element) => {
    const scrollers = [];
    let parent = element.parentElement;
    while (parent && parent !== document.documentElement) {
      if (parent.scrollWidth > parent.clientWidth + 5) scrollers.push(parent);
      parent = parent.parentElement;
    }
    return scrollers;
  };

  const nearestCommonScroller = (lists) => {
    if (!lists.length) return null;
    for (const candidate of lists[0]) {
      if (lists.every((list) => list.includes(candidate))) return candidate;
    }
    return null;
  };

  const ensureStyle = () => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [data-fz="1"] {
        background-color: #fff !important;
        background-image: none !important;
        isolation: isolate;
      }
      [data-fz="1"]::before {
        position: absolute;
        z-index: -1;
        inset: 0;
        background: #fff;
        content: "";
        pointer-events: none;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const saveCellStyle = (cell) => {
    if (markedCells.has(cell)) return;
    markedCells.set(cell, {
      position: cell.style.position,
      zIndex: cell.style.zIndex,
      background: cell.style.background,
      boxShadow: cell.style.boxShadow,
      transform: cell.style.transform
    });
  };

  const markCell = (cell) => {
    saveCellStyle(cell);
    cell.dataset.fz = '1';
    cell.style.position = 'relative';
    cell.style.zIndex = '20';
    cell.style.background = '#fff';
    cell.style.boxShadow = 'inset -1px 0 0 #dee0e3';
    cell.style.transform = 'translateX(0px)';
  };

  const unmarkCell = (cell) => {
    const previous = markedCells.get(cell);
    if (previous) {
      cell.style.position = previous.position;
      cell.style.zIndex = previous.zIndex;
      cell.style.background = previous.background;
      cell.style.boxShadow = previous.boxShadow;
      cell.style.transform = previous.transform;
      markedCells.delete(cell);
    }
    delete cell.dataset.fz;
  };

  const syncPositions = () => {
    frameId = 0;
    let hasScroller = false;

    scrollerCells.forEach((cells, scroller) => {
      if (!document.contains(scroller)) return;
      hasScroller = true;
      const offset = scroller.scrollLeft | 0;
      const transform = `translateX(${offset}px)`;
      for (const cell of cells) {
        if (cell.style.transform !== transform) cell.style.transform = transform;
      }
    });

    if (!hasScroller) scrollerCells.clear();
  };

  const scheduleSync = () => {
    if (!frameId) frameId = requestAnimationFrame(syncPositions);
  };

  const clearFreeze = () => {
    document.querySelectorAll('[data-fz]').forEach(unmarkCell);
    scrollerCells.clear();
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
  };

  const bindScroller = (scroller, cell) => {
    if (!scrollerCells.has(scroller)) scrollerCells.set(scroller, []);
    scrollerCells.get(scroller).push(cell);
    if (!boundScrollers.has(scroller)) {
      boundScrollers.add(scroller);
      scroller.addEventListener('scroll', scheduleSync, { passive: true });
    }
  };

  const collectTable = (table) => {
    const rows = [...table.querySelectorAll('tr')];
    if (!rows.length) return;

    const maxCells = Math.max(...rows.map((row) => row.children.length));
    const columnsToFreeze = Math.min(columns, maxCells);
    if (columnsToFreeze <= 0) return;

    const scrollerLists = rows.map((row) => {
      const lists = [];
      const cells = [...row.children];
      for (let index = 0; index < columnsToFreeze; index += 1) {
        if (cells[index]) lists.push(findHorizontalScrollers(cells[index]));
      }
      return lists;
    });

    // Feishu already freezes the header row. Its first cells still need horizontal compensation.
    const headerCells = [...rows[0].children].slice(0, columnsToFreeze);
    const headerScrollers = nearestCommonScroller(
      headerCells.map((cell) => findHorizontalScrollers(cell))
    );
    const commonScroller = nearestCommonScroller(scrollerLists.flat()) || headerScrollers;

    rows.forEach((row, rowIndex) => {
      const rowScroller = nearestCommonScroller(scrollerLists[rowIndex])
        || (rowIndex === 0 ? headerScrollers : null)
        || commonScroller;
      const cells = [...row.children];
      for (let index = 0; index < columnsToFreeze; index += 1) {
        const cell = cells[index];
        if (!cell) continue;
        markCell(cell);
        const scroller = rowScroller || nearestCommonScroller([findHorizontalScrollers(cell)]);
        if (scroller) bindScroller(scroller, cell);
      }
    });
  };

  const getSignature = () => {
    let eligibleTables = 0;
    let pendingCells = 0;

    document.querySelectorAll('table').forEach((table) => {
      const rows = table.querySelectorAll('tr');
      if (!rows.length || !rows[0].children[0]) return;
      if (!findHorizontalScrollers(rows[0].children[0]).length) return;
      eligibleTables += 1;

      rows.forEach((row) => {
        [...row.children].forEach((cell, index) => {
          if (index < columns && !cell.dataset.fz) pendingCells += 1;
        });
      });
    });

    return `${eligibleTables}|${pendingCells}|${columns}`;
  };

  const applyFreeze = () => {
    ensureStyle();
    clearFreeze();
    document.querySelectorAll('table').forEach(collectTable);
    syncPositions();
    lastSignature = getSignature();
  };

  const scheduleScan = () => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      if (getSignature() === lastSignature) return;
      applyFreeze();
    }, 300);
  };

  const readSettings = async (path = location.pathname) => {
    const stored = await chrome.storage.local.get([docKey(path), GLOBAL_KEY]);
    const docValue = stored[docKey(path)];
    remembered = Number.isInteger(docValue);
    columns = normalizeColumns(remembered ? docValue : stored[GLOBAL_KEY]);
    return { columns, remembered };
  };

  const loadAndApply = async () => {
    await readSettings();
    applyFreeze();
  };

  const applyFromPopup = async (nextColumns, shouldRemember) => {
    columns = normalizeColumns(nextColumns);
    remembered = Boolean(shouldRemember);

    if (remembered) {
      await chrome.storage.local.set({ [docKey()]: columns });
    } else {
      await chrome.storage.local.remove(docKey());
    }

    applyFreeze();
    return { columns, remembered };
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;

    if (message.type === 'FZ_GET_STATE') {
      sendResponse({ ok: true, columns, remembered, path: location.pathname });
      return false;
    }

    if (message.type === 'FZ_APPLY') {
      applyFromPopup(message.columns, message.remember)
        .then((state) => sendResponse({ ok: true, ...state }))
        .catch((error) => sendResponse({ ok: false, error: error.message }));
      return true;
    }

    return false;
  });

  new MutationObserver(scheduleScan).observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  setInterval(() => {
    if (location.pathname === activePath) return;
    activePath = location.pathname;
    loadAndApply();
  }, 700);

  loadAndApply();
})();
