# 部署

push `main` → CI 通過後建 model image 推到 GHCR（tag = commit SHA）→ 在 GitHub Actions 手動執行 **Deploy** → `server` 每分鐘檢查 `prod`，有新版就換，失敗退回上一版。

換版會中斷正在跑的分析。回退：Deploy 時填舊的 commit SHA。

## server 上的配置

| 路徑 | 內容 |
| --- | --- |
| `~/src/dragon-boat-website/deploy/` | 本資料夾 |
| `~/.config/dragon-boat/env` | 設定值 |
| `~/.config/dragon-boat/docker/` | GHCR 登入 |
| `~/.local/share/dragon-boat/model/` | `infer_sg11.py`、`paddle_pose_n3f960_s3_ep98.pt` |
| `~/.local/state/dragon-boat/` | 部署失敗紀錄 |
| `~/.config/systemd/user/` | `custom-dragon-boat-update.{service,timer}` |

上傳資料與帳號在 Docker volume `dragon-boat_data`。

## 一次性設定

1. 建立上表路徑，放入部署檔與模型。
2. `~/.config/dragon-boat/env`：`DRAGON_MODEL_DIR=/home/<user>/.local/share/dragon-boat/model`。port 預設 18100，可用 `DRAGON_PORT` 改。
3. `docker --config ~/.config/dragon-boat/docker login ghcr.io`，密碼用只有 `read:packages` 的 personal access token (classic)。
4. 在 GitHub 跑一次 Deploy，再手動跑 `update.sh`。
5. `systemctl --user daemon-reload && systemctl --user enable --now custom-dragon-boat-update.timer`。
6. 登入版要建帳號：`docker exec -it dragon-boat-web-1 python scripts/create_user.py <帳號>`。

反向代理加上指向 `127.0.0.1:18100` 的網站設定。`server` 上的部署檔改版時要手動更新。

查看紀錄：`journalctl --user -u custom-dragon-boat-update`。
