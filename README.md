# dragon-boat-website

2026 NDHU 雙人專案，目標是建立可操作、可展示的室內龍舟划槳 Demo 平台。

## 第一次開始

1. 確認已安裝 Git，且你的 GitHub 帳號可存取這個私有儲存庫。
2. 下載儲存庫並進入專案目錄。已經有本機副本的人直接進入該目錄即可。

   ```powershell
   git clone https://github.com/alanson123/dragon-boat-website.git
   cd dragon-boat-website
   ```

3. 先看 [STATUS.md 的進行中交接](STATUS.md#進行中交接)，再讀 [SPEC.md](SPEC.md) 和 [AGENTS.md](AGENTS.md)。Claude Code 透過 [CLAUDE.md](CLAUDE.md) 載入共用規則。
4. 新任務從最新的 `main` 建立工作分支，把範例中的 `first-task` 換成你的任務名稱。若接手既有任務，從 `STATUS.md` 記錄的分支或 PR 繼續。

   ```powershell
   git status --short --branch
   git switch main
   git pull --ff-only
   git switch -c codex/first-task
   ```

5. 在 `STATUS.md` 登記自己的任務。中途暫停時填寫交接紀錄。完成後記錄驗證結果，並依照協作流程開 Pull Request 供另一位組員檢查。

## 啟動 Demo

目前專案處於文件初始化階段。第一個可執行版本加入後，在這裡補上環境需求、安裝指令、啟動指令與展示步驟。

## 儲存庫結構

- `README.md`、`SPEC.md`、`STATUS.md`、`AGENTS.md` 分別提供起步說明、功能規格、工作交接和 Codex 協作指引。
- `.gitignore` 忽略本機環境變數、套件依賴、建置產物、本機資料庫及執行時產生的影片。部署所需的範例 MP4 可隨前端放在素材目錄。
- `.gitattributes` 和 `.editorconfig` 統一跨平台的換行與文字編輯設定。`.github/pull_request_template.md` 提供 PR 說明格式。
- [SPEC.md](SPEC.md) 的技術選型採 React、TypeScript、Vite 前端，登入階段加入 FastAPI 與 SQLite。目錄已備妥，開始實作時再加入對應的套件設定、鎖定檔及啟動步驟。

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

本機測試可以使用範例 MP4。正式部署的受保護影片由後端提供，放在公開目錄以外。
