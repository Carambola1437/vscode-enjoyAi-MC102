const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

const BUILDER_PY = "#!/usr/bin/env python3\n# -*- coding: utf-8 -*-\n\"\"\"\nMC102 构建引擎 —— 被扩展复制到每个项目的 tools/build.py\n\n    python build.py -s src/user_main.c\n    python build.py -s src/user_main.c -f E -n RunA\n\n产物: out/Run.bin\n依赖: pip install pyzipper（缺失时自动安装）\n\"\"\"\nimport argparse\nimport json\nimport os\nimport shutil\nimport subprocess\nimport sys\n\nDEFAULT_HOME = r\"C:\\WhalesBot\\Block Studio\"\n\n\ndef find_home():\n    \"\"\"定位 Block Studio 安装目录\"\"\"\n    env = os.environ.get(\"MC102_HOME\")\n    cands = []\n    if env:\n        cands.append(env)\n    cands += [\n        DEFAULT_HOME,\n        r\"C:\\Program Files\\WhalesBot\\Block Studio\",\n        r\"C:\\Program Files (x86)\\WhalesBot\\Block Studio\",\n        r\"D:\\WhalesBot\\Block Studio\",\n    ]\n    for c in cands:\n        if c and os.path.isdir(os.path.join(c, \"AI_Module_GCC\")):\n            return c\n    try:\n        import winreg\n        base = r\"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\"\n        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):\n            for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):\n                try:\n                    k = winreg.OpenKey(hive, base, 0, winreg.KEY_READ | view)\n                except OSError:\n                    continue\n                i = 0\n                while True:\n                    try:\n                        sub = winreg.EnumKey(k, i)\n                    except OSError:\n                        break\n                    i += 1\n                    try:\n                        sk = winreg.OpenKey(k, sub)\n                        name = str(winreg.QueryValueEx(sk, \"DisplayName\")[0])\n                        if \"WhalesBot\" in name or \"鲸鱼\" in name:\n                            loc = str(winreg.QueryValueEx(sk, \"InstallLocation\")[0])\n                            if loc and os.path.isdir(os.path.join(loc, \"AI_Module_GCC\")):\n                                return loc\n                    except OSError:\n                        pass\n    except Exception:\n        pass\n    return None\n\n\nHOME = find_home() or DEFAULT_HOME\nTC = os.path.join(HOME, \"AI_Module_GCC\", \"arm_gcc_10\", \"bin\")\nTARGET = os.path.join(HOME, \"AI_Module_GCC\", \"MC_902P\", \"AT32Gcc\")\nLIBPW = os.path.join(TARGET, \"libpw.a\")\nLDSCRIPT = os.path.join(TARGET, \"linkscript\", \"stm32_flash.ld\")\nPASSWORD = b\"Whalesbot1234567890@@\"\n\nPROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))\nOUT = os.path.join(PROJ, \"out\")\nOBJ = os.path.join(OUT, \"obj\")\n\nCFLAGS = [\"-mcpu=cortex-m3\", \"-std=gnu11\", \"-g3\", \"-DDEBUG\",\n          \"-DSTM32\", \"-DSTM32F1\", \"-DSTM32F101VETx\", \"-c\"]\nINCLUDES = [\n    \"Inc/user\", \"Inc/control\", \"Inc/externlib\", \"Inc\",\n    \"STM32_Stdlib/CMSIS/CM3/DeviceSupport/ST/STM32F10x\",\n    \"STM32_Stdlib/STM32F10x_StdPeriph_Driver/inc\",\n    \"STM32_Stdlib/CMSIS/CM3/CoreSupport\",\n    \"STM32_Stdlib/FreeRTOS/inc\",\n]\nOPT = [\"-Ofast\", \"-ffunction-sections\", \"-fdata-sections\", \"-Wall\",\n       \"-fstack-usage\", \"--specs=nano.specs\", \"-mfloat-abi=soft\", \"-mthumb\"]\nLDFLAGS = [\"-mcpu=cortex-m3\", \"-T\", LDSCRIPT, \"--specs=nosys.specs\",\n           \"-Wl,-Map=\" + os.path.join(OUT, \"AT32Gcc.map\"),\n           \"-Wl,--gc-sections\", \"-static\", \"--specs=nano.specs\",\n           \"-mfloat-abi=soft\", \"-mthumb\", \"-u\", \"_printf_float\",\n           \"-u\", \"_scanf_float\", \"-Wl,--start-group\", \"-lc\", \"-lm\",\n           \"-Wl,--end-group\"]\n\n\ndef tool(name):\n    return os.path.join(TC, \"arm-none-eabi-%s.exe\" % name)\n\n\ndef run(cmd, quiet=False):\n    if not quiet:\n        print(\"  > %s\" % os.path.basename(cmd[0]))\n    p = subprocess.run(cmd, capture_output=True, text=True, errors=\"replace\")\n    if p.returncode != 0:\n        sys.stderr.write(p.stderr or p.stdout)\n        raise SystemExit(1)\n    return p\n\n\ndef ensure_pyzipper():\n    try:\n        import pyzipper\n        return pyzipper\n    except ImportError:\n        print(\"     首次运行需要 pyzipper，正在安装 ...\")\n        subprocess.call([sys.executable, \"-m\", \"pip\", \"install\", \"-q\", \"pyzipper\"])\n        try:\n            import pyzipper\n            return pyzipper\n        except ImportError:\n            raise SystemExit(\"自动安装失败，请手动执行:\\n  %s -m pip install pyzipper\"\n                             % sys.executable)\n\n\ndef unpack_lib():\n    if os.path.isdir(OBJ) and any(f.endswith(\".o\") for f in os.listdir(OBJ)):\n        print(\"[1/4] 复用已解包的对象文件\")\n        return\n    pyzipper = ensure_pyzipper()\n\n    print(\"[1/4] 解包 libpw.a\")\n    os.makedirs(OBJ, exist_ok=True)\n    inner = os.path.join(OUT, \"lib.a\")\n    with pyzipper.AESZipFile(LIBPW) as z:\n        z.setpassword(PASSWORD)\n        z.extract(\"lib.a\", OUT)\n    with pyzipper.AESZipFile(inner) as z:\n        z.setpassword(PASSWORD)\n        z.extractall(OBJ)\n    os.remove(inner)\n    for root, _, files in os.walk(OBJ):\n        for f in files:\n            if f.endswith(\".o\"):\n                src = os.path.join(root, f)\n                dst = os.path.join(OBJ, f)\n                if os.path.abspath(src) != os.path.abspath(dst):\n                    shutil.move(src, dst)\n    print(\"      %d 个 .o\" % len([f for f in os.listdir(OBJ) if f.endswith(\".o\")]))\n\n\ndef write_compile_commands(src, argv):\n    drop_exact = {\"-MMD\", \"-MP\", \"-fstack-usage\"}\n    clean = []\n    for a in argv:\n        if a in drop_exact or a.startswith(\"--specs=\") or a.startswith(\"-MF\") \\\n                or a.startswith(\"-MT\") or a == \"-c\":\n            continue\n        clean.append(a.replace(\"\\\\\", \"/\"))\n\n    path = os.path.join(PROJ, \"compile_commands.json\")\n    entry = {\n        \"directory\": PROJ.replace(\"\\\\\", \"/\"),\n        \"file\": src.replace(\"\\\\\", \"/\"),\n        \"arguments\": clean,\n    }\n    with open(path, \"w\", encoding=\"utf-8\") as f:\n        json.dump([entry], f, indent=2, ensure_ascii=False)\n        f.write(\"\\n\")\n    print(\"     compile_commands.json 已更新\")\n\n\ndef compile_src(src):\n    print(\"[2/4] 编译 %s\" % os.path.basename(src))\n    obj = os.path.join(OBJ, \"user_main.o\")\n    cmd = [tool(\"gcc\"), src] + CFLAGS\n    for inc in INCLUDES:\n        cmd += [\"-I\", os.path.join(TARGET, inc)]\n    cmd += OPT\n    write_compile_commands(src, cmd)\n    run(cmd + [\"-o\", obj])\n    return obj\n\n\ndef link(user_obj):\n    print(\"[3/4] 链接\")\n    objs = [os.path.join(OBJ, f) for f in os.listdir(OBJ)\n            if f.endswith(\".o\") and f != \"user_main.o\"]\n    objs.append(user_obj)\n    lst = os.path.join(OUT, \"objects.list\")\n    with open(lst, \"w\", encoding=\"utf-8\") as f:\n        for o in objs:\n            f.write('\"%s\"\\n' % o.replace(\"\\\\\", \"/\"))\n    elf = os.path.join(OUT, \"AT32Gcc.elf\")\n    run([tool(\"gcc\"), \"-o\", elf, \"@\" + lst] + LDFLAGS)\n    return elf\n\n\ndef make_bin(elf):\n    print(\"[4/4] 生成 Run.bin\")\n    binpath = os.path.join(OUT, \"Run.bin\")\n    run([tool(\"objcopy\"), \"-O\", \"binary\", elf, binpath])\n    p = run([tool(\"size\"), elf], quiet=True)\n    print(\"     \" + p.stdout.strip().splitlines()[-1])\n    print(\"     -> %s (%d 字节)\" % (binpath, os.path.getsize(binpath)))\n    return binpath\n\n\ndef main():\n    ap = argparse.ArgumentParser()\n    ap.add_argument(\"-s\", \"--src\", default=os.path.join(PROJ, \"src\", \"user_main.c\"))\n    ap.add_argument(\"-k\", \"--keep\", action=\"store_true\")\n    ap.add_argument(\"-f\", \"--flash\", metavar=\"DRIVE\", help=\"编译后拷入 U 盘，如 -f E\")\n    ap.add_argument(\"-n\", \"--name\", default=\"RunA\", help=\"程序名，默认 RunA\")\n    args = ap.parse_args()\n\n    if not os.path.isdir(TC):\n        raise SystemExit(\n            \"找不到 WhalesBot Block Studio 工具链。\\n\"\n            \"  当前查找路径: %s\\n\"\n            \"  请安装 Block Studio，或设置环境变量 MC102_HOME 指向安装目录。\"\n            % HOME)\n    if not os.path.isfile(args.src):\n        raise SystemExit(\"源文件不存在: %s\" % args.src)\n    os.makedirs(OBJ, exist_ok=True)\n\n    unpack_lib()\n    obj = compile_src(os.path.abspath(args.src))\n    elf = link(obj)\n    binpath = make_bin(elf)\n    if args.flash:\n        dst = \"%s:/%s.bin\" % (args.flash, args.name)\n        shutil.copy(binpath, dst)\n        print(\"     已写入 %s\" % dst)\n    if not args.keep:\n        for f in os.listdir(OBJ):\n            if f.endswith((\".d\", \".su\")):\n                os.remove(os.path.join(OBJ, f))\n\n\nif __name__ == \"__main__\":\n    main()\n";
const TEMPLATE_C = "#include \"whalesbot.h\"\n\nvoid user_main()\n{\n    play_sound(sound_hi);\n    show(1, \"hello\");\n}\n";

