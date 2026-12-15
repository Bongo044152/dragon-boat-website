# dragon-boat-website

2026 NDHU 室內龍舟划槳 Demo。公開頁面提供一次性影片分析。上傳 MP4 後由伺服器推論，瀏覽器用本機原片播放並疊上運動軌跡。

## 開始之前

開工前讀 [STATUS.md 的進行中交接](STATUS.md#進行中交接) 和 [AGENTS.md](AGENTS.md)，確認工作區狀態並同步 `main`。v1 定版後 `main` 受保護：一律從 `main` 開新分支，經 PR 合併，不直接推送。完成或中途交接時，更新 `STATUS.md` 的進度、驗證結果和接手第一步。

## 啟動 MVP

需要 Docker Engine、Compose 與 Buildx。把團隊的 `paddle_pose_s3f960_v1.2_s2_ep86.pt` 放在模型資料夾。模型權重以唯讀方式掛載。

第一次建立專用建置容器，限制 BuildKit 為兩個 CPU 核心的運算量。以下為 Bash 指令。

```sh
docker buildx create --name dragon-capped --driver docker-container \
  --driver-opt cpu-period=100000,cpu-quota=200000 --bootstrap
docker inspect --format '{{.HostConfig.CpuQuota}}/{{.HostConfig.CpuPeriod}}' \
  buildx_buildkit_dragon-capped0
```

檢查結果應為 `200000/100000`。建置 CPU 模型並啟動服務。

```sh
export DRAGON_MODEL_DIR=/path/to/team-model
docker buildx build --builder dragon-capped --target model --load \
  -t dragon-boat-web:pose-cpu .
docker compose -f compose.yaml -f compose.model.yaml up -d --no-build
```

服務預設開在 `http://127.0.0.1:8080`。用 `DRAGON_PORT` 選擇其他本機端口。正式部署由同網域 HTTPS 反向代理到這個端口。Compose 服務有 `cpus: 2.0`，同時只跑一筆推論。未載入模型的基本映像可檢查頁面，但上傳會顯示尚未設定模型。

### NVIDIA GPU

沿用限制 CPU 的 Buildx builder，並使用 GPU 設定。

```sh
docker buildx build --builder dragon-capped --target model \
  --build-arg DRAGON_TORCH_VARIANT=cu126 --load -t dragon-boat-web:pose-gpu .
docker compose -f compose.yaml -f compose.model.yaml -f compose.gpu.yaml up -d --no-build
```

## 驗收流程

上傳與分析結果共用頂欄。可從「使用說明」重開指南，分析後可按「更換影片」，也可用最右側的太陽或月亮切換主題。時間軸緊接在播放器下方。桌面右欄依序顯示本槳數據、分析設定、回饋與下載，窄螢幕時移到時間軸下方。

首頁會說明如何分析影片、何時下載結果，以及如何回饋與選擇提供影片供模型訓練。「我知道了」倒數兩秒後才可按下。勾選「不再顯示」並按「我知道了」後，同一瀏覽器之後會略過提示，從「使用說明」隨時可以重開，重開時沒有這個勾選框。要恢復自動提示須清除網站資料。開啟減少動態效果時，網站彈窗直接顯示，歡迎視窗的倒數照常。

結果播放器預設顯示入水水平參考線，位置在影片底部往上四分之一。播放器用橘色標示線上方的槳葉，並以水藍色標示線下部分。槳葉跨線時會同時顯示兩色，綠點仍代表估算的槳尖。未取得的單槳數據會在原欄位顯示「—」。

開啟入水水平參考線後，模型回傳握把端與槳根，沿兩點方向延伸以估算槳尖，槳葉比例預設 20%，請依實際槳具調整。槳根向下越過水平線為入水，角度取越線前一幀。槳葉完全離開水面為出水，角度取離水瞬間。角度以畫面中槳軸與水平線的夾角表示（0–90°）。滑鼠移到水中區段可查看入水至出水的秒數。回槳時間從出水算到下一次入水。拖曳參考線會即時更新，點選時間可回看影片。偵測中斷時不跨缺口配對。

1. 開首頁，選一支 MP4 或 MOV。上傳短邊須至少 720 像素、至多 1080 像素，長邊至多 1920 像素。單支上限為 512 MiB、5 分鐘。符合限制的 H.264 MP4 可以直接上傳。超出尺寸或大小上限、MOV 或其他編碼（例如 iPhone 的 HEVC）會先顯示轉檔選項。有支援的瀏覽器會在本機等比例轉成 H.264 MP4，有聲音時輸出 AAC。遇到無法解碼或編碼的裝置，可先在其他裝置或工具匯出相容影片。
2. 按「上傳並分析」。上傳顯示傳輸百分比，排隊時顯示前面還有幾人，分析顯示準備、已推論幀數及整理結果。顯示分析百分比期間，「分析中…」會持續播放波浪動畫。其他等待狀態開始時，標題會短暫播放動畫。開啟減少動態效果的裝置會顯示靜態文字。完成後以實際上傳的版本播放並疊圖。若本機轉過檔，下載與同意保留的影片也使用該版本。
3. 用播放與暫停圖示控制影片。播放鍵右側是音量按鈕，點一下靜音或取消，滑鼠移上去會向右展開音量滑桿。拖曳播放器進度條，或直接拖動作時間軸上的虛線，確認影片、槳影和時間一同更新。滑鼠移到問號上或點一下問號，可查看動作時間軸、本槳數據與分析設定的說明。滑鼠往前滾會減少幀數，往後滾會增加。觸控裝置上，手指往上滑會增加幀數，往下滑會減少。點輪子中間的數字可直接輸入。槳葉比例也可以點數字直接輸入。全螢幕旁的倍率按鈕可調整播放速度。拖曳水線右側把手可調整水平參考線。瀏覽器未提供原生全螢幕時，可使用網頁內放大，右下角可退出。
4. 按「下載槳影影片」。瀏覽器以 WebCodecs（Mediabunny）在背景 Worker 重新編碼，需支援 H.264 編碼的瀏覽器。確認下載檔有槳影和原聲（不含水平參考線），並可中途取消。
5. 在結果頁按「提供回饋」，點讚或倒讚，再從對應的優點或問題標籤中選擇並留言。切換評價會清除原先的標籤並保留留言。兩種評價都可「只送出回饋」或「送出回饋並提供影片」。測一次只送回饋，確認沒有儲存影片。用另一筆任務開啟影片提供確認，按「取消」會回到表單，按「同意並上傳」才會另行上傳。送出後可從「查看回饋」重開視窗。
6. 再上傳一支影片，在分析完成前按「取消分析」或關閉頁面。測試用容器可檢查 `/tmp/dragon-inference`，確認工作停止並清除該次暫存。重開首頁從選片開始。只是切到其他分頁或 App 時分析會繼續跑完，結果保留 30 分鐘。

分析完成且尚未匯出影片時，按「更換影片」或「從雲端選擇」會先提醒下載，可留在此頁或捨棄並離開。重新整理、上一頁或關閉分頁時由瀏覽器顯示通用離頁提醒，部分行動瀏覽器可能不顯示。下載影片或成功儲存影片到雲端後，該影片不再提醒；下載 CSV 不會解除影片提醒。

將滑鼠移到結果影片上，往前滾可放大影片與槳影，最高 300%。往後滾可縮小到完整畫面。放大後可拖曳影片或右上角小地圖上的框即時移動畫面，也可點選小地圖跳到對應位置。聚焦小地圖後可按方向鍵移動。匯出影片仍使用完整畫面。

可用滑鼠選取影片上的槳角、右欄的單槳數據或動作時間軸下方的摘要，再按 Ctrl+C 複製。想記下特定時刻的入出水數據，可先暫停影片。

## 資料與資源

- 推論用原片與槳端點資料只存在容器的暫存目錄。伺服器回傳時間戳與座標，瀏覽器繪製槳影。完成或取消後清理暫存。
- 容器日誌以 `dragon_timing` 記錄上傳、驗證、排隊、影片時間戳、模型載入、解碼讀取、推論、平滑、回應組裝和清理的耗時。
- `data` Docker volume 保留 `/data/mvp/` 下的 `feedback.sqlite3`（回饋與分析紀錄）、`donations/`、`state.json`（上下架狀態）與 `logs/`。候選影片掛在對應的回饋紀錄上，刪除回饋時一起刪。候選影片區上限為 5 GiB。
- 最多同時接收兩筆推論上傳，包含正在傳輸、排隊及推論中的任務最多四筆。每次只允許一筆自願素材上傳。
- 先前登入版本的資料仍在原本位置。新版只使用 `/data/mvp` 儲存回饋和候選影片。

## 管理 API

部署版在另一個 port 提供管理 API（健康檢查與版本、狀態、分析、回饋與影片、log、上下架、重啟、Discord 推送規則），只綁主機本機、沒有驗證。用法見 [deploy/README.md](deploy/README.md#管理-api)，規格是 [deploy/admin-api.json](deploy/admin-api.json)；前端使用的公開 API 規格是 [deploy/public-api.json](deploy/public-api.json)。本機的 `compose.yaml` 沒有開啟；要開就設環境變數 `DRAGON_ADMIN_PORT` 並對應 port。

## 團隊雲端模式

從 Dragon Cloud 用 `https://www.dragon.bongo.men/#dc=<憑證>` 開啟時，該分頁多出「從雲端選擇」、CSV 下載與「存到雲端」。沒有憑證時畫面和一般訪客相同。憑證只存在 `sessionStorage`，網站不解析、不送給自己的伺服器。

- 雲端網址寫死在 `frontend/src/components/cloud.ts`，小視窗訊息協定也在那裡與呼叫端。
- 網站只和雲端的小視窗用 `postMessage` 溝通，回應不可帶 `Cross-Origin-Opener-Policy: same-origin`。
- CSV 欄位是 `time_s,grip_x,grip_y,blade_x,blade_y`，`blade` 是模型回傳的第二個點，沒偵測到的幀只有時間。

## 維護、404 與中斷訊息

- 內部人員可用通行連結略過下架（管理 API 的 `/admin/access-keys`，有效期最多 30 天）。
- 下架時頁面顯示「網站維護中」，不存在的網址顯示 404 頁（`backend/app/pages.py`，不依賴前端建置）。
- 分析被管理員取消、下架、重啟或更新打斷時，該使用者的請求回 410 和對應原因，訊息在 `backend/app/jobs.py` 的 `INTERRUPTIONS`。紀錄存在 `/data/mvp/interrupted.json`，只留最近 100 筆。
- 網站容器沒在執行的那幾秒，反向代理回 502，不會出現上述頁面。

現況與待辦見 [STATUS.md](STATUS.md)，v1 前的交接紀錄已封存在 [docs/archive](docs/archive/)。

## 前端開發指引

可按需使用 [Modern Web Guidance](https://github.com/googlechrome/modern-web-guidance) 查詢原生元件、鍵盤操作與瀏覽器相容性，並在 Chrome 或 Edge 實際驗證受影響流程。開發環境可在網址加上 `?design` 試配色。
