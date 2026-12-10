# 工作進度

前端目前版本與交接都在 `main`。每位組員更新自己的工作列。以下是暫用稱呼，確定分工後可換成姓名或 GitHub 帳號。功能範圍與開發順序見 [SPEC.md](SPEC.md)。

## 進行中交接

| 負責人 | 工作內容 | 狀態 | 所在分支 | 驗證與下一步 |
| --- | --- | --- | --- | --- |
| 組員 A（發起人） | 第一階段 PC Demo 前端 | 可操作版本已整合，前端仍待續作 | `main` | Chrome 已驗證選檔、確認後顯示播放器、換檔，以及原始 MP4 播放和拖曳。 |
| 組員 B | 接手第一階段 PC Demo 前端 | 待接手 | `main` | 先跑目前的前端，再記下確認要續做的項目。 |

## 暫停或交接紀錄

### 2026-12-10｜前端 Docker 環境

- 已加入根目錄的 `compose.yaml` 與 `frontend/Dockerfile`。Node.js 依鎖定檔建置，Nginx 在容器中提供靜態檔案。
- 已在 Windows 的 Docker Desktop（WSL 2）通過 `docker compose config --quiet` 與 `docker compose up --build -d`。Nginx 回傳 HTTP 200，Chrome 已確認頁面渲染、能選取 MP4，且選檔後可按「上傳並分析」。
- 接手第一步：執行 `docker compose up --build -d`，開啟 `http://127.0.0.1:8080`。

每次停在中途時，在工作列更新狀態，並在下方新增一筆交接紀錄。另一位組員與其使用的 Codex 或 Claude Code 先看最新相關紀錄，再從「接手第一步」繼續。

### 2026-12-10｜第一階段 PC Demo 前端

- 前端從 `codex/pc-demo-frontend` 整合至 `main`。組員 B 同步 `main` 後依此接手。
- `frontend/src/pages/DemoPage.tsx` 提供單一分析區。`frontend/src/components/VideoPicker.tsx` 在點按或拖放選好影片後，於原選檔區顯示檔名和「待上傳」。頁面使用深藍配色，從網站標題開始。
- 選擇 MP4 後顯示檔名與待上傳狀態。按下「上傳並分析」才會顯示本機播放器，並把「更換影片」移至播放器上方。換檔後回到待上傳狀態。實際上傳與分析待後端串接。
- `npm ci`、`npm run build` 及 Chrome 驗證已通過。使用測試 MP4 驗證原生進度條拖曳，並確認選檔後要按下按鈕才顯示播放器。團隊影片及模型輸出留待串接時驗收。
- 接手第一步：依 README 啟動前端，重跑選檔、按下「上傳並分析」、播放、拖曳與換檔，確認下一項前端改動後再繼續。前端驗收完成後再進入登入階段。推論串接時在既有結果區加入影片播放與拖曳進度條。
- 可在開發網址加上 `?design` 試配色，並用網址交接選擇。Codex 與 Claude Code 的 Modern Web Guidance 查閱方式已寫入 README 與 AGENTS。

### 交接範本

- 日期、負責人與任務：
- 接手人與最新可取得的提交：
- 本機尚未提交或推送的變更：
- 已完成、目前做到哪、相關檔案：
- 已驗證的操作或指令、結果、尚待驗證之處：
- 卡點或需要取得的素材：
- 接手第一步：
