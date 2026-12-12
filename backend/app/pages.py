"""維護中與 404 頁面。不依賴前端建置出來的檔案，下架時也能顯示。"""
from fastapi.responses import HTMLResponse

TEMPLATE = """<!doctype html>
<html lang="zh-Hant">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}｜室內龍舟划槳 Demo</title>
<style>
body {{ margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px; box-sizing: border-box;
  font-family: "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif; color: #e9f0f6; background: #0d1724; }}
main {{ width: min(100%, 440px); box-sizing: border-box; padding: 36px 28px; text-align: center;
  background: #172434; border: 1px solid #34465a; border-radius: 16px; }}
.code {{ margin: 0; color: #8fd2bd; font-size: .875rem; font-weight: 700; letter-spacing: .12em; }}
h1 {{ margin: 10px 0; font-size: 1.6rem; }}
p {{ color: #afbfce; line-height: 1.7; }}
a {{ display: inline-block; margin-top: 8px; padding: 9px 18px; border-radius: 7px;
  color: #0c201b; background: #8fd2bd; font-weight: 700; text-decoration: none; }}
</style>
<main>
<p class="code">{status}</p>
<h1>{title}</h1>
<p>{message}</p>
<a href="/">{action}</a>
</main>
</html>
"""


def page(status, title, message, action):
    html = TEMPLATE.format(status=status, title=title, message=message, action=action)
    return HTMLResponse(html, status_code=status, headers={"Cache-Control": "no-store"})


def maintenance():
    return page(503, "網站維護中", "目前暫停服務，請稍後再回來。", "重新整理")


def not_found():
    return page(404, "找不到這個頁面", "網址可能打錯了，或這個頁面已經不存在。", "回到首頁")
