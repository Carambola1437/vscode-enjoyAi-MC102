const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

const BUILDER_PY = __BUILDER_PY__;
const TEMPLATE_C = __TEMPLATE_C__;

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
