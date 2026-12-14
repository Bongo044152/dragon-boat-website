# 部署

> github repo: https://github.com/Bongo044152/dragon-boat-website

push `main` → CI 通過後建 model image 推到 GHCR（tag = commit SHA）→ 在 GitHub Actions 手動執行 **Deploy** → `server` 每分鐘檢查 `prod`，有新版就換，失敗退回上一版。

換版會中斷正在跑的分析。回退：Deploy 時填舊的 commit SHA。

## server 上的配置

| 路徑 | 內容 |
| --- | --- |
| `~/src/dragon-boat-website/deploy/` | 本資料夾 |
| `~/.config/dragon-boat/env` | 設定值 |
| `~/.config/dragon-boat/docker/` | GHCR 登入 |
| `~/.local/state/dragon-boat/` | 部署失敗紀錄 |
| `127.0.0.1:18101` | 管理 API（見下） |
| `~/.config/systemd/user/` | `custom-dragon-boat-update.{service,timer}` |

權重在 image 內（來源是 repo 的 `model/`）。回饋、捐贈影片、分析紀錄、上下架狀態與網站 log 在 Docker volume `dragon-boat_data`。

## 一次性設定

1. 建立上表路徑，放入部署檔。
2. 建立 `~/.config/dragon-boat/env`。port 預設 18100，可用 `DRAGON_PORT` 改。Docker 是 rootless 時要加 `DOCKER_HOST=unix:///run/user/<uid>/docker.sock`，因為獨立的 `DOCKER_CONFIG` 讀不到原本的 context。
3. `docker --config ~/.config/dragon-boat/docker login ghcr.io`，密碼用只有 `read:packages` 的 personal access token (classic)。
4. 在 GitHub 跑一次 Deploy，再手動跑 `update.sh`。
5. `systemctl --user daemon-reload && systemctl --user enable --now custom-dragon-boat-update.timer`。

反向代理加上指向 `127.0.0.1:18100` 的網站設定。`server` 上的部署檔改版時要手動更新。

查看紀錄：`journalctl --user -u custom-dragon-boat-update`。

部署失敗，或 pull 連續 5 次失敗時，透過主機上的 `custom-failure-notify` 通知。

## 管理 API

`http://127.0.0.1:18101`，沒有驗證，只綁本機；不要在反向代理加指向它的設定。同一台主機上的任何程式都能呼叫。

規格是本資料夾的 [admin-api.json](admin-api.json)（OpenAPI）。網站執行中也可看 `/admin/openapi.json`，或用 `ssh -L 18101:127.0.0.1:18101 server` 後開 <http://127.0.0.1:18101/admin/docs>（Swagger UI，介面的 JS 從 CDN 載入）。

操作前先打 `GET /admin/health`：

```json
{"ok": true, "checks": {"database": true, "model": true, "worker": true},
 "online": true, "api_version": "1.5", "commit": "<git SHA>"}
```

- 有檢查沒通過回 503。下架不算不健康。
- `api_version`：不相容的變更（刪路徑、改欄位或語意）進主版號，只新增進次版號。呼叫端遇到不認得的主版號就不要操作。版本在 `backend/app/admin.py` 的 `API_VERSION`，改 API 時要一起改。
- `commit`：CI 建 image 時帶入的 git SHA。

網站前端用的公開 API（18100 的 `/api/`）規格是 [public-api.json](public-api.json)，執行中也可從管理 port 的 `/admin/public-openapi.json` 取得。公開 port 不提供規格。

改了 `backend/app/admin.py` 要重新匯出規格：

```bash
curl -s http://127.0.0.1:18101/admin/openapi.json | python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin), ensure_ascii=False, indent=2))' > deploy/admin-api.json
```

公開 API 同樣的指令，路徑換成 `/admin/public-openapi.json`，輸出到 `deploy/public-api.json`。版本在 `backend/app/schemas.py` 的 `VERSION`。

### 內部通行連結

下架期間自己人要繼續用：

```bash
# hours 是有效時數，預設 24，最多 720（30 天）
curl -X POST http://127.0.0.1:18101/admin/access-keys -H 'Content-Type: application/json' -d '{"name":"Justin","hours":72}'
curl http://127.0.0.1:18101/admin/access-keys              # 列出未過期的連結
curl -X DELETE http://127.0.0.1:18101/admin/access-keys/<id>  # 停用一個
```

把回傳的 `url` 傳給要用的人，開一次後該瀏覽器在到期前不受下架影響。拿到網址的人都進得來，外流就刪掉那一個。下架當下進行中的分析仍會全部中止。

### 推送通知

用管理 API 設定，不用改 env 或重啟。設定存在 volume 的 `notify.json`。

```bash
curl -X PUT http://127.0.0.1:18101/admin/notify -H 'Content-Type: application/json' -d '{
  "webhook": "https://discord.com/api/webhooks/...",
  "rules": [
    {"name": "讚且有評論", "event": "feedback", "vote": "up", "has_comment": true},
    {"name": "倒讚且有影片", "event": "feedback", "vote": "down", "has_video": true}
  ]}'
curl -X POST http://127.0.0.1:18101/admin/notify/test
```

規則欄位見 [admin-api.json](admin-api.json) 的 `Rule`。指令裡的網址會留在 shell 歷史。回饋理由是訪客自由輸入的文字，會原樣送到 Discord（已關閉 `@` 提及）。

下架期間 `update.sh` 不做任何事。舊資料庫啟動時會自動補上 `feedback.video` 欄；加欄位之前捐贈的影片沒有對應關係，不會出現在回饋列表。

## 改資料庫結構

程式不會自動 migration。順序很重要：timer 沒停就 Deploy，新版會直接接上舊資料庫。

1. 改程式與 `compose.yaml`，push `main`，等 CI 通過。先不要 Deploy。
2. 在 `server` 停 timer 和網站，備份資料庫：

   ```bash
   cd ~/src/dragon-boat-website/deploy
   systemctl --user stop custom-dragon-boat-update.timer
   docker compose --env-file ~/.config/dragon-boat/env stop
   mkdir -p ~/.local/share/dragon-boat/backup
   docker cp dragon-boat-web-1:/data/mvp/feedback.sqlite3 ~/.local/share/dragon-boat/backup/feedback-$(date +%F-%H%M).sqlite3
   ```

3. 手動改資料庫（`docker compose --env-file ~/.config/dragon-boat/env run --rm --no-deps web python`，路徑 `/data/mvp/feedback.sqlite3`），需要時複製新的 `compose.yaml`。
4. GitHub 執行 **Deploy**。
5. 啟動：

   ```bash
   systemctl --user start custom-dragon-boat-update.service
   docker compose --env-file ~/.config/dragon-boat/env up -d
   systemctl --user start custom-dragon-boat-update.timer
   ```

   `update.sh` 只在 image 有變時重建容器，所以要再跑一次 `up -d`，只改資料庫或 `compose.yaml` 時網站才會起來。

新版啟動失敗會退回舊 image，但資料庫不會還原；需要時用步驟 2 的備份還原。
