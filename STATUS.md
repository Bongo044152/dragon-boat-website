# 工作進度

登入版在 `main`，公開免登入版在 `feat/public-mvp`（尚未併入 `main`）。每位組員更新自己的工作列。以下是暫用稱呼，確定分工後可換成姓名或 GitHub 帳號。功能範圍與開發順序見 [SPEC.md](SPEC.md)。

## 進行中交接

- Justin0326 已驗收本機播放器與動作時間軸。幀數合併為單一滾輪，中間數字可輸入，滾動具過渡動畫。滑鼠往前滾減少、往後滾增加；觸控往上滑增加、往下滑減少。動作時間軸直接拖曳白色虛線，刻度與數據摘要分列。前端建置、Chrome 本機流程及模擬觸控通過。正式部署前用 iPhone Safari 複驗觸控與全螢幕。

- Justin0326 完成上傳解析度及轉檔任務。Chrome 以合成影片驗證 540p 拒絕、1440p 縮到 1080p 及 HEVC MOV 轉 H.264。FastAPI 也已驗證拒絕 540p，合規影片的本機 CPU 推論通過。未支援 HEVC 解碼的瀏覽器需先在其他工具轉檔。接手請用實際 iPhone 原片驗證 Safari 轉檔、疊圖下載與相簿播放。

| 負責人 | 工作內容 | 狀態 | 所在分支 | 驗證與下一步 |
| --- | --- | --- | --- | --- |
| 組員 A（發起人） | 槳影調整、入水參考線、反饋與推論紀錄 | 本機已驗證 | `main` | 已在本機 GPU 測試站驗證重畫、水平線、反饋儲存與歷史切換。 |
| 組員 B（Justin0326） | 正式主機整合與驗收 | 待驗收 | `main` | 依下方接手步驟設定模型路徑，跑完整上傳、推論及播放流程。 |
| Codex（協助 Bongo） | 公開免登入 MVP | 本機已驗證 | `feat/public-mvp` | 兩核容器內已驗證 Chrome 播放、反饋與捐片，並用團隊 CPU 權重驗證橫向、帶旋轉資訊的直向合成影片及暫存清除。仍待手機原片與公開部署審核。 |
| Codex（協助 Bongo） | 上傳與推論進度條 | 本機已驗證 | `feat/public-mvp` | Chrome 驗證限速上傳與中途進度。團隊模型驗證 120 幀逐批回報。測試站已依要求停止。 |
| Codex（協助 Bongo） | 座標直出、分段計時與播放器介面 | 本機已驗證 | `feat/public-mvp` | 真實短片、帶旋轉資訊的合成影片及容器計時通過。Chrome 驗證幀數輸入、水平線與 300px 版面。 |
| Claude Code（協助 Bongo） | 下載槳影影片 | 本機已驗證 | `feat/public-mvp` | 瀏覽器端用 WebCodecs 匯出，新增前端依賴 `mediabunny`。改動在 `ResultPlayer.tsx`、`drawTrail.ts`、`exportWorker.ts`、`main.css`、`package.json`。容器內建置通過，Chrome 以合成影片和模擬 API 驗證下載與取消。待用真實原片及手機驗收。 |
| Claude Code（協助 Bongo） | 排隊人數顯示、推論進度條、全螢幕與播放控制列、結果保留 30 分鐘 | 本機已驗證 | `feat/public-mvp` | 容器內用團隊模型驗證排隊人數（1、2、取消後遞減）與逐批進度，未輪詢 70 秒任務仍完成。Chrome 以模擬驗證全螢幕疊圖。尚未在 Firefox、Safari 與手機驗證全螢幕和自訂控制列。 |
| Claude Code（協助 Bongo） | 清除登入版程式與文件整理 | 本機已驗證 | `feat/public-mvp` | 已刪除登入、推論紀錄、舊版重畫腳本與帳號測試，移除對應樣式，文件已更新。 |