const DEFAULT_HOME = 'C:/WhalesBot/Block Studio';

const INCLUDES = [
  'Inc/user', 'Inc/control', 'Inc/externlib', 'Inc',
  'STM32_Stdlib/CMSIS/CM3/DeviceSupport/ST/STM32F10x',
  'STM32_Stdlib/STM32F10x_StdPeriph_Driver/inc',
  'STM32_Stdlib/CMSIS/CM3/CoreSupport',
  'STM32_Stdlib/FreeRTOS/inc'
];

const CLANGD = [
  'CompileFlags:',
  '  Compiler: {GCC}',
  'Diagnostics:',
  '  UnusedIncludes: None',
  '  MissingIncludes: None',
  'Index:',
  '  Background: Build',
  ''
].join('\n');

const CLANG_TIDY = [
  'Checks: >',
  '  clang-analyzer-*,',
  '  bugprone-*,',
  '  -bugprone-easily-swappable-parameters,',
  '  -bugprone-narrowing-conversions,',
  '  readability-*,',
  '  -readability-magic-numbers,',
  '  -readability-identifier-length,',
  '  -readability-function-cognitive-complexity',
  "HeaderFilterRegex: ''",
  "WarningsAsErrors: ''",
  ''
].join('\n');

const GITIGNORE = 'out/\n*.o\n*.d\n*.su\n*.elf\n*.map\n';

