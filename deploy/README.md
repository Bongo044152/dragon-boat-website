# 部署

push `main` → CI 通過後建 model image 推到 GHCR（tag = commit SHA）→ 在 GitHub Actions 手動執行 **Deploy** → `server` 每分鐘檢查 `prod`，有新版就換，失敗退回上一版。

Deploy 之後換版會中斷正在跑的分析。回退：Deploy 時填舊的 commit SHA。

## server 一次性設定

需要 Docker Engine 與 Compose，執行者要能使用 `docker`。

1. 把 `compose.yaml`、`update.sh` 複製到 `~/dragon-boat/`。
2. 寫 `~/dragon-boat/.env`：`DRAGON_MODEL_DIR=/絕對路徑`（內含 `infer_sg11.py` 與 `paddle_pose_n3f960_s3_ep98.pt`），需要時加 `DRAGON_PORT=8080`。
3. `docker login ghcr.io`，密碼用只有 `read:packages` 的 personal access token (classic)。
4. 先手動跑一次 `~/dragon-boat/update.sh`（要先在 GitHub 跑過一次 Deploy）。
5. 把 `dragon-update.service`、`dragon-update.timer` 放到 `~/.config/systemd/user/`，執行 `systemctl --user daemon-reload && systemctl --user enable --now dragon-update.timer`。要在登出後繼續跑需 `loginctl enable-linger`。
6. 登入版要建帳號：`docker compose exec web python scripts/create_user.py`。

反向代理與 HTTPS 沿用既有設定，指向 `127.0.0.1:8080`。`server` 上的 `compose.yaml`、`update.sh` 改版時要手動更新。

查看紀錄：`journalctl --user -u dragon-update`。
