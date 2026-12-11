# dragon-boat-website

2026 NDHU 雙人專案，目標是建立可操作、可展示的室內龍舟划槳 Demo 平台。

## 第一次開始

1. 確認已安裝 Git，且你的 GitHub 帳號可存取這個私有儲存庫。
2. 下載儲存庫並進入專案目錄。已經有本機副本的人直接進入該目錄即可。

   ```powershell
   git clone https://github.com/Bongo044152/dragon-boat-website.git
   cd dragon-boat-website
   ```

3. 先看 [STATUS.md 的進行中交接](STATUS.md#進行中交接)，再讀 [SPEC.md](SPEC.md) 和 [AGENTS.md](AGENTS.md)。Claude Code 透過 [CLAUDE.md](CLAUDE.md) 載入共用規則。
4. 確認工作區狀態，切到 `main` 並同步。接手時先讀 `STATUS.md` 的交接入口。

   ```powershell
   git status --short --branch
   git switch main
   git pull --ff-only origin main
   ```

5. 在 `STATUS.md` 登記任務。完成或中途交接時，寫下進度、驗證結果和接手第一步，把交接紀錄和程式一起提交，再執行 `git push origin main`。

## 啟動 Demo

### 使用 YOLO11n CPU 模型（Docker）

從團隊取得 `infer_sg11.py` 和 `paddle_pose_n3f960_s3_ep98.pt`，把兩個檔案放在同一個目錄。將下方範例的 `DRAGON_MODEL_DIR` 換成你電腦或部署主機的實際路徑，再從儲存庫根目錄加入模型 Compose 設定。

```powershell
$env:DRAGON_MODEL_DIR = 'D:\yolo11n-pose_v1\yolo11n-pose_v1'
docker compose -f compose.yaml -f compose.model.yaml up --build -d
```

模型目錄以唯讀方式掛載。PyTorch CPU 版與模型套件裝在容器內的 `/opt/model-venv`。轉接腳本把疊圖 MP4 交回網站，並在該任務的資料目錄保留端點 CSV，供重畫使用。沿用下方的 Docker 帳號與 HTTPS 設定。在本機使用 HTTP 時，需另外在容器環境設定 `DRAGON_LOCAL_HTTP=1`。

### 改用 NVIDIA GPU 推論

確認 Docker 可以存取 NVIDIA GPU。沿用同一個模型目錄與 Compose 專案名稱，並加上 `compose.gpu.yaml`，即可保留原有的測試帳號與資料 volume。以下是本機 HTTP 測試的 PowerShell 指令。

```powershell
$env:DRAGON_MODEL_DIR = 'D:\yolo11n-pose_v1\yolo11n-pose_v1'
$env:DRAGON_PORT = '8082'
@'
services:
  web:
    environment:
      DRAGON_LOCAL_HTTP: "1"
'@ | docker compose -p dragon-boat-pose-test -f compose.yaml -f compose.model.yaml -f compose.gpu.yaml -f - up --build -d
```

在 [本機 Demo](http://127.0.0.1:8082/) 登入後上傳影片。模型用 CUDA，FFmpeg 維持原有編碼流程。容器日誌會列出 GPU 名稱與模型配置的 GPU 記憶體。GPU 設定不可用時，任務會回報失敗。正式 HTTPS 部署省略本機 HTTP 覆寫。

### 使用 Docker

啟動 Docker Desktop（Windows 使用 Linux 容器），或使用已安裝 Docker Engine 與 Compose 的 Linux。從儲存庫根目錄執行：

```sh
docker compose up --build -d
docker compose ps
```

根目錄的 Dockerfile 建置前端，並由同一個 FastAPI 容器提供頁面與 API。Compose 預設綁定 `127.0.0.1:8080`，由 Caddy 將正式 HTTPS 網址反向代理到這個端口。依分配的端口設定 `DRAGON_PORT`。反向代理須容許影片上限所需的請求大小。SQLite 與影片保存在 `data` volume。

透過正式 HTTPS 網址登入前，先用 `docker compose exec web python -m scripts.create_user demo01` 建立帳號。本機若要用 HTTP 驗證，需在容器環境設定 `DRAGON_LOCAL_HTTP=1` 並以 loopback 網址開啟。正式部署省略此設定。

### 使用 Vite 開發

前端需要 Node.js 22.12 或更新版本。從儲存庫根目錄執行：

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

在 Chrome 或 Edge 開啟終端機顯示的本機網址。「影片分析」區支援點按和拖放 MP4，選好後在原選檔區顯示檔名與「待上傳」。接上推論後，分析產出的影片會在同一張卡片內播放。正式建置請執行 `npm.cmd run build`。若不在 Windows，指令中的 `npm.cmd` 可改成 `npm`。

登入後選擇一支 MP4，再按「上傳影片」。原本選檔的位置會顯示排隊或分析狀態及動態進度條，完成後在同一位置換成軌跡結果播放器。開發測試請使用合成影片或團隊授權的影片。

推論完成後可調整「槳影持續時間」（1–75 幀，預設 25 幀），再按「套用」。每條槳影保持原本的端點及線段長度，設定只影響它保留多久。重畫期間可繼續觀看上一版。結果也可開啟入水水平參考線並拖曳高度，或送出讚／倒讚、標籤和理由。

「推論紀錄」可切換同一帳號上傳過的影片。上傳下一支或重新整理頁面後，先前結果仍可從清單開啟。舊版沒有記錄檔名的任務會以任務編號顯示。

網站入口會查詢登入狀態。未登入時會顯示登入頁，不需要加 `?login`。

### 啟動登入後端

在另一個 PowerShell 視窗從儲存庫根目錄執行以下指令。開發環境已用 Python 3.13 驗證。

```powershell
Set-Location backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m scripts.create_user demo01
$env:DRAGON_LOCAL_HTTP = "1"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir app
```

建立帳號時依提示輸入至少 12 字的密碼。SQLite 預設存放於 `backend/data/accounts.sqlite3`，可用 `DRAGON_DB` 指定持久化路徑。Vite 會將 `/api` 轉送至 8000。完成前端建置後，FastAPI 也可從 8000 提供整套網站。

上傳服務需要 FFmpeg 和 ffprobe。檔案依任務存放在 `backend/data/uploads`，可用 `DRAGON_UPLOAD_DIR` 更改。單支上限為 512 MiB、5 分鐘，長短邊最多為 1920 和 1080 像素。部署時須核對代理限制、可用磁碟與檔案清理，原片與結果目前會保留。

### 接入推論程式

設定 `DRAGON_MODEL_EXECUTABLE` 為容器內的執行檔或 Python 腳本絕對路徑。程式接收兩個位置引數，依序為輸入 MP4 和輸出 MP4。成功時須寫出輸出檔並回傳 0，失敗則回傳非零。伺服器以單一 Uvicorn worker 啟動，依序分析，每次只跑一支，最多 8 個等待或處理中的任務。結果由 FFmpeg 轉為 H.264 MP4。未設定推論程式時只收件，已收件的舊任務須重新上傳才會排隊。

正式模型的程式、Python 相依和權重由部署環境提供。若使用 Python 腳本，它會在後端同一個 Python 環境執行。推論最多等 15 分鐘，結果轉碼最多等 5 分鐘。這兩個時間是目前實作值，正式部署依主機實測再調整。

正式環境以同網域 HTTPS 提供網站，省略 `DRAGON_LOCAL_HTTP`，並在反向代理設定登入請求限速。工作階段 Cookie 在正式環境使用 Secure，使用者工作階段最長 12 小時。部署前驗證 HTTPS、反向代理與登入流程。後端單元測試可在 `backend` 執行 `python -m unittest discover -s tests -v`。

## 前端開發指引

兩位組員可透過 Codex 或 Claude Code 按需用 [Modern Web Guidance](https://github.com/googlechrome/modern-web-guidance) 查元件實作、無障礙及瀏覽器相容性。Windows PowerShell 範例：

```powershell
npx.cmd --yes modern-web-guidance@latest search "accessible file input and error messages"
npx.cmd --yes modern-web-guidance@latest retrieve forms
```

先用 `search` 找相關指引，再把 `retrieve` 後面的名稱換成搜尋結果的 `id`。其他系統可使用 `npx`。這是按需執行的開發工具，網站依賴仍由 `frontend/package.json` 管理。

修改配色時，可在開發網址後加上 `?design`，比較預設配色或調整背景、卡片、拖放區與重點色。選好的顏色會保留在網址，可把網址貼給組員共享選擇。配色面板只在 Vite 開發模式出現。

## 儲存庫結構

- `README.md`、`SPEC.md`、`STATUS.md`、`AGENTS.md` 分別提供起步說明、功能規格、工作交接和 Codex、Claude Code 共用的協作指引。
- `.gitignore` 忽略本機環境變數、套件依賴、建置產物、本機資料庫及執行時產生的影片。
- `.gitattributes` 和 `.editorconfig` 統一跨平台的換行與文字編輯設定。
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
