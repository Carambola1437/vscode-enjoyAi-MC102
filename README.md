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
| **WhalesBot Block Studio 资产** | **必须**。提供编译器、预编译库 `libpw.a`、头文件。默认装在 `C:\WhalesBot\Block Studio`（Linux 见下） |
| VS Code | 1.75+ |
| Python 3.8+ | 编译脚本用，需在 `PATH` 里（`python --version` 能跑通） |

支持 **Windows / Linux**（macOS 未实测）。扩展和构建脚本都按平台自动切换路径、盘符与可执行文件后缀。

可选：

- [clangd 扩展](https://marketplace.visualstudio.com/items?itemName=llvm-vs-code-extensions.vscode-clangd) + [LLVM](https://github.com/llvm/llvm-project/releases) —— 代码补全与静态检查（**推荐**）
- Code Runner 扩展 —— `Ctrl+Alt+N` 一键编译

> **clangd 与 MS C/C++ 扩展不能共存。** clangd 的 `detectExtensionConflicts` 检测到 `ms-vscode.cpptools` 会把自己关掉。要用补全请先卸载 C/C++ 扩展（含 `cpptools-extension-pack`）。

---

## 用到的 Block Studio 文件

**本仓库不含任何 WhalesBot 二进制文件。** 下列文件全部需要从官方 Block Studio 安装包中取得：Windows 装好后自动定位，Linux 用户请自行下载官方安装包并拷贝所需部分（见 [Linux](#linux)）。

### 1. 项目资产（约 15 MB）

路径相对于 Block Studio 安装目录：

| 路径 | 内容 | 用途 |
|---|---|---|
| `AI_Module_GCC/MC_902P/AT32Gcc/libpw.a` | 12 MB，AES 加密 ZIP | 驱动库。解开得到 83 个 `.o`（电机/舵机/传感器/LCD/寻线/启动代码） |
| `AI_Module_GCC/MC_902P/AT32Gcc/linkscript/stm32_flash.ld` | 5 KB | 链接脚本，代码段起点 `0x0800D000` |
| `AI_Module_GCC/MC_902P/AT32Gcc/Inc/user/` | 1 个头文件 | `whalesbot.h`，用户 API 总入口 |
| `AI_Module_GCC/MC_902P/AT32Gcc/Inc/control/` | 45 个头文件 | 驱动 API 声明 |
| `AI_Module_GCC/MC_902P/AT32Gcc/Inc/externlib/` | 7 个头文件 | `Goline.h` 等扩展库 |
| `AI_Module_GCC/MC_902P/AT32Gcc/STM32_Stdlib/CMSIS/CM3/DeviceSupport/ST/STM32F10x/` | 35 个头文件 | CMSIS 器件寄存器定义 |
| `AI_Module_GCC/MC_902P/AT32Gcc/STM32_Stdlib/CMSIS/CM3/CoreSupport/` | 2 个头文件 | Cortex-M3 内核接口 |
| `AI_Module_GCC/MC_902P/AT32Gcc/STM32_Stdlib/STM32F10x_StdPeriph_Driver/inc/` | 23 个头文件 | 标准外设库 |
| `AI_Module_GCC/MC_902P/AT32Gcc/STM32_Stdlib/FreeRTOS/inc/` | 16 个头文件 | FreeRTOS 类型定义 |

共 **129 个头文件，约 2.4 MB**。这 8 条 `-I` 搜索路径写死在 `cli/builder.py` 和 `extension/extension.src.js` 里，缺一个目录编译或补全就会报错。

### 2. 编译器

**Windows**：`AI_Module_GCC/arm_gcc_10/` 整个目录（298 MB / 2240 个文件）。实际调用到的关键文件：

```
bin/arm-none-eabi-gcc.exe          编译 + 链接（内部再调 as / ld / collect2）
bin/arm-none-eabi-objcopy.exe      生成 Run.bin
bin/arm-none-eabi-size.exe         打印尺寸

lib/gcc/arm-none-eabi/10.3.1/thumb/v7-m/nofp/libgcc.a
arm-none-eabi/lib/thumb/v7-m/nofp/libc.a
arm-none-eabi/lib/thumb/v7-m/nofp/libm.a
arm-none-eabi/lib/thumb/v7-m/nofp/libnosys.a
arm-none-eabi/lib/thumb/v7-m/nofp/nano.specs
arm-none-eabi/lib/thumb/v7-m/nofp/nosys.specs
lib/gcc/arm-none-eabi/10.3.1/include/      内建头（stdint.h 等）
```

> 上面是 `-mcpu=cortex-m3 -mthumb -mfloat-abi=soft` 时 `gcc -print-file-name=...` 返回的实际路径。编译器自带多级 multilib，直接整目录拷贝最省事。

**Linux**：**不要**用这个 Windows 工具链（`.exe` 跑不起来）。改用系统 `gcc-arm-none-eabi`；Block Studio 目录里只需第 1 节的资产。

### 3. 不用的部分

- `AT32Gcc/Src/`、`AT32Gcc/Startup/`、`AT32Gcc/Debug/` —— 源码已预编译进 `libpw.a`，`.o` 里包含 `Startup/startup_stm32f10x_hd.o`
- `MC_902P/pybuilder/`、`MC_902P/python/`、`firmwares/`、`python/`、`audio/`、`translations/`
- Qt 主程序 exe / dll / 插件 / 图标

Block Studio 安装目录总计约 676 MB，本项目实际只用约 15 MB 资产 + 编译器。

### 4. 构建时自动生成（不要提交，也不要从别处获取）

```
lib.a                      libpw.a 的解密中间产物
out/*.o  out/objects.list  解包出的对象与链接清单
out/AT32Gcc.elf/.map       链接产物
out/Run.bin                最终固件
compile_commands.json      由构建脚本重写，供 clangd 使用
```

---

## 安装

### 1. 装扩展

从 [Releases](../../releases) 下载最新的 `mc102-tools-x.y.z.vsix`，然后任选一种：

```bash
code --install-extension mc102-tools-1.2.0.vsix --force
```

或 VS Code 里：`Ctrl+Shift+P` → `Extensions: Install from VSIX...` → 选文件。

装完 `Ctrl+Shift+P` → `Developer: Reload Window`。

### 2. 验证工具链

左下角状态栏出现 **`＋ MC102 项目`** 说明已找到 Block Studio。

如果显示 **`⚠ MC102 未配置`**，说明没找到安装目录。两种解法：

- 设置环境变量 `MC102_HOME` 指向安装目录
- 或 VS Code 设置里填 `mc102.toolchainPath`

---

## Linux

Block Studio 只有 Windows 版，所以 Linux 上要**手动凑齐两样东西**：资产目录 + 交叉编译器。

> 官方没有 Linux 版，**本仓库也不会分发这些文件**。请自行下载 Block Studio 官方安装包，或从已安装的 Windows 机器上拷贝；只取 [用到的 Block Studio 文件](#用到的-block-studio-文件) 第 1 节列出的部分即可。

### 1. 搬资产目录

从 Windows 安装目录（或自行下载的官方安装包）中，只拷贝下面两个子树，保留相对路径：

```bash
# Windows 侧打包（约 15 MB，而不是整个 676 MB 安装目录）
cd "C:/WhalesBot/Block Studio"
tar czf bs-assets.tgz \
  AI_Module_GCC/MC_902P/AT32Gcc/libpw.a \
  AI_Module_GCC/MC_902P/AT32Gcc/linkscript \
  AI_Module_GCC/MC_902P/AT32Gcc/Inc \
  AI_Module_GCC/MC_902P/AT32Gcc/STM32_Stdlib
scp bs-assets.tgz user@linux:/tmp/

# Linux 侧放置
sudo mkdir -p /opt/whalesbot
sudo tar xzf /tmp/bs-assets.tgz -C /opt/whalesbot
```

解压后目录必须包含 `AI_Module_GCC/MC_902P/AT32Gcc/libpw.a`。放在 `/opt/whalesbot`、`/opt/WhalesBot`、`/usr/local/whalesbot`、`~/whalesbot` 任一处都能自动识别；否则：

```bash
export MC102_HOME=/你的/路径           # 写进 ~/.bashrc 长期生效
```

### 2. 装交叉编译器

Windows 上用的是 Block Studio 自带的 `arm-none-eabi-gcc 10.3.1`。Linux 有两种选择：

```bash
# 方式 A：发行版包（快，版本可能更新）
sudo apt install gcc-arm-none-eabi binutils-arm-none-eabi

# 方式 B：与官方一致的 10.3-2021.10（推荐，行为完全对齐）
wget https://developer.arm.com/-/media/Files/downloads/gnu-rm/10.3-2021.10/\
gcc-arm-none-eabi-10.3-2021.10-x86_64-linux.tar.bz2
sudo tar xjf gcc-arm-none-eabi-10.3-2021.10-x86_64-linux.tar.bz2 -C /opt
export PATH=/opt/gcc-arm-none-eabi-10.3-2021.10/bin:$PATH
```

验证：

```bash
arm-none-eabi-gcc --version     # 应输出 10.3.1 或更新
```

> Linux 下**不**使用 Block Studio 自带的 `arm_gcc_10`（那是 Windows 的 `.exe`）。构建脚本会先查 `PATH`，找不到才回退到 bundled 目录。

### 3. 烧写

Linux 没有盘符，用挂载点：

```bash
lsblk                           # 找到控制器 U 盘，如 /dev/sdb1
sudo mkdir -p /media/$USER/WHALES
sudo mount /dev/sdb1 /media/$USER/WHALES

python tools/build.py -s src/user_main.c -f /media/$USER/WHALES -n RunA
```

VS Code 里点烧写时，弹框填挂载点路径（默认 `/media/<user>/WHALES`）。

### 4. clangd

```bash
sudo apt install clangd          # 或从 llvm.org 下 tarball
```

项目生成时若 `~/.mc102/bin/clangd` 不存在，`clangd.path` 这一行不会写入，扩展直接用 PATH 里的 clangd。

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
Linux 上输入挂载点（如 `/media/you/WHALES`），见 [Linux](#linux) 一节。

或者手动把 `out/Run.bin` 拷到 U 盘改名。之后在控制器「文件」菜单里选中运行。

---

## 命令行

不用 VS Code 也行：

```bash
# 新建
python cli/mc102.py new 我的小车 --dir /home/u/robot --template motor
python cli/mc102.py new 我的小车 --dir D:\robot   --template motor

# 编译
python cli/mc102.py build -p /home/u/robot/我的小车

# 编译并写入控制器
python cli/mc102.py flash -p /home/u/robot/我的小车 -d E                  # Windows
python cli/mc102.py flash -p /home/u/robot/我的小车 -d /media/u/WHALES     # Linux
```

模板：`blank` / `motor` / `sensor` / `line`

Linux 上把 `python` 换成 `python3`。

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

**`找不到 arm-none-eabi-gcc`**
Linux：`sudo apt install gcc-arm-none-eabi`，或解压 ARM 官方 10.3-2021.10 到 `/opt` 并加入 `PATH`。Windows：确认 Block Studio 安装完整。

**`目标目录不存在`（烧写时）**
控制器 U 盘没挂载或盘符不对。Windows 看「此电脑」里的盘符；Linux `lsblk` 看设备并 `mount` 到某个目录。

**`ModuleNotFoundError: pyzipper`**
脚本会自动 `pip install`。若失败，手动执行 `python -m pip install pyzipper`（Linux 用 `python3 -m pip`）。

`clangd.path` 指向 `~/.mc102/bin/clangd.exe`；若装了 LLVM，可删掉这行让它走 PATH。

想确认补全到底通不通，绕开 VS Code 直接问 clangd：

```bash
python scripts/check_clangd.py 你的项目目录
```

正常会打印 `候选数量: 43` 和一堆 `set_motor(...)` / `set_RGB(...)`。若这里能出结果而 VS Code 里不出，就是编辑器侧的问题（扩展没启用 / 没 Reload Window / 工作区不是项目根目录）。

**没有代码补全**
本项目只用 clangd（`clangd.enable: true`、`clangd.detectExtensionConflicts: false`），不依赖 MS C/C++ 扩展。逐条检查：

1. 装了 `llvm-vs-code-extensions.vscode-clangd`
2. **没有** `ms-vscode.cpptools` / `cpptools-extension-pack`（两者会让 clangd 自动停用）
3. 项目根目录有 `.vscode/settings.json`、`.clangd`、`compile_commands.json`
4. `Ctrl+Shift+P` → `clangd: Show logs`，看是否报 `clangd not found`
5. 状态栏出现 `clangd: idle` 或 `indexing` 才算跑起来
6. 索引落在 `%LOCALAPPDATA%\clangd\index\`（Windows）或 `~/.cache/clangd/index/`（Linux）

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

非官方工具，与 WhalesBot 无关。修改固件有风险，自行承担。仓库不含任何 WhalesBot 二进制文件（`libpw.a`、`arm_gcc_10` 等一律由使用者从官方安装包中取得）。

## 许可证

[GPL-3.0](LICENSE)
