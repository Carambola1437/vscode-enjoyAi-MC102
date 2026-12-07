# MC102 控制器编译工具链分析

分析对象：`C:\WhalesBot\Block Studio`（WhalesBot Block Studio standard 2.9.5，2025-11-14 构建）
配套文档：`MC102控制器及软件使用说明书 v1.1`
结论来源：目录静态分析 + `pymake.pyc` / `pydownload.pyc` 反编译 + PDB 符号 + 实测编译日志

---

## 1. 一句话结论

MC102 **不是解释执行**，也不是纯 Python 方案。它是 **"积木/Python → C 源码 → arm-none-eabi-gcc(10.3.1) 交叉编译 → ELF → objcopy 生成 Run.bin → 拷入 U 盘分区"** 的完整原生编译链；芯片为 **AT32F403A（Cortex-M3，STM32F103 兼容）**，用户程序链接在 **0x0800D000**，可用 204 KB Flash / 94 KB RAM。

与 MC902P **共用同一套工具链、同一个预编译库、同一份链接脚本**，仅在"代码生成器"和"下载通道"上分叉。

---

## 2. 工具链组件清单

| 组件 | 路径 | 版本 / 说明 |
|---|---|---|
| 交叉编译器 | `AI_Module_GCC\arm_gcc_10\bin\arm-none-eabi-gcc.exe` | **GCC 10.3.1 20210824**（GNU Arm Embedded Toolchain 10.3-2021.10） |
| 旧版编译器 | `AI_Module_GCC\arm_gcc\bin\` | GCC 7.2.1 2017-q4（AI_Module1 等老机型用，MC102 不用） |
| binutils | 同目录 | objcopy / size / nm / readelf / gdb |
| make | `AI_Module_GCC\make.exe`（MinGW） | 实际**未使用**：构建完全由 Python 脚本逐条拼命令行调用 |
| 预编译静态库 | `AI_Module_GCC\MC_902P\AT32Gcc\libpw.a` | 11.9 MB，**AES 加密 ZIP**，内含单个 `lib.a` |
| 链接脚本 | `...\AT32Gcc\linkscript\stm32_flash.ld` | 2025-11-10 更新 |
| 用户入口 | `...\AT32Gcc\Src\user\user_main.c` | **每次编译前被重写**（积木生成的 C） |
| C API 头 | `Inc\user\whalesbot.h` → `Inc\control\main.h` → 40+ 驱动头 | 电机/舵机/端口/AI 摄像头/寻线/动作页 |
| 构建驱动 | `...\pybuilder\pymake.pyc` | Python 3.6 字节码，`pymake.py` 已被删除 |
| 下载驱动 | `...\pybuilder\pydownload.pyc` | 串口协议实现（MC902P 通道） |
| Python 转换器 | `python\pytoc.py` | Python AST → C 源码（"Python 代码编辑"模式） |
| Python API | `python\whalesbot.py` | 214 个函数，C API 的 Python 镜像 |

---

## 3. 编译流水线（pymake.py 反编译还原）

入口：`pymake.build()`，由 `python\pythonbuild.py` 的 `onlineRun()` 调用，Qt 侧 `buildDialog` 驱动。

```
build()
 └─ main("false")                      ← "false" = 增量模式（非 -all）
     ├─ clean_folder_except(Debug, ".bin")   ← 删除 Debug 下所有非 .bin 文件
     ├─ extract_single_file(libpw.a, "lib.a")  ← 用密码解出内层 ZIP
     ├─ decrypt_zip(lib.a, Debug)              ← 解出全部 .o 到 Debug 目录树
     ├─ Complie()   ← 只编译 Src\user\*.c + Src\externlib\*.c
     ├─ Link()      ← objects.list + 链接脚本 → Debug\AT32Gcc.elf
     ├─ MakeBin()   ← objcopy -O binary → Debug\Run.bin
     ├─ GetSize()   ← arm-none-eabi-size
     └─ clean_folder_except(Debug, ".bin")   ← 清掉 .o/.elf/.map，只留 Run.bin
```

**关键设计：库以"加密 ZIP of .o"分发**，用户机上不做全量编译（40+ 驱动源码根本不存在，`Src\control`、`Src\externlib` 为空目录），只编译 1 个 `user_main.c`，再与预编译 .o 链接。这既是性能优化，也是**源码保护手段**。

加密参数（硬编码在 pymake.pyc）：

```
password = "Whalesbot" + "1234567890@" + "@"   →  Whalesbot1234567890@@
zip: pyzipper.AESZipFile, WZ_AES, ZIP_DEFLATED
```

`libpw.a` 校验：ZIP 条目 `lib.a`，`flag_bits=1`（加密），`compress_type=99`（AES-256）。

### 3.1 单文件编译命令（逐字还原）

```bat
.\AI_Module_GCC\arm_gcc_10\bin\arm-none-eabi-gcc ^
  .\AI_Module_GCC\MC_902P\AT32Gcc\Src\user\user_main.c ^
  -mcpu=cortex-m3 -std=gnu11 -g3 -DDEBUG -DSTM32 -DSTM32F1 -DSTM32F101VETx -c ^
  -I"...\Inc\user" -I"...\Inc\control" -I"...\Inc\externlib" -I"...\Inc" ^
  -I"...\CMSIS\CM3\DeviceSupport\ST\STM32F10x" ^
  -I"...\STM32F10x_StdPeriph_Driver\inc" -I"...\CMSIS\CM3\CoreSupport" -I"...\FreeRTOS\inc" ^
  -Ofast -ffunction-sections -fdata-sections -Wall -fstack-usage -MMD -MP ^
  -MF ...\Debug\Src\user\user_main.d -MT ...\Debug\Src\user\user_main.o ^
  --specs=nano.specs -mfloat-abi=soft -mthumb -o ...\Debug\Src\user\user_main.o