let term = null;

function norm(p) {
  return p.replace(/\\/g, '/');
}

function resolveHome() {
  const cfg = vscode.workspace.getConfiguration('mc102');
  const custom = cfg.get('toolchainPath');
  const cands = [];
  if (custom) cands.push(custom);
  if (process.env.MC102_HOME) cands.push(process.env.MC102_HOME);
  cands.push(DEFAULT_HOME,
    'C:/Program Files/WhalesBot/Block Studio',
    'C:/Program Files (x86)/WhalesBot/Block Studio',
    'D:/WhalesBot/Block Studio');
  for (const c of cands) {
    if (c && fs.existsSync(path.join(c, 'AI_Module_GCC'))) return norm(c);
  }
  return null;
}

function toolchain() {
  const home = resolveHome();
  if (!home) return null;
  return {
    home: home,
    gcc: home + '/AI_Module_GCC/arm_gcc_10/bin/arm-none-eabi-gcc.exe',
    target: home + '/AI_Module_GCC/MC_902P/AT32Gcc'
  };
}

function getTerminal() {
  if (!term || term.exitStatus !== undefined) {
    term = vscode.window.createTerminal('MC102');
  }
  return term;
}

function writeJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function scaffold(root, tc) {
  ['.vscode', 'src', 'tools'].forEach(d =>
    fs.mkdirSync(path.join(root, d), { recursive: true }));

  const includes = ['${workspaceFolder}/src'].concat(
    INCLUDES.map(i => tc.target + '/' + i));

  writeJson(path.join(root, '.vscode', 'c_cpp_properties.json'), {
    version: 4,
    configurations: [{
      name: 'MC102 (AT32F403A)',
      compilerPath: tc.gcc,
      intelliSenseMode: 'gcc-arm',
      cStandard: 'gnu11',
      cppStandard: 'gnu++14',
      defines: ['DEBUG', 'STM32', 'STM32F1', 'STM32F101VETx'],
      includePath: includes
    }]
  });

  writeJson(path.join(root, '.vscode', 'tasks.json'), {
    version: '2.0.0',
    tasks: [
      {
        label: 'build',
        type: 'shell',
        command: 'python',
        args: ['${workspaceFolder}/tools/build.py', '-s', '${file}'],
        options: { cwd: '${workspaceFolder}' },
        group: { kind: 'build', isDefault: true },
        problemMatcher: { base: '$gcc', fileLocation: ['absolute'] },
        presentation: { reveal: 'always', clear: true }
      },
      {
        label: 'flash',
        type: 'shell',
        command: 'powershell',
        args: ['-NoProfile', '-Command',
          "$d='${input:drive}'; $s='${workspaceFolder}/out/Run.bin'; " +
          "$n='${input:progname}'; Copy-Item $s ($d + ':/' + $n + '.bin') -Force; " +
          "Write-Host ('OK -> ' + $d + ':/' + $n + '.bin')"],
        dependsOn: 'build',
        problemMatcher: [],
        presentation: { reveal: 'always', clear: true }
      }
    ],
    inputs: [
      { id: 'drive', type: 'promptString', description: '控制器盘符（如 E）', default: 'E' },
      { id: 'progname', type: 'promptString', description: '程序名', default: 'RunA' }
    ]
  });

  const settings = {
    'C_Cpp.intelliSenseEngine': 'default',
    'C_Cpp.errorSquiggles': 'enabled',
    'clangd.enable': false,
    'clangd.detectExtensionConflicts': false,
    'C_Cpp.default.compilerPath': tc.gcc,
    'C_Cpp.default.intelliSenseMode': 'gcc-arm',
    'C_Cpp.default.cStandard': 'gnu11',
    'C_Cpp.default.defines': ['DEBUG', 'STM32', 'STM32F1', 'STM32F101VETx'],
    'clangd.arguments': [
      '--query-driver=' + tc.gcc,
      '--compile-commands-dir=${workspaceFolder}',
      '--background-index',
      '--clang-tidy',
      '--all-scopes-completion',
      '--completion-style=detailed',
      '--header-insertion=never',
      '--pch-storage=memory'
    ],
    'clangd.onConfigChanged': 'restart',
    'code-runner.runInTerminal': true,
    'code-runner.saveAllFilesBeforeRun': true,
    'code-runner.clearPreviousOutput': true,
    'code-runner.showExecutionMessage': false,
    'code-runner.ignoreSelection': true,
    'code-runner.preserveFocus': false,
    'code-runner.executorMap': {
      c: 'python "$workspaceRoot/tools/build.py" -s "$fullFileName"'
    },
    'files.associations': { '*.h': 'c' },
    'editor.formatOnSave': false,
    'files.encoding': 'utf8',
    'files.eol': '\n',
    'search.exclude': { '**/out': true }
  };

  const localClangd = path.join(os.homedir(), '.mc102', 'bin', 'clangd.exe');
  if (fs.existsSync(localClangd)) {
    settings['clangd.path'] = norm(localClangd);
  }

  writeJson(path.join(root, '.vscode', 'settings.json'), settings);

  writeJson(path.join(root, '.vscode', 'extensions.json'), {
    recommendations: [
      'llvm-vs-code-extensions.vscode-clangd',
      'formulahendry.code-runner'
    ],
    unwantedRecommendations: ['ms-vscode.cpptools']
  });

  const cc = [tc.gcc, path.join(root, 'src', 'user_main.c'),
    '-mcpu=cortex-m3', '-std=gnu11', '-g3', '-DDEBUG',
    '-DSTM32', '-DSTM32F1', '-DSTM32F101VETx'];
  INCLUDES.forEach(i => { cc.push('-I'); cc.push(tc.target + '/' + i); });
  cc.push('-Ofast', '-ffunction-sections', '-fdata-sections',
    '-Wall', '-mfloat-abi=soft', '-mthumb');
  writeJson(path.join(root, 'compile_commands.json'), [{
    directory: norm(root),
    file: norm(path.join(root, 'src', 'user_main.c')),
    arguments: cc.map(norm)
  }]);

  fs.writeFileSync(path.join(root, 'src', 'user_main.c'), TEMPLATE_C, 'utf8');
  fs.writeFileSync(path.join(root, 'tools', 'build.py'), BUILDER_PY, 'utf8');
  fs.writeFileSync(path.join(root, '.clangd'),
    CLANGD.replace('{GCC}', tc.gcc), 'utf8');
  fs.writeFileSync(path.join(root, '.clang-tidy'), CLANG_TIDY, 'utf8');
  fs.writeFileSync(path.join(root, '.gitignore'), GITIGNORE, 'utf8');
}

