# Paint Bucket · Splotch

一個具備區域偵測填色（flood-fill）功能的 SVG 著色工作室，搭配 **Splotch** 髮絲紋槍灰金屬／鍍鉻介面與 **SQLite** 圖庫後端。

上傳任意 SVG 線稿後，點擊封閉區域即可填色（自動區分外部背景與內部區域），並支援一鍵儲存到圖庫、單筆下載與批次匯出 `.zip`。

- **線上預覽（免後端，使用瀏覽器 `localStorage`）**：[開啟預覽頁 (`preview.html`)](https://cutmelon233333.github.io/paint-bucket-splotch/preview.html)  
  *（需先於 GitHub 儲存庫的 `Settings → Pages` 啟用 `main` 分支 `/ (root)` 部署）*

---

## 專案簡介

許多 SVG 線稿在結構上只是零散的線條或開放路徑，一般填色工具很難直接「點哪裡就填哪裡」。**Paint Bucket · Splotch** 會先把 SVG 轉成高解析度畫布、自動裁切並建立線稿邊界遮罩，再用 flood-fill 找出所有視覺上封閉的區域：

- **外部背景（`outer-bg`）與內部區塊（`inner-region`）自動分開偵測**
- **支援多軌道區域標籤**，方便對照每個封閉區塊的位置
- **雙模式運作**：
  - **本機完整版（Flask + SQLite）**：支援永久保存作品、重新命名、刪除、單筆下載與批次匯出 `.zip`。
  - **靜態預覽版（`preview.html`）**：免啟動後端，直接以瀏覽器 `localStorage` 暫存作品，適合快速試用或部署在 GitHub Pages。

## 使用方式（3 步驟）

1. **上傳線稿**：進入工作室後點擊左側 **Load SVG file**，或直接把 `.svg` 拖曳到白色畫布區。
2. **選色與填色**：在左側選擇顏色，切換 `region`（填封閉區域）或 `border`（改線稿色），直接點擊畫布即可著色。
3. **儲存或匯出**：上方工具列可一鍵複製 SVG、下載 SVG / PNG，或按下 **Save** 存進圖庫（並從 **Gallery** 批次匯出 `.zip`）。

---

## 功能亮點

- **前端區域偵測填色引擎**：直接在瀏覽器 Canvas 上執行 flood-fill，自動找出 `outer-bg` 與各個 `inner-region`，並支援多軌道區域標籤（`Toggle region labels`）。
- **兩種著色模式**：
  - `region`：點擊封閉區域填色。
  - `border`：更換線稿顏色。
- **金屬質感工作室介面**：
  - 深色髮絲紋槍灰金屬外殼（SVG `<feTurbulence>` 各向異性紋理 + 高反差鍍鉻按鈕與導角陰影）。
  - 內部保留中性白底畫布區（`#F2F4F7`），確保線稿與配色不失真。
  - 首頁右側附有自動填色示範動畫（`demo.svg`），支援響應式縮放。
  - 統一單色 SVG 工具列圖示，支援縮放、旋轉、水平／垂直翻轉。
- **SQLite 圖庫與批次匯出**：
  - 儲存作品與縮圖至本地 `paint_bucket.db`。
  - 支援重新命名、刪除、單筆下載 `.svg`，以及批次匯出全部作品為 `.zip`。
- **免後端預覽模式**：直接開啟 `preview.html` 即可透過 `localStorage` 模擬圖庫 CRUD（批次 `.zip` 匯出需搭配 Flask 後端）。

---

## 快速開始

```bash
# 1. 安裝必要套件（前端填色與圖庫僅需 Flask）
pip install flask

# 選裝：若要使用可選的 /api/process-svg 後端偵測端點
pip install -r requirements.txt

# 2. 啟動伺服器
python app.py
# Windows 若指定 Python 3.11：
# py -3.11 app.py
```

啟動後開啟瀏覽器前往：

```text
http://localhost:2333
```

首次啟動時，`app.py` 的 `init_db()` 會自動建立 `paint_bucket.db`。

---

## 專案結構

```text
paint-bucket-splotch/
├── app.py              # Flask 後端與 SQLite 圖庫 CRUD／批次匯出 API
├── region_detect.py    # 可選的後端 raster flood-fill 區域偵測（Python 版）
├── requirements.txt    # Python 相依套件清單
├── preview.html        # 免後端預覽版（圖庫改存 localStorage）
├── README.md           # 專案說明文件
├── .gitignore          # Git 忽略規則（排除 paint_bucket.db、__pycache__ 等）
├── templates/
│   └── index.html      # 首頁、工作室與右側圖庫抽屜模板
└── static/
    ├── styles.css      # 髮絲紋金屬主題、響應式排版與轉場動畫
    ├── app.js          # SVG 區域偵測填色引擎與儲存掛鉤
    ├── home.js         # 首頁 mandala 示範動畫與封面轉場
    └── gallery.js      # 圖庫側邊欄與 /api/creations 互動邏輯
```

---

## API 端點

| 方法 | 路徑 | 說明 |
|------|------|------|
| `GET` | `/` | 渲染首頁與工作室介面 |
| `GET` | `/api/creations` | 取得已儲存作品清單（不含完整 SVG 內文） |
| `POST` | `/api/creations` | 儲存作品與 PNG 縮圖至資料庫 |
| `GET` | `/api/creations/<id>` | 取得單筆作品完整資料 |
| `PATCH` | `/api/creations/<id>` | 重新命名作品 |
| `DELETE` | `/api/creations/<id>` | 刪除作品 |
| `GET` | `/api/creations/<id>/download` | 下載單筆 `.svg` |
| `GET` | `/api/creations/export-all` | 將資料庫內所有作品打包下載為 `.zip` |
| `POST` | `/api/process-svg` | （可選）後端清理 SVG 並執行 `region_detect.py` |

---

## 資料庫結構

```sql
CREATE TABLE IF NOT EXISTS creations (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    title         TEXT    NOT NULL DEFAULT 'Untitled',
    template_id   TEXT    NOT NULL DEFAULT 'paint-bucket',
    svg           TEXT    NOT NULL,
    thumbnail     TEXT,
    palette_id    TEXT,
    region_count  INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
);
```

---

## 已知注意事項

- **匯出 `.svg` 格式**：目前匯出與存入資料庫的 SVG 是由 `fillCanvas` 與 `borderCanvas` 兩層 base64 PNG `<image>` 包裝而成，適合瀏覽器檢視與保存，但不是可編輯的向量 `<path>`。
- **儲存大小上限**：`POST /api/creations` 目前限制 SVG 字串最大 `4,000,000` bytes（約 4 MB）。
- **`preview.html` 批次匯出**：免後端預覽模式下不支援 `.zip` 批次匯出（僅支援單筆下載）。
- **旋轉／翻轉互動**：畫布旋轉或翻轉時，標籤會跟著轉換，且點擊座標換算尚未套用逆變換，建議在預設角度下填色。
