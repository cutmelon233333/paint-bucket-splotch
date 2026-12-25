/* ============================================================
 * SVG Region Paint Bucket — v13 (self-checked) engine
 * Plus Splotch-style hooks:
 *   - active-plate sync (silently-changed paintColorInput.value)
 *   - saveToGallery() POSTs the painted SVG + thumbnail to /api/creations
 * ============================================================ */

class SVGRegionPaintBucketV7 {
  constructor() {
    this.originalSVGText = "";
    this.svgText = "";
    this.paintColor = "#ff8800";
    this.borderColor = "#000000";
    this.mode = "region";
    this.renderW = 900; this.renderH = 900;
    this.crop = { x: 0, y: 0, w: 900, h: 900 };
    this.width = 900; this.height = 900;

    this.stageWrap   = document.getElementById("stageWrap");
    this.fileInput   = document.getElementById("fileInput");
    this.colorGrid   = document.getElementById("colorGrid");
    this.areaGrid    = document.getElementById("areaGrid");

    this.paintStage = null;
    this.fillCanvas = null; this.fillCtx = null;
    this.borderCanvasEl = null; this.borderCtxEl = null;
    this.labelSvg = null;
    this.fullCanvas = document.createElement("canvas");
    this.fullCtx = this.fullCanvas.getContext("2d", { willReadFrequently: true });

    this.mask = null;
    this.regionMap = null;
    this.regions = [];
    this.filledColors = new Map();

    this.zoomLevel = .74;
    this.rotation = 0;
    this.flipH = false;
    this.flipV = false;
    this.labelsVisible = true;

    this.floatingPicker   = document.getElementById("floatingColorPicker");
    this.floatingDisplay  = document.getElementById("floatingColorDisplay");
    this.floatingHexInput = document.getElementById("floatingHexInput");
    this.nativeColorInput = document.getElementById("nativeColorInput");
    this.floatingPresets  = document.getElementById("floatingColorPresets");

    this.initPresets();
    this.bindEvents();
  }

  bindEvents() {
    this.fileInput.addEventListener("change", async e => {
      const f = e.target.files[0]; if (f) await this.loadSVGFile(f);
    });
    this.stageWrap.addEventListener("dragover", e => { e.preventDefault(); this.stageWrap.classList.add("drag-over"); });
    this.stageWrap.addEventListener("dragleave", () => this.stageWrap.classList.remove("drag-over"));
    this.stageWrap.addEventListener("drop", async e => {
      e.preventDefault(); this.stageWrap.classList.remove("drag-over");
      const f = e.dataTransfer.files[0]; if (f) await this.loadSVGFile(f);
    });
    document.getElementById("paintColorInput").addEventListener("input", e => this.paintColor = e.target.value);
    document.getElementById("paintRegionBtn").addEventListener("click", () => this.setMode("region"));
    document.getElementById("paintBorderBtn").addEventListener("click", () => this.setMode("border"));
    document.getElementById("blueOuterBtn").addEventListener("click", () => this.testOuterBlue());
    document.getElementById("resetBtn").addEventListener("click", () => this.reset());
    document.getElementById("copyBtn").addEventListener("click", () => this.copySVG());
    document.getElementById("exportSvgBtn").addEventListener("click", () => this.exportSVG());
    document.getElementById("exportPngBtn").addEventListener("click", () => this.exportPNG());
    document.getElementById("labelToggleBtn").addEventListener("click", () => this.toggleLabels());
    document.getElementById("zoomInBtn").addEventListener("click", () => this.zoom(1.1));
    document.getElementById("zoomOutBtn").addEventListener("click", () => this.zoom(.9));
    document.getElementById("rotateLeftBtn").addEventListener("click", () => this.rotate(-15));
    document.getElementById("rotateRightBtn").addEventListener("click", () => this.rotate(15));
    document.getElementById("flipHBtn").addEventListener("click", () => this.flip("h"));
    document.getElementById("flipVBtn").addEventListener("click", () => this.flip("v"));
    document.getElementById("closeFloatingPicker").addEventListener("click", () => this.closeFloatingPicker());
    this.floatingHexInput.addEventListener("input", () => {
      const c = this.floatingHexInput.value.trim();
      if (!this.isValidHex(c)) return;
      this.nativeColorInput.value = this.normalizeColor(c);
      this.updateFloatingColorDisplay(c);
      this.applyFloatingColor(c);
    });
    this.nativeColorInput.addEventListener("input", () => {
      const c = this.nativeColorInput.value;
      this.floatingHexInput.value = c;
      this.updateFloatingColorDisplay(c);
      this.applyFloatingColor(c);
    });
    document.addEventListener("click", e => {
      if (!this.floatingPicker.contains(e.target) && !e.target.classList.contains("color-circle"))
        this.closeFloatingPicker();
    });
  }

