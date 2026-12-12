#!/usr/bin/env bash
# 拉取 prod image；有新版就換 container，首頁沒回應就退回原版本。
set -euo pipefail
cd "$(dirname "$0")"
config=${XDG_CONFIG_HOME:-$HOME/.config}/dragon-boat
state=${XDG_STATE_HOME:-$HOME/.local/state}/dragon-boat
mkdir -p "$state"
set -a
. "$config/env"
set +a
# GHCR token 與其他專案的 docker 登入分開
export DOCKER_CONFIG=$config/docker

repo=${DRAGON_REPO:-ghcr.io/bongo044152/dragon-boat-website}
url=http://127.0.0.1:${DRAGON_PORT:-18100}/

up() { DRAGON_IMAGE=$1 docker compose up -d --no-build; }
healthy() { curl -fs --retry 30 --retry-delay 1 --retry-all-errors -o /dev/null "$url"; }

# 失敗會觸發通知，而這支每分鐘跑一次：pull 連續第 5 次失敗才回報，之後保持安靜
if ! docker pull -q "$repo:prod" >/dev/null; then
    failures=$(($(cat "$state/pull-failures" 2>/dev/null || echo 0) + 1))
    echo "$failures" > "$state/pull-failures"
    echo "pull failed ($failures)"
    [ "$failures" -ne 5 ] || exit 1
    exit 0
fi
rm -f "$state/pull-failures"
new=$(docker image inspect -f '{{.Id}}' "$repo:prod")
container=$(DRAGON_IMAGE=$repo:prod docker compose ps -aq web)
old=
[ -n "$container" ] && old=$(docker inspect -f '{{.Image}}' "$container")

[ "$new" = "$old" ] && exit 0
# 失敗過的版本不重試，避免每分鐘重啟一次
[ -f "$state/failed" ] && [ "$(cat "$state/failed")" = "$new" ] && exit 0

echo "deploying $new"
if up "$repo:prod" && healthy; then
    rm -f "$state/failed"
    # 只清本專案的舊 image，保留新版與上一版
    for id in $(docker images --no-trunc -q "$repo" | sort -u); do
        [ "$id" = "$new" ] || [ "$id" = "$old" ] || docker rmi -f "$id" >/dev/null || true
    done
    echo "deployed"
    exit 0
fi

echo "$new" > "$state/failed"
docker compose logs --tail 30 web || true
if [ -n "$old" ]; then
    docker tag "$old" "$repo:rollback"
    up "$repo:rollback"
    healthy
    echo "rolled back to $old"
fi
exit 1