```

注意点：
- `-DSTM32F101VETx` 是**伪定义**（借 STM32F101VE 的 512K/64K 型号宏），真实芯片是 AT32F403A。头文件 `stm32f10x.h` 里保留了 `//0X28,AT32F403A` 之类的寄存器注释。
- `-Ofast`：激进优化（含 fast-math），配合 `-ffunction-sections/-fdata-sections` 供 `--gc-sections` 裁剪。
- `-mfloat-abi=soft`：Cortex-M3 无 FPU，浮点全软实现。
- 每个文件单独调用 gcc（不用 Makefile），错误信息逐行解析，`msg.find("error") > 0` 即判失败——这就是"编译失败！"对话框的来源。

### 3.2 链接命令

```bat
arm-none-eabi-gcc -o Debug\AT32Gcc.elf @Debug\objects.list ^
  -mcpu=cortex-m3 -T linkscript\stm32_flash.ld ^
  --specs=nosys.specs -Wl,-Map=Debug\AT32Gcc.map ^
  -Wl,--gc-sections -static --specs=nano.specs -mfloat-abi=soft -mthumb ^
  -u _printf_float -u _scanf_float ^
  -Wl,--start-group -lc -lm -Wl,--end-group
```

- `objects.list`：Debug 下所有 `.o`（含 `startup_stm32f10x_hd.o`）的**倒序**绝对路径清单，`@` 响应文件方式传入。
- `-u _printf_float -u _scanf_float`：强制链入 nano printf 的浮点支持（否则 `printf("%.2f")` 打印空）。

### 3.3 产物

```bat
arm-none-eabi-objcopy -O binary Debug\AT32Gcc.elf Debug\Run.bin
arm-none-eabi-size Debug\AT32Gcc.elf
```

现成产物：`Debug\Run.bin` = **75,992 字节**；头部 `00 00 01 20 | f5 f9 00 08` → 初始 SP = `0x20010000`，Reset_Handler = `0x0800F9F5`（thumb），与链接地址吻合。

---

## 4. 内存布局（stm32_flash.ld）

| 区域 | 起始 | 大小 | 用途 |
|---|---|---|---|
| Bootloader | `0x08000000` | 52 KB | 出厂固件，`PROGRAM_BOOT` |
| **用户程序** | **`0x0800D000`** | **204 KB** | GCC 编译产物，`PROGRAM_GCC` |
| GUI 资源 | `0x08040000` | 128 KB | 液晶界面/图片，`PROGRAM_GUI` |
| USB 大容量 | `0x08060000` | — | `PROGRAM_USBMASS` |
| RAM | `0x20000000` | 94 KB（`_estack = 0x20010000`） | AT32F403A 96 KB，留 2 KB 作标志位 |

> 已知瑕疵：RAM 区声明 94 KB，但 `_estack` 仍是 64 KB 边界。若 .data/.bss 增长超过 64 KB，栈会与数据区相撞。链接器不报错，属于潜在崩溃点。

U 盘分区：2.97 MB 用户程序空间（FAT，`pybuilder\disk_format_data.bin` 32 KB 为格式化镜像）。

---

## 5. 代码生成（积木 / Python → C）

| 模式 | 生成器 | 位置 | 产物 |
|---|---|---|---|
| 积木（Scratch） | C++ `buildDialog` / `PythonModuleX102P` | 主程序 exe 内 | `Src\user\user_main.c` |
| Python | `python\pytoc.py`（AST 转换器，version 2） | 明文脚本 | 同名 `.c` |

`pytoc.py` 是一个**手写 AST → C 转译器**：类型推导（`Type.Int/Float/Bool/String`）、全局变量提取、函数依赖排序、`user_main` 作为入口（`func.name = "user_main"`）。支持 `int/float` 关键字、`import` 语句透传。转换失败抛 `UserException` 回到 UI。

积木模式在 exe 内直接拼字符串（PDB 中可见 `buildDialog_MC102P_build_res_check_Test` 等符号），生成形态例如：

```c
#include "whalesbot.h"

void user_main()
{
    patrol_single_initialization(A,100,B,-100,P1,P2,P3,P4,P5);
}
```

实测（用户故意注入 `inphadf`）报错定位在 `user_main.c:5`，与"#include + 空行 + 函数体"的模板结构一致，反证生成器行为。

