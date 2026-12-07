#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MC102 命令行工具

    python cli/mc102.py new 我的小车 --dir ~/robot --template motor
    python cli/mc102.py build -p ~/robot/我的小车
    python cli/mc102.py flash -p ~/robot/我的小车 -d /media/u/WHALES

模板: blank / motor / sensor / line
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import builder  # noqa: E402

IS_WIN = builder.IS_WIN

TEMPLATES = {
    "blank": '''#include "whalesbot.h"

void user_main()
{
    play_sound(sound_hi);
    show(1, "hello");
}
''',
    "motor": '''#include "whalesbot.h"

void user_main()
{
    play_sound(sound_hi);

    set_motor(A, 50);
    set_motor(B, 50);
    wait(1.0);
    off_motor(A);
    off_motor(B);
}
''',
    "sensor": '''#include "whalesbot.h"

void user_main()
{
    while (1)
    {
        int gray = get_integrated_grayscale(P1, 0);
        show(1, "%d", gray);
        wait(0.1);
    }
}
''',
    "line": '''#include "whalesbot.h"

void user_main()
{
    play_sound(sound_hi);

    patrol_single_initialization(A, 100, B, -100, P1, P2, P3, P4, P5);
    patrol_ambient_detection();
    patrol_speed(60);

    patrol_time(60, 3.0);
    patrol_turn(1, 60, 60);
    stop_move();
}
''',
}

CLANGD = """CompileFlags:
  Compiler: {gcc}
Diagnostics:
  UnusedIncludes: None
  MissingIncludes: None
Index:
  Background: Build
"""

CLANG_TIDY = """Checks: >
  clang-analyzer-*,
  bugprone-*,
  -bugprone-easily-swappable-parameters,
  -bugprone-narrowing-conversions,
  readability-*,
  -readability-magic-numbers,
  -readability-identifier-length,
  -readability-function-cognitive-complexity
HeaderFilterRegex: ''
WarningsAsErrors: ''
"""

GITIGNORE = "out/\n*.o\n*.d\n*.su\n*.elf\n*.map\n"


def norm(p):
    return p.replace("\\", "/")


