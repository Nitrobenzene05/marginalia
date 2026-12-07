const JA = {
  '文件': 'ファイル', '在浏览器中打开网页版': 'ブラウザでWeb版を開く', '退出': '終了',
  '编辑': '編集', '撤销': '元に戻す', '重做': 'やり直し', '剪切': '切り取り', '复制': 'コピー', '粘贴': '貼り付け', '全选': 'すべて選択',
  '视图': '表示', '重新加载': '再読み込み', '开发者工具': '開発者ツール', '实际大小': '実際のサイズ', '放大': '拡大', '缩小': '縮小', '全屏': '全画面表示',
  'Marginalia · 页边': 'Marginalia · 余白',
  '选择同步文件夹（建议在网盘里新建一个 Marginalia 文件夹）': '同期フォルダを選択（クラウドドライブ内に Marginalia フォルダを作成するのがおすすめです）',
  '用这个文件夹同步': 'このフォルダで同期',
  'Marginalia 无法启动': 'Marginalia を起動できません',
  '端口 {0} 被其他程序占用。关掉占用它的程序后再打开 Marginalia。': 'ポート {0} が他のプログラムで使用されています。そのプログラムを終了してから Marginalia を開いてください。',
  '本地服务启动失败：{0}。请重新打开 Marginalia，或重启电脑后再试。': 'ローカルサービスを起動できませんでした：{0}。Marginalia を開き直すか、PC を再起動してからお試しください。',
  '关于 Marginalia': 'Marginalia について', '设置…': '設定…', '服务': 'サービス',
  '隐藏 Marginalia': 'Marginalia を隠す', '隐藏其他': 'ほかを隠す', '全部显示': 'すべてを表示', '退出 Marginalia': 'Marginalia を終了',
  '导入论文…': '論文をインポート…', '关闭窗口': 'ウィンドウを閉じる',
  '语音': 'スピーチ', '开始朗读': '読み上げを開始', '停止朗读': '読み上げを停止',
  '进入全屏幕': 'フルスクリーンにする',
  '窗口': 'ウィンドウ', '最小化': 'しまう', '缩放': '拡大/縮小', '前置全部窗口': 'すべてを手前に移動',
  '帮助': 'ヘルプ', '打开 GitHub 项目页': 'GitHub リポジトリを開く', '报告问题': '問題を報告', '打开数据文件夹': 'データフォルダを開く',
  '检查更新…': 'アップデートを確認…',
  '正在下载更新 ({0}%)…': 'アップデートをダウンロード中 ({0}%)…',
  '重启并安装更新 ({0})…': '再起動してアップデート ({0})…',
  '阅读英文论文，顺手学英文单词。': '英語の論文を読みながら、英単語を学べるアプリです。',
};

export function translator(lang) {
  return (text, ...args) => {
    const label = lang === 'ja' && Object.hasOwn(JA, text) ? JA[text] : text;
    return label.replace(/\{(\d+)\}/g, (match, i) => i < args.length ? String(args[i]) : match);
  };
}

export function menuTemplate({ platform, lang, actions, update }) {
  const L = translator(lang);
  const separator = () => ({ type: 'separator' });
  const item = (label, role) => ({ label: L(label), role });
  const openWeb = { label: L('在浏览器中打开网页版'), click: () => actions.openWeb() };
  const editing = [
    item('撤销', 'undo'), item('重做', 'redo'), separator(),
    item('剪切', 'cut'), item('复制', 'copy'), item('粘贴', 'paste'), item('全选', 'selectAll'),
  ];
  const developerTools = [item('重新加载', 'reload'), item('开发者工具', 'toggleDevTools')];
  const openDataDir = { label: L('打开数据文件夹'), click: () => actions.openDataDir() };
  const openRepo = { label: L('打开 GitHub 项目页'), click: () => actions.openRepo() };
  let updateItem = { label: L('检查更新…'), click: () => actions.checkUpdates() };
  if (update?.phase === 'downloading') {
    updateItem = { label: L('正在下载更新 ({0}%)…', update.percent ?? 0), enabled: false };
  } else if (update?.phase === 'ready') {
    updateItem = { label: L('重启并安装更新 ({0})…', update.version), click: () => actions.installUpdate() };
  }

  if (platform !== 'darwin') {
    return [
      { label: L('文件'), submenu: [openWeb, separator(), item('退出', 'quit')] },
      { label: L('编辑'), submenu: editing },
      { label: L('视图'), submenu: [
        ...developerTools, separator(),
        item('实际大小', 'resetZoom'), item('放大', 'zoomIn'), item('缩小', 'zoomOut'),
        separator(), item('全屏', 'togglefullscreen'),
      ] },
      ...(platform === 'win32' ? [{ label: L('帮助'), submenu: [updateItem, openDataDir, openRepo] }] : []),
    ];
  }

  const command = (label, accelerator, action) => ({ label: L(label), accelerator, click: () => actions.menu(action) });
  return [
    { label: 'Marginalia', submenu: [
      item('关于 Marginalia', 'about'), updateItem, separator(),
      command('设置…', 'CmdOrCtrl+,', 'open-settings'), separator(),
      item('服务', 'services'), separator(),
      item('隐藏 Marginalia', 'hide'), item('隐藏其他', 'hideOthers'), item('全部显示', 'unhide'),
      separator(), item('退出 Marginalia', 'quit'),
    ] },
    { label: L('文件'), submenu: [
      command('导入论文…', 'CmdOrCtrl+O', 'open-import'), separator(),
      openWeb, separator(), item('关闭窗口', 'close'),
    ] },
    { label: L('编辑'), submenu: [
      ...editing, separator(),
      { label: L('语音'), submenu: [item('开始朗读', 'startSpeaking'), item('停止朗读', 'stopSpeaking')] },
    ] },
    { label: L('视图'), submenu: [
      command('实际大小', 'CmdOrCtrl+0', 'zoom-reset'),
      command('放大', 'CmdOrCtrl+=', 'zoom-in'),
      command('缩小', 'CmdOrCtrl+-', 'zoom-out'),
      separator(), ...developerTools, separator(), item('进入全屏幕', 'togglefullscreen'),
    ] },
    { label: L('窗口'), role: 'windowMenu', submenu: [
      item('最小化', 'minimize'), item('缩放', 'zoom'), separator(), item('前置全部窗口', 'front'),
    ] },
    { label: L('帮助'), role: 'help', submenu: [
      openRepo,
      { label: L('报告问题'), click: () => actions.openIssues() },
      openDataDir,
    ] },
  ];
}