async function newProject() {
  const tc = toolchain();
  if (!tc) {
    const open = '打开设置';
    const act = await vscode.window.showErrorMessage(
      '找不到 WhalesBot Block Studio。请先安装它，或设置 mc102.toolchainPath。',
      open);
    if (act === open) {
      vscode.commands.executeCommand('workbench.action.openSettings', 'mc102.toolchainPath');
    }
    return;
  }

  const name = await vscode.window.showInputBox({
    title: '新建 MC102 项目 (1/2)',
    prompt: '项目名称',
    value: 'MyBot',
    validateInput: v => {
      if (!v || !v.trim()) return '不能为空';
      if (/[\\/:*?"<>|]/.test(v)) return '不能包含 \\ / : * ? " < > |';
      return null;
    }
  });
  if (!name) return;

  const base = (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0])
    ? vscode.workspace.workspaceFolders[0].uri
    : vscode.Uri.file(os.homedir());

  const picked = await vscode.window.showOpenDialog({
    title: '新建 MC102 项目 (2/2)：选择项目放在哪里',
    canSelectFolders: true,
    canSelectFiles: false,
    canSelectMany: false,
    openLabel: '在此创建',
    defaultUri: base
  });
  if (!picked || picked.length === 0) return;

  const root = path.join(picked[0].fsPath, name);
  if (fs.existsSync(root)) {
    vscode.window.showErrorMessage('目录已存在：' + root);
    return;
  }

  try {
    scaffold(root, tc);
  } catch (e) {
    vscode.window.showErrorMessage('创建失败：' + e.message);
    return;
  }

  const open = '打开项目';
  const add = '添加到当前工作区';
  const act = await vscode.window.showInformationMessage(
    '创建成功：' + root, open, add);

  if (act === open) {
    await vscode.commands.executeCommand('vscode.openFolder',
      vscode.Uri.file(root), { forceNewWindow: false, forceReuseWindow: true });
  } else if (act === add) {
    const ok = vscode.workspace.updateWorkspaceFolders(
      (vscode.workspace.workspaceFolders || []).length, null,
      { uri: vscode.Uri.file(root) });
    if (!ok) {
      await vscode.commands.executeCommand('vscode.openFolder',
        vscode.Uri.file(root), { forceNewWindow: false, forceReuseWindow: true });
    }
  }
}

function findRoot(file) {
  let dir = path.dirname(file);
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, 'tools', 'build.py'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function currentFile() {
  const ed = vscode.window.activeTextEditor;
  if (!ed) {
    vscode.window.showErrorMessage('请先打开一个 .c 文件');
    return null;
  }
  return ed.document.uri.fsPath;
}

async function build(flash) {
  const file = currentFile();
  if (!file) return;
  const root = findRoot(file);
  if (!root) {
    vscode.window.showErrorMessage('当前文件不在 MC102 项目里（找不到 tools/build.py）');
    return;
  }

  let args = ' -s "' + file + '"';
  if (flash) {
    const drive = await vscode.window.showInputBox({
      title: '烧写到 U 盘',
      prompt: '控制器盘符（如 E，不带冒号）',
      value: 'E'
    });
    if (!drive) return;
    const prog = await vscode.window.showInputBox({
      title: '烧写到 U 盘',
      prompt: '程序名（控制器文件菜单里显示的名字）',
      value: 'RunA'
    });
    if (!prog) return;
    args += ' -f ' + drive.trim().replace(':', '') + ' -n "' + prog + '"';
  }

  const t = getTerminal();
  t.show(true);
  t.sendText('python "' + path.join(root, 'tools', 'build.py') + '"' + args);
}

function activate(context) {
  const ok = !!toolchain();
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  bar.text = ok ? '$(add) MC102 项目' : '$(warning) MC102 未配置';
  bar.tooltip = ok ? '新建 MC102 项目' : '未找到 Block Studio，点击查看';
  bar.command = 'mc102.newProject';
  bar.color = ok ? undefined : new vscode.ThemeColor('statusBarItem.warningForeground');
  bar.show();

  context.subscriptions.push(
    bar,
    vscode.commands.registerCommand('mc102.newProject', newProject),
    vscode.commands.registerCommand('mc102.build', () => build(false)),
    vscode.commands.registerCommand('mc102.flash', () => build(true))
  );
}

function deactivate() { }

module.exports = { activate, deactivate, _scaffold: scaffold };
