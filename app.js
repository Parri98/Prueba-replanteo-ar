(() => {
  "use strict";

  const CRS = "EPSG:25830";
  const ZONE = 30;
  const HEMISPHERE = "N";
  const GRS80 = { a: 6378137.0, invF: 298.257222101 };
  const K0 = 0.9996;
  const CENTRAL_MERIDIAN = ((ZONE - 1) * 6 - 180 + 3) * Math.PI / 180;

  const state = {
    fileName: null,
    points: [],
    layers: new Map(),
    visibleLayers: new Set(),
    polylines: [],
    gps: null,
    gpsWatchId: null,
    cameraStream: null,
    heading: null,
    headingSource: null,
    headingOffset: 0,
    cameraActive: false,
    radius: 100,
    lastError: null
  };

  const el = (id) => document.getElementById(id);
  const els = {
    fileInput: el("fileInput"),
    crs: el("crs"),
    loadDemo: el("loadDemo"),
    projectSummary: el("projectSummary"),
    pointCount: el("pointCount"),
    layerCount: el("layerCount"),
    extentValue: el("extentValue"),
    perimeterValue: el("perimeterValue"),
    geometryControls: el("geometryControls"),
    closeMuExt: el("closeMuExt"),
    layerControls: el("layerControls"),
    layersList: el("layersList"),
    startGps: el("startGps"),
    stopGps: el("stopGps"),
    gpsPanel: el("gpsPanel"),
    nearbyList: el("nearbyList"),
    radius: el("radius"),
    radiusValue: el("radiusValue"),
    planCanvas: el("planCanvas"),
    startCamera: el("startCamera"),
    stopCamera: el("stopCamera"),
    video: el("video"),
    cameraPlaceholder: el("cameraPlaceholder"),
    cameraAccuracy: el("cameraAccuracy"),
    headingValue: el("headingValue"),
    markersLayer: el("markersLayer"),
    headingOffset: el("headingOffset"),
    offsetValue: el("offsetValue"),
    diagnostics: el("diagnostics")
  };

  function normalizeCode(code) {
    return (code || "SIN_CODIGO").trim().toUpperCase();
  }

  function parseTopoText(text) {
    const points = [];
    const errors = [];
    const lines = text.replace(/\r/g, "").split("\n");
    lines.forEach((raw, index) => {
      const line = raw.trim();
      if (!line || line.startsWith("#") || line.startsWith("//")) return;
      const tokens = line.split(/[,\s;]+/).filter(Boolean);
      if (tokens.length < 4) {
        errors.push(`Línea ${index + 1}: faltan campos.`);
        return;
      }
      const east = Number(tokens[1].replace(",", "."));
      const north = Number(tokens[2].replace(",", "."));
      const elevation = Number(tokens[3].replace(",", "."));
      if (![east, north, elevation].every(Number.isFinite)) {
        errors.push(`Línea ${index + 1}: coordenadas no numéricas.`);
        return;
      }
      const code = tokens.slice(4).join("_") || "SIN_CODIGO";
      const geo = utmToLatLon(east, north);
      points.push({
        id: String(tokens[0]),
        east, north, elevation,
        code,
        layer: normalizeCode(code),
        lat: geo.lat,
        lon: geo.lon
      });
    });
    return { points, errors };
  }


  function numericId(point) {
    const number = Number.parseInt(point.id, 10);
    return Number.isFinite(number) ? number : Number.MAX_SAFE_INTEGER;
  }

  function segmentLength(a, b) {
    return Math.hypot(b.east - a.east, b.north - a.north);
  }

  function buildProjectLinework() {
    state.polylines = [];
    const muExt = state.points
      .filter(point => point.layer === "MU_EXT" && numericId(point) >= 1 && numericId(point) <= 16)
      .sort((a, b) => numericId(a) - numericId(b));

    if (els.closeMuExt && els.closeMuExt.checked && muExt.length >= 3) {
      const closedPoints = [...muExt, muExt[0]];
      const length = closedPoints.slice(1).reduce(
        (total, point, index) => total + segmentLength(closedPoints[index], point), 0
      );
      state.polylines.push({
        id: "MU_EXT_PERIMETRO",
        label: "Muro exterior",
        layer: "MU_EXT",
        points: closedPoints,
        length,
        closed: true
      });
      els.perimeterValue.textContent = `${length.toFixed(1)} m`;
    } else {
      els.perimeterValue.textContent = "No dibujado";
    }
  }

  // Conversión local ETRS89 / UTM 30N (GRS80) -> latitud/longitud.
  // Adecuada para el prototipo EPSG:25830 sin depender de servicios externos.
  function utmToLatLon(easting, northing) {
    const a = GRS80.a;
    const f = 1 / GRS80.invF;
    const e2 = f * (2 - f);
    const ep2 = e2 / (1 - e2);
    const x = easting - 500000.0;
    const y = HEMISPHERE === "S" ? northing - 10000000.0 : northing;
    const m = y / K0;
    const mu = m / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

    const phi1 =
      mu +
      (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) +
      (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) +
      (151 * e1 ** 3 / 96) * Math.sin(6 * mu) +
      (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);

    const sinPhi1 = Math.sin(phi1);
    const cosPhi1 = Math.cos(phi1);
    const tanPhi1 = Math.tan(phi1);
    const n1 = a / Math.sqrt(1 - e2 * sinPhi1 ** 2);
    const r1 = a * (1 - e2) / Math.pow(1 - e2 * sinPhi1 ** 2, 1.5);
    const t1 = tanPhi1 ** 2;
    const c1 = ep2 * cosPhi1 ** 2;
    const d = x / (n1 * K0);

    const lat = phi1 - (n1 * tanPhi1 / r1) *
      (d ** 2 / 2 -
       (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * ep2) * d ** 4 / 24 +
       (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * ep2 - 3 * c1 ** 2) * d ** 6 / 720);

    const lon = CENTRAL_MERIDIAN +
      (d -
       (1 + 2 * t1 + c1) * d ** 3 / 6 +
       (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * ep2 + 24 * t1 ** 2) * d ** 5 / 120) / cosPhi1;

    return { lat: lat * 180 / Math.PI, lon: lon * 180 / Math.PI };
  }

  function latLonToUtm(latDeg, lonDeg) {
    const a = GRS80.a;
    const f = 1 / GRS80.invF;
    const e2 = f * (2 - f);
    const ep2 = e2 / (1 - e2);
    const lat = latDeg * Math.PI / 180;
    const lon = lonDeg * Math.PI / 180;
    const sinLat = Math.sin(lat);
    const cosLat = Math.cos(lat);
    const tanLat = Math.tan(lat);

    const n = a / Math.sqrt(1 - e2 * sinLat ** 2);
    const t = tanLat ** 2;
    const c = ep2 * cosLat ** 2;
    const aa = cosLat * (lon - CENTRAL_MERIDIAN);

    const m = a * (
      (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * lat -
      (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * lat) +
      (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * lat) -
      (35 * e2 ** 3 / 3072) * Math.sin(6 * lat)
    );

    const east = K0 * n * (
      aa + (1 - t + c) * aa ** 3 / 6 +
      (5 - 18 * t + t ** 2 + 72 * c - 58 * ep2) * aa ** 5 / 120
    ) + 500000;

    let north = K0 * (
      m + n * tanLat * (
        aa ** 2 / 2 +
        (5 - t + 9 * c + 4 * c ** 2) * aa ** 4 / 24 +
        (61 - 58 * t + t ** 2 + 600 * c - 330 * ep2) * aa ** 6 / 720
      )
    );
    if (latDeg < 0) north += 10000000;
    return { east, north };
  }

  function haversine(a, b) {
    const R = 6371008.8;
    const p1 = a.lat * Math.PI / 180;
    const p2 = b.lat * Math.PI / 180;
    const dLat = (b.lat - a.lat) * Math.PI / 180;
    const dLon = (b.lon - a.lon) * Math.PI / 180;
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function bearing(a, b) {
    const p1 = a.lat * Math.PI / 180;
    const p2 = b.lat * Math.PI / 180;
    const dLon = (b.lon - a.lon) * Math.PI / 180;
    const y = Math.sin(dLon) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) -
      Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function angularDifference(target, source) {
    return ((target - source + 540) % 360) - 180;
  }

  function visiblePoints() {
    return state.points.filter((point) => state.visibleLayers.has(point.layer));
  }

  function enrichedNearby() {
    if (!state.gps) return [];
    const here = { lat: state.gps.latitude, lon: state.gps.longitude };
    return visiblePoints()
      .map(point => ({
        ...point,
        distance: haversine(here, point),
        bearing: bearing(here, point)
      }))
      .sort((a, b) => a.distance - b.distance);
  }

  function setProject(points, fileName, errors = []) {
    state.points = points;
    state.fileName = fileName;
    state.layers = new Map();
    points.forEach((point) => {
      if (!state.layers.has(point.layer)) state.layers.set(point.layer, []);
      state.layers.get(point.layer).push(point);
    });
    state.visibleLayers = new Set(state.layers.keys());

    els.projectSummary.classList.remove("hidden");
    els.geometryControls.classList.remove("hidden");
    els.layerControls.classList.remove("hidden");
    els.pointCount.textContent = points.length;
    els.layerCount.textContent = state.layers.size;

    const east = points.map(p => p.east);
    const north = points.map(p => p.north);
    const width = Math.max(...east) - Math.min(...east);
    const height = Math.max(...north) - Math.min(...north);
    els.extentValue.textContent = `${width.toFixed(1)} × ${height.toFixed(1)} m`;

    buildProjectLinework();
    renderLayers();
    els.startGps.disabled = false;
    renderPlan();
    updateNearby();
    updateDiagnostics(errors);
  }

  function renderLayers() {
    els.layersList.innerHTML = "";
    Array.from(state.layers.entries()).sort(([a], [b]) => a.localeCompare(b)).forEach(([layer, points]) => {
      const row = document.createElement("div");
      row.className = "layer-toggle";
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = state.visibleLayers.has(layer);
      check.addEventListener("change", () => {
        if (check.checked) state.visibleLayers.add(layer);
        else state.visibleLayers.delete(layer);
        renderPlan();
        updateNearby();
        renderCameraMarkers();
      });
      label.append(check, document.createTextNode(layer));
      const count = document.createElement("span");
      count.className = "layer-count";
      count.textContent = `${points.length} puntos`;
      row.append(label, count);
      els.layersList.appendChild(row);
    });
  }

  function renderPlan() {
    const canvas = els.planCanvas;
    const ctx = canvas.getContext("2d");
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const cssWidth = Math.max(rect.width || 300, 300);
    const cssHeight = Math.max(Math.min(cssWidth * 0.7, 510), 215);
    canvas.width = cssWidth * dpr;
    canvas.height = cssHeight * dpr;
    canvas.style.height = `${cssHeight}px`;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = "#f8faf8";
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const points = visiblePoints();
    if (!points.length) {
      ctx.fillStyle = "#66766f";
      ctx.font = "14px system-ui";
      ctx.fillText("Carga puntos para visualizar el plano.", 18, 30);
      return;
    }

    const padding = 34;
    const east = points.map(p => p.east);
    const north = points.map(p => p.north);
    const minE = Math.min(...east);
    const maxE = Math.max(...east);
    const minN = Math.min(...north);
    const maxN = Math.max(...north);
    const width = Math.max(maxE - minE, 1);
    const height = Math.max(maxN - minN, 1);
    const scale = Math.min((cssWidth - padding * 2) / width, (cssHeight - padding * 2) / height);

    const toCanvas = (e, n) => ({
      x: padding + (e - minE) * scale,
      y: cssHeight - padding - (n - minN) * scale
    });

    ctx.strokeStyle = "#e4ebe7";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const yy = padding + i * (cssHeight - 2 * padding) / 4;
      ctx.beginPath(); ctx.moveTo(padding, yy); ctx.lineTo(cssWidth - padding, yy); ctx.stroke();
    }

    state.polylines
      .filter(line => state.visibleLayers.has(line.layer))
      .forEach((line) => {
        ctx.strokeStyle = "#20a267";
        ctx.lineWidth = 2.7;
        ctx.beginPath();
        line.points.forEach((p, index) => {
          const c = toCanvas(p.east, p.north);
          if (index === 0) ctx.moveTo(c.x, c.y);
          else ctx.lineTo(c.x, c.y);
        });
        ctx.stroke();
      });

    points.forEach((p) => {
      const c = toCanvas(p.east, p.north);
      ctx.fillStyle = p.layer === "MU_EXT" ? "#1c6e53" : "#bd532e";
      ctx.beginPath();
      ctx.arc(c.x, c.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#10241d";
      ctx.font = "11px system-ui";
      ctx.fillText(p.id, c.x + 6, c.y - 5);
    });

    if (state.gps) {
      const userUtm = latLonToUtm(state.gps.latitude, state.gps.longitude);
      const margin = Math.max(width, height) * 0.30 + 20;
      const nearBounds = userUtm.east >= minE - margin && userUtm.east <= maxE + margin &&
        userUtm.north >= minN - margin && userUtm.north <= maxN + margin;
      if (nearBounds) {
        const u = toCanvas(userUtm.east, userUtm.north);
        ctx.fillStyle = "#2476e8";
        ctx.beginPath(); ctx.arc(u.x, u.y, 7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(36,118,232,.35)";
        ctx.lineWidth = 2;
        const accuracyRadius = Math.max(8, Math.min(state.gps.accuracy * scale, 100));
        ctx.beginPath(); ctx.arc(u.x, u.y, accuracyRadius, 0, Math.PI * 2); ctx.stroke();
      }
    }

    ctx.fillStyle = "#66766f";
    ctx.font = "11px system-ui";
    ctx.fillText(`N ↑  ·  ${width.toFixed(1)} × ${height.toFixed(1)} m`, padding, cssHeight - 10);
  }

  function updateNearby() {
    if (!state.gps) {
      els.nearbyList.className = "nearby-list empty";
      els.nearbyList.textContent = "Sin posición disponible.";
      return;
    }
    const points = enrichedNearby().filter(p => p.distance <= state.radius).slice(0, 12);
    if (!points.length) {
      const nearest = enrichedNearby()[0];
      els.nearbyList.className = "nearby-list empty";
      els.nearbyList.textContent = nearest
        ? `No hay puntos dentro de ${state.radius} m. El más próximo está a ${nearest.distance.toFixed(1)} m.`
        : "No hay capas visibles.";
      return;
    }
    els.nearbyList.className = "nearby-list";
    els.nearbyList.innerHTML = "";
    points.forEach((p) => {
      const row = document.createElement("div");
      row.className = "near-point";
      row.innerHTML = `<div><strong>${escapeHtml(p.id)}</strong><span>${escapeHtml(p.layer)} · rumbo ${p.bearing.toFixed(0)}°</span></div><div class="distance">${p.distance.toFixed(1)} m</div>`;
      els.nearbyList.appendChild(row);
    });
  }

  function updateGps(position) {
    const c = position.coords;
    state.gps = {
      latitude: c.latitude,
      longitude: c.longitude,
      accuracy: c.accuracy,
      timestamp: position.timestamp
    };
    els.gpsPanel.classList.remove("muted");
    els.gpsPanel.innerHTML =
      `<strong>GPS activo</strong><br>Precisión indicada por el dispositivo: ±${c.accuracy.toFixed(1)} m<br>` +
      `Lat. ${c.latitude.toFixed(7)} · Lon. ${c.longitude.toFixed(7)}`;
    els.cameraAccuracy.textContent = `GPS ±${c.accuracy.toFixed(1)} m`;
    els.startCamera.disabled = false;
    updateNearby();
    renderPlan();
    renderCameraMarkers();
    updateDiagnostics();
  }

  function gpsError(err) {
    state.lastError = `GPS: ${err.message}`;
    els.gpsPanel.classList.add("muted");
    els.gpsPanel.textContent = "No se ha podido obtener la posición. Comprueba permisos y activa la ubicación precisa.";
    updateDiagnostics();
  }

  function startGps() {
    if (!navigator.geolocation) {
      gpsError({ message: "El navegador no ofrece geolocalización." });
      return;
    }
    state.gpsWatchId = navigator.geolocation.watchPosition(updateGps, gpsError, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 20000
    });
    els.startGps.disabled = true;
    els.stopGps.disabled = false;
    els.gpsPanel.textContent = "Buscando posición GPS de alta precisión...";
  }

  function stopGps() {
    if (state.gpsWatchId !== null) navigator.geolocation.clearWatch(state.gpsWatchId);
    state.gpsWatchId = null;
    els.startGps.disabled = false;
    els.stopGps.disabled = true;
  }

  async function requestOrientation() {
    try {
      if (typeof DeviceOrientationEvent !== "undefined" &&
          typeof DeviceOrientationEvent.requestPermission === "function") {
        const result = await DeviceOrientationEvent.requestPermission(true);
        if (result !== "granted") throw new Error("Permiso de orientación no concedido.");
      }
      window.addEventListener("deviceorientationabsolute", onOrientation, true);
      window.addEventListener("deviceorientation", onOrientation, true);
    } catch (error) {
      state.lastError = `Brújula: ${error.message}`;
      updateDiagnostics();
    }
  }

  function onOrientation(event) {
    let heading = null;
    let source = null;
    if (typeof event.webkitCompassHeading === "number") {
      heading = event.webkitCompassHeading;
      source = "brújula";
    } else if (event.absolute && typeof event.alpha === "number") {
      heading = (360 - event.alpha) % 360;
      source = "absoluto";
    } else if (typeof event.alpha === "number" && state.heading === null) {
      heading = (360 - event.alpha) % 360;
      source = "relativo";
    }
    if (heading !== null) {
      state.heading = (heading + state.headingOffset + 360) % 360;
      state.headingSource = source;
      els.headingValue.textContent = `Rumbo ${state.heading.toFixed(0)}° (${source})`;
      renderCameraMarkers();
    }
  }

  async function startCamera() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("La cámara requiere abrir la web por HTTPS.");
      }
      state.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      els.video.srcObject = state.cameraStream;
      els.video.style.display = "block";
      els.cameraPlaceholder.classList.add("hidden");
      state.cameraActive = true;
      els.startCamera.disabled = true;
      els.stopCamera.disabled = false;
      await requestOrientation();
      renderCameraMarkers();
    } catch (error) {
      state.lastError = `Cámara: ${error.message}`;
      els.cameraPlaceholder.textContent = "No se ha podido abrir la cámara. Comprueba HTTPS y permisos.";
      updateDiagnostics();
    }
  }

  function stopCamera() {
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach(track => track.stop());
    }
    state.cameraStream = null;
    state.cameraActive = false;
    els.video.style.display = "none";
    els.cameraPlaceholder.classList.remove("hidden");
    els.startCamera.disabled = !state.gps;
    els.stopCamera.disabled = true;
    els.markersLayer.innerHTML = "";
  }

  function renderCameraMarkers() {
    els.markersLayer.innerHTML = "";
    if (!state.cameraActive || !state.gps || state.heading === null) return;

    const fieldOfView = 70;
    const points = enrichedNearby()
      .filter(p => p.distance <= state.radius)
      .map(p => ({ ...p, delta: angularDifference(p.bearing, state.heading) }))
      .filter(p => Math.abs(p.delta) <= fieldOfView / 2)
      .slice(0, 8);

    points.forEach((point, index) => {
      const marker = document.createElement("div");
      marker.className = "ar-marker";
      const x = 50 + (point.delta / (fieldOfView / 2)) * 47;
      const y = 34 + (index % 4) * 13;
      marker.style.left = `${x}%`;
      marker.style.top = `${y}%`;
      marker.innerHTML =
        `<div class="ar-pin"></div><div class="ar-label"><strong>${escapeHtml(point.id)}</strong><br>${point.distance.toFixed(1)} m · ${escapeHtml(point.layer)}</div>`;
      els.markersLayer.appendChild(marker);
    });
  }

  function updateDiagnostics(errors = []) {
    const lines = [];
    lines.push(`CRS: ${CRS} · ETRS89 / UTM huso 30N`);
    lines.push(`Archivo: ${state.fileName || "sin cargar"}`);
    lines.push(`Puntos válidos: ${state.points.length}`);
    if (state.polylines.length) {
      lines.push(`Línea interpretada: MU_EXT cerrado · ${state.polylines[0].length.toFixed(2)} m`);
    } else if (state.points.length) {
      lines.push("Línea interpretada: desactivada");
    }
    if (state.gps) lines.push(`GPS: ±${state.gps.accuracy.toFixed(1)} m`);
    if (state.heading !== null) lines.push(`Rumbo: ${state.heading.toFixed(1)}° (${state.headingSource})`);
    if (errors.length) lines.push(`Avisos de lectura: ${errors.join(" | ")}`);
    if (state.lastError) lines.push(`Último aviso: ${state.lastError}`);
    els.diagnostics.textContent = lines.join("\n");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  els.fileInput.addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const text = await file.text();
    const result = parseTopoText(text);
    if (!result.points.length) {
      state.lastError = "No se han encontrado puntos válidos en el archivo.";
      updateDiagnostics(result.errors);
      return;
    }
    setProject(result.points, file.name, result.errors);
  });

  els.loadDemo.addEventListener("click", async () => {
    try {
      const response = await fetch("data/formato-ejemplo.txt");
      const text = await response.text();
      const result = parseTopoText(text);
      setProject(result.points, "formato-ejemplo.txt", result.errors);
    } catch (error) {
      state.lastError = "No se pudo cargar la demo. En GitHub Pages funcionará correctamente.";
      updateDiagnostics();
    }
  });

  els.closeMuExt.addEventListener("change", () => {
    buildProjectLinework();
    renderPlan();
    updateDiagnostics();
  });

  els.startGps.addEventListener("click", startGps);
  els.stopGps.addEventListener("click", stopGps);
  els.startCamera.addEventListener("click", startCamera);
  els.stopCamera.addEventListener("click", stopCamera);

  els.radius.addEventListener("input", () => {
    state.radius = Number(els.radius.value);
    els.radiusValue.textContent = state.radius;
    updateNearby();
    renderCameraMarkers();
  });

  els.headingOffset.addEventListener("input", () => {
    const newOffset = Number(els.headingOffset.value);
    const delta = newOffset - state.headingOffset;
    state.headingOffset = newOffset;
    els.offsetValue.textContent = newOffset;
    if (state.heading !== null) state.heading = (state.heading + delta + 360) % 360;
    renderCameraMarkers();
  });

  window.addEventListener("resize", renderPlan);
  updateDiagnostics();
  renderPlan();
})();
