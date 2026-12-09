# dragon-boat-website

2026 NDHU 雙人專案，目標是建立可操作、可展示的室內龍舟划槳 Demo 平台。

## 第一次開始

1. 確認已安裝 Git，且你的 GitHub 帳號可存取這個私有儲存庫。
2. 下載儲存庫並進入專案目錄。已經有本機副本的人直接進入該目錄即可。

   ```powershell
   git clone https://github.com/alanson123/dragon-boat-website.git
   cd dragon-boat-website
   ```

3. 閱讀 [SPEC.md](SPEC.md) 的功能需求、[AGENTS.md](AGENTS.md) 的協作規則，以及 [STATUS.md](STATUS.md) 的分工與進度。
4. 新任務從最新的 `main` 建立工作分支，把範例中的 `first-task` 換成你的任務名稱。若接手既有任務，從 `STATUS.md` 記錄的分支或 PR 繼續。

   ```powershell
   git status --short --branch
   git switch main
   git pull --ff-only
   git switch -c codex/first-task
   ```

5. 在 `STATUS.md` 登記自己的任務。中途暫停時填寫交接紀錄。完成後記錄驗證結果，並依照協作流程開 Pull Request 供另一位組員檢查。

## 啟動 Demo

前端需要 Node.js 22.12 或更新版本。從儲存庫根目錄執行：

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

在 Chrome 或 Edge 開啟終端機顯示的本機網址。「影片分析」區支援點按和拖放 MP4，選好後在原選檔區顯示檔名與「待上傳」。接上推論後，分析產出的影片會在同一張卡片內播放。正式建置請執行 `npm.cmd run build`。若不在 Windows，指令中的 `npm.cmd` 可改成 `npm`。

要測試播放器，點按「選擇影片」挑一支自己的 MP4，再按「上傳並分析」。確認後才會顯示播放器，可播放或拖曳進度條。檔名和「更換影片」會移到播放器上方。這個前端流程在本機執行，頁面會標示「分析功能尚未實作」。

## 前端開發指引

兩位組員和 Codex 可按需用 [Modern Web Guidance](https://github.com/googlechrome/modern-web-guidance) 查元件實作、無障礙及瀏覽器相容性。Windows PowerShell 範例：

```powershell
npx.cmd --yes modern-web-guidance@latest search "accessible file input and error messages"
npx.cmd --yes modern-web-guidance@latest retrieve forms
```

先用 `search` 找相關指引，再把 `retrieve` 後面的名稱換成搜尋結果的 `id`。其他系統可使用 `npx`。這是按需執行的開發工具，網站依賴仍由 `frontend/package.json` 管理。

修改配色時，可在開發網址後加上 `?design`，比較預設配色或調整背景、卡片、拖放區與重點色。選好的顏色會保留在網址，可把網址貼給組員共享選擇。配色面板只在 Vite 開發模式出現。

## 儲存庫結構

- `README.md`、`SPEC.md`、`STATUS.md`、`AGENTS.md` 分別提供起步說明、功能規格、工作交接和 Codex 協作指引。
- `.gitignore` 忽略本機環境變數、套件依賴、建置產物、本機資料庫及執行時產生的影片。
- `.gitattributes` 和 `.editorconfig` 統一跨平台的換行與文字編輯設定。`.github/pull_request_template.md` 提供 PR 說明格式。
- [SPEC.md](SPEC.md) 的技術選型採 React、TypeScript、Vite 前端，登入階段加入 FastAPI 與 SQLite。
- 前端套件列在 `frontend/package.json`，版本由 `frontend/package-lock.json` 鎖定。開始實作後端時，Python 套件列入 `backend/requirements.txt`。

```text
frontend/
  src/
    components/    共用介面元件
    pages/         Demo 與登入頁面
    styles/        全域及共用樣式
  public/          可公開存取的靜態素材
backend/
  app/             FastAPI 應用程式
  scripts/         資料庫初始化與帳號建立指令
  migrations/      資料庫結構變更
```

推論產出的受保護影片由後端提供，放在公開目錄以外。
