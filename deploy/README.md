# 部署

push `main` → CI 通過後建 model image 推到 GHCR（tag = commit SHA）→ 在 GitHub Actions 手動執行 **Deploy** → `server` 每分鐘檢查 `prod`，有新版就換，失敗退回上一版。

換版會中斷正在跑的分析。回退：Deploy 時填舊的 commit SHA。

## server 上的配置

| 路徑 | 內容 |
| --- | --- |
| `~/src/dragon-boat-website/deploy/` | 本資料夾 |
| `~/.config/dragon-boat/env` | 設定值 |
| `~/.config/dragon-boat/docker/` | GHCR 登入 |
| `~/.local/state/dragon-boat/` | 部署失敗紀錄 |
| `~/.config/systemd/user/` | `custom-dragon-boat-update.{service,timer}` |

權重在 image 內（來源是 repo 的 `model/`）。反饋與捐贈影片在 Docker volume `dragon-boat_data`。

## 一次性設定

1. 建立上表路徑，放入部署檔。
2. 建立 `~/.config/dragon-boat/env`。port 預設 18100，可用 `DRAGON_PORT` 改。Docker 是 rootless 時要加 `DOCKER_HOST=unix:///run/user/<uid>/docker.sock`，因為獨立的 `DOCKER_CONFIG` 讀不到原本的 context。
3. `docker --config ~/.config/dragon-boat/docker login ghcr.io`，密碼用只有 `read:packages` 的 personal access token (classic)。
4. 在 GitHub 跑一次 Deploy，再手動跑 `update.sh`。
5. `systemctl --user daemon-reload && systemctl --user enable --now custom-dragon-boat-update.timer`。

反向代理加上指向 `127.0.0.1:18100` 的網站設定。`server` 上的部署檔改版時要手動更新。

查看紀錄：`journalctl --user -u custom-dragon-boat-update`。

部署失敗，或 pull 連續 5 次失敗時，透過主機上的 `custom-failure-notify` 通知。
