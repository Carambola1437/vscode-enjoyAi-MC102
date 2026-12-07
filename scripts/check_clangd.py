#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""直接向 clangd 发 LSP 请求，验证代码补全真的能返回候选。"""
import json
import os
import subprocess
import sys
import threading
import time

CLANGD = os.path.expanduser("~/.mc102/bin/clangd.exe")
if not os.path.isfile(CLANGD):
    CLANGD = "clangd"

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
SRC = os.path.join(ROOT, "src", "user_main.c")
URI = "file:///" + SRC.replace("\\", "/").lstrip("/")

with open(SRC, encoding="utf-8") as f:
    TEXT = f.read()

# 在 user_main 里插入一行 set_ ，光标停在其后
lines = TEXT.split("\n")
insert_at = None
for i, ln in enumerate(lines):
    if "user_main" in ln and "void" in ln:
        insert_at = i + 2
        break
if insert_at is None:
    insert_at = 1
NEW = lines[:insert_at] + ["    set_"] + lines[insert_at:]
TEXT2 = "\n".join(NEW)
LINE = insert_at
CHAR = len("    set_")

proc = subprocess.Popen([CLANGD, "--compile-commands-dir=" + ROOT, "--background-index"],
                        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                        stderr=subprocess.DEVNULL, cwd=ROOT)

lock = threading.Lock()


def send(obj):
    data = json.dumps(obj).encode("utf-8")
    with lock:
        proc.stdin.write(b"Content-Length: %d\r\n\r\n" % len(data) + data)
        proc.stdin.flush()


def read_msg():
    headers = {}
    while True:
        line = proc.stdout.readline()
        if not line:
            return None
        line = line.strip()
        if not line:
            break
        k, _, v = line.decode("utf-8").partition(":")
        headers[k.strip().lower()] = v.strip()
    n = int(headers.get("content-length", 0))
    if not n:
        return None
    return json.loads(proc.stdout.read(n).decode("utf-8"))


def wait_id(want_id, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        m = read_msg()
        if m is None:
            return None
        if m.get("id") == want_id:
            return m
        if "id" in m and "method" in m:  # server -> client request
            send({"jsonrpc": "2.0", "id": m["id"], "result": None})
    return None


send({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
    "processId": os.getpid(),
    "rootUri": "file:///" + ROOT.replace("\\", "/").lstrip("/"),
    "capabilities": {"textDocument": {"completion": {
        "completionItem": {"snippetSupport": True}}}},
    "initializationOptions": {"clangdFileStatus": True}}})
r = wait_id(1)
if not r:
    sys.exit("initialize 失败")
print("server:", r["result"]["serverInfo"])

send({"jsonrpc": "2.0", "method": "initialized", "params": {}})
send({"jsonrpc": "2.0", "method": "textDocument/didOpen", "params": {
    "textDocument": {"uri": URI, "languageId": "c", "version": 1, "text": TEXT2}}})
time.sleep(4)

send({"jsonrpc": "2.0", "id": 2, "method": "textDocument/completion", "params": {
    "textDocument": {"uri": URI},
    "position": {"line": LINE, "character": CHAR},
    "context": {"triggerKind": 1}}})
r = wait_id(2, 90)
if not r:
    sys.exit("completion 超时")
items = r["result"]
if isinstance(items, dict):
    items = items.get("items", [])
labels = [i["label"] for i in items]
print("候选数量:", len(labels))
hits = [l for l in labels if l.lstrip("• ").startswith("set_")]
print("set_* 命中:", hits[:12])
print("样例:", labels[:15])
proc.kill()
