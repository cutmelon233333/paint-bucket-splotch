/* ============================================================
 * Gallery sidebar — vanilla port of splotch's gallery.jsx.
 * Slides in from the right; talks to /api/creations.
 * Lists saved paint-bucket creations with thumbnails, supports
 * rename, delete, download, and bulk export-all.
 * ============================================================ */

(function () {
  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    const now = new Date();
    const diff = (now - d) / 1000;
    if (diff < 60)    return "just now";
    if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return d.toLocaleDateString();
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  class Gallery {
    constructor() {
      this.aside = document.getElementById("galleryAside");
      this.scrim = document.getElementById("galleryScrim");
      this.list  = document.getElementById("galleryList");
      this.stats = document.getElementById("galleryStats");
      this.openBtn  = document.getElementById("openGalleryBtn");
      this.closeBtn = document.getElementById("closeGalleryBtn");
      this.refreshBtn = document.getElementById("refreshGalleryBtn");
      this.exportAllBtn = document.getElementById("exportAllBtn");
      this.items = [];
      this.editingId = null;
      this.bind();
    }

    bind() {
      if (this.openBtn)    this.openBtn.addEventListener("click",    () => this.open());
      if (this.closeBtn)   this.closeBtn.addEventListener("click",   () => this.close());
      if (this.scrim)      this.scrim.addEventListener("click",      () => this.close());
      if (this.refreshBtn) this.refreshBtn.addEventListener("click", () => this.fetchItems());
      if (this.exportAllBtn) this.exportAllBtn.addEventListener("click", () => this.exportAll());
      window.addEventListener("gallery:refresh", () => {
        if (this.aside?.classList.contains("gallery--open")) this.fetchItems();
      });
    }

    open() {
      this.aside?.classList.add("gallery--open");
      this.scrim?.classList.add("gallery-scrim--on");
      this.fetchItems();
    }
    close() {
      this.aside?.classList.remove("gallery--open");
      this.scrim?.classList.remove("gallery-scrim--on");
    }

    async fetchItems() {
      this.list.innerHTML = '<div class="gallery-empty">loading…</div>';
      try {
        const res = await fetch("/api/creations");
        const data = await res.json();
        this.items = Array.isArray(data) ? data : [];
      } catch (e) {
        this.items = [];
        this.list.innerHTML =
          '<div class="gallery-empty"><div class="gallery-empty-icon">!</div>' +
          '<div class="gallery-empty-text">Backend unreachable.<br><span>Is <code>python app.py</code> running?</span></div></div>';
        this.renderStats();
        return;
      }
      this.renderItems();
      this.renderStats();
    }

    renderStats() {
      if (!this.stats) return;
      const n = this.items.length;
      this.stats.querySelector(".gallery-stats-count").textContent =
        `${n} ${n === 1 ? "creation" : "creations"}`;
      if (this.exportAllBtn) this.exportAllBtn.disabled = n === 0;
    }

    renderItems() {
      if (!this.items.length) {
        this.list.innerHTML =
          '<div class="gallery-empty">' +
            '<div class="gallery-empty-icon">◌</div>' +
            '<div class="gallery-empty-text">Nothing saved yet.<br>' +
              '<span>Hit “Save to gallery” after painting something.</span>' +
            '</div>' +
          '</div>';
        return;
      }
      const html = this.items.map((it) => this.cardHTML(it)).join("");
      this.list.innerHTML = html;
      this.list.querySelectorAll("[data-action]").forEach((el) => {
        el.addEventListener("click", (e) => this.onAction(e, el));
      });
      this.list.querySelectorAll(".gallery-name").forEach((el) => {
        el.addEventListener("dblclick", () => {
          const id = +el.closest("[data-id]").dataset.id;
          const item = this.items.find((x) => x.id === id);
          if (item) this.startRename(id, item.title);
        });
      });
    }

    cardHTML(it) {
      const thumb = it.thumbnail
        ? `<img src="${esc(it.thumbnail)}" alt="${esc(it.title)}">`
        : `<div class="gallery-thumb-fallback">${esc((it.template_id || "?")[0].toUpperCase())}</div>`;
      const nameHtml = this.editingId === it.id
        ? `<input class="gallery-rename-input" data-action="rename-input" data-id="${it.id}" value="${esc(it.title)}" autofocus>`
        : `<div class="gallery-name">${esc(it.title)}</div>`;
      return `
        <div class="gallery-card" data-id="${it.id}">
          <button class="gallery-thumb" data-action="open" data-id="${it.id}" title="Download">${thumb}</button>
          <div class="gallery-meta">
            ${nameHtml}
            <div class="gallery-sub">
              <span>${esc(it.template_id)}</span>
              <span class="gallery-dot">·</span>
              <span>${it.region_count} marks</span>
              <span class="gallery-dot">·</span>
              <span>${fmtDate(it.updated_at)}</span>
            </div>
            <div class="gallery-actions">
              <button data-action="open"     data-id="${it.id}">download</button>
              <button data-action="rename"   data-id="${it.id}">rename</button>
              <button class="danger" data-action="delete" data-id="${it.id}">delete</button>
            </div>
          </div>
        </div>
      `;
    }

    onAction(e, el) {
      const id = +el.dataset.id;
      const action = el.dataset.action;
      if (action === "open" || action === "download") {
        window.open(`/api/creations/${id}/download`, "_blank");
      } else if (action === "rename") {
        const item = this.items.find((x) => x.id === id);
        if (item) this.startRename(id, item.title);
      } else if (action === "delete") {
        this.deleteItem(id);
      } else if (action === "rename-input") {
        // input value editing is handled inline below in startRename
      }
    }

    startRename(id, currentTitle) {
      this.editingId = id;
      this.renderItems();
      const input = this.list.querySelector(`.gallery-rename-input[data-id="${id}"]`);
      if (!input) return;
      input.focus(); input.select();
      const commit = async () => {
        const next = input.value.trim();
        if (next && next !== currentTitle) {
          await fetch(`/api/creations/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: next }),
          });
        }
        this.editingId = null;
        await this.fetchItems();
      };
      input.addEventListener("blur", commit, { once: true });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter")  input.blur();
        if (e.key === "Escape") { this.editingId = null; this.renderItems(); }
      });
    }

    async deleteItem(id) {
      if (!confirm("Delete this creation?")) return;
      await fetch(`/api/creations/${id}`, { method: "DELETE" });
      await this.fetchItems();
    }

    async exportAll() {
      try {
        const res = await fetch("/api/creations/export-all");
        if (!res.ok) throw new Error("server export failed");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `paint-bucket-gallery-${new Date().toISOString().slice(0, 10)}.zip`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (e) {
        alert("Export failed: " + e.message);
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    window.gallery = new Gallery();
  });
})();
