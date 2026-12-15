# 工作進度

## v1 定版（2026-12-16）

網站正式進入 **v1**。v1 的範圍就是目前 `main` 上已部署的公開免登入版：

- 公開網址 `www.dragon.bongo.men`，上傳 MP4／MOV，伺服器推論，瀏覽器疊槳影、入水參考線、單槳數據、動作時間軸、下載槳影影片、回饋與自願提供影片。
- 模型：YOLO11s-pose v1.2（`model/paddle_pose_s3f960_v1.2_s2_ep86.pt`，SG11 平滑）。啟動器檔名仍是 `run_yolo11n_pose`，部署設定不用改。
- 部署：CI 在 `main` 通過後建 image 推 GHCR，`deploy.yml` 手動標 `prod`，`server` 以 systemd timer 拉取（`deploy/README.md`）。管理 API 與公開 API 規格在 `deploy/`。

**v1 之後的規則**

1. `main` 不再直接推送。一律從 `main` 開分支、開 PR，CI 通過、審查後由管理者合併（細節見 [AGENTS.md](AGENTS.md)）。
2. 資料庫只做向後相容變更（新增表、新增有預設值的欄位），部署回退只換 image。
3. 程式變更和本檔更新放同一個 PR。

舊的登入版、`feat/public-mvp` 分支、`n3f960_s3_ep98` 模型都已不存在於現況。v1 前的交接紀錄封存在 [docs/archive/STATUS-2026-12-handoff-log.md](docs/archive/STATUS-2026-12-handoff-log.md)，早期登入版規格在 [docs/archive/SPEC-early-login.md](docs/archive/SPEC-early-login.md)，兩者都只供查閱。

## v1 已知未驗證

- iPhone Safari 實機：觸控、全螢幕、音量、HEVC 原片轉檔與疊圖下載、相簿播放。
- Firefox、Safari 的全螢幕與自訂控制列；手機原片完整流程。
- Linux Chrome 匯出影片沒有聲音（不支援 AAC 編碼）；Windows、Mac、手機待確認。
- 雲端模式尚未和真的 Dragon Cloud 串接；`blade` 欄位語意（模型第二點，非槳尖）待與雲端端對齊。
- Discord 通知（`/admin/notify`）尚未設定 webhook，也沒打過真的 Discord；通知頭像來源與授權不明，對外展示前建議更換。
- 使用者回饋：12/15 一筆倒讚，回槳階段易斷、部分角度偏差（影片 `2026-12-15_1.mp4`，在雲端 `/龍舟網站回饋`）。屬模型端問題，見下方 v1.x 待辦。

## v1.x 待辦（體育組 12/14 會議與 12/16 陳老師訊息）

尚未分工，認領時在該列填負責人與 PR 連結。

| 項目 | 說明 | 來源 | 負責人 / PR |
| --- | --- | --- | --- |
| 數據統計頁 | 全部槳的平均 ± 標準差：槳頻、拉槳／回槳時間、入／出水角度、前後最大角度、拉槳／回槳最大與平均角速度及差異；每槳資訊折線圖 | 「數據統計分析」投影片，Bongo 貼於 #bongo_ai-專用 12-16 00:54（圖中未註明作者，是否為陳老師提供未證實）；延伸自會議「每槳數據」 | |
| 每槳數據匯出 Excel | 開始時間、分秒數、槳數、入出水角度、槳頻、角速度 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出） | |
| 比例尺與槳距 | 新增比例尺；計算每槳 p2 入水點到出水點距離（槳距）；統計頁的拉槳距離（公分）依賴它 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出） | |
| 數據浮水印匯出 | 匯出影片時帶數據，可選要保留哪些資訊；logo 放右下角 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出）；logo 右下角見 #任務派分›快速回饋網頁架設 Bongo 12-16 00:54（轉述陳老師訊息） | |
| 自訂顏色 | 槳軌跡、水平參考線、入水部分顏色，匯出影片也要保留 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出） | |
| 影片裁剪、碼錶 | 上傳前可在網頁裁剪要上傳的片段；新增碼錶 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出） | |
| 徽章 | 影片中放徽章 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出） | |
| 槳影殘影上限 | 目前 75 格，要求提高到 150 格 | #任務派分›快速回饋網頁架設 Bongo 12-16 00:54（轉述陳老師訊息） | |
| 槳葉估計與時間軸 | 槳葉估計最低改 0% 並設為預設（不刪功能）；槳身入水未變色；動作時間軸的標記太胖，要改或提供替代呈現 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出） | |
| 以槳數為時間概念 | 一回入水＋出水為一槳，相關數據配合槳數 | 12/14 會議紀錄（HackMD「2026.12.14 會議記錄」，網址 hackmd.io/@c6jj3-YCT2GTWh_4-KyUxw/H1cAtDAgXl，trhsrh 於 #任務派分›體育組會報與準備 12-15 16:24 貼出） | |
| 靜止漂移與漏抓 | 一開始槳靜止時會飄移；追蹤不準、漏抓。（模型與後處理方向為小的判斷，非來源原話） | #任務派分›快速回饋網頁架設 Bongo 12-16 00:54（轉述陳老師訊息） | |

## 近期變更（v1 前最後幾筆，詳見封存紀錄）

- 2026-12-14：模型換成 v1.2 small，加入版本標籤與更新公告（`ModelNews.tsx`，換模型時改 `version` 與內文）。本機六核比較 61 幀短片：偵測 61/61，推論 3.2 秒（原 nano 1.7 秒）。
- 通行連結可多個並存、可指定有效時數（管理 API 1.5，`/admin/access-keys`）。

## 部署與維運紀錄

- 2026-12-12 起對外開放：Caddy 指向主機 `127.0.0.1:18100`；2026-12-13 起網址為 `www.dragon.bongo.men`（原 `boat.bongo.men` 已停用）。同一 IP 最多同時 2 筆分析，捐贈影片區上限 5 GiB。
- `deploy/compose.yaml`：6 個大核心（`taskset`）、記憶體 4 GB、pids 256、log 輪替、`cap_drop`、`no-new-privileges`。主機上的 compose 需手動同步。
- pull 失敗連續第 5 次才通知一次（`custom-failure-notify`）。
- 發版：GitHub Actions 執行 **Deploy**，以 `/admin/health` 的 `commit` 確認版本。
- CI（`ci.yml`）：PR 與 push `main` 時檢查 compose、建置 web image、確認首頁回應；`claude-code-review.yml` 只在 PR 開啟時審查，之後留言 `@claude` 才再審。

## 交接範本

每次停在中途時，在 PR 說明或本檔「進行中」區塊記下：

- 日期、負責人與任務：
- 分支與 PR：
- 本機尚未提交或推送的變更：
- 已完成、目前做到哪、相關檔案：
- 已驗證的操作或指令、結果、尚待驗證之處：
- 卡點或需要取得的素材：
- 接手第一步：

## 進行中

目前沒有進行中的任務。
