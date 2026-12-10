import argparse
import sqlite3
from getpass import getpass

from app.accounts import create_account, initialize


def main():
    parser = argparse.ArgumentParser(description="建立龍舟平台帳號")
    parser.add_argument("username")
    args = parser.parse_args()
    password = getpass("密碼（至少 12 字）：")
    if password != getpass("再次輸入密碼："):
        parser.error("兩次密碼不同。")
    initialize()
    try:
        create_account(args.username, password)
    except ValueError as exc:
        parser.error(str(exc))
    except sqlite3.IntegrityError:
        parser.error("帳號已存在，未改動原有資料。")
    print("帳號已建立。")


if __name__ == "__main__":
    main()