  initPresets() {
    const p = ["#000000","#ffffff","#ef4444","#f97316","#ff8800","#eab308","#84cc16","#22c55e","#10b981","#14b8a6","#06b6d4","#0ea5e9","#3b82f6","#6366f1","#8b5cf6","#a855f7","#d946ef","#ec4899","#f43f5e","#7c2d12","#78350f","#365314","#064e3b","#082f49","#1e3a8a","#312e81","#581c87","#831843","#374151","#6b7280","#9ca3af","#d1d5db"];
    this.floatingPresets.innerHTML = "";
    p.forEach(c => {
      const s = document.createElement("div");
      s.className = "preset-swatch"; s.style.background = c;
      s.onclick = () => {
        this.nativeColorInput.value = c;
        this.floatingHexInput.value = c;
        this.updateFloatingColorDisplay(c);
        this.applyFloatingColor(c);
      };
      this.floatingPresets.appendChild(s);
    });
  }

  setMode(m) {
    this.mode = m;
    document.getElementById("paintRegionBtn").classList.toggle("active", m === "region");
    document.getElementById("paintRegionBtn").classList.toggle("tool-btn--on", m === "region");
    document.getElementById("paintBorderBtn").classList.toggle("active", m === "border");
    document.getElementById("paintBorderBtn").classList.toggle("tool-btn--on", m === "border");
  }

  async loadSVGFile(file) {
    if (file.type !== "image/svg+xml" && !file.name.toLowerCase().endsWith(".svg")) { alert("請上傳 SVG 檔"); return; }
    this.originalSVGText = await file.text();
    this.svgText = this.originalSVGText;
    await this.loadSVGText(this.svgText);
  }

  async loadSVGText(text) {
    this.svgText = text;
    await this.renderFullSVG(text);
    this.crop = this.findCropBox();
    this.width = this.crop.w; this.height = this.crop.h;
    this.createStage();
    this.drawCroppedBorder();
    this.makeMask();
    this.detectRegions();
    this.detectSourceColors(text);
    this.drawLabels();
    this.renderAreaBoard();
  }

  parseAspect(text) {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const svg = doc.querySelector("svg");
    let w = 800, h = 600;
    if (svg) {
      if (svg.getAttribute("viewBox")) {
        const n = svg.getAttribute("viewBox").trim().split(/[\s,]+/).map(Number);
        if (n.length >= 4 && n[2] && n[3]) { w = n[2]; h = n[3]; }
      } else {
        w = parseFloat(svg.getAttribute("width")) || 800;
        h = parseFloat(svg.getAttribute("height")) || 600;
      }
    }
    return { w, h };
  }

  async renderFullSVG(text) {
    const { w, h } = this.parseAspect(text);
    const max = 1200;
    const ratio = w / h;
    this.renderW = ratio >= 1 ? max : Math.round(max * ratio);
    this.renderH = ratio >= 1 ? Math.round(max / ratio) : max;
    this.fullCanvas.width = this.renderW; this.fullCanvas.height = this.renderH;
    this.fullCtx.clearRect(0, 0, this.renderW, this.renderH);
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
    const img = await this.loadImage(url);
    this.fullCtx.drawImage(img, 0, 0, this.renderW, this.renderH);
  }

  loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = src;
    });
  }

  findCropBox() {
    const data = this.fullCtx.getImageData(0, 0, this.renderW, this.renderH).data;
    let minX = this.renderW, minY = this.renderH, maxX = 0, maxY = 0, found = false;
    for (let y = 0; y < this.renderH; y++) {
      for (let x = 0; x < this.renderW; x++) {
        const i = (y * this.renderW + x) * 4, r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
        if (a > 20 && !(r > 245 && g > 245 && b > 245)) {
          found = true;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (!found) return { x: 0, y: 0, w: this.renderW, h: this.renderH };
    const pad = 40;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(this.renderW - 1, maxX + pad); maxY = Math.min(this.renderH - 1, maxY + pad);
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  createStage() {
    this.stageWrap.innerHTML = "";
    this.paintStage = document.createElement("div");
    this.paintStage.className = "paint-stage";
    this.paintStage.style.width  = this.width  + "px";
    this.paintStage.style.height = this.height + "px";

    this.fillCanvas = document.createElement("canvas");
    this.fillCanvas.id = "fillCanvas";
    this.fillCanvas.width = this.width; this.fillCanvas.height = this.height;
    this.fillCanvas.style.width  = this.width  + "px";
    this.fillCanvas.style.height = this.height + "px";
    this.fillCtx = this.fillCanvas.getContext("2d", { willReadFrequently: true });

    this.borderCanvasEl = document.createElement("canvas");
    this.borderCanvasEl.id = "borderCanvas";
    this.borderCanvasEl.width = this.width; this.borderCanvasEl.height = this.height;
    this.borderCanvasEl.style.width  = this.width  + "px";
    this.borderCanvasEl.style.height = this.height + "px";
    this.borderCtxEl = this.borderCanvasEl.getContext("2d", { willReadFrequently: true });

    this.labelSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.labelSvg.setAttribute("id", "labelSvg");
    this.labelSvg.setAttribute("width",  this.width);
    this.labelSvg.setAttribute("height", this.height);
    this.labelSvg.setAttribute("viewBox", `0 0 ${this.width} ${this.height}`);

    this.paintStage.appendChild(this.fillCanvas);
    this.paintStage.appendChild(this.borderCanvasEl);
    this.paintStage.appendChild(this.labelSvg);
    this.stageWrap.appendChild(this.paintStage);

    this.fillCanvas.onclick = e => this.handleClick(e);
    this.applyTransform();
  }

  drawCroppedBorder() {
    this.borderCtxEl.clearRect(0, 0, this.width, this.height);
    this.borderCtxEl.drawImage(this.fullCanvas,
      this.crop.x, this.crop.y, this.crop.w, this.crop.h,
      0, 0, this.width, this.height);
    this.cleanBorderCanvas();
  }

  cleanBorderCanvas() {
    const img = this.borderCtxEl.getImageData(0, 0, this.width, this.height);
    const d = img.data;
    const total = this.width * this.height;
    const [br, bg, bb] = this.hexToRgb(this.borderColor || "#000000");

    // Step 1: classify original object pixels.
    const solid   = new Uint8Array(total);
    const outside = new Uint8Array(total);

    for (let i = 0; i < total; i++) {
      const p = i * 4, r = d[p], g = d[p+1], b = d[p+2], a = d[p+3];
      const lum = (r + g + b) / 3;
      const visible  = a > 20;
      const whiteish = lum > 232;
      solid[i] = (visible && !whiteish) ? 1 : 0;
    }

    // Step 2: flood from the edges through non-solid pixels to isolate OUTSIDE halo only.
    const q = [];
    let head = 0;
    for (let x = 0; x < this.width;  x++) { q.push(x, 0, x, this.height - 1); }
    for (let y = 0; y < this.height; y++) { q.push(0, y, this.width  - 1, y); }
    while (head < q.length) {
      const x = q[head++], y = q[head++];
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;
      const idx = y * this.width + x;
      if (outside[idx] || solid[idx]) continue;
      outside[idx] = 1;
      q.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }

    // Step 3: rebuild the border canvas.
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const idx = y * this.width + x;
        const p = idx * 4;

        if (solid[idx]) {
          const a = d[p+3];
          d[p] = br; d[p+1] = bg; d[p+2] = bb; d[p+3] = Math.max(a, 220);
          continue;
        }

        let nearSolid = false;
        if (outside[idx]) {
          for (let dy = -1; dy <= 1 && !nearSolid; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
              if (solid[ny * this.width + nx]) { nearSolid = true; break; }
            }
          }
        }

        if (nearSolid) { d[p] = br; d[p+1] = bg; d[p+2] = bb; d[p+3] = 255; }
        else           { d[p] = 255; d[p+1] = 255; d[p+2] = 255; d[p+3] = 0; }
      }
    }

    this.borderCtxEl.putImageData(img, 0, 0);
  }

  makeMask() {
    const d = this.borderCtxEl.getImageData(0, 0, this.width, this.height).data;
    this.mask = new Uint8Array(this.width * this.height);
    for (let i = 0; i < this.width * this.height; i++) {
      const a = d[i * 4 + 3];
      this.mask[i] = a > 30 ? 1 : 0;
    }
    // Dilate wall once so bucket does not leak through antialias gaps.
    const orig = this.mask.slice();
    for (let y = 1; y < this.height - 1; y++) {
      for (let x = 1; x < this.width - 1; x++) {
        const idx = y * this.width + x;
        if (orig[idx]) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              this.mask[(y + dy) * this.width + x + dx] = 1;
            }
          }
        }
      }
    }
  }

  detectRegions() {
    this.regionMap = new Int32Array(this.width * this.height);
    this.regionMap.fill(-1);
    this.regions = [];
    let nextId = 0;
    const outer = this.floodFromEdges(nextId);
    if (outer) { outer.name = "outer-bg"; outer.touchesEdge = true; this.regions.push(outer); nextId++; }
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const idx = y * this.width + x;
        if (!this.mask[idx] && this.regionMap[idx] === -1) {
          const r = this.floodRegion(x, y, nextId, false);
          if (r && r.count > 80) {
            r.name = `inner-region-${this.regions.filter(q => !q.touchesEdge).length + 1}`;
            this.regions.push(r); nextId++;
          }
        }
      }
    }
  }

  floodFromEdges(id) {
    const q = [];
    for (let x = 0; x < this.width;  x++) { q.push([x, 0], [x, this.height - 1]); }
    for (let y = 0; y < this.height; y++) { q.push([0, y], [this.width  - 1, y]); }
    return this.floodQueue(q, id, true);
  }
  floodRegion(x, y, id, touch) { return this.floodQueue([[x, y]], id, touch); }
  floodQueue(queue, id, touchesEdge) {
    let count = 0, sumX = 0, sumY = 0, minX = this.width, minY = this.height, maxX = 0, maxY = 0;
    let head = 0;
    while (head < queue.length) {
      const [x, y] = queue[head++];
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;
      const idx = y * this.width + x;
      if (this.mask[idx] || this.regionMap[idx] !== -1) continue;
      this.regionMap[idx] = id;
      count++; sumX += x; sumY += y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === this.width - 1 || y === this.height - 1) touchesEdge = true;
      queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    if (!count) return null;
    return { id, name: "", count, cx: Math.round(sumX / count), cy: Math.round(sumY / count),
             minX, minY, maxX, maxY, touchesEdge, color: null };
  }

  handleClick(e) {
    const rect = this.fillCanvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) * this.width / rect.width);
    const y = Math.floor((e.clientY - rect.top)  * this.height / rect.height);
    if (this.mode === "border") { this.changeBorderColor(this.paintColor); return; }
    const r = this.getRegionAt(x, y);
    if (r) this.fillRegion(r.id, this.paintColor);
  }

  getRegionAt(x, y) {
    const pts = [[x, y]];
    for (let r = 1; r <= 6; r++) pts.push([x + r, y], [x - r, y], [x, y + r], [x, y - r]);
    for (const [p, q] of pts) {
      if (p < 0 || q < 0 || p >= this.width || q >= this.height) continue;
      const id = this.regionMap[q * this.width + p];
      if (id >= 0) return this.regions.find(r => r.id === id);
    }
    return null;
  }

  fillRegion(id, color) {
    color = this.normalizeColor(color);
    const [r, g, b] = this.hexToRgb(color);
    const img = this.fillCtx.getImageData(0, 0, this.width, this.height), d = img.data;
    for (let i = 0; i < this.regionMap.length; i++) {
      if (this.regionMap[i] === id) {
        d[i*4] = r; d[i*4+1] = g; d[i*4+2] = b; d[i*4+3] = 255;
      }
    }
    this.fillCtx.putImageData(img, 0, 0);
    const reg = this.regions.find(r => r.id === id);
    if (reg) reg.color = color;
    this.renderAreaBoard();
  }

  testOuterBlue() {
    const r = this.regions.find(r => r.name === "outer-bg");
    if (!r) { alert("No outer-bg detected"); return; }
    this.paintColor = "#3b82f6";
    const inp = document.getElementById("paintColorInput");
    inp.value = this.paintColor;
    inp.dispatchEvent(new Event("input"));
    this.fillRegion(r.id, this.paintColor);
  }

  changeBorderColor(color) {
    color = this.normalizeColor(color);
    const img = this.borderCtxEl.getImageData(0, 0, this.width, this.height);
    const d = img.data;
    const [rr, gg, bb] = this.hexToRgb(color);
    for (let i = 0; i < this.width * this.height; i++) {
      const p = i * 4;
      if (d[p+3] > 0) { d[p] = rr; d[p+1] = gg; d[p+2] = bb; }
    }
    this.borderCtxEl.putImageData(img, 0, 0);
    this.borderColor = color;
  }

  detectSourceColors(text) {
    const map = new Map(), doc = new DOMParser().parseFromString(text, "image/svg+xml");
    doc.querySelectorAll("*").forEach(el => {
      ["fill","stroke","stop-color"].forEach(a => {
        const v = el.getAttribute(a);
        if (this.isColor(v)) this.addColor(map, this.normalizeColor(v), a);
      });
      const st = el.getAttribute("style") || "";
      ["fill","stroke","stop-color"].forEach(p => {
        const m = st.match(new RegExp(`${p}\\s*:\\s*([^;]+)`, "i"));
        if (m && this.isColor(m[1])) this.addColor(map, this.normalizeColor(m[1]), p);
      });
    });
    if (!map.size) this.addColor(map, "#000000", "border");
    this.renderColorBoard(map);
  }

  addColor(map, color, u) {
    if (!map.has(color)) map.set(color, { count: 0, usage: new Set() });
    map.get(color).count++; map.get(color).usage.add(u);
  }

  renderColorBoard(map) {
    this.colorGrid.innerHTML = "";
    map.forEach((data, color) => {
      const w = document.createElement("div"); w.className = "color-wrap";
      const c = document.createElement("div"); c.className = "color-circle";
      c.style.background = color;
      c.title = `${color} · ${[...data.usage].join(", ")}`;
      c.onclick = e => {
        e.stopPropagation();
        document.querySelectorAll(".color-circle").forEach(el => el.classList.remove("active"));
        c.classList.add("active");
        this.paintColor = color;
        document.getElementById("paintColorInput").value = color;
        document.getElementById("paintColorInput").dispatchEvent(new Event("input"));
        this.openFloatingColorPicker(color, e);
      };
      const b = document.createElement("div");
      b.className = "color-count-badge"; b.textContent = data.count;
      w.appendChild(c); w.appendChild(b); this.colorGrid.appendChild(w);
    });
  }

  renderAreaBoard() {
    this.areaGrid.innerHTML = "";
    this.regions.forEach(r => {
      const card = document.createElement("div"); card.className = "area-card";
      const n = document.createElement("div"); n.className = "area-name";
      n.textContent = r.touchesEdge ? `${r.name} · outside/background` : r.name;
      const chips = document.createElement("div"); chips.className = "chips";
      ["" + r.count + "px", r.touchesEdge ? "outer" : "inside", "color: " + (r.color || "none")].forEach(t => {
        const s = document.createElement("span"); s.className = "chip"; s.textContent = t;
        chips.appendChild(s);
      });
      card.appendChild(n); card.appendChild(chips);
      card.onclick = () => this.fillRegion(r.id, this.paintColor);
      this.areaGrid.appendChild(card);
    });
  }

  drawLabels() {
    if (!this.labelSvg) return;
    this.labelSvg.innerHTML = "";
    if (!this.labelsVisible) return;

    const ns = "http://www.w3.org/2000/svg";
    const inv = Math.max(1, 1 / (this.zoomLevel || 1));
    const fontSize = Math.max(8.2, 9.0 * inv);
    const boxH = fontSize + 5 * inv;
    const strokeW = Math.max(.72, .95 * inv);
    const labelPad = 5 * inv;
    const sideGap = 11 * inv;
    const laneGap = boxH + 4 * inv;

    let baseRegions = this.regions.filter(r => r.name !== "outer-bg");
    if (!baseRegions.length) baseRegions = this.regions.slice();
    if (!baseRegions.length) return;

    const minX = Math.min(...baseRegions.map(r => r.minX));
    const minY = Math.min(...baseRegions.map(r => r.minY));
    const maxX = Math.max(...baseRegions.map(r => r.maxX));
    const maxY = Math.max(...baseRegions.map(r => r.maxY));
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const halfW = Math.max(1, (maxX - minX) / 2);
    const halfH = Math.max(1, (maxY - minY) / 2);

    const boxTextWidth = txt => Math.max(56 * inv, txt.length * fontSize * .53 + labelPad * 2);
    const labelWidths = this.regions.map(r => boxTextWidth(r.name));
    const maxLabelW = Math.max(...labelWidths, 60 * inv);

    const sides = { top: [], right: [], bottom: [], left: [] };
    this.regions.forEach(r => {
      if (r.name === "outer-bg") { sides.top.push({ ...r, _order: r.cx }); return; }
      const nx = (r.cx - cx) / halfW, ny = (r.cy - cy) / halfH;
      if (Math.abs(nx) > Math.abs(ny)) {
        if (nx >= 0) sides.right.push({ ...r, _order: r.cy });
        else         sides.left.push({ ...r, _order: r.cy });
      } else {
        if (ny >= 0) sides.bottom.push({ ...r, _order: r.cx });
        else         sides.top.push({ ...r, _order: r.cx });
      }
    });
    Object.values(sides).forEach(arr => arr.sort((a, b) => a._order - b._order));

    function solve1D(preferred, minPos, maxPos, gap) {
      if (!preferred.length) return [];
      const pos = preferred.map(v => Math.max(minPos, Math.min(maxPos, v)));
      for (let i = 1; i < pos.length; i++) if (pos[i] < pos[i-1] + gap) pos[i] = pos[i-1] + gap;
      const overflow = pos[pos.length-1] - maxPos;
      if (overflow > 0) for (let i = 0; i < pos.length; i++) pos[i] -= overflow;
      for (let i = pos.length - 2; i >= 0; i--) if (pos[i] > pos[i+1] - gap) pos[i] = pos[i+1] - gap;
      const under = minPos - pos[0];
      if (under > 0) for (let i = 0; i < pos.length; i++) pos[i] += under;
      return pos;
    }
    function lanePack(side, items, spanStart, spanEnd, gapEstimate, maxPerLaneHint) {
      if (!items.length) return [];
      const span = Math.max(1, spanEnd - spanStart);
      const approxCap = Math.max(1, Math.floor(span / gapEstimate));
      const laneCount = Math.max(1, Math.ceil(items.length / Math.max(1, Math.min(maxPerLaneHint || approxCap, approxCap))));
      const lanes = Array.from({ length: laneCount }, () => []);
      items.forEach((item, idx) => lanes[idx % laneCount].push(item));
      return lanes;
    }
    const hGap = Math.max(60 * inv, maxLabelW + 4 * inv);
    const vGap = boxH + 3 * inv;
    const topLanes    = lanePack("top",    sides.top,    minX, maxX, hGap, Math.floor((maxX-minX)/hGap));
    const bottomLanes = lanePack("bottom", sides.bottom, minX, maxX, hGap, Math.floor((maxX-minX)/hGap));
    const leftLanes   = lanePack("left",   sides.left,   minY, maxY, vGap, Math.floor((maxY-minY)/vGap));
    const rightLanes  = lanePack("right",  sides.right,  minY, maxY, vGap, Math.floor((maxY-minY)/vGap));

    function drawLabel(r, side, laneIndex, anchorPos) {
      const labelText = r.name;
      const labelW = boxTextWidth(labelText);
      let rectX, rectY, textX, textY, lineX2, lineY2;
      if (side === "top") {
        const ax = anchorPos;
        const baseY = minY - sideGap;
        rectX = ax - labelW/2; rectY = baseY - (laneIndex+1)*laneGap;
        textX = rectX + labelPad; textY = rectY + fontSize + 1.2*inv;
        lineX2 = ax; lineY2 = rectY + boxH;
      } else if (side === "bottom") {
        const ax = anchorPos;
        const baseY = maxY + sideGap;
        rectX = ax - labelW/2; rectY = baseY + laneIndex*laneGap;
        textX = rectX + labelPad; textY = rectY + fontSize + 1.2*inv;
        lineX2 = ax; lineY2 = rectY;
      } else if (side === "left") {
        const ay = anchorPos;
        const baseX = minX - sideGap;
        rectX = baseX - (laneIndex+1)*(maxLabelW + 10*inv); rectY = ay - boxH/2;
        textX = rectX + labelPad; textY = rectY + fontSize + 1.2*inv;
        lineX2 = rectX + labelW; lineY2 = ay;
      } else {
        const ay = anchorPos;
        const baseX = maxX + sideGap;
        rectX = baseX + laneIndex*(maxLabelW + 10*inv); rectY = ay - boxH/2;
        textX = rectX + labelPad; textY = rectY + fontSize + 1.2*inv;
        lineX2 = rectX; lineY2 = ay;
      }
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", r.cx); line.setAttribute("y1", r.cy);
      line.setAttribute("x2", lineX2); line.setAttribute("y2", lineY2);
      line.setAttribute("stroke", "#111"); line.setAttribute("stroke-opacity", ".28");
      line.setAttribute("stroke-width", strokeW);
      line.setAttribute("stroke-dasharray", `${2.8*inv} ${3*inv}`);
      line.setAttribute("vector-effect", "non-scaling-stroke");
      const bg = document.createElementNS(ns, "rect");
      bg.setAttribute("x", rectX); bg.setAttribute("y", rectY);
      bg.setAttribute("width", labelW); bg.setAttribute("height", boxH);
      bg.setAttribute("rx", 3.3*inv);
      bg.setAttribute("fill", "#fff"); bg.setAttribute("fill-opacity", ".92");
      bg.setAttribute("stroke", "#111"); bg.setAttribute("stroke-opacity", ".58");
      bg.setAttribute("stroke-width", strokeW);
      bg.setAttribute("vector-effect", "non-scaling-stroke");
      const tx = document.createElementNS(ns, "text");
      tx.setAttribute("x", textX); tx.setAttribute("y", textY);
      tx.setAttribute("font-family", "Arial"); tx.setAttribute("font-size", fontSize);
      tx.setAttribute("font-weight", "800"); tx.setAttribute("fill", "#111");
      tx.textContent = labelText;
      this.labelSvg.append(line, bg, tx);
    }
    function renderLanes(ctx, side, lanes, minSpan, maxSpan, gap) {
      lanes.forEach((lane, laneIndex) => {
        const preferred = lane.map(r => r._order);
        const pos = solve1D(preferred, minSpan, maxSpan, gap);
        lane.forEach((r, i) => drawLabel.call(ctx, r, side, laneIndex, pos[i]));
      });
    }
    renderLanes(this, "top",    topLanes,    minX, maxX, hGap);
    renderLanes(this, "right",  rightLanes,  minY, maxY, vGap);
    renderLanes(this, "bottom", bottomLanes, minX, maxX, hGap);
    renderLanes(this, "left",   leftLanes,   minY, maxY, vGap);

    const leftMargin   = (leftLanes.length)  * (maxLabelW + 10*inv) + 16*inv;
    const rightMargin  = (rightLanes.length) * (maxLabelW + 10*inv) + 16*inv;
    const topMargin    = (topLanes.length + 1)    * laneGap + 12*inv;
    const bottomMargin = (bottomLanes.length + 1) * laneGap + 12*inv;
    this.labelSvg.setAttribute("viewBox", `${-leftMargin} ${-topMargin} ${this.width + leftMargin + rightMargin} ${this.height + topMargin + bottomMargin}`);
    this.labelSvg.style.left = (-leftMargin) + "px";
    this.labelSvg.style.top  = (-topMargin)  + "px";
    this.labelSvg.style.width  = (this.width + leftMargin + rightMargin) + "px";
    this.labelSvg.style.height = (this.height + topMargin + bottomMargin) + "px";
  }

  openFloatingColorPicker(color, event) {
    color = this.normalizeColor(color);
    this.updateFloatingColorDisplay(color);
    this.floatingHexInput.value = color;
    this.nativeColorInput.value = color;
    const rect = event.target.getBoundingClientRect();
    let left = rect.left + rect.width + 12;
    if (left + 300 > innerWidth) left = Math.max(10, rect.left - 312);
    let top = rect.top;
    if (top + 390 > innerHeight) top = Math.max(10, innerHeight - 400);
    this.floatingPicker.style.left = Math.round(left) + "px";
    this.floatingPicker.style.top  = Math.round(top)  + "px";
    this.floatingPicker.classList.add("show");
  }
  closeFloatingPicker() { this.floatingPicker.classList.remove("show"); }
  updateFloatingColorDisplay(c) { if (this.isValidHex(c)) this.floatingDisplay.style.background = c; }
  applyFloatingColor(c) {
    if (!this.isValidHex(c)) return;
    this.paintColor = this.normalizeColor(c);
    const inp = document.getElementById("paintColorInput");
    inp.value = this.paintColor;
    inp.dispatchEvent(new Event("input"));
  }

  isColor(v) {
    if (!v) return false;
    v = String(v).trim().toLowerCase();
    if (["none","transparent","currentcolor","inherit","initial","unset"].includes(v) || v.startsWith("url(") || v.startsWith("var(")) return false;
    return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || /^rgb/.test(v) || /^[a-z]+$/i.test(v);
  }
  normalizeColor(v) {
    if (!v) return "#000000";
    v = String(v).trim().toLowerCase();
    if (v.startsWith("#")) {
      if (v.length === 4) return "#" + v[1]+v[1]+v[2]+v[2]+v[3]+v[3];
      return v.slice(0, 7);
    }
    if (v.startsWith("rgb")) {
      const n = v.match(/[\d.]+/g);
      if (!n || n.length < 3) return "#000000";
      return "#" + n.slice(0, 3).map(x => Number(x).toString(16).padStart(2, "0")).join("");
    }
    const p = document.createElement("span"); p.style.color = v;
    document.body.appendChild(p);
    const rgb = getComputedStyle(p).color; p.remove();
    return this.normalizeColor(rgb);
  }
  isValidHex(c) { return /^#([a-f0-9]{3}|[a-f0-9]{6})$/i.test(c); }
  hexToRgb(h) {
    h = this.normalizeColor(h);
    return [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
  }
  toggleLabels() {
    this.labelsVisible = !this.labelsVisible;
    document.getElementById("labelToggleBtn").classList.toggle("active", this.labelsVisible);
    this.drawLabels();
  }
  reset() { if (!this.originalSVGText) return; this.loadSVGText(this.originalSVGText); }

  async copySVG() {
    const s = await this.buildExportSVG();
    await navigator.clipboard.writeText(s);
    if (window.toast) window.toast("Copied SVG to clipboard");
    else alert("Copied SVG");
  }
  async exportSVG() { const s = await this.buildExportSVG(); this.download(new Blob([s], { type: "image/svg+xml" }), "painted-region.svg"); }
  buildExportSVG() {
    const fill   = this.fillCanvas.toDataURL("image/png");
    const border = this.borderCanvasEl.toDataURL("image/png");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"><image href="${fill}" x="0" y="0" width="${this.width}" height="${this.height}"/><image href="${border}" x="0" y="0" width="${this.width}" height="${this.height}"/></svg>`;
  }
  exportPNG() {
    const c = document.createElement("canvas");
    c.width = this.width; c.height = this.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(this.fillCanvas, 0, 0);
    ctx.drawImage(this.borderCanvasEl, 0, 0);
    c.toBlob(b => this.download(b, "painted-region.png"), "image/png");
  }
  download(blob, name) {
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = u; a.download = name; a.click();
    URL.revokeObjectURL(u);
  }
  zoom(f)   { this.zoomLevel *= f; this.applyTransform(); }
  rotate(d) { this.rotation += d;  this.applyTransform(); }
  flip(a)   {
    if (a === "h") this.flipH = !this.flipH;
    if (a === "v") this.flipV = !this.flipV;
    this.applyTransform();
  }
  applyTransform() {
    if (!this.paintStage) return;
    const sx = this.flipH ? -this.zoomLevel : this.zoomLevel;
    const sy = this.flipV ? -this.zoomLevel : this.zoomLevel;
    this.paintStage.style.transform = `scale(${sx},${sy}) rotate(${this.rotation}deg)`;
    this.drawLabels();
  }

  /* ===== Splotch addition: save to gallery (POST /api/creations) ===== */
  async saveToGallery(title) {
    if (!this.paintStage) { alert("Upload an SVG and paint something first."); return; }
    const svg = this.buildExportSVG();

    // Build a small thumbnail (max 280px wide)
    const thumb = document.createElement("canvas");
    const ratio = this.height / this.width;
    thumb.width  = 280;
    thumb.height = Math.round(280 * ratio);
    const tctx = thumb.getContext("2d");
    tctx.fillStyle = "#EEF0F3";
    tctx.fillRect(0, 0, thumb.width, thumb.height);
    tctx.drawImage(this.fillCanvas,    0, 0, thumb.width, thumb.height);
    tctx.drawImage(this.borderCanvasEl, 0, 0, thumb.width, thumb.height);
    const thumbnail = thumb.toDataURL("image/png");

    const body = {
      title: (title && title.trim()) || "Untitled",
      template_id: "paint-bucket",
      svg,
      thumbnail,
      palette_id: "v13",
      region_count: this.regions.length,
    };
    try {
      const res = await fetch("/api/creations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      if (window.toast) window.toast(`Saved "${data.title}" to gallery`);
      else alert(`Saved "${data.title}" to gallery`);
      window.dispatchEvent(new CustomEvent("gallery:refresh"));
    } catch (e) {
      console.error("Save failed", e);
      alert("Failed to save. Is the Flask backend running?");
    }
  }
}


/* ============================================================
 * Bootstrap: build the editor when the studio shell is in the DOM.
 * Wire up active-plate sync + the Save / Gallery buttons.
 * ============================================================ */
document.addEventListener("DOMContentLoaded", () => {
  window.svgEditor = new SVGRegionPaintBucketV7();

  // Splotch active-plate sync (big swatch + hex display)
  const plateSwatch = document.getElementById("plateSwatchPreview");
  const plateHex    = document.getElementById("plateHex");
  const paintInput  = document.getElementById("paintColorInput");

  const syncPlate = () => {
    const c = (paintInput.value || "#000000").toLowerCase();
    if (plateSwatch) plateSwatch.style.background = c;
    if (plateHex)    plateHex.textContent = c.toUpperCase();
  };
  paintInput.addEventListener("input", syncPlate);
  syncPlate();

  // Save to gallery button
  const saveBtn = document.getElementById("saveToGalleryBtn");
  if (saveBtn) {
    saveBtn.addEventListener("click", () => {
      const title = prompt("Save as:", "Untitled");
      if (title === null) return;
      window.svgEditor.saveToGallery(title);
    });
  }
});