**公開 MVP 接手第一步**（公開版尚未併入 `main`，在 `feat/public-mvp`）：依 [README.md](README.md#啟動-mvp) 使用有 CPU 配額的容器建置，跑完一次分析與反饋，再從手機實測原片播放與疊圖。

**既有登入版交接（提交 `63650ca`）**：同步該版，向團隊取得模型腳本 `infer_sg11.py` 和權重 `paddle_pose_n3f960_s3_ep98.pt`，設定 `DRAGON_MODEL_DIR`，依該版 README 啟動 Docker。建立或沿用驗收帳號，以未疊圖原片驗證登入、上傳、推論、播放、跳轉、槳影調整、入水參考線、反饋和推論紀錄。

## 暫停或交接紀錄

### 2026-12-12｜對外開放與資源限制

- Caddy 已把公開網址指向主機的 `127.0.0.1:18100`。2026-12-13 起網址是 `www.dragon.bongo.men`（原 `boat.bongo.men` 已停用）。
- 同一 IP 最多同時 2 筆分析（`X-Forwarded-For`）；捐贈不限次數，5 GiB 滿了就拒收。
- `deploy/compose.yaml` 加上記憶體 4 GB、pids 256、log 輪替、`cap_drop`、`no-new-privileges`。

### 2026-12-12｜部署失敗通知

- 更新 unit 接上主機的 `custom-failure-notify`。pull 失敗連續第 5 次才通知一次。

### 2026-12-12｜推論改用 6 個大核心、上傳畫面置中

- `deploy/compose.yaml`：`cpus` 2 → 6，以 `taskset` 綁大核心。主機上的 compose 需手動更新。
- 上傳進度區塊置中，上傳中的檔名下方改顯示「上傳中」。

### 2026-12-12｜主機部署完成

- `server` 已啟用 `custom-dragon-boat-update.timer`，網站在 `127.0.0.1:18100`，版本 `68ae5ec`。
- 以 2 秒合成影片走完上傳、推論、取回結果，約 5 秒。尚未用真實影片驗收。
- 接手第一步：設定 Caddy 指向 `127.0.0.1:18100`，再用團隊原片驗收。之後發版：GitHub Actions 執行 **Deploy**。

### 2026-12-12｜權重進 repo

- `model/paddle_pose_n3f960_s3_ep98.pt` 會烤進 `model` image，部署端不再掛載模型資料夾。`compose.model.yaml` 的掛載保留，本機操作不變。
- 換權重時替換 `model/` 內的檔案並同步 `run_yolo11n_pose` 的檔名。

### 2026-12-12｜CD（pull 式部署）

- CI 在 `main` 通過後建 CPU model image 推到 GHCR；`deploy.yml` 手動把指定 commit 標成 `prod`；`server` 用 `deploy/update.sh` 加 systemd timer 拉取。設定步驟見 `deploy/README.md`。
- `update.sh` 已用本機臨時 registry 驗證首次部署、無變更、壞版本回退、不重試、下一版部署。
- 尚未驗證：`server` 端設定、GHCR 拉取、真實模型推論。

### 2026-12-12｜CI 與 Claude review 觸發條件

- 新增 `.github/workflows/ci.yml`：PR 與 push `main` 時檢查 compose 檔、建置 web image、啟動後確認首頁回應。不建置 `model` stage。
- `claude-code-review.yml` 移除 `synchronize`，PR 之後的 push 不再自動重審；需要時留言 `@claude`。
- 本機 Docker 以相同指令驗證通過。CD 尚未實作。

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

### 2026-12-10｜Justin0326 接手 PC Demo

- 在 Windows 使用 Node.js 26.15.0、npm 11.21.3 完成建置。Chrome 自動化測試使用本機合成 MP4，通過點選、模擬拖放、多檔與格式錯誤、播放、暫停、跳轉、損壞檔案復原、長檔名及換檔測試。
- `frontend/src/components/VideoPicker.tsx` 在換檔無效時清除尚未確認的舊檔，停用「上傳並分析」。若已進入播放畫面，則保留原預覽。測試腳本僅供本機驗收，未納入專案。
- 接手時用團隊 MP4 手動拖放、確認播放並拖曳時間軸，再換檔測試。網站仍只播放本機影片，尚未串接上傳和模型。

### 2026-12-10｜影片相容性與第二階段開始

- 舊分析輸出有兩支 mp4v 無法在測試用 Chrome 預覽，轉成 H.264 的短片可播放。已將一次一支、預覽失敗處理及伺服器編碼要求寫入 SPEC。後端轉碼尚未實作。
- 本機 Chrome 和 Edge 以合成影片驗證多檔拒絕、損壞檔案、mp4v 提示、H.264 換檔復原、播放及跳轉，正式建置通過。
- `frontend/src/pages/LoginPage.tsx` 可在開發網址加 `?login` 預覽。尚未接 API，帳密欄位與提交按鈕停用。Demo 仍可直接開啟，部署前須完成後端保護。

### 2026-12-10｜串接登入與工作階段

- 新增 FastAPI、SQLite 帳號初始化與建立帳號指令。帳號密碼以加鹽 PBKDF2 雜湊儲存，登入工作階段最長 12 小時。
- 網站開啟時會確認登入狀態，移除 `?login` 預覽入口。登入後依舊可測試本機影片預覽。
- 前端建置、SQLite 單元測試和 Chrome 整合測試通過。測試涵蓋錯誤帳密、登入、重新整理、影片預覽及清除 Cookie 後回到登入。
- 依 README 建立帳號並啟動服務。Bongo 主機、正式 HTTPS 及模型串接仍待驗收。

### 影片上傳與收件

- 以 `32ed7b9` 為開發基準，保留先前的 Docker 開發紀錄。
- 快速建置與本機 Chrome 驗證通過，涵蓋登入後上傳合成 MP4、損壞檔案拒絕、原片預覽、任務查詢及未登入回應。上傳暫存保留，等待正式推論、結果串接和清理機制。
- 週六目標是在 Bongo 主機用一支實際影片跑完整流程，週日正式部署並由團隊驗收，週一才交付體育組。

### 推論流程與部署交接

- 新增單工任務執行、失敗後重傳、H.264 結果及受保護的 HTTP Range 播放。正式模型透過 `DRAGON_MODEL_EXECUTABLE` 接入。未設定時只收件。上傳限制為 512 MiB、5 分鐘、1080p。
- Chrome 使用本機合成影片與測試推論程式驗證分析失敗、重試成功、播放、HTTP Range 回傳 206、未登入拒絕及其他帳號無法取得結果。前端建置和兩項帳號單元測試通過。
- 根目錄 Dockerfile 將前端與 FastAPI 放在同一容器，Compose 使用持久化 volume。此電腦無 Docker，容器建置及 Caddy 的 HTTPS 路徑待 Bongo 主機驗收。
- 尚待正式模型與權重路徑、主機部署、影片清理策略，以及以真實影片測試 Chrome 和 iOS Safari。
- 接手第一步：同步 `main`，依 README 在主機建置映像並建立驗收帳號。取得正式模型的輸入輸出指令後，設定 `DRAGON_MODEL_EXECUTABLE`，用一支真實影片驗證從登入到結果播放。

### 2026-12-11｜YOLO11n 正式權重本機串接

- 加入 `compose.model.yaml`、獨立模型 venv 與推論轉接腳本。Docker 以唯讀方式掛載模型資料夾，網站透過既有工作佇列執行推論。
- 在本機 Docker 和 Chrome 以模型資料夾既有疊圖影片的 2 秒片段驗證登入、上傳、CPU 推論、結果播放與跳轉。該段 60 幀全部有偵測，結果為 960×540，影片端點回傳 HTTP 206。
- 模型測試容器使用 `127.0.0.1:8082`。正式主機還需以未疊圖的團隊原片驗收 HTTPS 和結果播放。

### 2026-12-11｜前端任務狀態與結果播放器

- 上傳後保留檔名與換檔入口，結果區顯示排隊、分析或完成狀態。自動查詢期間顯示最後確認時間，連線暫時中斷時保留最後已知狀態。
- 只在分析完成後顯示結果播放器。前端建置與 Chrome 模擬 API 驗證通過，涵蓋排隊、查詢失敗與恢復、處理中，以及完成後才掛載播放器。

### 2026-12-11｜NVIDIA GPU 模型推論

- 加入 `compose.gpu.yaml`，選用容器 venv 的 CUDA 版 PyTorch。網站與 FFmpeg 流程沿用原設定。
- 建置 GPU 映像成功。Docker 內使用正式權重，從 RTX 4060 Laptop GPU 偵測 60 幀並輸出約 2 秒的 960×540 H.264，PyTorch 峰值配置 282 MiB。測試使用既有疊圖影片短片。
- 已切換本機 Demo 到 GPU 版並確認原測試帳號仍在。重啟時沿用同一個 Compose 專案名稱以保留資料 volume。

### 2026-12-11｜分析進度與播放器共用影片區

- 上傳後在原影片區顯示排隊或分析狀態與動態進度條。後端回報完成後，同一位置顯示軌跡影片。已移除下方的獨立結果區。
- 前端建置與 Chrome 狀態切換測試通過，已在本機 `8082` 更新靜態檔案，模型容器沒有重啟。下次重建 Docker 映像會從目前原始碼建置這版介面。

### 2026-12-11｜槳影縮放、入水參考線與反饋

- 槳影線段長度（50%–150%，預設 100%）改在推論完成後調整。重畫時以兩端點中點伸縮線段，維持模型輸出座標和端點標記。
- 結果播放器提供可手動拖曳的入水水平參考線。分析完成後可給讚／倒讚、選標籤及填理由，SQLite 保存每筆任務最後一次反饋。
- `8083` 已驗證拖曳水平線、複選標籤與反饋寫入。新版獨立 GPU 測試站 `127.0.0.1:8084` 已用 Chrome 驗證同一筆任務從 100% 調到 125% 再回到 100%。日誌只有一次 GPU 推論，兩次重畫前後端點 CSV 的雜湊一致。
- 接手第一步：用團隊原片驗收調整前後的槳影。同一筆新任務可反覆套用長度，重畫時可繼續看上一版。舊任務若未保留座標，需重新上傳。

### 2026-12-11｜推論紀錄

- 影片分析頁新增「推論紀錄」，可選擇同一帳號上傳過的任務。新任務記錄原檔名與建立時間，舊資料沿用任務編號。清單以新到舊分頁。
- 已在 `8084` 更新測試站並保留帳號與既有任務。Chrome 實測上傳兩支影片、切回較早結果、重新整理後重開另一筆。另確認其他帳號的任務不會出現在清單，且直接請求仍被拒絕。
- 接手第一步：以團隊帳號上傳兩支短片，再從紀錄切換驗收。

### 2026-12-11｜槳影持續時間

- 槳影調整改為保留幀數（1–75 幀，預設 25 幀）。每道槳影沿用原始端點和線段長度。舊結果有保存端點時，可從「推論紀錄」開啟並重新套用。

### 2026-12-11｜桌面雙欄介面

- 桌面左側顯示影片及處理狀態，右側依序顯示推論紀錄與操作。結果出來後槳影、水平線和反饋留在右欄。窄螢幕使用單欄。
- 已在本機 `8084` 更新前端。Chrome 已驗證桌面雙欄、水平線顯示和窄螢幕排列，也已用同一筆既有結果套用 5 幀與 40 幀，確認兩次重畫都沿用已保存的座標。
- 接手第一步：同步最新 `main`，依 README 重建 Docker 映像。登入後從右欄的「推論紀錄」開啟一筆結果，分別套用 5 幀與 40 幀並比較消退時間，再驗收手機上的單欄排列。若舊任務未保存座標，請先重新上傳。

### 2026-12-12｜管理 API（Claude Code 協助 Bongo）

- 網站多一個管理 port（容器 8001，主機 `127.0.0.1:18101`）：狀態、進行中與最近的分析、回饋連同捐贈影片、log、上下架（連同自動更新）、重啟。規格在 `deploy/admin-api.json`，程式在 `backend/app/admin.py`。
- 資料庫：`feedback` 加 `video` 欄（啟動時自動補），新增 `analysis` 表。向後相容。
- `update.sh` 下架時略過，並回報部署結果給網站。
- 本機用部署用的 compose 與合成影片驗證過 API、舊 schema 升級、上下架、重啟，以及 `update.sh` 的部署、回退、pull 失敗。
- 已部署到 `server`（`2beabb5`），`deploy/` 檔案已同步，原有的一筆測試回饋已接上影片。部署前的資料庫備份在 `~/.local/share/dragon-boat/backup/`。接手第一步：依 `deploy/admin-api.json` 開發管理介面。

- 追加 `GET /admin/health`（健康檢查、API 版本 `1.1`、image 的 git commit）。commit 由 `ci.yml` 用 `--build-arg DRAGON_COMMIT` 帶入。本機用 web image 掛載程式驗證過 200 與 503；model image 的 build arg 由 CI 建置，部署後以 `health` 的 `commit` 確認。README 與 `deploy/README.md` 已同步。

### 2026-12-13｜維護頁、404 頁與中斷訊息（Claude Code 協助 Bongo）

- 新增維護頁與 404 頁。被後台取消、下架、重啟或更新打斷的分析，前端顯示各自的原因。
- 相關檔案：`backend/app/{pages,jobs,main,admin}.py`、`DemoPage.tsx`、`ResultFeedback.tsx`。已接在 Justin0326 的上傳前轉檔之後（`314925e`）。
- 本機用 web image 加假推論腳本，以 Chrome 驗證各種中斷訊息、404、維護頁與上傳途中下架。未用真實模型，手機未驗證。
- 已部署到 `server`（`ceddc0c`，含 `314925e`），公開網址的首頁與 404 頁確認過。接手第一步：用手機原片跑一次轉檔、分析與疊圖。

### 2026-12-13｜公開 API 規格（Claude Code 協助 Bongo）

- 新增 `deploy/public-api.json`（說明在 `backend/app/schemas.py`），管理 port 可取得同一份。管理 API 版本升到 `1.2`。
- 本機確認公開 port 不提供規格、下架期間管理 API 照常回應、上傳正常。
- 與本次提交一起部署到 `server`，以 `/admin/health` 的 `commit` 確認版本。

### 2026-12-13｜Discord 推送規則（Claude Code 協助 Bongo）

- 管理 API 新增 `/admin/notify`（`backend/app/notify.py`），版本 `1.3`。規則可組合讚踩、有無評論、有無影片、標籤，另有分析失敗與上下架事件。
- 本機以假的接收端驗證規則比對與發送，沒有打過真的 Discord。
- 與本次提交一起部署到 `server`。部署後尚未設定 webhook。

### 2026-12-13｜團隊雲端模式（Claude Code 協助 Bongo）

- 依 Dragon Cloud 端提出的需求實作前端：`cloud.ts`、`DemoPage.tsx`、`ResultPlayer.tsx`、`VideoPicker.tsx`。後端與 API 未改。
- 本機用 Chrome 加假的雲端小視窗驗證：無憑證時不出現、憑證保存與網址清除、其他來源訊息被忽略、從雲端選、影片與 CSV 存雲端、彈出視窗被擋。尚未和真的 Dragon Cloud 串接。
- 待確認：需求寫 `blade` 是槳尖端，但網站畫面把模型第二點當槳根再估算槳尖（見「驗收流程」）。
- 與本次提交一起部署到 `server`。接手第一步：和 Dragon Cloud 實際串接驗收。

### 交接範本

- 日期、負責人與任務：
- 接手人與最新可取得的提交：
- 本機尚未提交或推送的變更：
- 已完成、目前做到哪、相關檔案：
- 已驗證的操作或指令、結果、尚待驗證之處：
- 卡點或需要取得的素材：
- 接手第一步：