---

## 6. 下载链路（两条完全不同的通道）

### 6.1 MC102P：USB 大容量存储（U 盘）

- 控制器枚举为 `Whales Flash Robot Disk USB Device`，FAT 分区 2.97 MB。
- Qt 侧 `USBDiskUtils::copy` 把 `Debug\Run.bin` 写入盘根目录，**文件名即程序名**（`RunA`，模板 `%1/%2-v%3.bin`）。
- `USBDiskUtils::remove` 先删同名旧文件；`USBDiskFormat` 用 `disk_format_data.bin` 重建分区。
- 与说明书一致：程序进"文件"菜单，选中后覆盖到"运行"菜单。

### 6.2 MC902P / IC201：串口私有协议（pydownload.py）

| 项 | 值 |
|---|---|
| 物理层 | CH340/CH341 USB-串口，`VID=0x1A86 (6790)`，`PID=0x7523 (29987)` |
| 波特率 | 1,000,000 8N1，超时 0.2 s |
| 帧头 | PC→MCU `0x55 0xAA`；MCU→PC `0x66 0xBB` |
| 帧格式 | `[head0][head1][idx][cmd][len_lo][len_hi][payload...][checksum]` |
| 校验 | 前 n-1 字节求和取低 8 位后取反（`~sum & 0xFF`） |

命令字：

| CMD | 值 | 作用 |
|---|---|---|
| PING | 1 | 握手，返回机型 102 / 902 / 1002 / 602 |
| SERVO | 2 | 舵机专用握手 |
| WRITEBUFFER | 16 | 下发 4 KB 到 RAM 缓冲 |
| RAM2FLASH | 32 | RAM 缓冲写入 Flash（带 4 字节地址） |
| SAVEFILENAME | 48 | 保存程序名到 Flash |
| RUNCODE | 64 | 从指定地址跳转执行 |
| CRC | 80 | 读回指定区 CRC32（STM32 硬件多项式，初值 0xFFFFFFFF） |

流程：`PING → 逐 4 KB: CRC 比对（相同则跳过）→ WRITEBUFFER → RAM2FLASH → SAVEFILENAME → RUNCODE`。
**带 CRC 增量下载**：只写内容变化的 4 KB 块，二次下载明显更快。CRC32 表由 `79764919 (0x04C11DB7)` 生成，按 STM32 硬件 CRC 的大端字序算法。

---

## 7. 复现与二次开发要点

**A. 直接改 C 代码（最省事）**
1. 编辑 `AI_Module_GCC\MC_902P\AT32Gcc\Src\user\user_main.c`；
2. 用第 3.1/3.2/3.3 节命令手工编译链接；
3. MC102：把 `Run.bin` 拷到控制器 U 盘并改名；MC902：走串口协议烧 `0x0800D000`。

**B. 解出全部预编译库**
```python
import pyzipper
with pyzipper.AESZipFile('libpw.a') as z:
    z.setpassword(b'Whalesbot1234567890@@')
    z.extract('lib.a', '.')
# 再用同一密码解 lib.a → 得到 Debug 目录下全部 .o
```
解出后可 `arm-none-eabi-nm` / `objdump -d` 逆向全部驱动（电机 PID、寻线、AI 摄像头、LCD、FreeRTOS 线程调度）。

**C. 绕过 UI 全量重建**
`pymake.pyc -all true` 会把 `Src\control`、`STM32_Stdlib` 一起编译——但**源码不在安装包内**，该模式只在厂家构建环境可用。

---

## 8. 架构判定与风险

- **不是字节码虚拟机**：产物是裸机 ARM 机器码，直接跑在 Flash，无解释器开销。
- **Python 只是前端**：`pytoc.py` 在 PC 侧完成 Python→C，控制器上没有任何 Python 运行时（`python36.dll` 是 PC 端 UI 用的）。
- **强耦合单库**：所有机型共用一个 `libpw.a`，改一个驱动要全量重发 11.9 MB。
- **加密仅为分发保护**：AES 密码硬编码在字节码里，`pyzipper` 一条命令即可解开，安全性等于零。
- **工具链已冻结**：GCC 10.3.1 + `-DSTM32F101VETx` + ST 标准外设库（非 HAL），升级路径受限。

---

## 附：证据索引

| 结论 | 证据 |
|---|---|
| GCC 10.3.1 | `arm-none-eabi-gcc --version` 实测 |
| 编译参数 | `pymake.pyc` 反编译 L69-95 |
| 加密密码 | 同上 L9/L24/L32 |
| 链接地址 0x0800D000 | `linkscript\stm32_flash.ld` MEMORY 段 |
| AT32F403A | `stm32f10x.h` 寄存器注释 + 链接脚本注释 |
| 串口协议 | `pydownload.pyc` 反编译 L11-68、L183-500 |
| U 盘下载 | exe 字符串 `USBDiskUtils::copy` / `Whales Flash Robot Disk USB Device` / PDB `PythonModuleX102P` |
| 2.97 MB 空间 | 说明书 P4「文件界面」 |
