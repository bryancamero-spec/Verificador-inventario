(() => {
  'use strict';

  /* =========================================================
   * Estado global
   * ========================================================= */
  const DB_NAME = 'verificador_inventario_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'state';
  const STATE_KEY = 'current_workbook';

  const state = {
    fileName: '',
    isSample: false,
    sheets: {},          // { [sheetName]: { rows: string[][], hiddenFlags: boolean[], rowNumbers: number[], hasAutoFilter: boolean, colCount: number, isPercentCol: boolean[] } }
    sheetOrder: [],
    activeSheet: '',
    hasHeader: false,
    headerRowIndex: -1,  // índice dentro de rows[]
    mapping: {
      refCol: -1,
      catCol: -1,
      discountCol: -1,
      eanCol: -1,
      lineCol: -1,
      sublineCol: -1
    },
    selectedCategory: '__ALL__',
    categoryTouchedManually: false,
    scope: 'visible',    // 'visible' | 'all'
    allowAlpha: false,
    activeTab: 'found',
    lastResults: null
  };

  /* =========================================================
   * Referencias DOM
   * ========================================================= */
  const $ = (id) => document.getElementById(id);

  const el = {
    emptyFileState: $('emptyFileState'),
    loadedFileState: $('loadedFileState'),
    dropzone: $('dropzone'),
    fileInput: $('fileInput'),
    fileInputReplace: $('fileInputReplace'),
    btnLoadSample: $('btnLoadSample'),
    btnRemoveFile: $('btnRemoveFile'),
    fileNameDisplay: $('fileNameDisplay'),
    fileStatsDisplay: $('fileStatsDisplay'),
    sheetRow: $('sheetRow'),
    sheetSelect: $('sheetSelect'),
    filterAlertBanner: $('filterAlertBanner'),
    filterAlertTitle: $('filterAlertTitle'),
    filterAlertDesc: $('filterAlertDesc'),
    mappingSummaryText: $('mappingSummaryText'),
    btnAdjustColumnsInline: $('btnAdjustColumnsInline'),
    btnOpenSettings: $('btnOpenSettings'),

    codesInput: $('codesInput'),
    btnClearInput: $('btnClearInput'),
    parseStatus: $('parseStatus'),
    duplicateWarning: $('duplicateWarning'),
    categorySelect: $('categorySelect'),
    suggestedCatBadge: $('suggestedCatBadge'),
    scopeGroup: $('scopeGroup'),
    chkAllowAlpha: $('chkAllowAlpha'),
    btnSearch: $('btnSearch'),

    resultsCard: $('resultsCard'),
    resultsContext: $('resultsContext'),
    btnNewSearch: $('btnNewSearch'),
    statFoundCount: $('statFoundCount'),
    statFoundRows: $('statFoundRows'),
    statMissingCount: $('statMissingCount'),
    statMissingSub: $('statMissingSub'),
    statAlertsCount: $('statAlertsCount'),
    statAlertsSub: $('statAlertsSub'),
    tabCountFound: $('tabCountFound'),
    tabCountMissing: $('tabCountMissing'),
    tabCountAlerts: $('tabCountAlerts'),
    resultFilterRow: $('resultFilterRow'),
    resultFilterInput: $('resultFilterInput'),
    tabPanelFound: $('tabPanelFound'),
    tabPanelMissing: $('tabPanelMissing'),
    tabPanelAlerts: $('tabPanelAlerts'),

    optIncludeDetails: $('optIncludeDetails'),
    optIncludeEan: $('optIncludeEan'),
    optIncludeLine: $('optIncludeLine'),
    optIncludeAlerts: $('optIncludeAlerts'),
    whatsappPreview: $('whatsappPreview'),
    btnCopyWhatsapp: $('btnCopyWhatsapp'),
    btnCopySticky: $('btnCopySticky'),
    stickyCopyBar: $('stickyCopyBar'),
    btnExportExcel: $('btnExportExcel'),

    settingsModal: $('settingsModal'),
    btnCloseSettings: $('btnCloseSettings'),
    btnSaveSettings: $('btnSaveSettings'),
    chkHasHeader: $('chkHasHeader'),
    mapRefCol: $('mapRefCol'),
    mapCatCol: $('mapCatCol'),
    mapDiscountCol: $('mapDiscountCol'),
    mapEanCol: $('mapEanCol'),
    mapLineCol: $('mapLineCol'),
    mapSublineCol: $('mapSublineCol'),
    previewTable: $('previewTable'),

    toast: $('toast')
  };

  /* =========================================================
   * Utilidades generales
   * ========================================================= */
  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeText(str) {
    return String(str ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function colToLetter(index) {
    let n = index;
    let out = '';
    while (n >= 0) {
      out = String.fromCharCode((n % 26) + 65) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  }

  function formatCellValue(cell) {
    if (!cell || cell.v === undefined || cell.v === null) return { text: '', isPercent: false };

    if (cell.t === 'n') {
      const z = String(cell.z || '');
      if (z.includes('%')) {
        const pct = Math.round(cell.v * 10000) / 100;
        return { text: `${pct}%`, isPercent: true };
      }
      if (Number.isInteger(cell.v) && Math.abs(cell.v) < 1e16) {
        return { text: String(cell.v), isPercent: false };
      }
      if (cell.w && !/[eE]\+/.test(cell.w)) {
        return { text: String(cell.w).trim(), isPercent: false };
      }
      return {
        text: cell.v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 6 }),
        isPercent: false
      };
    }

    if (cell.t === 'b') {
      return { text: cell.v ? 'SI' : 'NO', isPercent: false };
    }

    const txt = String(cell.w !== undefined ? cell.w : cell.v).trim();
    const isPctText = /^\d{1,3}(?:[.,]\d+)?\s*%$/.test(txt);
    return { text: txt, isPercent: isPctText };
  }

  function formatDiscountValue(rawText, isPctCol) {
    const val = String(rawText ?? '').trim();
    if (!val) return '';
    if (/%$/.test(val)) return val.replace(/\s+/g, '');
    if (isPctCol) {
      const num = parseFloat(val.replace(',', '.'));
      if (!Number.isNaN(num)) {
        if (num > 0 && num <= 1) return `${Math.round(num * 10000) / 100}%`;
        if (num > 1 && num <= 100) return `${num}%`;
      }
    }
    return val;
  }

  function cleanCodeForCompare(val) {
    return String(val ?? '')
      .trim()
      .replace(/\.0+$/, '')
      .toUpperCase();
  }

  /* =========================================================
   * Distancia de Levenshtein con corte rápido <= 1
   * ========================================================= */
  function isEditDistanceOne(a, b) {
    if (a === b) return false;
    const lenA = a.length;
    const lenB = b.length;
    if (Math.abs(lenA - lenB) > 1) return false;

    if (lenA === lenB) {
      let diffs = 0;
      for (let i = 0; i < lenA; i++) {
        if (a[i] !== b[i]) {
          diffs++;
          if (diffs > 1) return false;
        }
      }
      return diffs === 1;
    }

    const shorter = lenA < lenB ? a : b;
    const longer = lenA < lenB ? b : a;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < shorter.length && j < longer.length) {
      if (shorter[i] !== longer[j]) {
        edits++;
        if (edits > 1) return false;
        j++;
      } else {
        i++;
        j++;
      }
    }
    return true;
  }

  function levenshteinSmall(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) dp[i][0] = i;
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[a.length][b.length];
  }

  /* =========================================================
   * Persistencia en IndexedDB (segura con try/catch)
   * ========================================================= */
  function openDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('IndexedDB no disponible'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveStateToDB() {
    if (!state.activeSheet || state.isSample) return;
    try {
      const db = await openDB();
      const payload = {
        fileName: state.fileName,
        sheets: state.sheets,
        sheetOrder: state.sheetOrder,
        activeSheet: state.activeSheet,
        hasHeader: state.hasHeader,
        headerRowIndex: state.headerRowIndex,
        mapping: state.mapping,
        selectedCategory: state.selectedCategory,
        scope: state.scope,
        allowAlpha: state.allowAlpha
      };
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(payload, STATE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      // Sin persistencia (ej. modo incógnito restringido), sigue funcionando en memoria
    }
  }

  async function loadStateFromDB() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return null;
    }
  }

  async function clearStateFromDB() {
    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(STATE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {
      // Ignorar
    }
  }

  /* =========================================================
   * Lectura de CSV nativo (respaldo sin CDN) y Excel (SheetJS)
   * ========================================================= */
  function parseCsvText(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const firstLines = clean.split(/\r?\n/).slice(0, 5).join('\n');
    const counts = {
      ',': (firstLines.match(/,/g) || []).length,
      ';': (firstLines.match(/;/g) || []).length,
      '\t': (firstLines.match(/\t/g) || []).length
    };
    const delimiter = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ',';

    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          row.push(field.trim());
          field = '';
        } else if (ch === '\n' || ch === '\r') {
          if (ch === '\r' && next === '\n') i++;
          row.push(field.trim());
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      rows.push(row);
    }

    const filteredRows = [];
    const rowNumbers = [];
    let colCount = 0;
    rows.forEach((r, idx) => {
      if (r.some((v) => v !== '')) {
        filteredRows.push(r);
        rowNumbers.push(idx + 1);
        if (r.length > colCount) colCount = r.length;
      }
    });

    const isPercentCol = new Array(colCount).fill(false);
    for (let c = 0; c < colCount; c++) {
      const vals = filteredRows.map((r) => r[c] || '').filter(Boolean).slice(0, 100);
      if (vals.length && vals.filter((v) => /%$/.test(v)).length / vals.length > 0.5) {
        isPercentCol[c] = true;
      }
    }

    return {
      rows: filteredRows,
      hiddenFlags: new Array(filteredRows.length).fill(false),
      rowNumbers,
      hasAutoFilter: false,
      colCount,
      isPercentCol
    };
  }

  function parseExcelWorkbook(arrayBuffer) {
    if (typeof XLSX === 'undefined') {
      throw new Error('No se pudo cargar el lector de Excel (revisa tu conexión a internet o sube un archivo .csv).');
    }
    const wb = XLSX.read(arrayBuffer, { type: 'array', cellNF: true, cellText: true });
    const sheets = {};
    const sheetOrder = [];

    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      if (!ws || !ws['!ref']) continue;

      const range = XLSX.utils.decode_range(ws['!ref']);
      const rowsMeta = ws['!rows'] || [];
      const hasAutoFilter = Boolean(ws['!autofilter']);
      const colCount = range.e.c - range.s.c + 1;

      const rows = [];
      const hiddenFlags = [];
      const rowNumbers = [];
      const pctHits = new Array(colCount).fill(0);
      const nonEmptyHits = new Array(colCount).fill(0);

      for (let r = range.s.r; r <= range.e.r; r++) {
        const currentRow = new Array(colCount).fill('');
        let hasAny = false;
        for (let c = range.s.c; c <= range.e.c; c++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          const cell = ws[addr];
          if (!cell) continue;
          const formatted = formatCellValue(cell);
          const ci = c - range.s.c;
          currentRow[ci] = formatted.text;
          if (formatted.text !== '') {
            hasAny = true;
            nonEmptyHits[ci]++;
            if (formatted.isPercent) pctHits[ci]++;
          }
        }
        if (hasAny) {
          rows.push(currentRow);
          hiddenFlags.push(Boolean(rowsMeta[r] && rowsMeta[r].hidden));
          rowNumbers.push(r + 1);
        }
      }

      if (rows.length === 0) continue;

      const isPercentCol = pctHits.map((hits, ci) => nonEmptyHits[ci] > 0 && hits / nonEmptyHits[ci] > 0.45);
      sheets[name] = {
        rows,
        hiddenFlags,
        rowNumbers,
        hasAutoFilter,
        colCount,
        isPercentCol
      };
      sheetOrder.push(name);
    }

    return { sheets, sheetOrder };
  }

  /* =========================================================
   * Detección automática de encabezados y columnas
   * ========================================================= */
  const HEADER_KEYWORDS = [
    'categ', 'ref', 'referencia', 'ean', 'sku', 'barcode', 'barras',
    'desc', 'dto', 'dcto', 'linea', 'marca', 'sublinea', 'coleccion',
    'genero', 'prenda', 'tipo', 'grupo', 'clase', 'depto', 'codigo',
    'precio', 'stock', 'cant', 'modelo', 'estilo'
  ];

  function detectHeaderAndMapping(sheet) {
    const rows = sheet.rows;
    const colCount = sheet.colCount;
    let bestRow = -1;
    let bestScore = 0;

    const scanLimit = Math.min(12, rows.length);
    for (let r = 0; r < scanLimit; r++) {
      const row = rows[r];
      let score = 0;
      let numericLike = 0;
      let nonEmpty = 0;
      for (let c = 0; c < colCount; c++) {
        const val = row[c] || '';
        if (!val) continue;
        nonEmpty++;
        const norm = normalizeText(val);
        if (HEADER_KEYWORDS.some((kw) => norm.includes(kw))) score += 2;
        if (/^\d{5,}$/.test(val) || /%$/.test(val) || /^\d{1,3}\s*-\s*/.test(val)) numericLike++;
      }
      if (nonEmpty >= 2 && numericLike === 0 && score > bestScore) {
        bestScore = score;
        bestRow = r;
      }
    }

    let hasHeader = false;
    let headerRowIndex = -1;
    if (bestScore >= 2) {
      hasHeader = true;
      headerRowIndex = bestRow;
    } else if (rows.length > 1) {
      const firstRow = rows[0].filter(Boolean);
      const looksLikeData = firstRow.some((v) => /^\d{6,}$/.test(v) || /%$/.test(v) || /^\d{1,3}\s*-\s*[A-Z]/i.test(v));
      if (!looksLikeData && firstRow.length >= 3) {
        hasHeader = true;
        headerRowIndex = 0;
      }
    }

    const startData = hasHeader ? headerRowIndex + 1 : 0;
    const sampleRows = rows.slice(startData, startData + 200);
    const headers = hasHeader ? rows[headerRowIndex] : new Array(colCount).fill('');

    const stats = Array.from({ length: colCount }, (_, c) => {
      const vals = sampleRows.map((r) => (r[c] || '').trim()).filter(Boolean);
      const n = vals.length || 1;
      const pct6to9 = vals.filter((v) => /^\d{6,9}$/.test(v)).length / n;
      const pct10to15 = vals.filter((v) => /^\d{10,16}$/.test(v)).length / n;
      const pctCat = vals.filter((v) => /^\d{1,3}\s*-\s*[a-zñ]/i.test(v)).length / n;
      const pctPct = sheet.isPercentCol[c]
        ? 1
        : vals.filter((v) => /^\d{1,3}(?:[.,]\d+)?\s*%$/.test(v)).length / n;
      const pctText = vals.filter((v) => /[a-zñ]{2,}/i.test(v) && !/^\d{1,3}\s*-/.test(v)).length / n;
      const uniqueCount = new Set(vals).size;
      const uniqueRatio = uniqueCount / n;
      return {
        c,
        headerNorm: normalizeText(headers[c] || ''),
        nonEmpty: vals.length,
        pct6to9,
        pct10to15,
        pctCat,
        pctPct,
        pctText,
        uniqueCount,
        uniqueRatio
      };
    });

    const used = new Set();
    const pickBest = (scorer, minScore = 1) => {
      let best = -1;
      let top = minScore - 0.001;
      for (const s of stats) {
        if (used.has(s.c) || s.nonEmpty === 0) continue;
        const sc = scorer(s);
        if (sc > top) {
          top = sc;
          best = s.c;
        }
      }
      if (best !== -1) used.add(best);
      return best;
    };

    // 1. Referencia (6–9 dígitos como Col. F; priorizar sobre códigos largos)
    const refCol = pickBest((s) => {
      let sc = 0;
      if (/(^|\s)(ref|referencia|modelo|estilo|cod\.?\s*corto)/.test(s.headerNorm)) sc += 6;
      else if (s.headerNorm.includes('ref')) sc += 5;
      sc += s.pct6to9 * 5;
      sc += s.pct10to15 * 1.8;
      if (s.headerNorm.includes('ean') || s.headerNorm.includes('barra') || s.headerNorm.includes('largo')) sc -= 3;
      return sc;
    }, 1);

    // 2. Código largo / EAN (Col. E)
    const eanCol = pickBest((s) => {
      let sc = 0;
      if (/ean|barra|barcode|sku|largo|plu/.test(s.headerNorm)) sc += 6;
      else if (/cod/.test(s.headerNorm)) sc += 3;
      sc += s.pct10to15 * 5;
      return sc;
    }, 1.5);

    // 3. Descuento (Col. H)
    const discountCol = pickBest((s) => {
      let sc = 0;
      if (/desc|dto|dcto|rebaja|promo|%/.test(s.headerNorm)) sc += 6;
      sc += s.pctPct * 5;
      return sc;
    }, 1.5);

    // 4. Categoría (Col. D — ej. "23 - LEGGINS")
    const catCol = pickBest((s) => {
      let sc = 0;
      if (/categ|prenda|tipo|grupo|clase|depto/.test(s.headerNorm)) sc += 6;
      sc += s.pctCat * 6;
      if (s.pctText > 0.6 && s.uniqueRatio < 0.35 && s.uniqueCount >= 2) sc += 1.5;
      return sc;
    }, 1.5);

    // 5. Línea / Marca (Col. B)
    const lineCol = pickBest((s) => {
      let sc = 0;
      if (/linea|marca|brand|colec/.test(s.headerNorm) && !/sub/.test(s.headerNorm)) sc += 6;
      if (s.pctText > 0.7 && s.uniqueCount >= 2 && s.uniqueRatio < 0.3 && s.c < (catCol !== -1 ? catCol : 99)) {
        sc += 2;
      }
      return sc;
    }, 1.8);

    // 6. Sublínea (Col. C)
    const sublineCol = pickBest((s) => {
      let sc = 0;
      if (/sublinea|sub\s*linea|colec|serie/.test(s.headerNorm)) sc += 6;
      if (s.pctText > 0.6 && s.uniqueCount >= 2 && s.c < (catCol !== -1 ? catCol : 99)) sc += 1.8;
      return sc;
    }, 1.8);

    return {
      hasHeader,
      headerRowIndex,
      mapping: {
        refCol: refCol !== -1 ? refCol : Math.min(0, colCount - 1),
        catCol,
        discountCol,
        eanCol,
        lineCol,
        sublineCol
      }
    };
  }

  /* =========================================================
   * Manejo de carga de archivo y ejemplo ficticio
   * ========================================================= */
  async function handleFileUpload(file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    try {
      let parsed;
      if (['csv', 'tsv', 'txt'].includes(ext)) {
        const text = await file.text();
        const sheet = parseCsvText(text);
        if (sheet.rows.length === 0) throw new Error('El archivo CSV está vacío.');
        parsed = { sheets: { Datos: sheet }, sheetOrder: ['Datos'] };
      } else {
        const buffer = await file.arrayBuffer();
        parsed = parseExcelWorkbook(buffer);
        if (parsed.sheetOrder.length === 0) throw new Error('No se encontraron hojas con datos en el archivo.');
      }

      state.fileName = file.name;
      state.isSample = false;
      state.sheets = parsed.sheets;
      state.sheetOrder = parsed.sheetOrder;
      // Priorizar hoja llamada "TIENDAS" si existe, o la hoja con más filas
      const preferred =
        state.sheetOrder.find((n) => normalizeText(n).includes('tienda')) ||
        [...state.sheetOrder].sort((a, b) => state.sheets[b].rows.length - state.sheets[a].rows.length)[0];
      state.activeSheet = preferred;
      state.categoryTouchedManually = false;

      applySheetDetection(preferred);
      resetResults();
      renderFileUI();
      saveStateToDB();
      showToast(`Archivo cargado (${state.sheets[preferred].rows.length} filas)`);
    } catch (err) {
      showToast(err.message || 'Error al leer el archivo.');
    }
  }

  function loadSampleData() {
    const sampleRows = [
      ['MUJER', 'LINEA BASICA', 'ESENCIAL', '22 - TOP', '9001821710012', '90018217', '20%'],
      ['MUJER', 'LINEA BASICA', 'BASICOS A', '23 - LEGGINS', '9001010100123', '90010101', '30%'],
      ['MUJER', 'LINEA BASICA', 'BASICOS B', '23 - LEGGINS', '9001011580513', '90010115', '20%'],
      ['MUJER', 'LINEA MODA', 'COSMOS', '23 - LEGGINS', '9001012750128', '90010127', '40%'],
      ['MUJER', 'LINEA MODA', 'SPORT', '23 - LEGGINS', '9001747910000', '90017479', '40%'],
      ['MUJER', 'LINEA MODA', 'SPORT', '23 - LEGGINS', '9001747974899', '90017479', '20%'],
      ['MUJER', 'LINEA MODA', 'SPORT', '23 - LEGGINS', '9001747998756', '90017479', '40%'],
      ['MUJER', 'LINEA SEMI', 'SPORT', '23 - LEGGINS', '9001749587560', '90017495', '20%'],
      ['MUJER', 'LINEA MODA', 'RETRO', '23 - LEGGINS', '9001822010000', '90018220', '30%'],
      ['MUJER', 'LINEA BASICA', 'ESENCIAL', '23 - LEGGINS', '9001825500112', '90018255', '50%'],
      ['MUJER', 'LINEA MODA', 'URBANO', '24 - SHORT', '9001999900001', '90019999', '30%']
    ];
    // Simulamos la fila 10 (índice 9, ref 90018255) oculta por un filtro activo
    const hiddenFlags = sampleRows.map((_, i) => i === 9);
    const rowNumbers = sampleRows.map((_, i) => i + 1);

    state.fileName = 'ejemplo_ficticio.xlsx';
    state.isSample = true;
    state.sheets = {
      TIENDA_EJEMPLO: {
        rows: sampleRows,
        hiddenFlags,
        rowNumbers,
        hasAutoFilter: true,
        colCount: 7,
        isPercentCol: [false, false, false, false, false, false, true]
      }
    };
    state.sheetOrder = ['TIENDA_EJEMPLO'];
    state.activeSheet = 'TIENDA_EJEMPLO';
    state.hasHeader = false;
    state.headerRowIndex = -1;
    state.mapping = {
      refCol: 5,
      catCol: 3,
      discountCol: 6,
      eanCol: 4,
      lineCol: 1,
      sublineCol: 2
    };
    state.selectedCategory = '23 - LEGGINS';
    state.categoryTouchedManually = false;
    state.scope = 'visible';

    el.codesInput.value = [
      'Leggins:',
      '90010105',
      '90010115',
      '90010127',
      '90018217',
      '90018217',
      '90018220',
      '90018255',
      '90017479',
      '90017495'
    ].join('\n');

    resetResults();
    renderFileUI();
    updateInputParsePreview();
    runSearch();
    showToast('Ejemplo ficticio cargado (incluye duplicado, fila oculta y código parecido).');
  }

  function applySheetDetection(sheetName) {
    const sheet = state.sheets[sheetName];
    if (!sheet) return;
    const detected = detectHeaderAndMapping(sheet);
    state.hasHeader = detected.hasHeader;
    state.headerRowIndex = detected.headerRowIndex;
    state.mapping = detected.mapping;
    state.selectedCategory = '__ALL__';
    state.categoryTouchedManually = false;
  }

  function getActiveSheet() {
    return state.sheets[state.activeSheet] || null;
  }

  function getDataEntries() {
    const sheet = getActiveSheet();
    if (!sheet) return [];
    const startIdx = state.hasHeader ? state.headerRowIndex + 1 : 0;
    const entries = [];
    for (let i = startIdx; i < sheet.rows.length; i++) {
      entries.push({
        rowIndex: i,
        excelRow: sheet.rowNumbers[i] || i + 1,
        hidden: Boolean(sheet.hiddenFlags[i]),
        cells: sheet.rows[i]
      });
    }
    return entries;
  }

  /* =========================================================
   * Renderizado de interfaz (archivo, categorías, columnas)
   * ========================================================= */
  function renderFileUI() {
    const sheet = getActiveSheet();
    if (!sheet) {
      el.emptyFileState.classList.remove('hidden');
      el.loadedFileState.classList.add('hidden');
      el.btnOpenSettings.disabled = true;
      el.categorySelect.disabled = true;
      el.categorySelect.innerHTML = '<option value="__ALL__">Todas las categorías</option>';
      updateSearchButtonState();
      return;
    }

    el.emptyFileState.classList.add('hidden');
    el.loadedFileState.classList.remove('hidden');
    el.btnOpenSettings.disabled = false;
    el.categorySelect.disabled = false;

    el.fileNameDisplay.textContent = state.fileName;
    const entries = getDataEntries();
    const visibleCount = entries.filter((e) => !e.hidden).length;
    const hiddenCount = entries.length - visibleCount;

    el.fileStatsDisplay.textContent =
      hiddenCount > 0
        ? `${visibleCount} visibles de ${entries.length} registros · Hoja: ${state.activeSheet}`
        : `${entries.length} registros · Hoja: ${state.activeSheet}`;

    // Selector de hojas
    if (state.sheetOrder.length > 1) {
      el.sheetRow.classList.remove('hidden');
      el.sheetSelect.innerHTML = state.sheetOrder
        .map((n) => `<option value="${escapeHtml(n)}" ${n === state.activeSheet ? 'selected' : ''}>${escapeHtml(n)}</option>`)
        .join('');
    } else {
      el.sheetRow.classList.add('hidden');
    }

    // Banner de filtro activo
    if (hiddenCount > 0 || sheet.hasAutoFilter) {
      el.filterAlertBanner.classList.remove('hidden');
      el.scopeGroup.classList.remove('hidden');
      if (hiddenCount > 0) {
        el.filterAlertTitle.textContent = `Filtro activo detectado (${hiddenCount} filas ocultas)`;
        el.filterAlertDesc.textContent = `Se muestran ${visibleCount} de ${entries.length} registros. Puedes elegir abajo si revisar solo lo visible o todo el archivo.`;
      } else {
        el.filterAlertTitle.textContent = 'Este archivo tiene un autofiltro activo';
        el.filterAlertDesc.textContent = 'Actualmente todas las filas están visibles.';
      }
    } else {
      el.filterAlertBanner.classList.add('hidden');
      el.scopeGroup.classList.add('hidden');
      state.scope = 'all';
    }

    // Botones de scope
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      const isActive = btn.dataset.scope === state.scope;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-checked', String(isActive));
    });

    // Resumen de columnas mapeadas
    const m = state.mapping;
    const parts = [];
    if (m.refCol >= 0) parts.push(`Ref: Col. ${colToLetter(m.refCol)}`);
    if (m.catCol >= 0) parts.push(`Categoría: Col. ${colToLetter(m.catCol)}`);
    if (m.discountCol >= 0) parts.push(`Dto.: Col. ${colToLetter(m.discountCol)}`);
    if (m.eanCol >= 0) parts.push(`EAN: Col. ${colToLetter(m.eanCol)}`);
    el.mappingSummaryText.textContent = parts.join(' · ') || 'Revisa las columnas asignadas';

    populateCategories();
    maybeSuggestCategoryFromText();
    updateSearchButtonState();
  }

  function populateCategories() {
    const entries = getDataEntries();
    const catCol = state.mapping.catCol;

    if (catCol < 0) {
      el.categorySelect.innerHTML = '<option value="__ALL__">Todas las filas (sin columna de categoría)</option>';
      state.selectedCategory = '__ALL__';
      el.categorySelect.disabled = true;
      return;
    }

    el.categorySelect.disabled = false;
    const counts = new Map();
    for (const e of entries) {
      const cat = String(e.cells[catCol] || '').trim();
      if (!cat) continue;
      if (!counts.has(cat)) counts.set(cat, { visible: 0, total: 0 });
      const info = counts.get(cat);
      info.total++;
      if (!e.hidden) info.visible++;
    }

    const sortedCats = [...counts.keys()].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    if (state.selectedCategory !== '__ALL__' && !counts.has(state.selectedCategory)) {
      state.selectedCategory = '__ALL__';
    }

    const hasHidden = entries.some((e) => e.hidden);
    const options = [`<option value="__ALL__">Todas las categorías (${entries.length})</option>`];
    for (const cat of sortedCats) {
      const c = counts.get(cat);
      const labelCount = hasHidden ? `${c.visible}/${c.total}` : `${c.total}`;
      options.push(
        `<option value="${escapeHtml(cat)}" ${cat === state.selectedCategory ? 'selected' : ''}>${escapeHtml(cat)} (${labelCount})</option>`
      );
    }
    el.categorySelect.innerHTML = options.join('');
  }

  function suggestCategoryFromText(text) {
    if (state.mapping.catCol < 0) return null;
    const normInput = normalizeText(text);
    if (!normInput) return null;

    // Extraer palabras que parezcan nombres de categoría (no solo números)
    const words = normInput
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 3);
    if (words.length === 0) return null;

    const options = [...el.categorySelect.options]
      .map((o) => o.value)
      .filter((v) => v !== '__ALL__');

    let bestMatch = null;
    let bestDist = 3;

    for (const cat of options) {
      const catWords = normalizeText(cat).split(/[^a-z]+/).filter((w) => w.length >= 3);
      for (const cw of catWords) {
        for (const iw of words) {
          if (iw === cw || (iw.length >= 4 && cw.startsWith(iw.slice(0, 4)))) {
            return cat;
          }
          const d = levenshteinSmall(iw, cw);
          if (d <= 2 && d < bestDist) {
            bestDist = d;
            bestMatch = cat;
          }
        }
      }
    }
    return bestMatch;
  }

  function maybeSuggestCategoryFromText() {
    el.suggestedCatBadge.classList.add('hidden');
    if (state.categoryTouchedManually || !getActiveSheet() || state.mapping.catCol < 0) return;
    const suggested = suggestCategoryFromText(el.codesInput.value);
    if (suggested && suggested !== state.selectedCategory) {
      state.selectedCategory = suggested;
      el.categorySelect.value = suggested;
      el.suggestedCatBadge.classList.remove('hidden');
    } else if (suggested && suggested === state.selectedCategory) {
      el.suggestedCatBadge.classList.remove('hidden');
    }
  }

  /* =========================================================
   * Limpieza y análisis de la lista pegada
   * ========================================================= */
  function parseInputList(rawText, allowAlpha) {
    const text = String(rawText || '');
    const regex = allowAlpha
      ? /\b(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{5,20}\b/g
      : /\b\d{5,18}\b/g;

    const matches = text.match(regex) || [];
    const tokens = matches.map((m) => cleanCodeForCompare(m));

    const freq = new Map();
    const unique = [];
    for (const code of tokens) {
      if (!freq.has(code)) {
        freq.set(code, 0);
        unique.push(code);
      }
      freq.set(code, freq.get(code) + 1);
    }

    const duplicates = [];
    for (const [code, count] of freq.entries()) {
      if (count > 1) duplicates.push({ code, count });
    }

    return {
      rawCount: tokens.length,
      unique,
      duplicates
    };
  }

  function updateInputParsePreview() {
    const val = el.codesInput.value;
    el.btnClearInput.classList.toggle('hidden', val.trim().length === 0);

    const parsed = parseInputList(val, state.allowAlpha);
    if (val.trim() === '') {
      el.parseStatus.textContent = 'Pega uno o varios códigos (se ignoran títulos, espacios y viñetas).';
      el.duplicateWarning.classList.add('hidden');
    } else if (parsed.rawCount === 0) {
      el.parseStatus.innerHTML = 'No se detectaron códigos válidos todavía (mínimo 5 dígitos).';
      el.duplicateWarning.classList.add('hidden');
    } else {
      const dupTotal = parsed.rawCount - parsed.unique.length;
      el.parseStatus.innerHTML =
        dupTotal > 0
          ? `<strong>${parsed.rawCount}</strong> líneas → <strong>${parsed.unique.length}</strong> referencias únicas (${dupTotal} repetida${dupTotal > 1 ? 's' : ''})`
          : `<strong>${parsed.unique.length}</strong> referencia${parsed.unique.length === 1 ? '' : 's'} única${parsed.unique.length === 1 ? '' : 's'} lista${parsed.unique.length === 1 ? '' : 's'} para cruzar`;

      if (parsed.duplicates.length > 0) {
        const listStr = parsed.duplicates.map((d) => `${d.code} (×${d.count})`).join(', ');
        el.duplicateWarning.textContent = `Duplicada en tu lista: ${listStr}. No se contará dos veces.`;
        el.duplicateWarning.classList.remove('hidden');
      } else {
        el.duplicateWarning.classList.add('hidden');
      }
    }

    maybeSuggestCategoryFromText();
    updateSearchButtonState();
  }

  function updateSearchButtonState() {
    const parsed = parseInputList(el.codesInput.value, state.allowAlpha);
    const hasFile = Boolean(getActiveSheet());
    el.btnSearch.disabled = !(hasFile && state.mapping.refCol >= 0 && parsed.unique.length > 0);
  }

  /* =========================================================
   * Motor de cruce y alertas
   * ========================================================= */
  function runSearch() {
    const sheet = getActiveSheet();
    if (!sheet) return;
    const parsed = parseInputList(el.codesInput.value, state.allowAlpha);
    if (parsed.unique.length === 0) return;

    const m = state.mapping;
    const entries = getDataEntries();
    const isPctDiscountCol = m.discountCol >= 0 ? sheet.isPercentCol[m.discountCol] : false;

    const filterByCat = m.catCol >= 0 && state.selectedCategory !== '__ALL__';
    const onlyVisible = state.scope === 'visible';
    const totalVisible = entries.filter((e) => !e.hidden).length;
    const hasHiddenInFile = totalVisible < entries.length;

    // Índices para búsqueda rápida O(1)
    const indexByRef = new Map();
    const uniqueFileRefs = [];
    for (const e of entries) {
      const refRaw = cleanCodeForCompare(e.cells[m.refCol] || '');
      if (!refRaw) continue;
      const item = {
        code: refRaw,
        excelRow: e.excelRow,
        hidden: e.hidden,
        cat: m.catCol >= 0 ? String(e.cells[m.catCol] || '').trim() : '',
        ean: m.eanCol >= 0 ? String(e.cells[m.eanCol] || '').trim() : '',
        line: m.lineCol >= 0 ? String(e.cells[m.lineCol] || '').trim() : '',
        subline: m.sublineCol >= 0 ? String(e.cells[m.sublineCol] || '').trim() : '',
        discount: m.discountCol >= 0 ? formatDiscountValue(e.cells[m.discountCol], isPctDiscountCol) : ''
      };
      if (!indexByRef.has(refRaw)) {
        indexByRef.set(refRaw, []);
        uniqueFileRefs.push(refRaw);
      }
      indexByRef.get(refRaw).push(item);
    }

    const found = [];      // [{ code, rows: [...] }]
    const missing = [];    // [code]
    const hiddenMatches = [];
    const otherCatMatches = [];
    const similarMatches = [];

    for (const code of parsed.unique) {
      const allMatches = indexByRef.get(code) || [];

      const exactInScope = allMatches.filter((r) => {
        const catOk = !filterByCat || r.cat === state.selectedCategory;
        const visOk = !onlyVisible || !r.hidden;
        return catOk && visOk;
      });

      if (exactInScope.length > 0) {
        found.push({ code, rows: exactInScope });
        continue;
      }

      missing.push(code);

      // Alertas para no encontradas (nunca se mezclan en Encontradas)
      const exactHiddenSameCat = allMatches.filter((r) => {
        const catOk = !filterByCat || r.cat === state.selectedCategory;
        return catOk && onlyVisible && r.hidden;
      });
      if (exactHiddenSameCat.length > 0) {
        hiddenMatches.push({ code, rows: exactHiddenSameCat });
      }

      const exactOtherCat = allMatches.filter((r) => filterByCat && r.cat !== state.selectedCategory);
      if (exactOtherCat.length > 0) {
        otherCatMatches.push({ code, rows: exactOtherCat });
      }

      // Códigos parecidos a 1 dígito de diferencia
      const sims = [];
      for (const fRef of uniqueFileRefs) {
        if (fRef === code) continue;
        if (isEditDistanceOne(code, fRef)) {
          const sampleRows = indexByRef.get(fRef) || [];
          sims.push({
            fileCode: fRef,
            rows: sampleRows
          });
          if (sims.length >= 3) break;
        }
      }
      if (sims.length > 0) {
        similarMatches.push({ code, matches: sims });
      }
    }

    // Ordenar "no encontradas" para facilitar lectura rápida
    const missingSorted = [...missing].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));

    state.lastResults = {
      timestamp: new Date(),
      fileName: state.fileName,
      sheetName: state.activeSheet,
      categoryLabel: filterByCat ? state.selectedCategory : 'Todas las categorías',
      scope: state.scope,
      hasHiddenInFile,
      visibleCount: totalVisible,
      totalCount: entries.length,
      rawCount: parsed.rawCount,
      uniqueCount: parsed.unique.length,
      duplicates: parsed.duplicates,
      found,
      foundRowCount: found.reduce((acc, g) => acc + g.rows.length, 0),
      missing: missingSorted,
      hiddenMatches,
      otherCatMatches,
      similarMatches
    };

    renderResults();
    el.resultsCard.classList.remove('hidden');
    el.stickyCopyBar.classList.remove('hidden');
    el.resultsCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resetResults() {
    state.lastResults = null;
    el.resultsCard.classList.add('hidden');
    el.stickyCopyBar.classList.add('hidden');
  }

  /* =========================================================
   * Renderizado de resultados y pestañas
   * ========================================================= */
  function renderResults() {
    const res = state.lastResults;
    if (!res) return;

    const scopeLabel = res.hasHiddenInFile
      ? res.scope === 'visible'
        ? `solo visibles (${res.visibleCount} de ${res.totalCount})`
        : `todo el archivo (${res.totalCount} registros)`
      : `${res.totalCount} registros`;

    el.resultsContext.textContent = `${res.categoryLabel} · ${scopeLabel} · ${res.uniqueCount} códigos únicos buscados`;

    const alertsTotal =
      res.duplicates.length +
      res.hiddenMatches.length +
      res.otherCatMatches.length +
      res.similarMatches.length;

    el.statFoundCount.textContent = res.found.length;
    el.statFoundRows.textContent = `${res.foundRowCount} fila${res.foundRowCount === 1 ? '' : 's'}`;
    el.statMissingCount.textContent = res.missing.length;
    el.statMissingSub.textContent = res.missing.length === 1 ? 'única' : 'únicas';
    el.statAlertsCount.textContent = alertsTotal;
    el.statAlertsSub.textContent = alertsTotal === 0 ? 'todo limpio' : 'por revisar';

    el.tabCountFound.textContent = res.found.length;
    el.tabCountMissing.textContent = res.missing.length;
    el.tabCountAlerts.textContent = alertsTotal;

    renderTabContent();
    el.whatsappPreview.textContent = buildWhatsappMessage();
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isAct = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    el.tabPanelFound.classList.toggle('hidden', tabName !== 'found');
    el.tabPanelMissing.classList.toggle('hidden', tabName !== 'missing');
    el.tabPanelAlerts.classList.toggle('hidden', tabName !== 'alerts');
    el.resultFilterRow.classList.toggle('hidden', tabName === 'alerts');
  }

  function renderTabContent() {
    const res = state.lastResults;
    if (!res) return;
    const q = cleanCodeForCompare(el.resultFilterInput.value);

    // 1. Encontradas
    const foundFiltered = q
      ? res.found.filter((g) => g.code.includes(q) || g.rows.some((r) => cleanCodeForCompare(r.ean).includes(q)))
      : res.found;

    if (foundFiltered.length === 0) {
      el.tabPanelFound.innerHTML = `<div class="empty-tab">${
        res.found.length === 0
          ? 'Ninguna referencia de tu lista apareció en esta categoría.'
          : 'Sin coincidencias para ese filtro.'
      }</div>`;
    } else {
      el.tabPanelFound.innerHTML = `<div class="result-list">${foundFiltered
        .map((group) => {
          const rowsHtml = group.rows
            .map((r) => {
              const metaParts = [];
              if (r.line) metaParts.push(r.line);
              if (r.subline) metaParts.push(r.subline);
              const metaLine = metaParts.join(' / ');
              const subParts = [];
              if (r.ean) subParts.push(`EAN: ${r.ean}`);
              if (r.cat && res.categoryLabel === 'Todas las categorías') subParts.push(r.cat);
              const hiddenBadge = r.hidden ? '<span class="badge badge-amber">Oculta</span>' : '';
              return `
                <div class="variant-row">
                  <div class="variant-main">
                    <span class="variant-line tabular">Fila ${r.excelRow} ${hiddenBadge}${metaLine ? ` · ${escapeHtml(metaLine)}` : ''}</span>
                    ${subParts.length ? `<span class="variant-sub tabular">${escapeHtml(subParts.join(' · '))}</span>` : ''}
                  </div>
                  ${r.discount ? `<span class="discount-pill tabular">${escapeHtml(r.discount)}</span>` : ''}
                </div>
              `;
            })
            .join('');

          const countBadge =
            group.rows.length > 1
              ? `<span class="badge badge-neutral">${group.rows.length} filas</span>`
              : '';

          return `
            <article class="ref-card">
              <div class="ref-card-head">
                <span class="ref-code tabular">${escapeHtml(group.code)}</span>
                <div class="badges">${countBadge}<span class="badge badge-found">Encontrada</span></div>
              </div>
              ${rowsHtml}
            </article>
          `;
        })
        .join('')}</div>`;
    }

    // 2. No encontradas
    const flaggedSet = new Set([
      ...res.hiddenMatches.map((x) => x.code),
      ...res.otherCatMatches.map((x) => x.code),
      ...res.similarMatches.map((x) => x.code)
    ]);

    const missingFiltered = q ? res.missing.filter((c) => c.includes(q)) : res.missing;
    if (missingFiltered.length === 0) {
      el.tabPanelMissing.innerHTML = `<div class="empty-tab">${
        res.missing.length === 0 ? 'Todas las referencias de tu lista fueron encontradas.' : 'Sin coincidencias para ese filtro.'
      }</div>`;
    } else {
      el.tabPanelMissing.innerHTML = `
        <div class="chips-wrap">
          ${missingFiltered
            .map((code) => {
              const flagged = flaggedSet.has(code);
              return `<span class="code-chip tabular ${flagged ? 'has-note' : ''}" title="${
                flagged ? 'Revisa la pestaña Alertas' : 'No encontrada'
              }">${escapeHtml(code)}${flagged ? ' ⚠️' : ''}</span>`;
            })
            .join('')}
        </div>
        ${
          res.missing.some((c) => flaggedSet.has(c))
            ? '<p class="muted-small" style="margin-top:10px">Los códigos marcados con ⚠️ tienen una pista en la pestaña <strong>Alertas</strong> (fila oculta, otra categoría o código parecido).</p>'
            : ''
        }
      `;
    }

    // 3. Alertas
    const sections = [];

    if (res.hiddenMatches.length > 0) {
      const items = res.hiddenMatches.map((h) => {
        const desc = h.rows
          .map((r) => `fila ${r.excelRow}${r.discount ? ` – ${r.discount}` : ''}`)
          .join(', ');
        return `<li><strong class="tabular">${escapeHtml(h.code)}</strong> sí existe en <strong>${escapeHtml(res.categoryLabel)}</strong>, pero está oculta por filtro (${escapeHtml(desc)}).</li>`;
      });
      sections.push(`<div class="alert-section"><h3>Están en filas ocultas por filtro (${res.hiddenMatches.length})</h3><ul>${items.join('')}</ul></div>`);
    }

    if (res.otherCatMatches.length > 0) {
      const items = res.otherCatMatches.map((o) => {
        const desc = o.rows
          .map((r) => `fila ${r.excelRow} (${r.cat || 'sin cat.'}${r.discount ? ` – ${r.discount}` : ''}${r.hidden ? ', oculta' : ''})`)
          .join(', ');
        return `<li><strong class="tabular">${escapeHtml(o.code)}</strong> aparece en otra categoría: ${escapeHtml(desc)}.</li>`;
      });
      sections.push(`<div class="alert-section"><h3>Coincidencias en otra categoría (${res.otherCatMatches.length})</h3><ul>${items.join('')}</ul></div>`);
    }

    if (res.similarMatches.length > 0) {
      const items = res.similarMatches.map((s) => {
        const desc = s.matches
          .map((m) => {
            const first = m.rows[0];
            const extra = m.rows.length > 1 ? ` +${m.rows.length - 1} filas` : '';
            return `<strong class="tabular">${escapeHtml(m.fileCode)}</strong> (fila ${first.excelRow}${first.cat ? `, ${escapeHtml(first.cat)}` : ''}${first.discount ? ` – ${escapeHtml(first.discount)}` : ''}${first.hidden ? ', oculta' : ''}${extra})`;
          })
          .join('; ');
        return `<li><strong class="tabular">${escapeHtml(s.code)}</strong> ≈ ${desc}.</li>`;
      });
      sections.push(`<div class="alert-section"><h3>Referencias parecidas a 1 dígito (${res.similarMatches.length})</h3><ul>${items.join('')}</ul></div>`);
    }

    if (res.duplicates.length > 0) {
      const items = res.duplicates.map(
        (d) => `<li><strong class="tabular">${escapeHtml(d.code)}</strong> llegó repetida <strong>${d.count} veces</strong> en la lista (se contó solo una vez).</li>`
      );
      sections.push(`<div class="alert-section"><h3>Duplicadas en tu lista (${res.duplicates.length})</h3><ul>${items.join('')}</ul></div>`);
    }

    if (sections.length === 0) {
      el.tabPanelAlerts.innerHTML = `<div class="empty-tab">Sin alertas: no hay duplicados, filas ocultas coincidentes ni códigos parecidos.</div>`;
    } else {
      el.tabPanelAlerts.innerHTML = sections.join('');
    }

    switchTab(state.activeTab);
  }

  /* =========================================================
   * Generación de texto para WhatsApp y descarga Excel
   * ========================================================= */
  function buildWhatsappMessage() {
    const res = state.lastResults;
    if (!res) return '';

    const incDetails = el.optIncludeDetails.checked;
    const incEan = el.optIncludeEan.checked;
    const incLine = el.optIncludeLine.checked;
    const incAlerts = el.optIncludeAlerts.checked;

    const lines = [];
    lines.push(`Ya revisé el inventario (${res.categoryLabel}):`);
    lines.push('');

    // Encontradas
    if (res.found.length === 0) {
      lines.push('✅ Sí están (0 referencias)');
    } else {
      lines.push(`✅ Sí están (${res.found.length} referencia${res.found.length === 1 ? '' : 's'}):`);
      for (const g of res.found) {
        if (!incDetails && !incEan && !incLine) {
          lines.push(`- ${g.code}`);
          continue;
        }
        const rowDescriptions = g.rows.map((r) => {
          const bits = [];
          if (incDetails) {
            bits.push(`fila ${r.excelRow}${r.discount ? ` – ${r.discount}` : ''}${r.hidden ? ' (oculta)' : ''}`);
          }
          if (incLine) {
            const ln = [r.line, r.subline].filter(Boolean).join(' / ');
            if (ln) bits.push(ln);
          }
          if (incEan && r.ean) {
            bits.push(`EAN ${r.ean}`);
          }
          return bits.join(' · ');
        });
        const joined =
          rowDescriptions.length > 1
            ? `filas: ${rowDescriptions.map((d) => d.replace(/^fila\s+/, '')).join(' | ')}`
            : rowDescriptions[0];
        lines.push(`- ${g.code} (${joined})`);
      }
    }

    lines.push('');

    // No encontradas
    if (res.missing.length === 0) {
      lines.push('❌ No aparecen: ninguna.');
    } else {
      lines.push(`❌ No aparecen (${res.missing.length} referencia${res.missing.length === 1 ? '' : 's'}):`);
      lines.push(res.missing.join(', '));
    }

    // Alertas
    if (incAlerts) {
      const notes = [];
      if (res.duplicates.length > 0) {
        const dStr = res.duplicates.map((d) => `${d.code} (×${d.count})`).join(', ');
        notes.push(`- En la lista llegó repetida: ${dStr} (son ${res.uniqueCount} únicas, no ${res.rawCount}).`);
      }
      if (res.hiddenMatches.length > 0) {
        const hStr = res.hiddenMatches
          .map((h) => `${h.code} (${h.rows.map((r) => `fila ${r.excelRow}${r.discount ? ` – ${r.discount}` : ''}`).join(', ')})`)
          .join('; ');
        notes.push(`- Están ocultas por filtro: ${hStr}.`);
      }
      if (res.otherCatMatches.length > 0) {
        const oStr = res.otherCatMatches
          .map((o) => `${o.code} en ${o.rows.map((r) => `${r.cat || 'otra'} (fila ${r.excelRow})`).join(', ')}`)
          .join('; ');
        notes.push(`- Aparecen en otra categoría: ${oStr}.`);
      }
      if (res.similarMatches.length > 0) {
        const sStr = res.similarMatches
          .map((s) => {
            const m = s.matches[0];
            const first = m.rows[0];
            return `${s.code} ≈ ${m.fileCode} (fila ${first.excelRow}${first.cat ? `, ${first.cat}` : ''})`;
          })
          .join('; ');
        notes.push(`- Parecidas (distinto dígito): ${sStr}.`);
      }
      if (res.hasHiddenInFile && res.scope === 'visible') {
        notes.push(`- El Excel tiene filtro activo (${res.visibleCount} visibles de ${res.totalCount} registros).`);
      }

      if (notes.length > 0) {
        lines.push('');
        lines.push('Ojo:');
        lines.push(...notes);
      }
    }

    return lines.join('\n');
  }

  async function copyWhatsapp() {
    const text = buildWhatsappMessage();
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Fallback');
      }
      showToast('Mensaje copiado para WhatsApp');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast('Mensaje copiado para WhatsApp');
      } catch (err) {
        showToast('No se pudo copiar automáticamente. Abre "Opciones" y copia el texto.');
      }
      document.body.removeChild(ta);
    }
  }

  function exportResults() {
    const res = state.lastResults;
    if (!res) return;

    const foundRows = [];
    for (const g of res.found) {
      for (const r of g.rows) {
        foundRows.push({
          Referencia: g.code,
          'Fila Excel': r.excelRow,
          Descuento: r.discount,
          'Código largo (EAN)': r.ean,
          Categoría: r.cat,
          'Línea / Marca': r.line,
          Sublínea: r.subline,
          'Oculta por filtro': r.hidden ? 'Sí' : 'No'
        });
      }
    }

    const missingRows = res.missing.map((code) => ({
      Referencia: code,
      Estado: 'No aparece en el alcance seleccionado'
    }));

    const alertRows = [];
    for (const d of res.duplicates) {
      alertRows.push({ Tipo: 'Duplicada en lista', Referencia: d.code, Detalle: `Repetida ${d.count} veces` });
    }
    for (const h of res.hiddenMatches) {
      alertRows.push({
        Tipo: 'Oculta por filtro',
        Referencia: h.code,
        Detalle: h.rows.map((r) => `Fila ${r.excelRow}${r.discount ? ` (${r.discount})` : ''}`).join(', ')
      });
    }
    for (const o of res.otherCatMatches) {
      alertRows.push({
        Tipo: 'Otra categoría',
        Referencia: o.code,
        Detalle: o.rows.map((r) => `Fila ${r.excelRow} - ${r.cat}`).join(', ')
      });
    }
    for (const s of res.similarMatches) {
      alertRows.push({
        Tipo: 'Código parecido',
        Referencia: s.code,
        Detalle: s.matches
          .map((m) => `${m.fileCode} (fila ${m.rows[0].excelRow}${m.rows[0].cat ? `, ${m.rows[0].cat}` : ''})`)
          .join('; ')
      });
    }

    const dateStr = new Date().toISOString().slice(0, 10);
    if (typeof XLSX !== 'undefined') {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(foundRows.length ? foundRows : [{ Referencia: 'Sin coincidencias' }]),
        'Encontradas'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(missingRows.length ? missingRows : [{ Referencia: 'Ninguna faltante' }]),
        'No encontradas'
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(alertRows.length ? alertRows : [{ Tipo: 'Sin alertas' }]),
        'Alertas'
      );
      XLSX.writeFile(wb, `resultado_inventario_${dateStr}.xlsx`);
      showToast('Excel descargado');
    } else {
      // Fallback CSV si no cargó SheetJS
      const csvLines = ['Estado,Referencia,Fila,Descuento,EAN,Categoria'];
      for (const r of foundRows) {
        csvLines.push(`Encontrada,"${r.Referencia}",${r['Fila Excel']},"${r.Descuento}","${r['Código largo (EAN)']}","${r['Categoría']}"`);
      }
      for (const m of missingRows) {
        csvLines.push(`No encontrada,"${m.Referencia}",,,,`);
      }
      const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resultado_inventario_${dateStr}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('CSV descargado');
    }
  }

  /* =========================================================
   * Modal de ajuste de columnas
   * ========================================================= */
  function buildColumnOptions(selectedIndex, allowNone) {
    const sheet = getActiveSheet();
    if (!sheet) return '';
    const headerRow = state.hasHeader && state.headerRowIndex >= 0 ? sheet.rows[state.headerRowIndex] : null;
    const sampleRowIdx = state.hasHeader ? state.headerRowIndex + 1 : 0;
    const sampleRow = sheet.rows[sampleRowIdx] || [];

    const opts = [];
    if (allowNone) {
      opts.push(`<option value="-1" ${selectedIndex === -1 ? 'selected' : ''}>— No usar —</option>`);
    }
    for (let c = 0; c < sheet.colCount; c++) {
      const letter = colToLetter(c);
      const head = headerRow && headerRow[c] ? headerRow[c] : '';
      const sample = sampleRow[c] ? String(sampleRow[c]).slice(0, 22) : '';
      const label = head
        ? `Col. ${letter} — ${head}${sample ? ` (ej. ${sample})` : ''}`
        : `Col. ${letter}${sample ? ` — ej. "${sample}"` : ''}`;
      opts.push(`<option value="${c}" ${c === selectedIndex ? 'selected' : ''}>${escapeHtml(label)}</option>`);
    }
    return opts.join('');
  }

  function renderPreviewTable() {
    const sheet = getActiveSheet();
    if (!sheet) return;
    const maxCols = Math.min(sheet.colCount, 10);
    const startIdx = state.hasHeader ? state.headerRowIndex + 1 : 0;
    const headerRow = state.hasHeader && state.headerRowIndex >= 0 ? sheet.rows[state.headerRowIndex] : null;

    let thead = '<thead><tr><th>Fila</th>';
    for (let c = 0; c < maxCols; c++) {
      const lbl = headerRow && headerRow[c] ? `${colToLetter(c)} (${headerRow[c]})` : `Col. ${colToLetter(c)}`;
      thead += `<th>${escapeHtml(lbl.slice(0, 18))}</th>`;
    }
    thead += '</tr></thead>';

    let tbody = '<tbody>';
    const endIdx = Math.min(startIdx + 4, sheet.rows.length);
    for (let i = startIdx; i < endIdx; i++) {
      tbody += `<tr><td><strong>${sheet.rowNumbers[i] || i + 1}</strong></td>`;
      for (let c = 0; c < maxCols; c++) {
        tbody += `<td>${escapeHtml(String(sheet.rows[i][c] || '').slice(0, 18))}</td>`;
      }
      tbody += '</tr>';
    }
    tbody += '</tbody>';
    el.previewTable.innerHTML = thead + tbody;
  }

  function openSettingsModal() {
    if (!getActiveSheet()) return;
    el.chkHasHeader.checked = state.hasHeader;
    el.mapRefCol.innerHTML = buildColumnOptions(state.mapping.refCol, false);
    el.mapCatCol.innerHTML = buildColumnOptions(state.mapping.catCol, true);
    el.mapDiscountCol.innerHTML = buildColumnOptions(state.mapping.discountCol, true);
    el.mapEanCol.innerHTML = buildColumnOptions(state.mapping.eanCol, true);
    el.mapLineCol.innerHTML = buildColumnOptions(state.mapping.lineCol, true);
    el.mapSublineCol.innerHTML = buildColumnOptions(state.mapping.sublineCol, true);
    renderPreviewTable();
    el.settingsModal.classList.remove('hidden');
  }

  function closeSettingsModal() {
    el.settingsModal.classList.add('hidden');
  }

  function saveSettingsFromModal() {
    state.hasHeader = el.chkHasHeader.checked;
    if (state.hasHeader && state.headerRowIndex < 0) state.headerRowIndex = 0;
    state.mapping = {
      refCol: Number(el.mapRefCol.value),
      catCol: Number(el.mapCatCol.value),
      discountCol: Number(el.mapDiscountCol.value),
      eanCol: Number(el.mapEanCol.value),
      lineCol: Number(el.mapLineCol.value),
      sublineCol: Number(el.mapSublineCol.value)
    };
    state.categoryTouchedManually = false;
    closeSettingsModal();
    renderFileUI();
    saveStateToDB();
    if (state.lastResults) runSearch();
    showToast('Columnas actualizadas');
  }

  /* =========================================================
   * Eventos UI
   * ========================================================= */
  function bindEvents() {
    el.fileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleFileUpload(file);
      e.target.value = '';
    });

    el.fileInputReplace.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleFileUpload(file);
      e.target.value = '';
    });

    // Drag & drop
    ['dragenter', 'dragover'].forEach((evt) => {
      el.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      el.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropzone.classList.remove('dragover');
      });
    });
    el.dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFileUpload(file);
    });

    el.btnLoadSample.addEventListener('click', loadSampleData);

    el.btnRemoveFile.addEventListener('click', () => {
      state.fileName = '';
      state.isSample = false;
      state.sheets = {};
      state.sheetOrder = [];
      state.activeSheet = '';
      state.categoryTouchedManually = false;
      resetResults();
      clearStateFromDB();
      renderFileUI();
      showToast('Archivo quitado');
    });

    el.sheetSelect.addEventListener('change', () => {
      state.activeSheet = el.sheetSelect.value;
      applySheetDetection(state.activeSheet);
      resetResults();
      renderFileUI();
      saveStateToDB();
    });

    el.codesInput.addEventListener('input', updateInputParsePreview);

    el.btnClearInput.addEventListener('click', () => {
      el.codesInput.value = '';
      el.suggestedCatBadge.classList.add('hidden');
      updateInputParsePreview();
      el.codesInput.focus();
    });

    el.categorySelect.addEventListener('change', () => {
      state.selectedCategory = el.categorySelect.value;
      state.categoryTouchedManually = true;
      el.suggestedCatBadge.classList.add('hidden');
      saveStateToDB();
    });

    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scope = btn.dataset.scope;
        document.querySelectorAll('.seg-btn').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-checked', String(active));
        });
        saveStateToDB();
        if (state.lastResults) runSearch();
      });
    });

    el.chkAllowAlpha.addEventListener('change', () => {
      state.allowAlpha = el.chkAllowAlpha.checked;
      updateInputParsePreview();
      saveStateToDB();
    });

    el.btnSearch.addEventListener('click', runSearch);

    el.btnNewSearch.addEventListener('click', () => {
      el.codesInput.value = '';
      el.resultFilterInput.value = '';
      resetResults();
      updateInputParsePreview();
      el.codesInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.codesInput.focus();
    });

    // Pestañas y tarjetas resumen
    document.querySelectorAll('.tab-btn, .stat-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        if (tab) switchTab(tab);
      });
    });

    el.resultFilterInput.addEventListener('input', renderTabContent);

    [el.optIncludeDetails, el.optIncludeEan, el.optIncludeLine, el.optIncludeAlerts].forEach((chk) => {
      chk.addEventListener('change', () => {
        el.whatsappPreview.textContent = buildWhatsappMessage();
      });
    });

    el.btnCopyWhatsapp.addEventListener('click', copyWhatsapp);
    el.btnCopySticky.addEventListener('click', copyWhatsapp);
    el.btnExportExcel.addEventListener('click', exportResults);

    // Ajustes de columnas
    el.btnOpenSettings.addEventListener('click', openSettingsModal);
    el.btnAdjustColumnsInline.addEventListener('click', openSettingsModal);
    el.btnCloseSettings.addEventListener('click', closeSettingsModal);
    el.btnSaveSettings.addEventListener('click', saveSettingsFromModal);
    el.chkHasHeader.addEventListener('change', () => {
      const prev = state.hasHeader;
      state.hasHeader = el.chkHasHeader.checked;
      if (state.hasHeader && state.headerRowIndex < 0) state.headerRowIndex = 0;
      el.mapRefCol.innerHTML = buildColumnOptions(Number(el.mapRefCol.value), false);
      el.mapCatCol.innerHTML = buildColumnOptions(Number(el.mapCatCol.value), true);
      el.mapDiscountCol.innerHTML = buildColumnOptions(Number(el.mapDiscountCol.value), true);
      el.mapEanCol.innerHTML = buildColumnOptions(Number(el.mapEanCol.value), true);
      el.mapLineCol.innerHTML = buildColumnOptions(Number(el.mapLineCol.value), true);
      el.mapSublineCol.innerHTML = buildColumnOptions(Number(el.mapSublineCol.value), true);
      renderPreviewTable();
      state.hasHeader = prev; // Solo confirmar al pulsar "Guardar"
    });
    el.settingsModal.addEventListener('click', (e) => {
      if (e.target === el.settingsModal) closeSettingsModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.settingsModal.classList.contains('hidden')) {
        closeSettingsModal();
      }
    });
  }

  /* =========================================================
   * Inicialización
   * ========================================================= */
  async function init() {
    bindEvents();
    const saved = await loadStateFromDB();
    if (saved && saved.sheets && saved.activeSheet && saved.sheets[saved.activeSheet]) {
      state.fileName = saved.fileName || 'inventario.xlsx';
      state.sheets = saved.sheets;
      state.sheetOrder = saved.sheetOrder || Object.keys(saved.sheets);
      state.activeSheet = saved.activeSheet;
      state.hasHeader = Boolean(saved.hasHeader);
      state.headerRowIndex = typeof saved.headerRowIndex === 'number' ? saved.headerRowIndex : -1;
      state.mapping = saved.mapping || state.mapping;
      state.selectedCategory = saved.selectedCategory || '__ALL__';
      state.scope = saved.scope || 'visible';
      state.allowAlpha = Boolean(saved.allowAlpha);
      el.chkAllowAlpha.checked = state.allowAlpha;
      renderFileUI();
    } else {
      renderFileUI();
    }
    updateInputParsePreview();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
