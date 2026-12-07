# MC102 Toolkit

给 WhalesBot MC102 控制器用的 VS Code 开发环境：**一键新建项目、编译、烧写**，带代码补全。

MC102 官方只提供积木界面。本工具复用其自带的 ARM 工具链，把 C 代码直接编译成固件，不经过积木编辑器。

```
积木 / C 源码  →  arm-none-eabi-gcc 10.3.1  →  Run.bin  →  控制器 U 盘
```

---

## 前置条件

| 依赖 | 说明 |
|---|---|
| **WhalesBot Block Studio** | **必须**。提供编译器、预编译库 `libpw.a`、头文件。默认装在 `C:\WhalesBot\Block Studio` |
| VS Code | 1.75+ |
| Python 3.8+ | 编译脚本用，需在 `PATH` 里（`python --version` 能跑通） |

可选：

- [clangd 扩展](https://marketplace.visualstudio.com/items?itemName=llvm-vs-code-extensions.vscode-clangd) + [LLVM](https://github.com/llvm/llvm-project/releases) —— 代码补全与静态检查（**推荐**）
- Code Runner 扩展 —— `Ctrl+Alt+N` 一键编译

> **clangd 与 MS C/C++ 扩展不能共存。** clangd 的 `detectExtensionConflicts` 检测到 `ms-vscode.cpptools` 会把自己关掉。要用补全请先卸载 C/C++ 扩展（含 `cpptools-extension-pack`）。

---

## 安装

### 1. 装扩展

从 [Releases](../../releases) 下载最新的 `mc102-tools-x.y.z.vsix`，然后任选一种：

```powershell
code --install-extension mc102-tools-1.1.3.vsix --force
```

或 VS Code 里：`Ctrl+Shift+P` → `Extensions: Install from VSIX...` → 选文件。

装完 `Ctrl+Shift+P` → `Developer: Reload Window`。

### 2. 验证工具链

左下角状态栏出现 **`＋ MC102 项目`** 说明已找到 Block Studio。

如果显示 **`⚠ MC102 未配置`**，说明没找到安装目录。两种解法：

- 设置环境变量 `MC102_HOME` 指向安装目录
- 或 VS Code 设置里填 `mc102.toolchainPath`

---

## 使用

### 新建项目

点状态栏 `＋ MC102 项目`，或 `Ctrl+Shift+P` → `MC102: 新建项目`。

```
项目名称:  MyBot
项目位置:  D:\robot          ← 系统文件夹选择框
```

创建成功后点「打开项目」，**当前窗口直接切过去**，不开新窗口。

### 写代码

`src/user_main.c`：

```c
#include "whalesbot.h"

void user_main()
{
    play_sound(sound_hi);
    set_motor(A, 50);
    set_motor(B, 50);
    wait(1.0);
    off_motor(A);
    off_motor(B);
}
```

敲 `set_` 会弹出补全，`F12` 跳转定义。

### 编译

三种方式，效果一致：

| 方式 | 操作 |
|---|---|
| Code Runner | `Ctrl+Alt+N` |
| 任务 | `Ctrl+Shift+B` |
| 命令面板 | `MC102: 编译当前文件` |

输出：

```
[1/4] 解包 libpw.a
      83 个 .o
[2/4] 编译 user_main.c
[3/4] 链接
[4/4] 生成 Run.bin
     -> out/Run.bin (66752 字节)
```

首次约 30 秒（解包预编译库），之后 1 秒。

### 烧写

控制器用 USB 连电脑，会出现一个 U 盘（`Whales Flash Robot Disk`）。

`Ctrl+Shift+P` → `MC102: 编译并烧写到 U 盘`，输入盘符（如 `E`）和程序名（如 `RunA`）。

或者手动把 `out/Run.bin` 拷到 U 盘改名。之后在控制器「文件」菜单里选中运行。

---

## 命令行

不用 VS Code 也行：

```bash
# 新建
python cli/mc102.py new 我的小车 --dir D:\robot --template motor

# 编译
python cli/mc102.py build -p D:\robot\我的小车

# 编译并拷入 E 盘
python cli/mc102.py flash -p D:\robot\我的小车 -d E -n RunA
```

模板：`blank` / `motor` / `sensor` / `line`

---

## 工作原理

MC102 的官方 IDE 在编译时执行 `pymake.py`，流程是：

1. 用密码 `Whalesbot1234567890@@` 解开 `libpw.a`（AES 加密 ZIP）
2. 解出 83 个预编译 `.o`（驱动层：电机、舵机、端口、LCD、寻线、AI 摄像头）
3. 只编译用户写的 `user_main.c`
4. 链接到 `0x0800D000`（204 KB Flash / 94 KB RAM）
5. `objcopy` 出 `Run.bin`

本工具做的事情完全一样，只是把 Qt 界面换成了命令行和 VS Code 扩展。

完整逆向分析见 [docs/toolchain-analysis.md](docs/toolchain-analysis.md)。

---

## 故障排查

**卡在 `[1/4] 解包 libpw.a`**
首次会解出 83 个 `.o`（约 40 MB），杀毒软件实时扫描可能拖到 1-2 分钟。若超过 3 分钟：关掉 `out/` 目录的实时扫描，或删掉 `out/` 重来。

**`找不到 WhalesBot Block Studio 工具链`**
设置 `MC102_HOME` 环境变量指向安装目录，重启终端。

**`ModuleNotFoundError: pyzipper`**
脚本会自动 `pip install`。若失败，手动执行 `python -m pip install pyzipper`。

**没有代码补全**
默认用 clangd（`clangd.enable: true`、`clangd.detectExtensionConflicts: false`）。检查：

1. 装了 `llvm-vs-code-extensions.vscode-clangd`
2. **卸载了** `ms-vscode.cpptools` 和 `ms-vscode.cpptools-extension-pack`
3. 项目根目录有 `.vscode/settings.json` 和 `compile_commands.json`
4. `Ctrl+Shift+P` → `clangd: Show logs`，看是否报 `clangd not found`
5. 状态栏出现 `clangd: idle` 或 `indexing` 才算跑起来
6. 索引文件会落在 `~/.cache/clangd/index/`（Linux/macOS）或 `%LOCALAPPDATA%\clangd\index\`（Windows）

**改回 MS C/C++ 扩展**：卸载 clangd，然后：

```jsonc
// .vscode/settings.json
"C_Cpp.intelliSenseEngine": "default"
```

并把 `clangd.enable` 设为 `false`，否则两个语言服务器会同时运行、补全项重复。

**编译报错 `multiple definition of 'user_main'`**
`libpw.a` 里自带一个 `user_main.o`，链接时必须剔除。`cli/builder.py` 已处理；如果你改过链接列表，注意排除它。

---

## 仓库结构

```
cli/                命令行工具与构建引擎
extension/          VS Code 扩展源码（extension.src.js 为模板）
scripts/            打包 vsix、安装脚本
docs/               工具链逆向分析
.github/workflows/  tag 推送后自动构建 vsix 并发 Release
```

### 自己打包

```bash
python scripts/build_extension.py      # -> dist/mc102-tools-x.y.z.vsix
```

`extension/extension.src.js` 里的 `__BUILDER_PY__` 会被替换成 `cli/builder.py` 的内容，所以改构建逻辑只需要改一个地方。

---

## 免责声明

非官方工具，与 WhalesBot 无关。修改固件有风险，自行承担。仓库不含任何 WhalesBot 二进制文件。
