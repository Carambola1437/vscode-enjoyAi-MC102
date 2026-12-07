#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MC102 构建引擎 —— 被扩展复制到每个项目的 tools/build.py

    python build.py -s src/user_main.c
    python build.py -s src/user_main.c -f E -n RunA          # Windows: 盘符
    python build.py -s src/user_main.c -f /media/u/WHALES    # Linux: 挂载点

产物: out/Run.bin
依赖: pip install pyzipper（缺失时自动安装）
支持: Windows / Linux / macOS（macOS 未实测）
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

IS_WIN = sys.platform.startswith("win")
EXE = ".exe" if IS_WIN else ""

PASSWORD = b"Whalesbot1234567890@@"
ASSETS = os.path.join("AI_Module_GCC", "MC_902P", "AT32Gcc")


def _home_candidates():
    env = os.environ.get("MC102_HOME")
    if env:
        yield env
    if IS_WIN:
        yield r"C:\WhalesBot\Block Studio"
        yield r"C:\Program Files\WhalesBot\Block Studio"
        yield r"C:\Program Files (x86)\WhalesBot\Block Studio"
        yield r"D:\WhalesBot\Block Studio"
    else:
        yield "/opt/whalesbot"
        yield "/opt/WhalesBot"
        yield "/usr/local/whalesbot"
        yield os.path.expanduser("~/whalesbot")
        yield os.path.expanduser("~/WhalesBot")


def _from_registry():
    if not IS_WIN:
        return []
    found = []
    try:
        import winreg
        base = r"Software\Microsoft\Windows\CurrentVersion\Uninstall"
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
                try:
                    k = winreg.OpenKey(hive, base, 0, winreg.KEY_READ | view)
                except OSError:
                    continue
                i = 0
                while True:
                    try:
                        sub = winreg.EnumKey(k, i)
                    except OSError:
                        break
                    i += 1
                    try:
                        sk = winreg.OpenKey(k, sub)
                        name = str(winreg.QueryValueEx(sk, "DisplayName")[0])
                        if "WhalesBot" in name or "鲸鱼" in name:
                            loc = str(winreg.QueryValueEx(sk, "InstallLocation")[0])
                            if loc:
                                found.append(loc)
                    except OSError:
                        pass
    except Exception:
        pass
    return found


def find_home():
    """定位含 AI_Module_GCC/MC_902P/AT32Gcc/libpw.a 的资产目录"""
    for c in list(_home_candidates()) + _from_registry():
        if c and os.path.isfile(os.path.join(c, ASSETS, "libpw.a")):
            return os.path.abspath(c)
    return None


HOME = find_home()
TARGET = os.path.join(HOME, ASSETS) if HOME else None
LIBPW = os.path.join(TARGET, "libpw.a") if TARGET else None
LDSCRIPT = os.path.join(TARGET, "linkscript", "stm32_flash.ld") if TARGET else None


def find_tool(name):
    """Windows 优先用 Block Studio 自带的；否则用 PATH 里的交叉工具链"""
    bundled = None
    if HOME:
        bundled = os.path.join(HOME, "AI_Module_GCC", "arm_gcc_10", "bin",
                               "arm-none-eabi-%s%s" % (name, EXE))
    if IS_WIN and bundled and os.path.isfile(bundled):
        return bundled
    w = shutil.which("arm-none-eabi-%s" % name)
    if w:
        return w
    if bundled and os.path.isfile(bundled):
        return bundled
    return None


GCC = find_tool("gcc")
OBJCOPY = find_tool("objcopy")
SIZE = find_tool("size")

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(PROJ, "out")
OBJ = os.path.join(OUT, "obj")

CFLAGS = ["-mcpu=cortex-m3", "-std=gnu11", "-g3", "-DDEBUG",
          "-DSTM32", "-DSTM32F1", "-DSTM32F101VETx", "-c"]
INCLUDES = [
    "Inc/user", "Inc/control", "Inc/externlib", "Inc",
    "STM32_Stdlib/CMSIS/CM3/DeviceSupport/ST/STM32F10x",
    "STM32_Stdlib/STM32F10x_StdPeriph_Driver/inc",
    "STM32_Stdlib/CMSIS/CM3/CoreSupport",
    "STM32_Stdlib/FreeRTOS/inc",
]
OPT = ["-Ofast", "-ffunction-sections", "-fdata-sections", "-Wall",
       "-fstack-usage", "--specs=nano.specs", "-mfloat-abi=soft", "-mthumb"]
LDFLAGS = ["-mcpu=cortex-m3", "-T", LDSCRIPT or "", "--specs=nosys.specs",
           "-Wl,-Map=" + os.path.join(OUT, "AT32Gcc.map"),
           "-Wl,--gc-sections", "-static", "--specs=nano.specs",
           "-mfloat-abi=soft", "-mthumb", "-u", "_printf_float",
           "-u", "_scanf_float", "-Wl,--start-group", "-lc", "-lm",
           "-Wl,--end-group"]


def run(cmd, quiet=False):
    if not quiet:
        print("  > %s" % os.path.basename(cmd[0]))
    p = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if p.returncode != 0:
        sys.stderr.write(p.stderr or p.stdout)
        raise SystemExit(1)
    return p


def ensure_pyzipper():
    try:
        import pyzipper
        return pyzipper
    except ImportError:
        print("     首次运行需要 pyzipper，正在安装 ...")
        subprocess.call([sys.executable, "-m", "pip", "install", "-q", "pyzipper"])
        try:
            import pyzipper
            return pyzipper
        except ImportError:
            raise SystemExit("自动安装失败，请手动执行:\n  %s -m pip install pyzipper"
                             % sys.executable)