def cmd_new(args):
    if not builder.HOME:
        sys.exit("找不到 Block Studio 资产目录，请设置环境变量 MC102_HOME")
    if not builder.GCC:
        sys.exit("找不到 arm-none-eabi-gcc，Linux 请先 apt install gcc-arm-none-eabi")

    root = os.path.abspath(os.path.join(args.dir or os.getcwd(), args.name))
    if os.path.exists(root):
        sys.exit("目录已存在: %s" % root)

    tpl = TEMPLATES.get(args.template)
    if tpl is None:
        sys.exit("未知模板: %s（可选 %s）" % (args.template, ", ".join(TEMPLATES)))

    for d in (".vscode", "src", "tools"):
        os.makedirs(os.path.join(root, d))

    def dump(rel, obj):
        with open(os.path.join(root, rel), "w", encoding="utf-8") as f:
            json.dump(obj, f, indent=2, ensure_ascii=False)
            f.write("\n")

    py = "python" if IS_WIN else "python3"
    target_default = "E" if IS_WIN else "/media"

    dump(".vscode/tasks.json", {
        "version": "2.0.0",
        "tasks": [
            {
                "label": "build", "type": "shell", "command": py,
                "args": ["${workspaceFolder}/tools/build.py", "-s", "${file}"],
                "options": {"cwd": "${workspaceFolder}"},
                "group": {"kind": "build", "isDefault": True},
                "problemMatcher": {"base": "$gcc", "fileLocation": ["absolute"]},
                "presentation": {"reveal": "always", "clear": True},
            },
            {
                "label": "flash", "type": "shell", "command": py,
                "args": ["${workspaceFolder}/tools/build.py", "-s", "${file}",
                         "-f", "${input:target}", "-n", "${input:progname}"],
                "options": {"cwd": "${workspaceFolder}"},
                "problemMatcher": [],
                "presentation": {"reveal": "always", "clear": True},
            },
        ],
        "inputs": [
            {"id": "target", "type": "promptString",
             "description": "控制器盘符（如 E）" if IS_WIN else "控制器 U 盘挂载点",
             "default": target_default},
            {"id": "progname", "type": "promptString",
             "description": "程序名", "default": "RunA"},
        ],
    })

    dump(".vscode/settings.json", {
        "clangd.enable": True,
        "clangd.detectExtensionConflicts": False,
        "clangd.arguments": [
            "--query-driver=" + norm(builder.GCC),
            "--compile-commands-dir=${workspaceFolder}",
            "--background-index",
            "--clang-tidy",
            "--all-scopes-completion",
            "--completion-style=detailed",
            "--header-insertion=never",
            "--pch-storage=memory",
        ],
        "clangd.onConfigChanged": "restart",
        "code-runner.runInTerminal": True,
        "code-runner.saveAllFilesBeforeRun": True,
        "code-runner.clearPreviousOutput": True,
        "code-runner.showExecutionMessage": False,
        "code-runner.ignoreSelection": True,
        "code-runner.preserveFocus": False,
        "code-runner.executorMap": {
            "c": '%s "$workspaceRoot/tools/build.py" -s "$fullFileName"' % py,
        },
        "files.associations": {"*.h": "c"},
        "editor.formatOnSave": False,
        "files.encoding": "utf8",
        "files.eol": "\n",
        "search.exclude": {"**/out": True},
    })

    dump(".vscode/extensions.json", {
        "recommendations": [
            "llvm-vs-code-extensions.vscode-clangd",
            "formulahendry.code-runner",
        ],
        "unwantedRecommendations": [
            "ms-vscode.cpptools",
            "ms-vscode.cpptools-extension-pack",
        ],
    })

    cc = [norm(builder.GCC), norm(os.path.join(root, "src", "user_main.c")),
          "-mcpu=cortex-m3", "-std=gnu11", "-g3", "-DDEBUG",
          "-DSTM32", "-DSTM32F1", "-DSTM32F101VETx"]
    for i in builder.INCLUDES:
        cc += ["-I", norm(os.path.join(builder.TARGET, i))]
    cc += ["-Ofast", "-ffunction-sections", "-fdata-sections",
           "-Wall", "-mfloat-abi=soft", "-mthumb"]
    dump("compile_commands.json", [{
        "directory": norm(root),
        "file": norm(os.path.join(root, "src", "user_main.c")),
        "arguments": cc,
    }])

    with open(os.path.join(root, "src", "user_main.c"), "w", encoding="utf-8") as f:
        f.write(tpl)
    with open(os.path.join(root, ".gitignore"), "w", encoding="utf-8") as f:
        f.write(GITIGNORE)
    with open(os.path.join(root, ".clangd"), "w", encoding="utf-8") as f:
        f.write(CLANGD.format(gcc=norm(builder.GCC)))
    with open(os.path.join(root, ".clang-tidy"), "w", encoding="utf-8") as f:
        f.write(CLANG_TIDY)
    shutil.copy(os.path.join(HERE, "builder.py"),
                os.path.join(root, "tools", "build.py"))

    print("已创建: %s" % root)
    print("  模板: %s" % args.template)
    print("\n下一步:")
    print('  code "%s"' % root)
    print("  或 python \"%s\" -s \"%s\"" %
          (os.path.join(root, "tools", "build.py"),
           os.path.join(root, "src", "user_main.c")))


def cmd_build(args):
    proj = os.path.abspath(args.project or os.getcwd())
    script = os.path.join(proj, "tools", "build.py")
    if not os.path.isfile(script):
        sys.exit("不是 MC102 项目: %s" % proj)
    src = args.src or os.path.join(proj, "src", "user_main.c")
    sys.exit(subprocess.call([sys.executable, script, "-s", src]))


def cmd_flash(args):
    proj = os.path.abspath(args.project or os.getcwd())
    script = os.path.join(proj, "tools", "build.py")
    if not os.path.isfile(script):
        sys.exit("不是 MC102 项目: %s" % proj)
    sys.exit(subprocess.call([
        sys.executable, script,
        "-s", args.src or os.path.join(proj, "src", "user_main.c"),
        "-f", args.target, "-n", args.name]))


def main():
    ap = argparse.ArgumentParser(prog="mc102")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("new", help="新建项目")
    p.add_argument("name")
    p.add_argument("--dir", help="父目录，默认当前目录")
    p.add_argument("--template", default="blank", help="blank/motor/sensor/line")
    p.set_defaults(func=cmd_new)

    p = sub.add_parser("build", help="编译项目")
    p.add_argument("-p", "--project")
    p.add_argument("-s", "--src")
    p.set_defaults(func=cmd_build)

    p = sub.add_parser("flash", help="编译并拷入 U 盘")
    p.add_argument("-p", "--project")
    p.add_argument("-d", "--target", default="E" if IS_WIN else "/media",
                   help="Windows 盘符 E / Linux 挂载点")
    p.add_argument("-n", "--name", default="RunA")
    p.add_argument("-s", "--src")
    p.set_defaults(func=cmd_flash)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
