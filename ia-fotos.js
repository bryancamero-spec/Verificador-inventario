(() => {
  "use strict";

  const STORAGE_KEY_CFG = "verificador_ia_config_v1";
  const MAX_IMAGES = 6;
  const MAX_DIM = 1600;
  const JPEG_QUALITY = 0.82;

  const state = {
    photos: [], // { id, name, mimeType, base64, dataUrl, bytes }
    mode: "extract", // "extract" | "free"
    rows: [],
    extractMeta: {
      resumen: "",
      filtro_detectado: false,
      detalle_filtro: "",
      advertencias: [],
      model: "",
    },
    cross: null,
    activeCrossTab: "found",
    freeText: "",
    freeModel: "",
  };

  const el = {
    btnToggleConfig: document.getElementById("btnToggleConfig"),
    configPanel: document.getElementById("configPanel"),
    connBadge: document.getElementById("connBadge"),
    workerUrl: document.getElementById("workerUrl"),
    appPin: document.getElementById("appPin"),
    modelSelect: document.getElementById("modelSelect"),
    rememberPin: document.getElementById("rememberPin"),
    btnSaveConfig: document.getElementById("btnSaveConfig"),
    btnTestConn: document.getElementById("btnTestConn"),
    btnForgetPin: document.getElementById("btnForgetPin"),
    configStatus: document.getElementById("configStatus"),

    photoCounter: document.getElementById("photoCounter"),
    cameraInput: document.getElementById("cameraInput"),
    galleryInput: document.getElementById("galleryInput"),
    btnClearPhotos: document.getElementById("btnClearPhotos"),
    photoPreviewGrid: document.getElementById("photoPreviewGrid"),
    photoHint: document.getElementById("photoHint"),

    modeExtract: document.getElementById("modeExtract"),
    modeFree: document.getElementById("modeFree"),
    modeDescription: document.getElementById("modeDescription"),
    orderInput: document.getElementById("orderInput"),
    btnAnalyze: document.getElementById("btnAnalyze"),
    btnLoadDemo: document.getElementById("btnLoadDemo"),
    analyzeStatus: document.getElementById("analyzeStatus"),
    rateLimitBox: document.getElementById("rateLimitBox"),
    rateLimitMsg: document.getElementById("rateLimitMsg"),
    btnRetryLite: document.getElementById("btnRetryLite"),

    extractResultCard: document.getElementById("extractResultCard"),
    resultModelBadge: document.getElementById("resultModelBadge"),
    rowCountBadge: document.getElementById("rowCountBadge"),
    extractSummary: document.getElementById("extractSummary"),
    filterAlert: document.getElementById("filterAlert"),
    doubtAlert: document.getElementById("doubtAlert"),
    warningsList: document.getElementById("warningsList"),
    btnAddRow: document.getElementById("btnAddRow"),
    btnExportCsv: document.getElementById("btnExportCsv"),
    btnCopyTableText: document.getElementById("btnCopyTableText"),
    extractTableBody: document.getElementById("extractTableBody"),

    crossCheckCard: document.getElementById("crossCheckCard"),
    whatsappListInput: document.getElementById("whatsappListInput"),
    btnRunCross: document.getElementById("btnRunCross"),
    btnLoadDemoList: document.getElementById("btnLoadDemoList"),
    crossResultsWrap: document.getElementById("crossResultsWrap"),
    crossAlerts: document.getElementById("crossAlerts"),
    countFound: document.getElementById("countFound"),
    countMissing: document.getElementById("countMissing"),
    countReview: document.getElementById("countReview"),
    crossTabContent: document.getElementById("crossTabContent"),
    btnCopyCrossWa: document.getElementById("btnCopyCrossWa"),
    copyFeedback: document.getElementById("copyFeedback"),

    freeResultCard: document.getElementById("freeResultCard"),
    freeModelBadge: document.getElementById("freeModelBadge"),
    freeWarningBanner: document.getElementById("freeWarningBanner"),
    freeResultText: document.getElementById("freeResultText"),
    btnCopyFree: document.getElementById("btnCopyFree"),
    freeCopyFeedback: document.getElementById("freeCopyFeedback"),
  };

  function setStatus(node, text, type = "info") {
    node.textContent = text || "";
    node.className = "status-msg";
    if (text) {
      if (type === "ok") node.classList.add("status-ok");
      else if (type === "err") node.classList.add("status-err");
      else node.classList.add("status-info");
    }
  }

  function normalizeWorkerUrl(raw) {
    const clean = String(raw || "").trim().replace(/\/+$/, "");
    if (!clean) return "";
    try {
      const u = new URL(clean);
      const isLocal = u.hostname === "localhost" || u.hostname === "127.0.0.1";
      if (u.protocol === "https:" || (isLocal && u.protocol === "http:")) {
        return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
      }
    } catch {
      return "";
    }
    return "";
  }

  function loadConfig() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY_CFG) || "{}") || {};
    } catch {
      saved = {};
    }

    // Permitir prellenar solo la URL (NUNCA el PIN) desde ?worker=
    const params = new URLSearchParams(window.location.search);
    const paramWorker = normalizeWorkerUrl(params.get("worker") || "");
    if (paramWorker) {
      saved.workerUrl = paramWorker;
    }

    el.workerUrl.value = saved.workerUrl || "";
    el.modelSelect.value =
      saved.model === "gemini-3.5-flash-lite"
        ? "gemini-3.5-flash-lite"
        : "gemini-3.8-flash";
    el.rememberPin.checked = saved.rememberPin !== false;
    el.appPin.value = saved.pin || "";

    if (!el.workerUrl.value || !el.appPin.value) {
      el.configPanel.classList.remove("hidden");
      el.btnToggleConfig.setAttribute("aria-expanded", "true");
      el.connBadge.textContent = "Falta configurar";
      el.connBadge.className = "badge badge-warn";
    } else {
      el.connBadge.textContent = "Guardado";
      el.connBadge.className = "badge badge-ok";
    }
  }

  function saveConfig(showMsg = true) {
    const workerUrl = normalizeWorkerUrl(el.workerUrl.value);
    if (!workerUrl) {
      setStatus(
        el.configStatus,
        "Escribe una URL válida que empiece por https:// (tu Cloudflare Worker).",
        "err"
      );
      return false;
    }
    el.workerUrl.value = workerUrl;

    const payload = {
      workerUrl,
      model: el.modelSelect.value,
      rememberPin: el.rememberPin.checked,
      pin: el.rememberPin.checked ? el.appPin.value.trim() : "",
    };
    try {
      localStorage.setItem(STORAGE_KEY_CFG, JSON.stringify(payload));
    } catch {
      // Si el navegador bloquea storage, seguimos en memoria
    }

    el.connBadge.textContent = el.appPin.value.trim() ? "Listo" : "Falta PIN";
    el.connBadge.className = el.appPin.value.trim()
      ? "badge badge-ok"
      : "badge badge-warn";

    if (showMsg) {
      setStatus(el.configStatus, "Configuración guardada en este dispositivo.", "ok");
    }
    return true;
  }

  async function testConnection() {
    if (!saveConfig(false)) return;
    const url = normalizeWorkerUrl(el.workerUrl.value);
    const pin = el.appPin.value.trim();
    if (!pin) {
      setStatus(el.configStatus, "Escribe primero el PIN de acceso.", "err");
      return;
    }

    el.btnTestConn.disabled = true;
    setStatus(el.configStatus, "Verificando conexión y PIN...", "info");
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-App-Pin": pin,
        },
        body: JSON.stringify({ action: "ping" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        el.connBadge.textContent = "Error";
        el.connBadge.className = "badge badge-danger";
        setStatus(
          el.configStatus,
          data.error || `Error ${res.status} al conectar con el Worker.`,
          "err"
        );
        return;
      }
      el.connBadge.textContent = "Conectado";
      el.connBadge.className = "badge badge-ok";
      setStatus(
        el.configStatus,
        data.message || "Conexión exitosa con Cloudflare Worker.",
        "ok"
      );
    } catch {
      el.connBadge.textContent = "Sin conexión";
      el.connBadge.className = "badge badge-danger";
      setStatus(
        el.configStatus,
        "No se pudo conectar. Revisa la URL del Worker y que estés en internet.",
        "err"
      );
    } finally {
      el.btnTestConn.disabled = false;
    }
  }

  function forgetPin() {
    el.appPin.value = "";
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_CFG) || "{}") || {};
      delete saved.pin;
      localStorage.setItem(STORAGE_KEY_CFG, JSON.stringify(saved));
    } catch {
      // noop
    }
    el.connBadge.textContent = "Falta PIN";
    el.connBadge.className = "badge badge-warn";
    setStatus(el.configStatus, "PIN borrado de este dispositivo.", "info");
  }

  // Compresión de imágenes en cliente
  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function estimateBase64Bytes(b64) {
    return Math.floor((b64.length * 3) / 4);
  }

  async function compressImage(file) {
    let bitmap = null;
    let imgFallback = null;
    let width = 0;
    let height = 0;

    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        width = bitmap.width;
        height = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      imgFallback = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("No se pudo leer la imagen."));
          img.src = reader.result;
        };
        reader.onerror = () => reject(new Error("Error leyendo el archivo."));
        reader.readAsDataURL(file);
      });
      width = imgFallback.naturalWidth || imgFallback.width;
      height = imgFallback.naturalHeight || imgFallback.height;
    }

    const scale = Math.min(1, MAX_DIM / Math.max(width, height, 1));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      bitmap.close();
    } else {
      ctx.drawImage(imgFallback, 0, 0, targetW, targetH);
    }

    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    const commaIdx = dataUrl.indexOf(",");
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : "";
    return {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name || "foto.jpg",
      mimeType: "image/jpeg",
      base64,
      dataUrl,
      bytes: estimateBase64Bytes(base64),
    };
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) =>
      String(f.type || "").startsWith("image/")
    );
    if (files.length === 0) return;

    const remaining = MAX_IMAGES - state.photos.length;
    if (remaining <= 0) {
      setStatus(el.analyzeStatus, `Ya tienes el máximo de ${MAX_IMAGES} fotos.`, "err");
      return;
    }

    const toProcess = files.slice(0, remaining);
    el.photoHint.textContent = `Comprimiendo ${toProcess.length} foto(s)...`;

    for (const file of toProcess) {
      try {
        const photo = await compressImage(file);
        state.photos.push(photo);
      } catch {
        setStatus(el.analyzeStatus, `No se pudo leer ${file.name}.`, "err");
      }
    }

    if (files.length > remaining) {
      setStatus(
        el.analyzeStatus,
        `Se agregaron ${remaining} foto(s) (límite de ${MAX_IMAGES} por consulta).`,
        "info"
      );
    }
    renderPhotos();
  }

  function renderPhotos() {
    el.photoPreviewGrid.textContent = "";
    const count = state.photos.length;
    el.photoCounter.textContent = `${count} / ${MAX_IMAGES} fotos`;
    el.photoCounter.className = count > 0 ? "badge badge-ok" : "badge badge-neutral";
    el.btnClearPhotos.classList.toggle("hidden", count === 0);

    let totalBytes = 0;
    for (const p of state.photos) {
      totalBytes += p.bytes;
      const tile = document.createElement("div");
      tile.className = "photo-tile";

      const img = document.createElement("img");
      img.src = p.dataUrl;
      img.alt = p.name;

      const meta = document.createElement("div");
      meta.className = "photo-meta";
      meta.textContent = formatBytes(p.bytes);

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "photo-remove";
      rm.setAttribute("aria-label", `Quitar ${p.name}`);
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        state.photos = state.photos.filter((x) => x.id !== p.id);
        renderPhotos();
      });

      tile.appendChild(img);
      tile.appendChild(meta);
      tile.appendChild(rm);
      el.photoPreviewGrid.appendChild(tile);
    }

    el.photoHint.textContent =
      count > 0
        ? `Peso total listo para enviar: ${formatBytes(totalBytes)}.`
        : "Toma o sube capturas nítidas y sin demasiado reflejo.";
  }

  function setMode(mode) {
    state.mode = mode === "free" ? "free" : "extract";
    const isExtract = state.mode === "extract";
    el.modeExtract.classList.toggle("active", isExtract);
    el.modeExtract.setAttribute("aria-selected", String(isExtract));
    el.modeFree.classList.toggle("active", !isExtract);
    el.modeFree.setAttribute("aria-selected", String(!isExtract));
    el.modeDescription.textContent = isExtract
      ? "Convierte las fotos en una tabla editable para corregir cualquier número borroso y cruzarla con tu lista de WhatsApp."
      : "Ideal para pedir resúmenes, conteos, listas de descuentos o respuestas redactadas a tu manera.";
  }

  async function analyzeWithAI(overrideModel) {
    el.rateLimitBox.classList.add("hidden");
    const url = normalizeWorkerUrl(el.workerUrl.value);
    const pin = el.appPin.value.trim();

    if (!url || !pin) {
      el.configPanel.classList.remove("hidden");
      el.btnToggleConfig.setAttribute("aria-expanded", "true");
      setStatus(
        el.analyzeStatus,
        "Primero configura la URL del Worker y el PIN en «Conexión».",
        "err"
      );
      return;
    }

    if (state.photos.length === 0) {
      setStatus(el.analyzeStatus, "Toma o sube al menos 1 foto primero.", "err");
      return;
    }

    const modelToUse = overrideModel || el.modelSelect.value;
    if (overrideModel) {
      el.modelSelect.value = overrideModel;
      saveConfig(false);
    }

    el.btnAnalyze.disabled = true;
    el.btnRetryLite.disabled = true;
    setStatus(
      el.analyzeStatus,
      `Analizando ${state.photos.length} foto(s) con ${modelToUse}...`,
      "info"
    );

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-App-Pin": pin,
        },
        body: JSON.stringify({
          action: "analyze",
          mode: state.mode,
          model: modelToUse,
          order: el.orderInput.value.trim(),
          images: state.photos.map((p) => ({
            mimeType: p.mimeType,
            data: p.base64,
          })),
        }),
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) {
          el.rateLimitMsg.textContent =
            payload.error ||
            "Se alcanzó el límite gratuito temporal de este modelo.";
          el.rateLimitBox.classList.remove("hidden");
          el.btnRetryLite.classList.toggle(
            "hidden",
            modelToUse === "gemini-3.5-flash-lite"
          );
        }
        setStatus(
          el.analyzeStatus,
          payload.error || `Error ${res.status} al analizar las fotos.`,
          "err"
        );
        return;
      }

      if (payload.mode === "extract" && payload.data) {
        state.rows = Array.isArray(payload.data.filas) ? payload.data.filas : [];
        state.extractMeta = {
          resumen: payload.data.resumen || "",
          filtro_detectado: Boolean(payload.data.filtro_detectado),
          detalle_filtro: payload.data.detalle_filtro || "",
          advertencias: Array.isArray(payload.data.advertencias)
            ? payload.data.advertencias
            : [],
          model: payload.model || modelToUse,
        };
        renderExtractResult();
        el.freeResultCard.classList.add("hidden");
        setStatus(
          el.analyzeStatus,
          `Listo: se leyeron ${state.rows.length} fila(s). Revisa las celdas en amarillo si las hay.`,
          "ok"
        );
        el.extractResultCard.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        state.freeText = payload.text || "";
        state.freeModel = payload.model || modelToUse;
        el.freeModelBadge.textContent = state.freeModel;
        el.freeResultText.textContent = state.freeText;
        if (payload.warning) {
          el.freeWarningBanner.textContent = payload.warning;
          el.freeWarningBanner.classList.remove("hidden");
        } else {
          el.freeWarningBanner.classList.add("hidden");
        }
        el.freeResultCard.classList.remove("hidden");
        el.extractResultCard.classList.add("hidden");
        el.crossCheckCard.classList.add("hidden");
        setStatus(el.analyzeStatus, "Análisis completado.", "ok");
        el.freeResultCard.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } catch {
      setStatus(
        el.analyzeStatus,
        "Error de red al conectar con el Worker. Verifica tu internet.",
        "err"
      );
    } finally {
      el.btnAnalyze.disabled = false;
      el.btnRetryLite.disabled = false;
    }
  }

  // Render tabla editable
  function renderExtractResult() {
    el.extractResultCard.classList.remove("hidden");
    el.crossCheckCard.classList.remove("hidden");
    el.resultModelBadge.textContent = state.extractMeta.model || "Ejemplo";
    el.extractSummary.textContent =
      state.extractMeta.resumen || "Tabla extraída lista para revisar y cruzar.";

    if (state.extractMeta.filtro_detectado) {
      el.filterAlert.textContent =
        "⚠ Posible filtro activo en Excel: " +
        (state.extractMeta.detalle_filtro ||
          "La foto podría no mostrar todas las filas del archivo.");
      el.filterAlert.classList.remove("hidden");
    } else {
      el.filterAlert.classList.add("hidden");
    }

    el.warningsList.textContent = "";
    if (state.extractMeta.advertencias.length > 0) {
      for (const w of state.extractMeta.advertencias) {
        const li = document.createElement("li");
        li.textContent = w;
        el.warningsList.appendChild(li);
      }
      el.warningsList.classList.remove("hidden");
    } else {
      el.warningsList.classList.add("hidden");
    }

    renderTableRows();
  }

  function renderTableRows() {
    el.extractTableBody.textContent = "";
    el.rowCountBadge.textContent = `${state.rows.length} fila(s)`;

    let doubtCount = 0;
    state.rows.forEach((row, idx) => {
      if (row.dudoso) doubtCount++;
      const tr = document.createElement("tr");
      if (row.dudoso) tr.className = "row-doubt";

      const cols = [
        { key: "fila_excel", cls: "col-small", placeholder: "#" },
        { key: "categoria", cls: "", placeholder: "Categoría" },
        { key: "codigo", cls: "col-wide", placeholder: "EAN / SKU" },
        { key: "referencia", cls: "col-wide", placeholder: "Referencia" },
        { key: "cantidad", cls: "col-small", placeholder: "0" },
        { key: "descuento", cls: "col-small", placeholder: "%" },
        { key: "nota", cls: "col-wide", placeholder: "Nota" },
      ];

      for (const c of cols) {
        const td = document.createElement("td");
        if (c.cls) td.className = c.cls;
        const input = document.createElement("input");
        input.type = "text";
        input.className = "cell-input";
        input.value = row[c.key] || "";
        input.placeholder = c.placeholder;
        input.addEventListener("input", (ev) => {
          state.rows[idx][c.key] = ev.target.value;
          if (c.key !== "nota" && state.rows[idx].dudoso) {
            state.rows[idx].dudoso = false;
            tr.classList.remove("row-doubt");
            updateDoubtBanner();
          }
        });
        td.appendChild(input);
        tr.appendChild(td);
      }

      const tdAct = document.createElement("td");
      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "btn-row-del";
      btnDel.textContent = "Quitar";
      btnDel.addEventListener("click", () => {
        state.rows.splice(idx, 1);
        renderTableRows();
      });
      tdAct.appendChild(btnDel);
      tr.appendChild(tdAct);

      el.extractTableBody.appendChild(tr);
    });

    updateDoubtBanner(doubtCount);
  }

  function updateDoubtBanner(preCount) {
    const doubts =
      typeof preCount === "number"
        ? preCount
        : state.rows.filter((r) => r.dudoso).length;
    if (doubts > 0) {
      el.doubtAlert.textContent = `⚠ Hay ${doubts} fila(s) marcada(s) en amarillo para revisar (posible reflejo o dígito borroso). Al editar una celda se quita la marca.`;
      el.doubtAlert.classList.remove("hidden");
    } else {
      el.doubtAlert.classList.add("hidden");
    }
  }

  // Exportar CSV seguro para Excel (UTF-8 con BOM)
  function csvCell(val) {
    let s = String(val ?? "");
    // Protección básica contra fórmulas maliciosas en Excel
    if (/^[=@\t\r]/.test(s) || /^\+[^\d]/.test(s)) {
      s = "'" + s;
    }
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    const headers = [
      "Fila Excel",
      "Categoria",
      "Codigo / EAN",
      "Referencia",
      "Cantidad",
      "Descuento",
      "Nota",
      "Dudoso",
    ];
    const lines = [headers.map(csvCell).join(",")];
    for (const r of state.rows) {
      lines.push(
        [
          r.fila_excel,
          r.categoria,
          r.codigo,
          r.referencia,
          r.cantidad,
          r.descuento,
          r.nota,
          r.dudoso ? "SI" : "NO",
        ]
          .map(csvCell)
          .join(",")
      );
    }
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `inventario-fotos-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function buildTableWhatsAppText() {
    const lines = ["*Inventario leído de fotos:*"];
    if (state.extractMeta.filtro_detectado) {
      lines.push(
        `⚠ _Filtro detectado en Excel:_ ${state.extractMeta.detalle_filtro || "posibles filas ocultas"}`
      );
    }
    lines.push("");
    for (const r of state.rows) {
      const parts = [];
      if (r.codigo) parts.push(r.codigo);
      if (r.referencia) parts.push(r.referencia);
      const qty = r.cantidad ? `Cant: ${r.cantidad}` : "";
      const disc = r.descuento ? `Desc: ${r.descuento}` : "";
      const tail = [qty, disc].filter(Boolean).join(" | ");
      const flag = r.dudoso ? " ⚠ revisar" : "";
      lines.push(`• ${parts.join(" - ") || "(sin código)"}${tail ? ` — ${tail}` : ""}${flag}`);
    }
    return lines.join("\n");
  }

  // Cruce local contra lista de WhatsApp
  function normCode(s) {
    return String(s || "")
      .toUpperCase()
      .replace(/[\s\-._/]+/g, "")
      .trim();
  }

  function stripLeadingZeros(s) {
    return s.replace(/^0+/, "") || s;
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const maxLen = Math.max(a.length, b.length);
    if (Math.abs(a.length - b.length) > 2 || maxLen > 32) return 99;
    const prev = new Array(b.length + 1);
    const curr = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      curr[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
    }
    return prev[b.length];
  }

  function runCrossCheck() {
    const rawLines = el.whatsappListInput.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (rawLines.length === 0) {
      setStatus(el.copyFeedback, "Pega al menos un código o referencia para cruzar.", "err");
      return;
    }

    // Indexar filas extraídas
    const rowEntries = state.rows.map((r, idx) => ({
      row: r,
      idx,
      nc: normCode(r.codigo),
      nr: normCode(r.referencia),
    }));

    // Detectar duplicados en la tabla extraída
    const excelCounts = new Map();
    for (const e of rowEntries) {
      const key = e.nc || e.nr;
      if (!key) continue;
      excelCounts.set(key, (excelCounts.get(key) || 0) + 1);
    }
    const excelDups = Array.from(excelCounts.entries())
      .filter(([, cnt]) => cnt > 1)
      .map(([k, cnt]) => `${k} (${cnt}x)`);

    // Detectar duplicados en la lista pegada
    const waSeen = new Map();
    const waDups = [];
    for (const line of rawLines) {
      const k = normCode(line);
      if (!k) continue;
      const c = (waSeen.get(k) || 0) + 1;
      waSeen.set(k, c);
      if (c === 2) waDups.push(line);
    }

    const found = [];
    const missing = [];
    const review = [];

    for (const line of rawLines) {
      const q = normCode(line);
      const qNoZero = stripLeadingZeros(q);

      // Coincidencia exacta por código o referencia (o sin ceros iniciales)
      const exactMatches = rowEntries.filter((e) => {
        const cMatch = e.nc && (e.nc === q || stripLeadingZeros(e.nc) === qNoZero);
        const rMatch = e.nr && (e.nr === q || stripLeadingZeros(e.nr) === qNoZero);
        return cMatch || rMatch;
      });

      if (exactMatches.length > 0) {
        const hasDoubt = exactMatches.some((m) => m.row.dudoso);
        const item = {
          query: line,
          matches: exactMatches.map((m) => m.row),
          reason:
            exactMatches.length > 1
              ? `Aparece ${exactMatches.length} veces en la tabla`
              : hasDoubt
              ? "Coincide, pero la IA marcó esta fila como dudosa (revisar dígito)"
              : "Coincidencia exacta",
        };
        if (hasDoubt || exactMatches.length > 1) {
          review.push(item);
        } else {
          found.push(item);
        }
        continue;
      }

      // Buscar parecidos (posible error OCR 0/O, 8/B, etc. o coincidencia parcial)
      let best = null;
      for (const e of rowEntries) {
        const candidates = [e.nc, e.nr].filter(Boolean);
        for (const cand of candidates) {
          const dist = levenshtein(q, cand);
          const partial = q.length >= 4 && cand.length >= 4 && (cand.includes(q) || q.includes(cand));
          if (dist > 0 && dist <= 2) {
            if (!best || dist < best.dist) {
              best = { row: e.row, dist, kind: "similar" };
            }
          } else if (partial && !best) {
            best = { row: e.row, dist: 3, kind: "partial" };
          }
        }
      }

      if (best) {
        review.push({
          query: line,
          matches: [best.row],
          reason:
            best.kind === "similar"
              ? `Código parecido (dif. ${best.dist} carácter/es) — verificar en la foto`
              : "Coincidencia parcial en código o referencia",
        });
      } else {
        missing.push({
          query: line,
          matches: [],
          reason: state.extractMeta.filtro_detectado
            ? "No visible (ojo: posible filtro activo en Excel)"
            : "No aparece en las fotos analizadas",
        });
      }
    }

    state.cross = { found, missing, review, excelDups, waDups };
    el.crossResultsWrap.classList.remove("hidden");
    el.countFound.textContent = String(found.length);
    el.countMissing.textContent = String(missing.length);
    el.countReview.textContent = String(review.length);

    el.crossAlerts.textContent = "";
    const addAlert = (text, kind = "warning") => {
      const div = document.createElement("div");
      div.className = `alert alert-${kind}`;
      div.textContent = text;
      el.crossAlerts.appendChild(div);
    };

    if (state.extractMeta.filtro_detectado) {
      addAlert(
        `Filtro detectado en Excel: ${state.extractMeta.detalle_filtro || "posibles filas ocultas"}. Un ítem "No encontrado" podría estar oculto.`,
        "danger"
      );
    }
    if (excelDups.length > 0) {
      addAlert(`Duplicados en las fotos leídas: ${excelDups.join(", ")}`);
    }
    if (waDups.length > 0) {
      addAlert(`Repetidos en tu lista pegada: ${waDups.join(", ")}`);
    }

    renderCrossTab(state.activeCrossTab);
    setStatus(el.copyFeedback, "Cruce completado.", "ok");
  }

  function renderCrossTab(tab) {
    state.activeCrossTab = tab;
    document.querySelectorAll(".res-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    el.crossTabContent.textContent = "";
    if (!state.cross) return;

    const list = state.cross[tab] || [];
    if (list.length === 0) {
      const empty = document.createElement("p");
      empty.className = "mini-note";
      empty.textContent = "Sin elementos en esta pestaña.";
      el.crossTabContent.appendChild(empty);
      return;
    }

    for (const item of list) {
      const card = document.createElement("div");
      card.className = `cross-item ${tab}`;

      const title = document.createElement("div");
      title.className = "cross-item-title";
      title.textContent = item.query;

      const detail = document.createElement("div");
      detail.className = "cross-item-detail";
      if (item.matches.length > 0) {
        const summary = item.matches
          .map((m) =>
            [
              m.codigo || "(sin cód.)",
              m.referencia,
              m.cantidad ? `Cant: ${m.cantidad}` : "",
              m.descuento ? `Desc: ${m.descuento}` : "",
            ]
              .filter(Boolean)
              .join(" · ")
          )
          .join(" / ");
        detail.textContent = `${item.reason} → ${summary}`;
      } else {
        detail.textContent = item.reason;
      }

      card.appendChild(title);
      card.appendChild(detail);
      el.crossTabContent.appendChild(card);
    }
  }

  function buildCrossWhatsAppText() {
    if (!state.cross) return "";
    const { found, missing, review, excelDups, waDups } = state.cross;
    const lines = ["*Resultado verificación por fotos*"];
    if (state.extractMeta.filtro_detectado) {
      lines.push(
        `⚠ _Ojo: se detectó posible filtro en Excel (${state.extractMeta.detalle_filtro || "filas ocultas"})._`
      );
    }
    lines.push("");
    lines.push(`✅ *Encontradas (${found.length}):*`);
    if (found.length === 0) lines.push("• Ninguna");
    for (const i of found) {
      const m = i.matches[0];
      const extra = [m?.cantidad ? `Cant: ${m.cantidad}` : "", m?.descuento ? `Desc: ${m.descuento}` : ""]
        .filter(Boolean)
        .join(" | ");
      lines.push(`• ${i.query}${extra ? ` — ${extra}` : ""}`);
    }

    lines.push("");
    lines.push(`❌ *No encontradas (${missing.length}):*`);
    if (missing.length === 0) lines.push("• Ninguna");
    for (const i of missing) {
      lines.push(`• ${i.query}`);
    }

    lines.push("");
    lines.push(`⚠ *Dudas / Parecidos (${review.length}):*`);
    if (review.length === 0) lines.push("• Ninguna");
    for (const i of review) {
      const m = i.matches[0];
      lines.push(
        `• ${i.query} → ${m ? m.codigo || m.referencia : ""} (${i.reason})`
      );
    }

    if (excelDups.length > 0 || waDups.length > 0) {
      lines.push("");
      if (excelDups.length > 0) lines.push(`📌 Duplicados en fotos: ${excelDups.join(", ")}`);
      if (waDups.length > 0) lines.push(`📌 Repetidos en lista: ${waDups.join(", ")}`);
    }
    return lines.join("\n");
  }

  async function copyText(text, feedbackEl) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus(feedbackEl, "Copiado. Ya puedes pegarlo en WhatsApp.", "ok");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      setStatus(feedbackEl, "Copiado. Ya puedes pegarlo en WhatsApp.", "ok");
    }
  }

  function loadDemoData() {
    state.extractMeta = {
      resumen:
        "Ejemplo ficticio de prueba: se leyeron 4 filas de la sección 23 - LEGGINS (sin gastar cuota de Gemini).",
      filtro_detectado: true,
      detalle_filtro: "En la barra inferior de ejemplo se lee '142 de 380 registros'.",
      advertencias: ["La fila 20 tiene un reflejo ligero en el último dígito del EAN."],
      model: "Modo ejemplo",
    };
    state.rows = [
      {
        fila_excel: "14",
        categoria: "23 - LEGGINS",
        codigo: "7701002003011",
        referencia: "LEG-BAS-NEG",
        cantidad: "18",
        descuento: "30%",
        nota: "",
        dudoso: false,
      },
      {
        fila_excel: "15",
        categoria: "23 - LEGGINS",
        codigo: "7701002003028",
        referencia: "LEG-DEP-AZU",
        cantidad: "6",
        descuento: "40%",
        nota: "",
        dudoso: false,
      },
      {
        fila_excel: "20",
        categoria: "23 - LEGGINS",
        codigo: "7701002003080",
        referencia: "LEG-TER-GRI",
        cantidad: "4",
        descuento: "20%",
        nota: "Confirmar si el último dígito es 0 u 8",
        dudoso: true,
      },
      {
        fila_excel: "21",
        categoria: "23 - LEGGINS",
        codigo: "7701002003011",
        referencia: "LEG-BAS-NEG",
        cantidad: "3",
        descuento: "30%",
        nota: "Duplicado de fila 14 en otra bodega",
        dudoso: false,
      },
    ];
    el.freeResultCard.classList.add("hidden");
    renderExtractResult();
    el.whatsappListInput.value =
      "7701002003028\n7701002003088\nLEG-BAS-NEG\n7709999999999";
    runCrossCheck();
    setStatus(
      el.analyzeStatus,
      "Ejemplo cargado (sin gastar IA). Prueba editar una celda amarilla o copiar para WhatsApp.",
      "ok"
    );
    el.extractResultCard.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Event listeners
  el.btnToggleConfig.addEventListener("click", () => {
    const isHidden = el.configPanel.classList.toggle("hidden");
    el.btnToggleConfig.setAttribute("aria-expanded", String(!isHidden));
  });
  el.btnSaveConfig.addEventListener("click", () => saveConfig(true));
  el.btnTestConn.addEventListener("click", testConnection);
  el.btnForgetPin.addEventListener("click", forgetPin);

  el.cameraInput.addEventListener("change", (e) => {
    handleFiles(e.target.files);
    e.target.value = "";
  });
  el.galleryInput.addEventListener("change", (e) => {
    handleFiles(e.target.files);
    e.target.value = "";
  });
  el.btnClearPhotos.addEventListener("click", () => {
    state.photos = [];
    renderPhotos();
  });

  el.modeExtract.addEventListener("click", () => setMode("extract"));
  el.modeFree.addEventListener("click", () => setMode("free"));

  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      el.orderInput.value = chip.dataset.order || "";
      el.orderInput.focus();
    });
  });

  el.btnAnalyze.addEventListener("click", () => analyzeWithAI());
  el.btnRetryLite.addEventListener("click", () =>
    analyzeWithAI("gemini-3.5-flash-lite")
  );
  el.btnLoadDemo.addEventListener("click", loadDemoData);

  el.btnAddRow.addEventListener("click", () => {
    state.rows.push({
      fila_excel: "",
      categoria: "",
      codigo: "",
      referencia: "",
      cantidad: "",
      descuento: "",
      nota: "",
      dudoso: false,
    });
    renderTableRows();
  });
  el.btnExportCsv.addEventListener("click", exportCsv);
  el.btnCopyTableText.addEventListener("click", () =>
    copyText(buildTableWhatsAppText(), el.copyFeedback)
  );

  el.btnRunCross.addEventListener("click", runCrossCheck);
  el.btnLoadDemoList.addEventListener("click", () => {
    el.whatsappListInput.value =
      "7701002003028\n7701002003088\nLEG-BAS-NEG\n7709999999999";
  });
  document.querySelectorAll(".res-tab").forEach((tab) => {
    tab.addEventListener("click", () => renderCrossTab(tab.dataset.tab));
  });
  el.btnCopyCrossWa.addEventListener("click", () =>
    copyText(buildCrossWhatsAppText(), el.copyFeedback)
  );
  el.btnCopyFree.addEventListener("click", () =>
    copyText(state.freeText, el.freeCopyFeedback)
  );

  loadConfig();
  renderPhotos();
})();