def unpack_lib():
    if os.path.isdir(OBJ) and any(f.endswith(".o") for f in os.listdir(OBJ)):
        print("[1/4] 复用已解包的对象文件")
        return
    pyzipper = ensure_pyzipper()

    print("[1/4] 解包 libpw.a")
    os.makedirs(OBJ, exist_ok=True)
    inner = os.path.join(OUT, "lib.a")
    with pyzipper.AESZipFile(LIBPW) as z:
        z.setpassword(PASSWORD)
        z.extract("lib.a", OUT)
    with pyzipper.AESZipFile(inner) as z:
        z.setpassword(PASSWORD)
        z.extractall(OBJ)
    os.remove(inner)
    for root, _, files in os.walk(OBJ):
        for f in files:
            if f.endswith(".o"):
                src = os.path.join(root, f)
                dst = os.path.join(OBJ, f)
                if os.path.abspath(src) != os.path.abspath(dst):
                    shutil.move(src, dst)
    print("      %d 个 .o" % len([f for f in os.listdir(OBJ) if f.endswith(".o")]))


def write_compile_commands(src, argv):
    drop_exact = {"-MMD", "-MP", "-fstack-usage"}
    clean = []
    for a in argv:
        if a in drop_exact or a.startswith("--specs=") or a.startswith("-MF") \
                or a.startswith("-MT") or a == "-c":
            continue
        clean.append(a.replace("\\", "/"))

    path = os.path.join(PROJ, "compile_commands.json")
    entry = {
        "directory": PROJ.replace("\\", "/"),
        "file": src.replace("\\", "/"),
        "arguments": clean,
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump([entry], f, indent=2, ensure_ascii=False)
        f.write("\n")
    print("     compile_commands.json 已更新")


def compile_src(src):
    print("[2/4] 编译 %s" % os.path.basename(src))
    obj = os.path.join(OBJ, "user_main.o")
    cmd = [GCC, src] + CFLAGS
    for inc in INCLUDES:
        cmd += ["-I", os.path.join(TARGET, inc)]
    cmd += OPT
    write_compile_commands(src, cmd)
    run(cmd + ["-o", obj])
    return obj


def link(user_obj):
    print("[3/4] 链接")
    objs = [os.path.join(OBJ, f) for f in os.listdir(OBJ)
            if f.endswith(".o") and f != "user_main.o"]
    objs.append(user_obj)
    lst = os.path.join(OUT, "objects.list")
    with open(lst, "w", encoding="utf-8") as f:
        for o in objs:
            f.write('"%s"\n' % o.replace("\\", "/"))
    elf = os.path.join(OUT, "AT32Gcc.elf")
    run([GCC, "-o", elf, "@" + lst] + LDFLAGS)
    return elf


def make_bin(elf):
    print("[4/4] 生成 Run.bin")
    binpath = os.path.join(OUT, "Run.bin")
    run([OBJCOPY, "-O", "binary", elf, binpath])
    p = run([SIZE, elf], quiet=True)
    print("     " + p.stdout.strip().splitlines()[-1])
    print("     -> %s (%d 字节)" % (binpath, os.path.getsize(binpath)))
    return binpath


def resolve_flash(spec, name):
    """Windows 接受盘符 'E' 或目录；Linux/macOS 接受挂载点目录"""
    spec = (spec or "").strip()
    if IS_WIN and len(spec) == 2 and spec[1] == ":":
        spec = spec[0]
    if IS_WIN and len(spec) == 1 and spec.isalpha():
        return "%s:/%s.bin" % (spec.upper(), name)
    base = os.path.expanduser(spec).rstrip("/\\")
    sep = "/" if "/" in base else os.sep
    return base + sep + name + ".bin"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("-s", "--src", default=os.path.join(PROJ, "src", "user_main.c"))
    ap.add_argument("-k", "--keep", action="store_true")
    ap.add_argument("-f", "--flash", metavar="TARGET",
                    help="编译后拷入 U 盘：Windows 盘符 E；Linux 挂载点 /media/u/WHALES")
    ap.add_argument("-n", "--name", default="RunA", help="程序名，默认 RunA")
    args = ap.parse_args()

    if not HOME:
        raise SystemExit(
            "找不到 Block Studio 资产目录（需含 %s/libpw.a）。\n"
            "  请设置环境变量 MC102_HOME 指向安装目录。" % ASSETS)
    if not GCC:
        raise SystemExit(
            "找不到 arm-none-eabi-gcc。\n"
            "  Windows: 确认 Block Studio 安装完整\n"
            "  Linux:   sudo apt install gcc-arm-none-eabi\n"
            "           或解压 ARM 官方 10.3-2021.10 到 /opt 并加入 PATH")
    if not os.path.isfile(args.src):
        raise SystemExit("源文件不存在: %s" % args.src)
    os.makedirs(OBJ, exist_ok=True)

    unpack_lib()
    obj = compile_src(os.path.abspath(args.src))
    elf = link(obj)
    binpath = make_bin(elf)

    if args.flash:
        dst = resolve_flash(args.flash, args.name)
        parent = os.path.dirname(dst)
        if not os.path.isdir(parent):
            raise SystemExit("目标目录不存在: %s（控制器 U 盘挂载了吗？）" % parent)
        shutil.copy(binpath, dst)
        print("     已写入 %s" % dst)

    if not args.keep:
        for f in os.listdir(OBJ):
            if f.endswith((".d", ".su")):
                os.remove(os.path.join(OBJ, f))


if __name__ == "__main__":
    main()
