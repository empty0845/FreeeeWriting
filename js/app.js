/* ==========================================================================
   拾简 · 应用主逻辑
   --------------------------------------------------------------------------
   目录：
   1. 元素引用、全局状态与格式化工具
   2. 保存状态与本地 JS 文件持久化
   3. 视图、侧栏、文章列表与编辑器的渲染
   4. 编辑器输入与富文本工具栏
   5. 文件夹、文章的新建 / 重命名 / 删除
   6. 首次连接引导、数据管理、导入与导出
   7. 对话框与轻提示
   8. 事件绑定与启动
   ========================================================================== */
(function () {
  'use strict';

  var Persistence = window.ShijianPersistence;
  var Rich = window.ShijianEditor;
  var esc = Rich.escapeHtml;

  var SAVE_DELAY = 420;
  var MAX_CONTENT_BYTES = Persistence.MAX_FILE_BYTES;
  var MAX_IMAGE_BYTES = 20 * 1024 * 1024;
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var DEFAULT_COLORS = { fore: '#b64e32', hilite: '#ffe39a' };
  var FONT_VALUES = ['Microsoft YaHei', 'SimSun', 'KaiTi', 'FangSong', 'Georgia', 'Consolas'];
  var SIZE_VALUES = ['2', '3', '4', '5', '6', '7'];
  var IMAGE_EXT_BY_MIME = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/bmp': 'bmp',
    'image/avif': 'avif'
  };
  var IMAGE_EXTS = ['png', 'jpg', 'gif', 'webp', 'bmp', 'avif'];
  var IMAGE_FILE_RE = /^img_[A-Za-z0-9_-]{1,120}\.(?:png|jpe?g|gif|webp|bmp|avif)$/i;

  var $ = function (id) { return document.getElementById(id); };

  var els = {
    app: $('app'),
    sidebarScrim: $('sidebarScrim'),
    sidebar: $('sidebar'),
    sidebarClose: $('sidebarClose'),
    btnNewSidebar: $('btnNewSidebar'),
    btnAddFolder: $('btnAddFolder'),
    folderList: $('folderList'),
    dataCard: $('dataCard'),
    dataSummaryBtn: $('dataSummaryBtn'),
    dataStatusTitle: $('dataStatusTitle'),
    dataStatusFile: $('dataStatusFile'),
    btnDataPrimary: $('btnDataPrimary'),
    btnDataPrimaryText: $('btnDataPrimaryText'),
    btnExport: $('btnExport'),
    btnImport: $('btnImport'),
    library: $('library'),
    btnOpenSidebar: $('btnOpenSidebar'),
    listEyebrow: $('listEyebrow'),
    viewTitle: $('viewTitle'),
    listCount: $('listCount'),
    searchBox: $('searchBox'),
    searchInput: $('searchInput'),
    searchClear: $('searchClear'),
    articleList: $('articleList'),
    workspace: $('workspace'),
    fileBanner: $('fileBanner'),
    fileBannerText: $('fileBannerText'),
    fileBannerBtn: $('fileBannerBtn'),
    editorEmpty: $('editorEmpty'),
    editorShell: $('editorShell'),
    btnMobileBack: $('btnMobileBack'),
    savePill: $('savePill'),
    savePillText: $('savePillText'),
    btnImmersive: $('btnImmersive'),
    immersiveBar: $('immersiveBar'),
    immersiveStatus: $('immersiveStatus'),
    immersiveWordCount: $('immersiveWordCount'),
    btnExitImmersive: $('btnExitImmersive'),
    btnTheme: $('btnTheme'),
    btnThemeImmersive: $('btnThemeImmersive'),
    btnDeleteArticle: $('btnDeleteArticle'),
    editorScroll: $('editorScroll'),
    articleDate: $('articleDate'),
    articleFolder: $('articleFolder'),
    wordCount: $('wordCount'),
    articleTitle: $('articleTitle'),
    editorToolbar: $('editorToolbar'),
    btnUndo: $('btnUndo'),
    btnRedo: $('btnRedo'),
    blockFormat: $('blockFormat'),
    fontFamily: $('fontFamily'),
    fontSize: $('fontSize'),
    btnBold: $('btnBold'),
    btnItalic: $('btnItalic'),
    btnUnderline: $('btnUnderline'),
    btnStrike: $('btnStrike'),
    foreColorInput: $('foreColorInput'),
    foreColorBar: $('foreColorBar'),
    hiliteColorInput: $('hiliteColorInput'),
    hiliteColorBar: $('hiliteColorBar'),
    btnAlignLeft: $('btnAlignLeft'),
    btnAlignCenter: $('btnAlignCenter'),
    btnAlignRight: $('btnAlignRight'),
    btnBulletList: $('btnBulletList'),
    btnNumberedList: $('btnNumberedList'),
    btnClearFormat: $('btnClearFormat'),
    btnInsertImage: $('btnInsertImage'),
    editorBody: $('editorBody'),
    folderMenu: $('folderMenu'),
    importFileInput: $('importFileInput'),
    imageFileInput: $('imageFileInput'),
    imageResizeHandle: $('imageResizeHandle'),
    imageDropIndicator: $('imageDropIndicator'),
    toastRegion: $('toastRegion'),
    modal: $('modal')
  };

  /* 运行期状态 */
  var state = null;
  var prefs = normalizePrefs(null);
  var currentArticleId = null;
  var searchQuery = '';
  var initialized = false;

  /* 持久化与保存状态 */
  var currentHandle = null;
  var fileName = '';
  var filePermission = 'none'; // none | granted | prompt | denied
  var fileReadError = null;
  var fileWriteError = null;
  var fileSyncedRevision = -1;
  var localSyncedRevision = -1;
  var localError = null;
  var lastLocalSavedAt = null;
  var lastFileSavedAt = null;
  var saveTimer = null;
  var savePromise = null;
  var saveQueued = false;
  var saveInProgress = false;

  /* 界面临时状态 */
  var savedRange = null;
  var listRefreshTimer = null;
  var toolbarFrame = 0;
  var toastTimer = null;
  var activeModal = null;
  var menuFolderId = null;
  var searchScrollTop = 0;
  var imageInsertBusy = false;
  var pendingImageDir = null;
  var imageCleanupTimer = null;
  var imageCleanupRunning = false;
  var imageCleanupAgain = false;
  var imageCleanupAgainPreserve = false;
  var imageFsChain = Promise.resolve();
  var editorHadImages = false;
  var selectedImage = null;
  var immersive = false;
  var deletedImageCache = Object.create(null);
  var deletedImageCacheOrder = [];
  var deletedImageCacheBytes = 0;
  var restoringImagePaths = Object.create(null);
  var MAX_DELETED_IMAGE_CACHE_ENTRIES = 40;
  var MAX_DELETED_IMAGE_CACHE_BYTES = 100 * 1024 * 1024;

  /* ======================================================================
     1. 工具函数
     ====================================================================== */

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function parseDateKey(key) {
    var parts = String(key || '').split('-').map(Number);
    return new Date(parts[0] || 1970, (parts[1] || 1) - 1, parts[2] || 1);
  }

  function isValidDateKey(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var p = value.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }

  function todayKey() {
    return Persistence.localDateKey(new Date());
  }

  function yesterdayKey() {
    var d = new Date();
    d.setDate(d.getDate() - 1);
    return Persistence.localDateKey(d);
  }

  function formatClock(value) {
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatShortDate(key) {
    var d = parseDateKey(key);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function formatCardDate(key) {
    if (key === todayKey()) return '今天';
    if (key === yesterdayKey()) return '昨天';
    var d = parseDateKey(key);
    if (d.getFullYear() !== new Date().getFullYear()) {
      return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    }
    return formatShortDate(key);
  }

  function formatGroupHead(key) {
    var d = parseDateKey(key);
    var weekday = WEEKDAYS[d.getDay()] || '';
    if (key === todayKey()) {
      return { main: '今天', sub: formatShortDate(key) + ' · ' + weekday, today: true };
    }
    if (key === yesterdayKey()) {
      return { main: '昨天', sub: formatShortDate(key) + ' · ' + weekday, today: false };
    }
    if (d.getFullYear() !== new Date().getFullYear()) {
      return { main: d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日', sub: weekday, today: false };
    }
    return { main: formatShortDate(key), sub: weekday, today: false };
  }

  function formatDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + formatClock(d);
  }

  function friendlyError(err) {
    if (!err) return '未知错误';
    var name = err.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') return '没有写入权限';
    if (name === 'NotFoundError') return '找不到文件，可能已被移动或删除';
    if (name === 'NoModificationAllowedError') return '文件被占用，暂时无法写入';
    if (name === 'QuotaExceededError') return '可用存储空间不足';
    if (name === 'AbortError') return '操作已取消';
    return err.message || String(err);
  }

  function errorSentence(err) {
    var text = err && err.message ? err.message : friendlyError(err);
    return String(text).replace(/[\s。.!！]+$/, '');
  }

  function safeHex(value, fallback) {
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;
  }

  function normalizePrefs(raw) {
    var result = {
      view: 'dates',
      lastArticleId: null,
      onboardingSeen: false,
      theme: readStoredTheme(),
      colors: { fore: DEFAULT_COLORS.fore, hilite: DEFAULT_COLORS.hilite }
    };
    if (raw && typeof raw === 'object') {
      if (typeof raw.view === 'string') result.view = raw.view;
      if (typeof raw.lastArticleId === 'string') result.lastArticleId = raw.lastArticleId;
      result.onboardingSeen = raw.onboardingSeen === true;
      if (raw.theme === 'dark' || raw.theme === 'light') result.theme = raw.theme;
      if (raw.colors && typeof raw.colors === 'object') {
        result.colors.fore = safeHex(raw.colors.fore, DEFAULT_COLORS.fore);
        result.colors.hilite = safeHex(raw.colors.hilite, DEFAULT_COLORS.hilite);
      }
    }
    return result;
  }

  function readStoredTheme() {
    try {
      return window.localStorage.getItem('shijian-theme') === 'dark' ? 'dark' : 'light';
    } catch (err) {
      return 'light';
    }
  }

  function applyTheme(theme) {
    var value = theme === 'dark' ? 'dark' : 'light';
    var dark = value === 'dark';
    document.documentElement.setAttribute('data-theme', value);
    try { window.localStorage.setItem('shijian-theme', value); } catch (err) { /* 忽略 */ }
    var label = dark ? '切换到浅色模式' : '切换到暗黑模式';
    [els.btnTheme, els.btnThemeImmersive].forEach(function (btn) {
      if (!btn) return;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#141a17' : '#21362e');
  }

  function setTheme(theme) {
    var value = theme === 'dark' ? 'dark' : 'light';
    prefs.theme = value;
    applyTheme(value);
    savePrefs();
  }

  function toggleTheme() {
    setTheme(prefs.theme === 'dark' ? 'light' : 'dark');
  }

  function savePrefs() {
    if (!initialized) return;
    try {
      Persistence.writeLocal('prefs', prefs).catch(function () { /* 偏好保存失败不影响写作 */ });
    } catch (err) { /* 忽略 */ }
  }

  function prepareState(raw) {
    var next = Persistence.normalizeState(raw);
    next.articles.forEach(function (article) {
      article.content = Rich.sanitizeContent(article.content);
    });
    return next;
  }

  function getCurrentArticle() {
    if (!state || !currentArticleId) return null;
    for (var i = 0; i < state.articles.length; i++) {
      if (state.articles[i].id === currentArticleId) return state.articles[i];
    }
    return null;
  }

  function articleById(id) {
    if (!state || !id) return null;
    for (var i = 0; i < state.articles.length; i++) {
      if (state.articles[i].id === id) return state.articles[i];
    }
    return null;
  }

  function folderById(id) {
    if (!state || !id) return null;
    for (var i = 0; i < state.folders.length; i++) {
      if (state.folders[i].id === id) return state.folders[i];
    }
    return null;
  }

  function folderMap() {
    var map = Object.create(null);
    if (state) state.folders.forEach(function (f) { map[f.id] = f; });
    return map;
  }

  function articleDisplayTitle(article) {
    return (article && article.title && article.title.trim()) || '无题';
  }

  function setClass(element, name, on) {
    if (!element) return;
    element.classList.toggle(name, !!on);
  }

  function setText(element, text) {
    if (element) element.textContent = text;
  }

  function isNarrow() {
    return window.matchMedia('(max-width: 740px)').matches;
  }

  /* ======================================================================
     2. 保存状态与持久化
     ====================================================================== */

  function markDirty(touchedArticle) {
    if (!state) return;
    state.revision = (Number(state.revision) || 0) + 1;
    var now = nowIso();
    state.updatedAt = now;
    if (touchedArticle) touchedArticle.updatedAt = now;
    requestSave(false);
  }

  function requestSave(immediate) {
    if (!state) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (immediate) {
      return flushSave();
    }
    saveTimer = setTimeout(function () {
      saveTimer = null;
      flushSave();
    }, SAVE_DELAY);
    updateSaveIndicator();
    return undefined;
  }

  function flushSave() {
    if (!state) return Promise.resolve();
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    saveQueued = true;
    if (savePromise) {
      updateSaveIndicator();
      return savePromise;
    }

    savePromise = (async function () {
      try {
        while (saveQueued) {
          saveQueued = false;
          saveInProgress = true;
          updateSaveIndicator();

          var rev = state.revision;
          var snapshot = Persistence.cloneState(state);
          var localOk = false;
          try {
            localOk = await Persistence.writeLocal('mirror', snapshot);
            if (localOk) {
              localError = null;
              localSyncedRevision = rev;
              lastLocalSavedAt = new Date();
            } else {
              localError = new Error('浏览器缓存写入失败');
            }
          } catch (err) {
            localError = err instanceof Error ? err : new Error(friendlyError(err));
          }

          if (currentHandle && filePermission === 'granted' && !fileReadError) {
            try {
              await Persistence.writeFile(currentHandle, Persistence.serializeState(snapshot));
              fileWriteError = null;
              fileSyncedRevision = rev;
              lastFileSavedAt = new Date();
            } catch (err) {
              fileWriteError = err instanceof Error ? err : new Error(friendlyError(err));
              try {
                var perm = await Persistence.queryPermission(currentHandle);
                if (perm && perm !== 'granted') filePermission = perm;
              } catch (permErr) { /* 保留上一次已知权限状态 */ }
            }
          }

          if (state.revision !== rev) saveQueued = true;
          updateSaveIndicator();
        }
      } finally {
        saveInProgress = false;
        savePromise = null;
        updateSaveIndicator();
      }
    })();

    return savePromise;
  }

  function computeSaveStatus() {
    if (!state) return { kind: 'saving', label: '正在准备…', detail: '' };
    var rev = state.revision;
    var localSynced = localSyncedRevision >= rev && !localError;
    var localGood = localSynced || (!!currentHandle && filePermission === 'granted' && fileSyncedRevision >= rev && !fileWriteError && !fileReadError);

    if (saveInProgress || saveTimer) {
      return { kind: 'saving', label: '正在保存…', detail: '拾简会自动把修改保存到本地。' };
    }

    if (currentHandle && filePermission === 'granted') {
      if (fileReadError) {
        return { kind: 'error', label: '数据文件需要处理', detail: '无法读取 ' + fileName + '：' + fileReadError + '。内容暂存在浏览器，自动写入已暂停。' };
      }
      if (fileWriteError) {
        if (localGood) {
          return { kind: 'error', label: '已存浏览器 · 文件写入失败', detail: '写入 ' + fileName + ' 失败：' + friendlyError(fileWriteError) + '。内容已保存在浏览器，可点击重试或导出备份。' };
        }
        return { kind: 'error', label: '保存失败 · 请导出备份', detail: '浏览器缓存和本地文件都没有保存成功，请立即导出备份。' };
      }
      if (fileSyncedRevision >= rev) {
        if (localError) {
          return { kind: 'error', label: '文件已保存 · 浏览器缓存失败', detail: '本地文件已保存，但浏览器缓存写入失败。下次写入文件前建议先导出备份。' };
        }
        return {
          kind: 'file',
          label: lastFileSavedAt ? '已保存到本地文件 · ' + formatClock(lastFileSavedAt) : '本地自动保存已开启',
          detail: '修改会自动写入 ' + fileName + '。点击可立即保存。'
        };
      }
      if (localError && localSyncedRevision < rev) {
        return { kind: 'error', label: '保存失败 · 请导出备份', detail: '内容还没有成功保存，请立即导出备份。' };
      }
      if (localSyncedRevision >= rev) {
        return { kind: 'browser', label: '已存浏览器 · 等待写入文件', detail: '等待把最新内容写入 ' + fileName + '。' };
      }
      return { kind: 'saving', label: '正在保存…', detail: '拾简会自动把修改保存到本地。' };
    }

    if (currentHandle) {
      if (localError && !localGood) {
        return { kind: 'error', label: '保存失败 · 请导出备份', detail: '浏览器缓存写入失败，请立即导出备份。' };
      }
      return {
        kind: 'pending',
        label: '待重新连接本地文件',
        detail: '内容会先保存在此浏览器。点击恢复连接，即可继续自动写入 ' + fileName + '。'
      };
    }

    if (localError && localSyncedRevision < rev) {
      return { kind: 'error', label: '保存失败 · 请导出备份', detail: '内容还没有成功保存，请立即导出备份，避免丢失。' };
    }
    if (localSyncedRevision >= rev) {
      return {
        kind: 'browser',
        label: lastLocalSavedAt ? '已保存在此浏览器 · ' + formatClock(lastLocalSavedAt) : '已保存在此浏览器',
        detail: '还没有连接本地 JS 文件。连接后每次修改都会自动写回工作目录；也可以随时导出 JS 备份。'
      };
    }
    return { kind: 'saving', label: '正在保存…', detail: '' };
  }

  function updateSaveIndicator() {
    if (!state) return;
    var status = computeSaveStatus();
    els.savePill.dataset.state = status.kind;
    els.savePill.title = status.kind === 'pending' ? '点击恢复本地自动保存' : (status.detail || '点击立即保存');
    setText(els.savePillText, status.label);
    updateDataCard(status);
    updateFileBanner();
    updateImmersiveBar(status);
  }

  function updateImmersiveBar(status) {
    if (!els.immersiveBar) return;
    var s = status || computeSaveStatus();
    els.immersiveBar.dataset.state = s.kind;
    els.immersiveBar.title = s.detail || '';
    setText(els.immersiveStatus, s.label);
  }

  function hideFloatingToolbar() {
    if (!els.editorToolbar) return;
    els.editorToolbar.classList.remove('is-floating-visible');
    els.editorToolbar.style.left = '';
    els.editorToolbar.style.top = '';
  }

  function updateFloatingToolbar() {
    if (!els.editorToolbar) return;
    if (!immersive) {
      hideFloatingToolbar();
      return;
    }
    var active = document.activeElement;
    var activeInToolbar = !!(active && els.editorToolbar.contains(active));
    if (!activeInToolbar && active !== els.editorBody) {
      hideFloatingToolbar();
      return;
    }
    var sel = window.getSelection();
    var range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    if (!range || sel.isCollapsed || !isRangeInEditor(range)) {
      if (activeInToolbar) return;
      hideFloatingToolbar();
      return;
    }
    var rect = range.getBoundingClientRect();
    if ((rect.width === 0 && rect.height === 0) || activeModal) {
      hideFloatingToolbar();
      return;
    }
    els.editorToolbar.classList.add('is-floating-visible');
    var tbRect = els.editorToolbar.getBoundingClientRect();
    var margin = 12;
    var left = rect.left + rect.width / 2 - tbRect.width / 2;
    left = Math.max(margin, Math.min(window.innerWidth - tbRect.width - margin, left));
    var top = rect.top - tbRect.height - 10;
    if (top < margin) top = rect.bottom + 10;
    if (top + tbRect.height > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - tbRect.height - margin);
    }
    els.editorToolbar.style.left = Math.round(left) + 'px';
    els.editorToolbar.style.top = Math.round(top) + 'px';
  }

  function setImmersive(on) {
    var next = !!on;
    if (next && !getCurrentArticle()) {
      showToast('先打开一篇文章，再进入沉浸写作。', 'info');
      return;
    }
    if (immersive === next) return;
    immersive = next;
    els.app.classList.toggle('is-immersive', immersive);
    if (els.btnImmersive) els.btnImmersive.setAttribute('aria-pressed', immersive ? 'true' : 'false');
    if (els.immersiveBar) els.immersiveBar.hidden = !immersive;
    if (immersive) {
      els.app.classList.remove('sidebar-open');
      closeSidebar();
      closeFolderMenu();
      updateImmersiveBar();
      hideFloatingToolbar();
      if (getCurrentArticle()) restoreSelection();
      updateFloatingToolbar();
    } else {
      hideFloatingToolbar();
      if (els.imageDropIndicator) els.imageDropIndicator.hidden = true;
      if (getCurrentArticle()) restoreSelection();
    }
  }

  function updateDataCard(status) {
    var stateName = 'disconnected';
    var title = '尚未连接本地文件';
    var fileText = '当前仅保存在浏览器';
    var action = 'connect';
    var buttonLabel = '连接数据文件';
    var showButton = true;

    if (currentHandle && filePermission === 'granted') {
      if (fileReadError) {
        stateName = 'error';
        title = '数据文件需要处理';
        fileText = fileName + ' · 自动写入已暂停';
        action = 'manage';
        buttonLabel = '处理文件问题';
      } else if (fileWriteError) {
        stateName = 'error';
        title = '文件写入失败';
        fileText = fileName + ' · 内容暂存浏览器';
        action = 'retry';
        buttonLabel = '重试保存';
      } else {
        stateName = 'connected';
        title = '已连接本地文件';
        fileText = fileName;
        showButton = false;
      }
    } else if (currentHandle) {
      stateName = 'pending';
      title = '等待重新连接';
      fileText = fileName + ' · 内容暂存浏览器';
      action = 'resume';
      buttonLabel = '恢复自动保存';
    } else if (localError) {
      stateName = 'error';
      title = '浏览器缓存不可用';
      fileText = '请导出备份，避免内容丢失';
      action = 'connect';
      buttonLabel = '连接数据文件';
    }

    els.dataCard.dataset.state = stateName;
    setText(els.dataStatusTitle, title);
    setText(els.dataStatusFile, fileText);
    els.dataStatusFile.title = fileText;
    els.btnDataPrimary.hidden = !showButton;
    els.btnDataPrimary.dataset.dataAction = action;
    setText(els.btnDataPrimaryText, buttonLabel);
    els.btnDataPrimary.setAttribute('aria-label', buttonLabel);
  }

  function updateFileBanner() {
    var banner = null;
    if (currentHandle && filePermission === 'granted' && fileReadError) {
      banner = {
        kind: 'error',
        text: '无法读取 ' + fileName + '：' + fileReadError + '。已显示浏览器中的文稿，自动写入暂时停用。',
        label: '处理文件问题',
        action: 'manage'
      };
    } else if (currentHandle && filePermission === 'granted' && fileWriteError) {
      banner = {
        kind: 'error',
        text: '写入 ' + fileName + ' 失败：' + friendlyError(fileWriteError) + '。当前内容已暂存在浏览器。',
        label: '重试保存',
        action: 'retry'
      };
    } else if (currentHandle && filePermission !== 'granted') {
      banner = {
        kind: 'warn',
        text: '找到上次连接的 ' + fileName + '，点击一次即可恢复自动保存。',
        label: '恢复连接',
        action: 'resume'
      };
    } else if (localError && !(currentHandle && filePermission === 'granted' && fileSyncedRevision >= state.revision && !fileWriteError && !fileReadError)) {
      banner = {
        kind: 'error',
        text: '浏览器缓存写入失败，请立即导出备份，避免内容丢失。',
        label: '导出备份',
        action: 'export'
      };
    } else if (!currentHandle && !Persistence.isFileApiSupported()) {
      banner = {
        kind: 'warn',
        text: '当前浏览器不能直接写回本地 JS 文件。请用桌面版 Edge 或 Chrome 打开，或定期导出备份。',
        label: '',
        action: ''
      };
    }

    els.fileBanner.hidden = !banner;
    if (!banner) return;
    els.fileBanner.classList.toggle('is-error', banner.kind === 'error');
    setText(els.fileBannerText, banner.text);
    els.fileBannerBtn.hidden = !banner.action;
    els.fileBannerBtn.textContent = banner.label || '';
    els.fileBannerBtn.dataset.fileAction = banner.action || '';
  }

  async function handleSaveRequest() {
    if (!state) return;
    var before = computeSaveStatus();
    if (before.kind === 'pending') {
      await resumeFileConnection();
      return;
    }
    if (currentHandle && filePermission === 'granted' && fileReadError) {
      await openDataManager();
      return;
    }
    await flushSave();
    var after = computeSaveStatus();
    if (after.kind === 'file') {
      showToast('已保存到本地文件。', 'success');
    } else if (after.kind === 'browser') {
      showToast('已保存在此浏览器。连接本地 JS 文件后，修改会自动写入工作目录。', 'info');
    } else if (after.kind === 'error') {
      showToast(after.detail || after.label, 'error', 4600);
    }
  }

  /* ======================================================================
     3. 视图与渲染
     ====================================================================== */

  function resolveViewPreference(pref) {
    if (pref === 'all' || pref === 'dates' || pref === 'unfiled') return { type: pref };
    if (typeof pref === 'string' && pref.indexOf('folder:') === 0) {
      var id = pref.slice(7);
      if (folderById(id)) return { type: 'folder', folderId: id };
    }
    return null;
  }

  function getView() {
    return resolveViewPreference(prefs.view) || { type: 'dates' };
  }

  function viewToPref(view) {
    if (!view) return 'dates';
    if (view.type === 'folder') return 'folder:' + view.folderId;
    return view.type;
  }

  function normalizeViewPreference() {
    var view = getView();
    prefs.view = viewToPref(view);
    return view;
  }

  function searchActive() {
    return searchQuery.trim().length > 0;
  }

  function articleMatchesSearch(article, queryLower) {
    if ((article.title || '').toLowerCase().indexOf(queryLower) !== -1) return true;
    return Rich.snippet(article.content).toLowerCase().indexOf(queryLower) !== -1;
  }

  function getVisibleArticles(options) {
    if (!state) return [];
    var opts = options || {};
    var list = state.articles.slice();
    if (!opts.ignoreSearch) {
      var q = searchQuery.trim().toLowerCase();
      if (q) {
        list = list.filter(function (a) { return articleMatchesSearch(a, q); });
        list.sort(function (a, b) {
          return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
        });
        return list;
      }
    }
    var view = getView();
    if (view.type === 'folder') {
      list = list.filter(function (a) { return a.folderId === view.folderId; });
    } else if (view.type === 'unfiled') {
      list = list.filter(function (a) { return !a.folderId; });
    }
    if (view.type === 'dates') {
      list.sort(function (a, b) {
        var byDate = String(b.date || '').localeCompare(String(a.date || ''));
        if (byDate !== 0) return byDate;
        return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
      });
    } else {
      list.sort(function (a, b) {
        var byTime = (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
        if (byTime !== 0) return byTime;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
    }
    return list;
  }

  function reconcileSelection(preferredId) {
    var candidate = preferredId === undefined ? (currentArticleId || prefs.lastArticleId) : preferredId;
    var visible = getVisibleArticles({ ignoreSearch: true });
    var chosen = null;
    if (candidate) {
      for (var i = 0; i < visible.length; i++) {
        if (visible[i].id === candidate) { chosen = visible[i]; break; }
      }
    }
    if (!chosen) chosen = visible[0] || null;
    currentArticleId = chosen ? chosen.id : null;
    prefs.lastArticleId = currentArticleId;
  }

  function clearSearchState() {
    searchQuery = '';
    els.searchInput.value = '';
    els.searchBox.classList.remove('has-query');
    els.searchClear.hidden = true;
  }

  function viewInfo(view) {
    if (searchActive()) {
      return { eyebrow: '全库搜索', title: '搜索结果' };
    }
    if (view.type === 'all') return { eyebrow: '所有写下的文字', title: '全部文章' };
    if (view.type === 'unfiled') return { eyebrow: '等待归置的片段', title: '未分类' };
    if (view.type === 'folder') {
      var folder = folderById(view.folderId);
      return { eyebrow: '文件夹', title: folder ? folder.name : '文件夹' };
    }
    return { eyebrow: '按日期翻阅', title: '日期归档' };
  }

  function renderSidebar() {
    if (!state) return;
    var view = getView();
    var viewPref = viewToPref(view);
    var total = state.articles.length;
    var unfiled = 0;
    var counts = Object.create(null);
    state.articles.forEach(function (a) {
      if (a.folderId) counts[a.folderId] = (counts[a.folderId] || 0) + 1;
      else unfiled++;
    });

    Array.prototype.forEach.call(els.sidebar.querySelectorAll('[data-count-for]'), function (el) {
      var key = el.dataset.countFor;
      var value = 0;
      if (key === 'all' || key === 'dates') value = total;
      else if (key === 'unfiled') value = unfiled;
      else if (key.indexOf('folder:') === 0) value = counts[key.slice(7)] || 0;
      el.textContent = String(value);
    });

    Array.prototype.forEach.call(els.sidebar.querySelectorAll('.nav-item[data-view]'), function (btn) {
      var active = btn.dataset.view === viewPref;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    if (!els.folderMenu.hidden) closeFolderMenu();

    if (!state.folders.length) {
      els.folderList.innerHTML = '<div class="folder-empty">还没有文件夹。<br>点右侧的 ＋ 建一个吧。</div>';
      return;
    }

    els.folderList.innerHTML = state.folders.map(function (folder) {
      var active = view.type === 'folder' && view.folderId === folder.id;
      var count = counts[folder.id] || 0;
      var name = esc(folder.name);
      var id = esc(folder.id);
      return '<div class="folder-row' + (active ? ' is-active' : '') + '" data-folder-id="' + id + '">' +
        '<button class="folder-select" type="button" data-view="folder:' + id + '" title="' + name + '"' + (active ? ' aria-current="page"' : '') + '>' +
          '<svg class="icon" aria-hidden="true"><use href="#i-folder"></use></svg>' +
          '<span class="folder-name">' + name + '</span>' +
          '<span class="nav-count">' + count + '</span>' +
        '</button>' +
        '<button class="folder-more" type="button" data-folder-menu="' + id + '" aria-label="管理文件夹：' + name + '" title="文件夹选项" aria-haspopup="menu" aria-expanded="false">' +
          '<svg class="icon" aria-hidden="true"><use href="#i-dots"></use></svg>' +
        '</button>' +
      '</div>';
    }).join('');
  }

  function emptyListHtml(view, activeSearch) {
    if (activeSearch) {
      var q = searchQuery.trim();
      var shown = q.length > 24 ? q.slice(0, 24) + '…' : q;
      return '<div class="empty-list">' +
        '<div class="empty-list-icon"><svg class="icon" aria-hidden="true"><use href="#i-search"></use></svg></div>' +
        '<h3>没有找到相关文稿</h3>' +
        '<p>没有与「' + esc(shown) + '」匹配的标题或正文。换个关键词，或者清空搜索。</p>' +
        '<button class="btn btn-secondary" type="button" data-action="clear-search">清空搜索</button>' +
      '</div>';
    }
    var title = '这里还没有文字';
    var desc = '写下一段此刻的想法，或一篇完整的文章。';
    var cta = '写第一篇';
    var icon = 'i-pen';
    if (view.type === 'folder') {
      var folder = folderById(view.folderId);
      title = folder ? '「' + folder.name + '」里还空着' : '这个文件夹还空着';
      desc = '把新的想法写在这里，新建的文章会自动放进这个文件夹。';
      cta = '在这里写一篇';
      icon = 'i-folder';
    } else if (view.type === 'unfiled') {
      title = '没有未分类的文稿';
      desc = '写下的每篇文稿都已经有了归属。也可以在这里新写一篇。';
      cta = '新写一篇';
      icon = 'i-inbox';
    }
    return '<div class="empty-list">' +
      '<div class="empty-list-icon"><svg class="icon" aria-hidden="true"><use href="#' + icon + '"></use></svg></div>' +
      '<h3>' + esc(title) + '</h3>' +
      '<p>' + esc(desc) + '</p>' +
      '<button class="btn btn-primary" type="button" data-action="new-article">' +
        '<svg class="icon" aria-hidden="true"><use href="#i-plus"></use></svg><span>' + esc(cta) + '</span>' +
      '</button>' +
    '</div>';
  }

  function cardHtml(article, view, activeSearch, folders) {
    var active = article.id === currentArticleId;
    var title = articleDisplayTitle(article);
    var untitled = !article.title.trim();
    var snippet = Rich.snippet(article.content);
    var snippetEmpty = !snippet;
    if (snippet.length > 116) snippet = snippet.slice(0, 116) + '…';
    if (snippetEmpty) snippet = '还没有写下正文…';

    var meta = [];
    if (view.type === 'dates' && !activeSearch) {
      meta.push('<span class="card-meta-item">编辑于 ' + esc(formatClock(article.updatedAt)) + '</span>');
    } else {
      meta.push('<span class="card-meta-item">' + esc(formatCardDate(article.date)) + '</span>');
    }

    var showFolder = activeSearch || view.type === 'all' || view.type === 'dates';
    if (showFolder) {
      var folder = article.folderId ? folders[article.folderId] : null;
      if (folder) {
        meta.push('<span class="card-meta-item card-folder"><svg class="icon" aria-hidden="true"><use href="#i-folder"></use></svg><span>' + esc(folder.name) + '</span></span>');
      } else {
        meta.push('<span class="card-meta-item card-folder is-unfiled">未分类</span>');
      }
    }

    return '<button class="article-card' + (active ? ' is-active' : '') + '" type="button" data-article-id="' + esc(article.id) + '"' + (active ? ' aria-current="true"' : '') + '>' +
      '<span class="card-title' + (untitled ? ' is-untitled' : '') + '">' + esc(title) + '</span>' +
      '<span class="card-snippet' + (snippetEmpty ? ' is-empty' : '') + '">' + esc(snippet) + '</span>' +
      '<span class="card-meta">' + meta.join('<span class="meta-sep" aria-hidden="true"></span>') + '</span>' +
    '</button>';
  }

  function renderList(options) {
    if (!state) return;
    var opts = options || {};
    var reveal = opts.reveal !== false;
    var view = getView();
    var activeSearch = searchActive();
    var list = getVisibleArticles();
    var info = viewInfo(view);

    setText(els.listEyebrow, info.eyebrow);
    setText(els.viewTitle, info.title);
    els.viewTitle.title = info.title;
    setText(els.listCount, list.length + ' 篇');

    if (!list.length) {
      els.articleList.innerHTML = emptyListHtml(view, activeSearch);
      return;
    }

    var folders = folderMap();
    var html = '';
    if (view.type === 'dates' && !activeSearch) {
      var groups = [];
      var currentGroup = null;
      list.forEach(function (article) {
        if (!currentGroup || currentGroup.date !== article.date) {
          currentGroup = { date: article.date, items: [] };
          groups.push(currentGroup);
        }
        currentGroup.items.push(article);
      });
      html = groups.map(function (group) {
        var head = formatGroupHead(group.date);
        return '<section class="date-group" aria-label="' + esc(head.main) + '">' +
          '<div class="date-group-head">' +
            '<span class="date-main">' + esc(head.main) + '</span>' +
            (head.today ? '<span class="today-pill">今天</span>' : '') +
            '<span class="date-sub">' + esc(head.sub) + '</span>' +
            '<span class="date-count">' + group.items.length + ' 篇</span>' +
          '</div>' +
          group.items.map(function (article) { return cardHtml(article, view, false, folders); }).join('') +
        '</section>';
      }).join('');
    } else {
      html = list.map(function (article) { return cardHtml(article, view, activeSearch, folders); }).join('');
    }
    els.articleList.innerHTML = html;

    if (reveal && currentArticleId) {
      window.requestAnimationFrame(function () {
        if (!state) return;
        var cards = els.articleList.querySelectorAll('.article-card');
        for (var i = 0; i < cards.length; i++) {
          if (cards[i].dataset.articleId === currentArticleId) {
            if (typeof cards[i].scrollIntoView === 'function') cards[i].scrollIntoView({ block: 'nearest' });
            break;
          }
        }
      });
    }
  }

  function renderFolderOptions(selectedId) {
    var options = ['<option value="">未分类</option>'];
    state.folders.forEach(function (folder) {
      options.push('<option value="' + esc(folder.id) + '">' + esc(folder.name) + '</option>');
    });
    els.articleFolder.innerHTML = options.join('');
    var valid = selectedId && folderById(selectedId) ? selectedId : '';
    els.articleFolder.value = valid;
  }

  function renderWelcome() {
    var view = getView();
    var stateHasArticles = state.articles.length > 0;
    var eyebrow = '欢迎来到拾简';
    var title = '此刻，想写点什么？';
    var lead = '随手记下一个念头，或慢慢写成一篇文章。<br>文字只留在你的电脑里，安静，也踏实。';
    var cta = '开始写作';

    if (stateHasArticles) {
      if (view.type === 'folder') {
        var folder = folderById(view.folderId);
        eyebrow = '文件夹还是空的';
        title = folder ? '在「' + esc(folder.name) + '」里，<br>写下第一笔' : '写下第一笔';
        lead = '这个文件夹里还没有文稿。<br>新建的文章会自动归到这里。';
        cta = '在这里写一篇';
      } else if (view.type === 'unfiled') {
        eyebrow = '未分类';
        title = '给零散的想法，<br>留一个位置';
        lead = '还没有未分类的文稿，所有写下的内容都有了归属。<br>也可以在这里新写一篇。';
        cta = '写一篇未分类的文稿';
      } else {
        eyebrow = '开始写作';
        title = '把此刻，写下来';
        lead = '从一句话开始，就很好。';
        cta = '写一篇新文章';
      }
    }

    els.editorEmpty.innerHTML =
      '<div class="welcome">' +
        '<div class="welcome-art"><img class="welcome-mark" src="assets/icon.svg" width="86" height="86" alt=""></div>' +
        '<p class="welcome-eyebrow">' + esc(eyebrow) + '</p>' +
        '<h2>' + title + '</h2>' +
        '<p>' + lead + '</p>' +
        '<button class="btn btn-primary" type="button" data-action="new-article">' +
          '<svg class="icon" aria-hidden="true"><use href="#i-pen"></use></svg><span>' + esc(cta) + '</span>' +
        '</button>' +
        '<div class="welcome-shortcuts" aria-label="快捷键提示">' +
          '<span><kbd>Ctrl</kbd><kbd>N</kbd> 新文章</span>' +
          '<span><kbd>Ctrl</kbd><kbd>S</kbd> 立即保存</span>' +
          '<span><kbd>Ctrl</kbd><kbd>K</kbd> 搜索</span>' +
        '</div>' +
      '</div>';
  }

  function renderEditor() {
    var article = getCurrentArticle();
    savedRange = null;
    if (!article) {
      if (currentArticleId) currentArticleId = null;
      if (immersive) setImmersive(false);
      selectImage(null);
      if (els.imageDropIndicator) els.imageDropIndicator.hidden = true;
      els.editorShell.hidden = true;
      els.editorEmpty.hidden = false;
      renderWelcome();
      document.title = '拾简 · 把片刻，写成文章';
      updateToolbarState();
      return;
    }

    els.editorEmpty.hidden = true;
    els.editorShell.hidden = false;
    els.articleTitle.value = article.title || '';
    els.articleDate.value = article.date || todayKey();
    renderFolderOptions(article.folderId);
    mountEditorContent(Rich.sanitizeContent(article.content || ''));
    els.editorScroll.scrollTop = 0;
    document.title = article.title.trim() ? article.title.trim() + ' · 拾简' : '拾简 · 把片刻，写成文章';
  }

  function renderAll() {
    renderSidebar();
    renderList({ reveal: true });
    renderEditor();
  }

  function mountEditorContent(cleanHtml) {
    var fresh = els.editorBody.cloneNode(false);
    fresh.innerHTML = cleanHtml || '';
    els.editorBody.replaceWith(fresh);
    els.editorBody = fresh;
    savedRange = null;
    selectImage(null);
    if (immersive) hideFloatingToolbar();
    normalizeEditorImages(true);
    editorHadImages = !!fresh.querySelector('img');
    bindEditorBodyEvents(fresh);
    refreshEditorIndicators();
    updateToolbarState();
  }

  /* --------------------- 图片选中、缩放与拖动排序 --------------------- */

  function isImageOnlyBlock(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.tagName === 'IMG') return true;
    if (node.tagName !== 'P' && node.tagName !== 'DIV') return false;
    var hasImg = false;
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      if (child.nodeType === 3) {
        if (child.nodeValue.replace(/[\s\u200b]+/g, '')) return false;
      } else if (child.nodeType === 1) {
        if (child.tagName === 'IMG') hasImg = true;
        else if (child.tagName !== 'BR') return false;
      }
    }
    return hasImg;
  }

  function normalizeEditorImages(ensureTrailing) {
    var body = els.editorBody;
    if (!body) return;
    var imgs = Array.prototype.slice.call(body.querySelectorAll('img'));
    imgs.forEach(function (img) {
      img.setAttribute('draggable', 'false');
      var parent = img.parentElement;
      if (parent === body) {
        var wrapper = document.createElement('p');
        wrapper.className = 'is-image-block';
        body.insertBefore(wrapper, img);
        wrapper.appendChild(img);
        parent = wrapper;
      }
      if (parent && (parent.tagName === 'P' || parent.tagName === 'DIV') && isImageOnlyBlock(parent)) {
        parent.classList.add('is-image-block');
      }
    });
    var blocks = body.querySelectorAll('.is-image-block');
    for (var i = 0; i < blocks.length; i++) {
      if (!isImageOnlyBlock(blocks[i])) blocks[i].classList.remove('is-image-block');
    }
    if (ensureTrailing) ensureTrailingImageParagraph();
    if (selectedImage && !selectedImage.isConnected) selectImage(null);
  }

  function blockEndsWithImage(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.tagName === 'IMG') return true;
    if (node.tagName !== 'P' && node.tagName !== 'DIV' && node.tagName !== 'SPAN' &&
        node.tagName !== 'STRONG' && node.tagName !== 'B' && node.tagName !== 'EM' && node.tagName !== 'I' &&
        node.tagName !== 'U' && node.tagName !== 'S' && node.tagName !== 'A') return false;
    for (var i = node.childNodes.length - 1; i >= 0; i--) {
      var child = node.childNodes[i];
      if (child.nodeType === 3) {
        if (child.nodeValue.replace(/[\s\u200b]+/g, '')) return false;
        continue;
      }
      if (child.nodeType !== 1) continue;
      if (child.tagName === 'BR') continue;
      return blockEndsWithImage(child);
    }
    return false;
  }

  function ensureTrailingImageParagraph() {
    var body = els.editorBody;
    if (!body) return null;
    var last = body.lastElementChild;
    if (!last) return null;
    if (!isImageOnlyBlock(last) && !blockEndsWithImage(last)) return null;
    // 避免重复追加；已有可编辑的末尾段落时不再加。
    if (last.tagName === 'P' && !last.querySelector('img') && !last.textContent.trim() && last.querySelector('br')) return null;
    var p = document.createElement('p');
    p.innerHTML = '<br>';
    body.appendChild(p);
    return p;
  }

  function getMovableImageBlock(img) {
    var node = img;
    while (node && node.parentNode && node.parentNode !== els.editorBody) {
      node = node.parentNode;
    }
    return node && node.parentNode === els.editorBody ? node : null;
  }

  function hideImageResizeHandle() {
    if (els.imageResizeHandle) els.imageResizeHandle.hidden = true;
  }

  function positionImageResizeHandle() {
    if (!els.imageResizeHandle) return;
    if (!selectedImage || !selectedImage.isConnected || !els.editorBody.contains(selectedImage)) {
      hideImageResizeHandle();
      return;
    }
    var rect = selectedImage.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) {
      hideImageResizeHandle();
      return;
    }
    var scrollRect = els.editorScroll.getBoundingClientRect();
    if (rect.bottom < scrollRect.top + 4 || rect.top > scrollRect.bottom - 4) {
      hideImageResizeHandle();
      return;
    }
    els.imageResizeHandle.hidden = false;
    els.imageResizeHandle.style.left = Math.round(rect.right) + 'px';
    els.imageResizeHandle.style.top = Math.round(rect.bottom) + 'px';
  }

  function selectImage(img) {
    if (selectedImage === img) {
      if (selectedImage) positionImageResizeHandle();
      return;
    }
    if (selectedImage) selectedImage.classList.remove('is-selected');
    selectedImage = img || null;
    if (selectedImage && selectedImage.isConnected) {
      selectedImage.classList.add('is-selected');
      positionImageResizeHandle();
    } else {
      selectedImage = null;
      hideImageResizeHandle();
    }
  }

  function computeImageDropTarget(x, y, dragBlock) {
    var body = els.editorBody;
    var rect = body.getBoundingClientRect();
    if (x < rect.left - 80 || x > rect.right + 80) return null;
    var elAt = document.elementFromPoint(x, y);
    if (elAt && dragBlock && dragBlock.contains(elAt)) return null;
    var children = [];
    for (var i = 0; i < body.children.length; i++) {
      if (body.children[i] !== dragBlock) children.push(body.children[i]);
    }
    var beforeNode = null;
    var indicatorY = 0;
    var found = false;
    for (var j = 0; j < children.length; j++) {
      var child = children[j];
      var r = child.getBoundingClientRect();
      if (r.height === 0 && r.width === 0) continue;
      if (y < r.top + r.height / 2) {
        beforeNode = child;
        indicatorY = r.top - 3;
        found = true;
        break;
      }
    }
    if (!found) {
      var last = body.lastElementChild;
      indicatorY = last ? last.getBoundingClientRect().bottom + 3 : rect.top + 3;
    }
    return { beforeNode: beforeNode, y: indicatorY, left: rect.left, width: rect.width };
  }

  function handleEditorImagePointerDown(e) {
    var img = e.target && e.target.closest ? e.target.closest('img') : null;
    if (!img || !els.editorBody.contains(img)) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    els.editorBody.focus({ preventScroll: true });
    selectImage(img);

    var startX = e.clientX;
    var startY = e.clientY;
    var pointerId = e.pointerId;
    var dragging = false;
    var dragBlock = null;
    var hasDrop = false;
    var dropBeforeNode = null;

    function onMove(ev) {
      if (ev.pointerId !== pointerId) return;
      var dx = ev.clientX - startX;
      var dy = ev.clientY - startY;
      if (!dragging && dx * dx + dy * dy < 36) return;
      if (!dragging) {
        dragBlock = getMovableImageBlock(img);
        if (!dragBlock) return;
        dragging = true;
        dragBlock.classList.add('is-dragging');
        els.editorBody.classList.add('is-moving-image');
        document.body.classList.add('is-image-interacting');
        hideImageResizeHandle();
      }
      ev.preventDefault();
      var drop = computeImageDropTarget(ev.clientX, ev.clientY, dragBlock);
      hasDrop = !!drop;
      dropBeforeNode = drop ? drop.beforeNode : null;
      if (drop && els.imageDropIndicator) {
        els.imageDropIndicator.hidden = false;
        els.imageDropIndicator.style.left = Math.round(drop.left) + 'px';
        els.imageDropIndicator.style.top = Math.round(drop.y) + 'px';
        els.imageDropIndicator.style.width = Math.round(drop.width) + 'px';
      } else if (els.imageDropIndicator) {
        els.imageDropIndicator.hidden = true;
      }
    }

    function finish(ev) {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      els.editorBody.classList.remove('is-moving-image');
      document.body.classList.remove('is-image-interacting');
      if (els.imageDropIndicator) els.imageDropIndicator.hidden = true;
      if (!dragging) return;
      if (dragBlock) dragBlock.classList.remove('is-dragging');
      if (hasDrop && dragBlock) {
        if (dropBeforeNode && dropBeforeNode.parentNode === els.editorBody) {
          els.editorBody.insertBefore(dragBlock, dropBeforeNode);
        } else {
          els.editorBody.appendChild(dragBlock);
        }
        normalizeEditorImages(true);
        handleEditorInput();
      }
      if (selectedImage === img && img.isConnected) positionImageResizeHandle();
    }

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  function handleEditorImageKeyDown(e) {
    if (!selectedImage || !els.editorBody.contains(selectedImage)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      var parent = selectedImage.parentElement;
      if (parent && (parent.tagName === 'P' || parent.tagName === 'DIV') &&
          parent.classList.contains('is-image-block') && parent.querySelectorAll('img').length === 1) {
        if (parent.parentNode) parent.parentNode.removeChild(parent);
      } else if (selectedImage.parentNode) {
        selectedImage.parentNode.removeChild(selectedImage);
      }
      selectImage(null);
      normalizeEditorImages(true);
      handleEditorInput();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      selectImage(null);
    }
  }

  function handleImageResizePointerDown(e) {
    var img = selectedImage;
    if (!img || !img.isConnected) return;
    e.preventDefault();
    e.stopPropagation();
    var startX = e.clientX;
    var startWidth = img.getBoundingClientRect().width;
    var maxWidth = Math.max(80, els.editorBody.getBoundingClientRect().width);
    var pointerId = e.pointerId;
    var changed = false;
    document.body.classList.add('is-image-interacting');

    function onMove(ev) {
      if (ev.pointerId !== pointerId) return;
      ev.preventDefault();
      var nextWidth = Math.max(60, Math.min(maxWidth, startWidth + (ev.clientX - startX)));
      img.style.width = Math.round(nextWidth) + 'px';
      changed = true;
      positionImageResizeHandle();
    }

    function finish(ev) {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      document.body.classList.remove('is-image-interacting');
      if (changed) handleEditorInput();
      positionImageResizeHandle();
    }

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  function refreshEditorIndicators() {
    var article = getCurrentArticle();
    if (!article) return;
    var html = els.editorBody.innerHTML;
    var text = Rich.htmlToText(html);
    var countText = text.replace(/\s+/g, '').length + ' 字';
    setText(els.wordCount, countText);
    setText(els.immersiveWordCount, countText);
    var blank = text.replace(/\u200b/g, '').trim() === '' && !els.editorBody.querySelector('hr, li, img');
    els.editorBody.classList.toggle('is-empty', blank);
    document.title = article.title.trim() ? article.title.trim() + ' · 拾简' : '拾简 · 把片刻，写成文章';
  }

  function queueListRefresh() {
    if (listRefreshTimer) return;
    listRefreshTimer = setTimeout(function () {
      listRefreshTimer = null;
      if (state) renderList({ reveal: false });
    }, 260);
  }

  function syncArticleFromEditor() {
    var article = getCurrentArticle();
    if (!article) return null;
    article.title = els.articleTitle.value.trim();
    article.content = Rich.sanitizeContent(els.editorBody.innerHTML);
    markDirty(article);
    return article;
  }

  function switchView(pref, options) {
    var opts = options || {};
    var view = resolveViewPreference(pref);
    if (!view) return;
    prefs.view = viewToPref(view);
    clearSearchState();
    reconcileSelection(currentArticleId || prefs.lastArticleId || null);
    renderAll();
    savePrefs();
    if (opts.fromUi) {
      els.app.classList.remove('is-editing');
      closeSidebar();
      els.articleList.scrollTop = 0;
    }
    scheduleImageCleanup(600);
  }

  function selectArticle(id) {
    if (!articleById(id)) return;
    currentArticleId = id;
    prefs.lastArticleId = id;
    renderList({ reveal: true });
    renderEditor();
    savePrefs();
    if (isNarrow()) els.app.classList.add('is-editing');
    closeSidebar();
    scheduleImageCleanup(600);
  }

  function createArticle() {
    if (!state) return;
    clearSearchState();
    var view = normalizeViewPreference();
    var now = nowIso();
    var article = {
      id: Persistence.makeId('a'),
      title: '',
      content: '',
      folderId: view.type === 'folder' ? view.folderId : null,
      date: todayKey(),
      createdAt: now,
      updatedAt: now
    };
    state.articles.push(article);
    markDirty(article);
    currentArticleId = article.id;
    prefs.lastArticleId = article.id;
    if (isNarrow()) els.app.classList.add('is-editing');
    closeSidebar();
    renderSidebar();
    renderList({ reveal: true });
    renderEditor();
    savePrefs();
    els.editorScroll.scrollTop = 0;
    els.articleTitle.focus({ preventScroll: true });
    scheduleImageCleanup(600);
  }

  function adoptIncomingState(nextState, preferredId) {
    state = nextState;
    state.articles.forEach(function (a) { a.content = Rich.sanitizeContent(a.content || ''); });
    clearSearchState();
    normalizeViewPreference();
    if (preferredId !== undefined) currentArticleId = preferredId;
    reconcileSelection(currentArticleId);
    renderAll();
    savePrefs();
  }

  /* ======================================================================
     4. 编辑器输入、选区与富文本工具栏
     ====================================================================== */

  function isRangeInEditor(range) {
    return !!(range && els.editorBody.contains(range.commonAncestorContainer));
  }

  function getLiveEditorRange() {
    var sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      var range = sel.getRangeAt(0);
      if (isRangeInEditor(range)) return range;
    }
    return null;
  }

  function captureSelectionFromDom() {
    var range = getLiveEditorRange();
    if (range) savedRange = range.cloneRange();
  }

  function restoreSelection() {
    els.editorBody.focus({ preventScroll: true });
    var sel = window.getSelection();
    if (!sel) return null;
    var live = getLiveEditorRange();
    if (live) {
      savedRange = live.cloneRange();
      return live;
    }
    var range;
    if (savedRange && isRangeInEditor(savedRange)) {
      range = savedRange.cloneRange();
    } else {
      range = document.createRange();
      range.selectNodeContents(els.editorBody);
      range.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(range);
    savedRange = range.cloneRange();
    return range;
  }

  function queryEditorState(command) {
    try { return !!document.queryCommandState(command); } catch (err) { return false; }
  }

  function queryEditorValue(command) {
    try { return String(document.queryCommandValue(command) || ''); } catch (err) { return ''; }
  }

  function fontValueFromRaw(raw) {
    var v = String(raw || '').toLowerCase();
    if (v.indexOf('simsun') !== -1 || v.indexOf('songti') !== -1 || v.indexOf('宋体') !== -1) return 'SimSun';
    if (v.indexOf('kaiti') !== -1 || v.indexOf('楷体') !== -1) return 'KaiTi';
    if (v.indexOf('fangsong') !== -1 || v.indexOf('仿宋') !== -1) return 'FangSong';
    if (v.indexOf('georgia') !== -1) return 'Georgia';
    if (v.indexOf('consolas') !== -1 || v.indexOf('monospace') !== -1 || v.indexOf('courier') !== -1) return 'Consolas';
    return 'Microsoft YaHei';
  }

  function sizeValueFromPx(px) {
    var sizes = [[13, '2'], [16, '3'], [18, '4'], [24, '5'], [32, '6'], [48, '7']];
    var best = '3';
    var bestDiff = Infinity;
    var value = Number(px) || 16;
    sizes.forEach(function (pair) {
      var diff = Math.abs(pair[0] - value);
      if (diff < bestDiff) { bestDiff = diff; best = pair[1]; }
    });
    return best;
  }

  function setToggleButton(button, active) {
    if (!button) return;
    button.classList.toggle('is-active', !!active);
    if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  function updateToolbarState() {
    var active = {
      bold: false, italic: false, underline: false, strike: false,
      ul: false, ol: false, left: false, center: false, right: false
    };
    var block = 'p';
    var font = 'Microsoft YaHei';
    var size = '3';
    var liveInside = !!getLiveEditorRange();
    var editable = document.activeElement === els.editorBody && liveInside;

    if (editable) {
      active.bold = queryEditorState('bold');
      active.italic = queryEditorState('italic');
      active.underline = queryEditorState('underline');
      active.strike = queryEditorState('strikeThrough');
      active.ul = queryEditorState('insertUnorderedList');
      active.ol = queryEditorState('insertOrderedList');
      active.center = queryEditorState('justifyCenter');
      active.right = queryEditorState('justifyRight');
      active.full = queryEditorState('justifyFull');
      active.left = !active.center && !active.right && !active.full;

      var rawBlock = queryEditorValue('formatBlock').toLowerCase().replace(/[<>]/g, '').trim();
      if (rawBlock === 'h1' || rawBlock === 'h2' || rawBlock === 'h3' || rawBlock === 'blockquote') block = rawBlock;

      var sel = window.getSelection();
      var anchorEl = sel && sel.anchorNode ? sel.anchorNode : els.editorBody;
      if (anchorEl && anchorEl.nodeType === 3) anchorEl = anchorEl.parentElement;
      var computed = null;
      try { computed = window.getComputedStyle(anchorEl || els.editorBody); } catch (err) { computed = null; }

      var rawFont = queryEditorValue('fontName');
      if (!rawFont.trim() && computed) rawFont = computed.fontFamily;
      font = fontValueFromRaw(rawFont);

      var rawSize = queryEditorValue('fontSize').trim();
      if (SIZE_VALUES.indexOf(rawSize) === -1) {
        rawSize = sizeValueFromPx(computed ? parseFloat(computed.fontSize) : 16);
      }
      size = rawSize;
    }

    setToggleButton(els.btnBold, active.bold);
    setToggleButton(els.btnItalic, active.italic);
    setToggleButton(els.btnUnderline, active.underline);
    setToggleButton(els.btnStrike, active.strike);
    setToggleButton(els.btnBulletList, active.ul);
    setToggleButton(els.btnNumberedList, active.ol);
    setToggleButton(els.btnAlignLeft, active.left);
    setToggleButton(els.btnAlignCenter, active.center);
    setToggleButton(els.btnAlignRight, active.right);
    if (els.blockFormat.value !== block) els.blockFormat.value = block;
    if (els.fontFamily.value !== font) els.fontFamily.value = font;
    if (els.fontSize.value !== size) els.fontSize.value = size;
  }

  function scheduleToolbarUpdate() {
    if (toolbarFrame) return;
    toolbarFrame = window.requestAnimationFrame(function () {
      toolbarFrame = 0;
      if (!state) return;
      updateToolbarState();
    });
  }

  function handleEditorInput() {
    if (!getCurrentArticle()) return;
    if (els.editorBody.querySelector('img')) normalizeEditorImages(true);
    syncArticleFromEditor();
    refreshEditorIndicators();
    queueListRefresh();
    scheduleToolbarUpdate();
    var hasImages = !!els.editorBody.querySelector('img');
    if (hasImages && deletedImageCacheOrder.length) {
      restoreDeletedImagesFromCache();
    }
    if (hasImages || editorHadImages) {
      editorHadImages = hasImages;
      scheduleImageCleanup(1800, true);
    }
    if (selectedImage && selectedImage.isConnected) positionImageResizeHandle();
  }

  function afterEditorCommand() {
    els.editorBody.focus({ preventScroll: true });
    captureSelectionFromDom();
    handleEditorInput();
    updateToolbarState();
    if (immersive) updateFloatingToolbar();
  }

  function runFormatCommand(command, value) {
    restoreSelection();
    var ok = false;
    try {
      document.execCommand('styleWithCSS', false, true);
      ok = value === undefined
        ? document.execCommand(command, false)
        : document.execCommand(command, false, value);
    } catch (err) {
      ok = false;
    }
    if (ok) {
      afterEditorCommand();
    } else {
      els.editorBody.focus({ preventScroll: true });
      scheduleToolbarUpdate();
    }
    return ok;
  }

  function placeCaretAtEnd() {
    els.editorBody.focus({ preventScroll: true });
    var range = document.createRange();
    range.selectNodeContents(els.editorBody);
    range.collapse(false);
    var sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
      savedRange = range.cloneRange();
    }
  }

  function bindEditorBodyEvents(body) {
    body.addEventListener('input', handleEditorInput);
    body.addEventListener('paste', handleEditorPaste);
    body.addEventListener('pointerdown', handleEditorImagePointerDown);
    body.addEventListener('keydown', handleEditorImageKeyDown);
    body.addEventListener('dragstart', function (e) {
      if (e.target && e.target.tagName === 'IMG') e.preventDefault();
    });
    body.addEventListener('dragover', function (e) {
      var dt = e.dataTransfer;
      if (!dt || !dt.types) return;
      for (var i = 0; i < dt.types.length; i++) {
        if (dt.types[i] === 'Files') {
          e.preventDefault();
          dt.dropEffect = 'copy';
          return;
        }
      }
    });
    body.addEventListener('drop', function (e) {
      var dt = e.dataTransfer;
      var files = dt && dt.files ? Array.prototype.slice.call(dt.files) : [];
      var images = files.filter(function (file) { return !!imageExtensionFor(file); });
      e.preventDefault();
      if (!images.length) return;
      var range = editorRangeFromPoint(e.clientX, e.clientY);
      if (range) savedRange = range.cloneRange();
      else captureSelectionFromDom();
      insertImageFiles(images);
    });
    body.addEventListener('click', function (e) {
      var link = e.target && e.target.closest ? e.target.closest('a') : null;
      if (link && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        window.open(link.href, '_blank', 'noopener,noreferrer');
      }
    });
  }

  function clipboardImageFiles(clipboard) {
    var files = [];
    var items = clipboard.items || [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || item.kind !== 'file' || !/^image\//i.test(item.type || '')) continue;
      var file = null;
      try { file = item.getAsFile(); } catch (err) { file = null; }
      if (file) files.push(file);
    }
    if (!files.length && clipboard.files && clipboard.files.length) {
      for (var j = 0; j < clipboard.files.length; j++) {
        var picked = clipboard.files[j];
        if (picked && /^image\//i.test(picked.type || '')) files.push(picked);
      }
    }
    return files;
  }

  function editorRangeFromPoint(x, y) {
    var range = null;
    try {
      if (typeof document.caretRangeFromPoint === 'function') {
        range = document.caretRangeFromPoint(x, y);
      } else if (typeof document.caretPositionFromPoint === 'function') {
        var pos = document.caretPositionFromPoint(x, y);
        if (pos && pos.offsetNode) {
          range = document.createRange();
          range.setStart(pos.offsetNode, pos.offset);
          range.collapse(true);
        }
      }
    } catch (err) { range = null; }
    return range && isRangeInEditor(range) ? range : null;
  }

  function handleEditorPaste(e) {
    var clipboard = e.clipboardData || window.clipboardData;
    if (!clipboard) return;
    var html = clipboard.getData('text/html') || '';
    var plain = clipboard.getData('text/plain') || '';
    var imageFiles = clipboardImageFiles(clipboard);
    if (imageFiles.length && !plain.trim()) {
      e.preventDefault();
      captureSelectionFromDom();
      insertImageFiles(imageFiles);
      return;
    }
    e.preventDefault();
    var insert = '';
    if (html && html.trim()) insert = Rich.sanitize(html);
    if (!insert && !plain) return;
    restoreSelection();
    document.execCommand('styleWithCSS', false, true);
    var ok = false;
    if (insert) {
      try { ok = document.execCommand('insertHTML', false, insert); } catch (err) { ok = false; }
    }
    if (!ok && plain) {
      // insertText 会把换行转换成新的段落，比把纯文本拼成 <br> 的 HTML 更稳。
      try { ok = document.execCommand('insertText', false, plain.replace(/\r\n?/g, '\n')); } catch (err) { ok = false; }
    }
    if (ok) afterEditorCommand();
  }

  function syncColorControls() {
    var fore = safeHex(prefs.colors.fore, DEFAULT_COLORS.fore);
    var hilite = safeHex(prefs.colors.hilite, DEFAULT_COLORS.hilite);
    els.foreColorInput.value = fore;
    els.hiliteColorInput.value = hilite;
    els.foreColorBar.style.background = fore;
    els.hiliteColorBar.style.background = hilite;
  }

  /* ----------------------------- 插入本地图片 ----------------------------- */

  function imageExtensionFor(file) {
    var type = String((file && file.type) || '').toLowerCase();
    if (IMAGE_EXT_BY_MIME[type]) return IMAGE_EXT_BY_MIME[type];
    var name = String((file && file.name) || '');
    var match = /\.([a-z0-9]+)$/i.exec(name);
    if (!match) return '';
    var ext = match[1].toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    return IMAGE_EXTS.indexOf(ext) !== -1 ? ext : '';
  }

  function imageAltFor(file) {
    var name = String((file && file.name) || '').trim().replace(/\.[^.]+$/, '');
    return name.slice(0, 120) || '图片';
  }

  function getDataFolderHint() {
    var full = getDataPathHint();
    var sep = Math.max(full.lastIndexOf('\\'), full.lastIndexOf('/'));
    return sep > 0 ? full.slice(0, sep) : 'data';
  }

  function dialogImageFolder(dataName) {
    var folderHint = getDataFolderHint();
    return showModal({
      html: '<div class="modal-card" role="document">' +
        '<button class="modal-x" type="button" data-modal-close aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg></button>' +
        '<p class="modal-eyebrow">插入图片</p>' +
        '<h2 class="modal-title" id="modalTitle">把图片存到 data 文件夹</h2>' +
        '<p class="modal-desc">图片会和 <span class="file-chip">' + esc(dataName) + '</span> 放在一起，保存在 <code>data/images/&lt;文章ID&gt;/</code> 里，每篇文章的图片各有一个专属文件夹。移动或复制应用目录时，图片会跟着文稿一起走。</p>' +
        '<p class="modal-desc">应用里的 data 文件夹：<span class="file-chip">' + esc(folderHint) + '</span></p>' +
        '<div class="modal-note"><svg class="icon" aria-hidden="true"><use href="#i-info"></use></svg><span>接下来请在系统窗口里选择这个 data 文件夹，并允许浏览器修改它。只需要授权一次。</span></div>' +
        '<div class="modal-actions">' +
          '<button class="btn btn-ghost" type="button" data-modal-close>取消</button>' +
          '<button class="btn btn-primary" type="button" data-act="choose"><svg class="icon" aria-hidden="true"><use href="#i-folder"></use></svg><span>选择 data 文件夹</span></button>' +
        '</div>' +
      '</div>',
      dismissValue: false,
      onMount: function (ctrl, root) {
        var choose = root.querySelector('[data-act="choose"]');
        choose.addEventListener('click', function () { ctrl.close(true); });
        choose.focus();
      }
    });
  }

  async function directoryMatchesDataFile(dir, dataName) {
    if (currentHandle) {
      return Persistence.directoryContainsSameFile(dir, dataName, currentHandle);
    }
    return Persistence.directoryHasFile(dir, dataName);
  }

  async function ensureImageDirectory() {
    if (!Persistence.isDirectoryApiSupported()) {
      showToast('当前浏览器不能直接写入本地图片文件夹。请用桌面版 Edge 或 Chrome 打开拾简。', 'error', 5000);
      return null;
    }
    var dataName = fileName || 'writing-data.js';
    var dir = null;
    try { dir = await Persistence.getDirHandle(); } catch (err) { dir = null; }

    if (dir) {
      var perm = await Persistence.queryDirPermission(dir);
      if (perm === 'prompt') {
        var allow = await dialogConfirm({
          eyebrow: '插入图片',
          title: '允许写入 data 文件夹？',
          message: '浏览器需要重新确认拾简可以在 data 文件夹里保存图片。点击「允许访问」后，请在浏览器提示里选择允许。',
          confirmLabel: '允许访问',
          cancelLabel: '取消'
        });
        if (!allow) return null;
        perm = await Persistence.requestDirPermission(dir);
      }
      if (perm === 'granted') {
        var matches = await directoryMatchesDataFile(dir, dataName);
        if (matches) return dir;
        // 换过数据文件或选了别的文件夹：忘掉旧句柄，重新选择 data 文件夹。
        try { await Persistence.forgetDirHandle(); } catch (err) { /* 忽略 */ }
        dir = null;
      } else {
        if (perm === 'denied') {
          try { await Persistence.forgetDirHandle(); } catch (err) { /* 忽略 */ }
        }
        showToast('没有获得 data 文件夹的写入权限，图片没有插入。可以再试一次并选择允许。', 'error', 4600);
        return null;
      }
    }

    var confirmed = await dialogImageFolder(dataName);
    if (!confirmed) return null;

    try {
      dir = await Persistence.chooseDataDirectory();
    } catch (err) {
      if (err && err.name === 'AbortError') return null;
      showToast('无法打开文件夹选择窗口：' + friendlyError(err), 'error', 4600);
      return null;
    }
    if (!dir) return null;

    var valid = await directoryMatchesDataFile(dir, dataName);
    if (!valid) {
      await dialogConfirm({
        eyebrow: '插入图片',
        title: '这个文件夹里没有数据文件',
        hideCancel: true,
        confirmLabel: '知道了',
        message: '没有在所选文件夹里找到 ' + dataName + '。请选择应用目录里的 data 文件夹（和 writing-data.js 放在一起的那个），这样正文才能显示保存在里面的图片。'
      });
      return null;
    }

    var newPerm = await Persistence.queryDirPermission(dir);
    if (newPerm !== 'granted') {
      var allowNew = await dialogConfirm({
        eyebrow: '插入图片',
        title: '允许写入 data 文件夹？',
        message: '点击「允许访问」后，请在浏览器提示里选择允许，拾简才能在 data/images 里保存图片。',
        confirmLabel: '允许访问',
        cancelLabel: '取消'
      });
      if (!allowNew) return null;
      newPerm = await Persistence.requestDirPermission(dir);
    }
    if (newPerm !== 'granted') {
      showToast('需要允许修改这个文件夹，才能保存图片。', 'error', 4200);
      return null;
    }

    await Persistence.rememberDirHandle(dir);
    return dir;
  }

  /* ----------------------- 图片清理与旧图片迁移 ----------------------- */

  function extractImageRefs(html) {
    var refs = [];
    if (!html) return refs;
    try {
      var doc = new DOMParser().parseFromString(String(html), 'text/html');
      var imgs = doc.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) {
        var src = (imgs[i].getAttribute('src') || '').trim();
        var match = /^data\/images\/(?:([A-Za-z0-9_-]{1,80})\/)?([A-Za-z0-9_-]{1,120}\.(?:png|jpe?g|gif|webp|bmp|avif))$/i.exec(src);
        if (!match) continue;
        refs.push({
          folder: match[1] || '',
          name: match[2],
          path: 'data/images/' + (match[1] ? match[1] + '/' : '') + match[2]
        });
      }
    } catch (err) { /* 忽略解析失败 */ }
    return refs;
  }

  function collectImageRefSet() {
    var set = Object.create(null);
    if (!state) return set;
    state.articles.forEach(function (article) {
      extractImageRefs(article.content).forEach(function (ref) {
        set[ref.path.toLowerCase()] = true;
      });
    });
    return set;
  }

  function withImageFsLock(task) {
    var run = imageFsChain.then(task, task);
    imageFsChain = run.then(function () {}, function () {});
    return run;
  }

  async function getReadyImageDirectory() {
    if (!Persistence.isDirectoryApiSupported()) return null;
    var dir = null;
    try { dir = await Persistence.getDirHandle(); } catch (err) { return null; }
    if (!dir) return null;
    var perm = await Persistence.queryDirPermission(dir);
    if (perm !== 'granted') return null;
    var matches = await directoryMatchesDataFile(dir, fileName || 'writing-data.js');
    if (!matches) return null;
    return dir;
  }

  /* 正在编辑的文章里，清理掉的图片先留一份在内存里；
     如果用户按 Ctrl+Z 删除、再按 Ctrl+Y 恢复，图片文件可以自动写回原位置。 */

  function removeDeletedImageCache(pathKey) {
    var entry = deletedImageCache[pathKey];
    if (!entry) return;
    deletedImageCacheBytes -= entry.size || 0;
    if (deletedImageCacheBytes < 0) deletedImageCacheBytes = 0;
    delete deletedImageCache[pathKey];
    var index = deletedImageCacheOrder.indexOf(pathKey);
    if (index !== -1) deletedImageCacheOrder.splice(index, 1);
  }

  function putDeletedImageCache(pathKey, folderName, fileName, blob) {
    if (!blob) return;
    removeDeletedImageCache(pathKey);
    var size = Number(blob.size) || 0;
    deletedImageCache[pathKey] = {
      folder: folderName,
      name: fileName,
      blob: blob,
      size: size,
      at: Date.now()
    };
    deletedImageCacheOrder.push(pathKey);
    deletedImageCacheBytes += size;
    while (deletedImageCacheOrder.length > MAX_DELETED_IMAGE_CACHE_ENTRIES ||
           deletedImageCacheBytes > MAX_DELETED_IMAGE_CACHE_BYTES) {
      var victim = null;
      for (var i = 0; i < deletedImageCacheOrder.length; i++) {
        if (deletedImageCacheOrder[i] !== pathKey) {
          victim = deletedImageCacheOrder[i];
          break;
        }
      }
      if (!victim) break;
      removeDeletedImageCache(victim);
    }
  }

  async function rememberImageForUndo(dir, folderName, fileName, pathKey) {
    if (deletedImageCache[pathKey]) return true;
    try {
      var file = await Persistence.readImageFile(dir, folderName, fileName);
      // 先复制成独立的内存 Blob：文件删除后，原来的 File 句柄不能再读取内容。
      var buffer = await file.arrayBuffer();
      var copy = new Blob([buffer], { type: file.type || 'application/octet-stream' });
      putDeletedImageCache(pathKey, folderName, fileName, copy);
      return true;
    } catch (err) {
      return false;
    }
  }

  async function restoreDeletedImagesFromCache() {
    if (!state) return;
    var imgs = els.editorBody.querySelectorAll('img');
    if (!imgs.length) return;
    var needed = [];
    for (var i = 0; i < imgs.length; i++) {
      var src = (imgs[i].getAttribute('src') || '').trim().toLowerCase();
      if (deletedImageCache[src] && needed.indexOf(src) === -1) needed.push(src);
    }
    if (!needed.length) return;
    var dir = await getReadyImageDirectory();
    if (!dir) return;
    for (var j = 0; j < needed.length; j++) {
      var key = needed[j];
      var entry = deletedImageCache[key];
      if (!entry || restoringImagePaths[key]) continue;
      restoringImagePaths[key] = true;
      var restoreFolder = entry.folder;
      var restoreName = entry.name;
      var restoreBlob = entry.blob;
      try {
        await withImageFsLock(function () {
          return Persistence.writeImageFileAt(dir, restoreFolder, restoreName, restoreBlob);
        });
        removeDeletedImageCache(key);
      } catch (err) {
        /* 保留缓存，下次再试 */
      } finally {
        delete restoringImagePaths[key];
      }
    }
  }

  function applyCurrentArticleImagePaths(replacements) {
    if (!replacements || !replacements.length) return;
    var imgs = els.editorBody.querySelectorAll('img');
    var changed = false;
    for (var i = 0; i < imgs.length; i++) {
      var src = imgs[i].getAttribute('src') || '';
      for (var j = 0; j < replacements.length; j++) {
        if (src === replacements[j].oldPath) {
          imgs[i].setAttribute('src', replacements[j].newPath);
          changed = true;
          break;
        }
      }
    }
    if (changed) refreshEditorIndicators();
  }

  async function cleanupAndMigrateImages(dir, preserveCurrent) {
    if (!state) return;
    var tree = await Persistence.listImagesTree(dir);
    if (!tree) return;

    var flatRefs = Object.create(null);
    state.articles.forEach(function (article) {
      extractImageRefs(article.content).forEach(function (ref) {
        if (ref.folder) return;
        if (!flatRefs[ref.name]) flatRefs[ref.name] = [];
        if (flatRefs[ref.name].indexOf(article) === -1) flatRefs[ref.name].push(article);
      });
    });

    var changedArticles = [];
    var replacementsByArticle = Object.create(null);
    var migrated = false;
    var flatFiles = tree.files.filter(function (name) { return IMAGE_FILE_RE.test(name); });

    // 把旧版平铺在 data/images/ 下的图片迁移到各篇文章的专属文件夹。
    for (var i = 0; i < flatFiles.length; i++) {
      var fileName = flatFiles[i];
      var refs = flatRefs[fileName] || [];
      if (!refs.length) continue;
      // 正在输入的清理先保留当前文章的旧路径，避免打断编辑和撤销；重新打开或切换文章后会迁移。
      var targets = preserveCurrent
        ? refs.filter(function (article) { return article.id !== currentArticleId; })
        : refs.slice();
      if (!targets.length) continue;
      var blob;
      try {
        blob = await Persistence.readImageFile(dir, '', fileName);
      } catch (err) {
        continue;
      }
      var writesOk = true;
      for (var t = 0; t < targets.length; t++) {
        try {
          await Persistence.writeImageFile(dir, targets[t].id, fileName, blob);
        } catch (err) {
          writesOk = false;
          break;
        }
      }
      if (!writesOk) continue;

      var oldPath = 'data/images/' + fileName;
      for (var u = 0; u < targets.length; u++) {
        var article = targets[u];
        if (article.content.indexOf(oldPath) === -1) continue;
        var newPath = 'data/images/' + article.id + '/' + fileName;
        article.content = article.content.split(oldPath).join(newPath);
        if (changedArticles.indexOf(article) === -1) changedArticles.push(article);
        if (!replacementsByArticle[article.id]) replacementsByArticle[article.id] = [];
        replacementsByArticle[article.id].push({ oldPath: oldPath, newPath: newPath });
      }
      migrated = true;

      // 没有文章再引用旧路径时，删除平铺的旧文件。
      var stillNeededFlat = false;
      for (var v = 0; v < refs.length; v++) {
        if (refs[v].content.indexOf(oldPath) !== -1) {
          stillNeededFlat = true;
          break;
        }
      }
      if (!stillNeededFlat) {
        await Persistence.removeImageFile(dir, '', fileName);
      }
    }

    if (changedArticles.length) {
      var stamp = nowIso();
      changedArticles.forEach(function (article) { article.updatedAt = stamp; });
      markDirty(null);
      var current = getCurrentArticle();
      if (current && replacementsByArticle[current.id]) {
        applyCurrentArticleImagePaths(replacementsByArticle[current.id]);
      }
    }
    if (migrated) {
      var freshTree = await Persistence.listImagesTree(dir);
      if (freshTree) tree = freshTree;
    }

    var refSet = collectImageRefSet();

    // 清理 data/images/ 根目录下不再被引用的旧版图片。
    var rootFiles = tree.files.filter(function (name) { return IMAGE_FILE_RE.test(name); });
    for (var r = 0; r < rootFiles.length; r++) {
      var rootName = rootFiles[r];
      var rootKey = 'data/images/' + rootName.toLowerCase();
      if (!refSet[rootKey]) {
        if (preserveCurrent && !(await rememberImageForUndo(dir, '', rootName, rootKey))) continue;
        var rootRemoved = await Persistence.removeImageFile(dir, '', rootName);
        if (!rootRemoved) removeDeletedImageCache(rootKey);
      }
    }

    // 清理每篇文章文件夹里已从正文删除的图片；空文件夹一并移除。
    var folders = tree.folders || [];
    for (var f = 0; f < folders.length; f++) {
      var folder = folders[f];
      var hasUnknown = false;
      var remaining = 0;
      var managedFiles = [];
      folder.files.forEach(function (name) {
        if (IMAGE_FILE_RE.test(name)) managedFiles.push(name);
        else hasUnknown = true;
      });
      for (var m = 0; m < managedFiles.length; m++) {
        var imgName = managedFiles[m];
        var refPath = ('data/images/' + folder.name + '/' + imgName).toLowerCase();
        if (refSet[refPath]) {
          remaining++;
          continue;
        }
        if (preserveCurrent && !(await rememberImageForUndo(dir, folder.name, imgName, refPath))) {
          remaining++;
          continue;
        }
        var removed = await Persistence.removeImageFile(dir, folder.name, imgName);
        if (!removed) {
          remaining++;
          removeDeletedImageCache(refPath);
        }
      }
      if (!hasUnknown && remaining === 0) {
        await Persistence.removeImageFolder(dir, folder.name);
      }
    }
  }

  async function runImageCleanup(preserveCurrent) {
    if (!state || imageInsertBusy) return;
    if (imageCleanupRunning) {
      imageCleanupAgain = true;
      imageCleanupAgainPreserve = !!preserveCurrent;
      return;
    }
    var dir = await getReadyImageDirectory();
    if (!dir) return;
    if (imageInsertBusy) return;
    imageCleanupRunning = true;
    try {
      await withImageFsLock(function () {
        return cleanupAndMigrateImages(dir, !!preserveCurrent);
      });
    } catch (err) {
      /* 清理失败不影响写作 */
    } finally {
      imageCleanupRunning = false;
      if (imageCleanupAgain) {
        imageCleanupAgain = false;
        scheduleImageCleanup(400, imageCleanupAgainPreserve);
        imageCleanupAgainPreserve = false;
      }
    }
  }

  function scheduleImageCleanup(delay, preserveCurrent) {
    if (!state) return;
    if (imageCleanupTimer) clearTimeout(imageCleanupTimer);
    imageCleanupTimer = setTimeout(function () {
      imageCleanupTimer = null;
      runImageCleanup(!!preserveCurrent);
    }, typeof delay === 'number' ? delay : 1500);
  }

  function insertImagesIntoEditor(items) {
    if (!getCurrentArticle() || !items || !items.length) return;
    restoreSelection();
    var html = items.map(function (item) {
      return '<img src="' + esc(item.src) + '" alt="' + esc(item.alt) + '">';
    }).join('');
    var ok = false;
    try {
      document.execCommand('styleWithCSS', false, true);
      ok = document.execCommand('insertHTML', false, html);
    } catch (err) {
      ok = false;
    }
    if (!ok) {
      var range = restoreSelection();
      if (range) {
        range.deleteContents();
        var frag = document.createDocumentFragment();
        var last = null;
        items.forEach(function (item) {
          var img = document.createElement('img');
          img.setAttribute('src', item.src);
          img.setAttribute('alt', item.alt || '');
          frag.appendChild(img);
          last = img;
        });
        range.insertNode(frag);
        if (last) {
          range.setStartAfter(last);
          range.collapse(true);
          var sel = window.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
          }
        }
      }
    }
    normalizeEditorImages(true);
    afterEditorCommand();
  }

  async function insertImageFiles(fileList, presetDir) {
    var files = Array.prototype.slice.call(fileList || []);
    var targetArticle = getCurrentArticle();
    if (!files.length || !targetArticle) return;
    if (imageInsertBusy) {
      showToast('正在保存图片，请稍候…', 'info');
      return;
    }
    captureSelectionFromDom();
    var accepted = [];
    var skipped = 0;
    files.forEach(function (file) {
      if (!file) return;
      var ext = imageExtensionFor(file);
      if (!ext || file.size > MAX_IMAGE_BYTES) { skipped++; return; }
      accepted.push({ file: file, ext: ext, alt: imageAltFor(file) });
    });
    if (!accepted.length) {
      showToast('没有可插入的图片。支持 PNG、JPG、GIF、WebP、BMP、AVIF，单张不超过 20 MB。', 'error', 4800);
      return;
    }

    imageInsertBusy = true;
    if (els.btnInsertImage) els.btnInsertImage.disabled = true;
    try {
      var dir = presetDir || await ensureImageDirectory();
      if (!dir) return;
      var inserted = [];
      var failed = 0;
      var lastError = null;
      for (var i = 0; i < accepted.length; i++) {
        var item = accepted[i];
        var name = Persistence.makeId('img') + '.' + item.ext;
        var fileBlob = item.file;
        var articleId = targetArticle.id;
        try {
          await withImageFsLock(function () {
            return Persistence.writeImageFile(dir, articleId, name, fileBlob);
          });
          inserted.push({ src: 'data/images/' + articleId + '/' + name, alt: item.alt });
        } catch (err) {
          failed++;
          lastError = err;
        }
      }
      if (!inserted.length) {
        if (lastError && (lastError.name === 'NotAllowedError' || lastError.name === 'SecurityError' || lastError.name === 'NotFoundError')) {
          try { await Persistence.forgetDirHandle(); } catch (err) { /* 忽略 */ }
        }
        showToast('图片保存失败' + (lastError ? '：' + friendlyError(lastError) : '') + '。', 'error', 4600);
        return;
      }
      insertImagesIntoEditor(inserted);
      var extra = skipped + failed;
      showToast(
        '已插入 ' + inserted.length + ' 张图片，保存在 data/images 中这篇文章的专属文件夹。' + (extra ? ' 另有 ' + extra + ' 张未能插入。' : ''),
        extra ? 'info' : 'success',
        3600
      );
    } catch (err) {
      showToast('插入图片失败：' + friendlyError(err), 'error', 4600);
    } finally {
      imageInsertBusy = false;
      if (els.btnInsertImage) els.btnInsertImage.disabled = false;
    }
  }

  /* ======================================================================
     5. 文件夹、文章操作
     ====================================================================== */

  function closeFolderMenu() {
    if (!els.folderMenu) return;
    if (els.folderMenu.hidden) return;
    els.folderMenu.hidden = true;
    menuFolderId = null;
    Array.prototype.forEach.call(document.querySelectorAll('[data-folder-menu][aria-expanded="true"]'), function (btn) {
      btn.setAttribute('aria-expanded', 'false');
    });
  }

  function toggleFolderMenu(folderId, anchor) {
    if (!els.folderMenu.hidden && menuFolderId === folderId) {
      closeFolderMenu();
      return;
    }
    closeFolderMenu();
    if (!folderById(folderId) || !anchor) return;
    menuFolderId = folderId;
    els.folderMenu.hidden = false;
    var rect = anchor.getBoundingClientRect();
    var menuW = els.folderMenu.offsetWidth;
    var menuH = els.folderMenu.offsetHeight;
    var left = Math.min(window.innerWidth - menuW - 8, Math.max(8, rect.right - menuW));
    var top = rect.bottom + 6;
    if (top + menuH > window.innerHeight - 8) top = Math.max(8, rect.top - menuH - 6);
    els.folderMenu.style.left = Math.round(left) + 'px';
    els.folderMenu.style.top = Math.round(top) + 'px';
    anchor.setAttribute('aria-expanded', 'true');
  }

  function validateFolderName(value, exceptId) {
    if (!value) return '请输入文件夹名称';
    if (value.length > 24) return '文件夹名称最多 24 个字';
    var lower = value.toLocaleLowerCase();
    for (var i = 0; i < state.folders.length; i++) {
      var folder = state.folders[i];
      if (folder.id !== exceptId && folder.name.toLocaleLowerCase() === lower) {
        return '已经有同名文件夹了，换一个名字试试';
      }
    }
    return '';
  }

  async function createFolder() {
    if (!state) return;
    var name = await dialogInput({
      eyebrow: '整理文稿',
      title: '新建文件夹',
      message: '给同一主题的文稿留一个位置。之后在文件夹里新建的文章，会自动归到这里。',
      label: '文件夹名称',
      placeholder: '例如：随笔、读书笔记、工作',
      value: '',
      maxlength: 24,
      confirmLabel: '创建文件夹',
      validate: function (value) { return validateFolderName(value, null); }
    });
    if (name === null || name === undefined) return;
    var folder = { id: Persistence.makeId('f'), name: name, createdAt: nowIso() };
    state.folders.push(folder);
    markDirty(null);
    switchView('folder:' + folder.id, { fromUi: false });
    showToast('已创建文件夹「' + folder.name + '」', 'success');
  }

  async function renameFolder(folderId) {
    var folder = folderById(folderId);
    if (!folder) return;
    var name = await dialogInput({
      eyebrow: '文件夹',
      title: '重命名文件夹',
      message: '只修改文件夹的名称，里面的文稿和归档方式都不会改变。',
      label: '新的文件夹名称',
      placeholder: '文件夹名称',
      value: folder.name,
      maxlength: 24,
      confirmLabel: '保存名称',
      validate: function (value) { return validateFolderName(value, folderId); }
    });
    if (name === null || name === undefined || name === folder.name) return;
    folder.name = name;
    markDirty(null);
    renderSidebar();
    renderList({ reveal: false });
    var article = getCurrentArticle();
    if (article) renderFolderOptions(article.folderId);
    savePrefs();
    showToast('文件夹已重命名为「' + folder.name + '」', 'success');
  }

  async function deleteFolder(folderId) {
    var folder = folderById(folderId);
    if (!folder) return;
    var count = state.articles.filter(function (a) { return a.folderId === folderId; }).length;
    var ok = await dialogConfirm({
      eyebrow: '删除文件夹',
      title: '删除「' + folder.name + '」？',
      message: count > 0
        ? '文件夹里的 ' + count + ' 篇文章不会被删除，它们会被移到「未分类」。'
        : '这个文件夹是空的，删除后只会移除文件夹本身，不会影响任何文稿。',
      note: '文件夹删除后无法恢复；文稿仍可重新归入其他文件夹。',
      confirmLabel: '删除文件夹',
      cancelLabel: '保留文件夹',
      danger: true
    });
    if (!ok) return;
    state.folders = state.folders.filter(function (f) { return f.id !== folderId; });
    var moved = 0;
    state.articles.forEach(function (a) {
      if (a.folderId === folderId) { a.folderId = null; moved++; }
    });
    markDirty(null);
    var view = getView();
    if (view.type === 'folder' && view.folderId === folderId) {
      prefs.view = 'unfiled';
      reconcileSelection(currentArticleId || null);
    }
    renderAll();
    savePrefs();
    showToast(moved > 0 ? '已删除文件夹，' + moved + ' 篇文章已移到「未分类」' : '已删除文件夹「' + folder.name + '」', 'success');
  }

  async function deleteCurrentArticle() {
    var article = getCurrentArticle();
    if (!article) return;
    var title = articleDisplayTitle(article);
    var ok = await dialogConfirm({
      eyebrow: '删除文稿',
      title: '删除这篇文稿？',
      bodyHtml: '<p class="modal-desc">「<strong>' + esc(title) + '</strong>」将被永久删除，此操作无法撤销。</p>',
      note: '删除会同时从浏览器缓存和已连接的数据文件中移除这篇文稿，并清理这篇文稿专属文件夹里不再被引用的图片。如果只是暂时不想看到它，可以把它归到别的文件夹，或先导出备份。',
      confirmLabel: '删除文稿',
      cancelLabel: '保留文稿',
      danger: true
    });
    if (!ok) return;
    state.articles = state.articles.filter(function (a) { return a.id !== article.id; });
    markDirty(null);
    currentArticleId = null;
    prefs.lastArticleId = null;
    reconcileSelection(null);
    closeSidebar();
    if (isNarrow() && !currentArticleId) els.app.classList.remove('is-editing');
    renderAll();
    savePrefs();
    scheduleImageCleanup(400);
    showToast('已删除文稿「' + title + '」', 'success');
  }

  /* ======================================================================
     6. 首次连接、数据管理、导入与导出
     ====================================================================== */

  function getDataPathHint() {
    try {
      if (window.location.protocol === 'file:') {
        var pathname = decodeURIComponent(window.location.pathname);
        if (/^\/[A-Za-z]:\//.test(pathname)) pathname = pathname.slice(1);
        pathname = pathname.replace(/\//g, '\\');
        var index = pathname.lastIndexOf('\\');
        var dir = index >= 0 ? pathname.slice(0, index) : pathname;
        return dir + '\\data\\writing-data.js';
      }
    } catch (err) { /* 使用相对路径提示 */ }
    return 'data/writing-data.js';
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (err) { /* 使用下方的兼容方式 */ }
    try {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.focus();
      area.select();
      var ok = document.execCommand('copy');
      area.remove();
      return !!ok;
    } catch (err) {
      return false;
    }
  }

  async function adoptStateFromFile(fileState) {
    var preferred = currentArticleId || prefs.lastArticleId || null;
    adoptIncomingState(fileState, preferred);
    localSyncedRevision = -1;
    fileSyncedRevision = fileState.revision;
    await flushSave();
  }

  async function resumeFileConnection() {
    if (!currentHandle) return connectDataFile();
    var perm = await Persistence.requestPermission(currentHandle);
    filePermission = perm;
    updateSaveIndicator();
    if (perm !== 'granted') {
      showToast('还没有获得文件读写权限。可以再点一次，或在数据管理里更换数据文件。', 'error', 4200);
      return;
    }

    var info;
    var fileState;
    try {
      info = await Persistence.readFile(currentHandle);
      fileState = prepareState(Persistence.parseDataFile(info.text));
      lastFileSavedAt = new Date(info.lastModified || Date.now());
    } catch (err) {
      fileReadError = errorSentence(err);
      updateSaveIndicator();
      showToast('数据文件读取失败：' + fileReadError, 'error', 4600);
      return;
    }

    fileReadError = null;
    fileWriteError = null;
    var conflict = Persistence.hasContent(fileState) && Persistence.hasContent(state) && !Persistence.sameContent(fileState, state);
    if (conflict) {
      var choice = await dialogFileConflict(state, fileState, fileName);
      if (!choice) {
        filePermission = 'prompt';
        updateSaveIndicator();
        return;
      }
      if (choice === 'load') {
        await adoptStateFromFile(fileState);
        showToast('已载入数据文件中的文稿，自动保存已恢复。', 'success');
        return;
      }
      fileSyncedRevision = -1;
      updateSaveIndicator();
      await flushSave();
      showToast('已用当前浏览器的文稿覆盖数据文件，自动保存已恢复。', 'success');
      return;
    }

    if (Persistence.hasContent(fileState) && !Persistence.hasContent(state)) {
      await adoptStateFromFile(fileState);
      showToast('已载入数据文件中的文稿，自动保存已恢复。', 'success');
      return;
    }

    fileSyncedRevision = Persistence.sameContent(fileState, state) ? state.revision : -1;
    updateSaveIndicator();
    await flushSave();
    showToast('已恢复自动保存，内容会写回 ' + fileName + '。', 'success');
  }

  async function connectDataFile() {
    if (!Persistence.isFileApiSupported()) {
      showToast('当前浏览器不能直接写入本地文件。请用桌面版 Edge 或 Chrome 打开拾简，或继续使用「导出备份」保存 JS。', 'error', 5200);
      return;
    }

    var handle = null;
    try {
      handle = await Persistence.chooseDataFile();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      showToast('无法打开文件选择窗口：' + friendlyError(err), 'error');
      return;
    }
    if (!handle) return;

    var perm = await Persistence.queryPermission(handle);
    if (perm !== 'granted') perm = await Persistence.requestPermission(handle);
    if (perm !== 'granted') {
      showToast('需要允许编辑所选文件，才能开启自动保存。', 'error', 4200);
      return;
    }

    var info;
    var pickedState;
    try {
      info = await Persistence.readFile(handle);
      pickedState = info.text.trim() ? prepareState(Persistence.parseDataFile(info.text)) : Persistence.createEmptyState();
    } catch (err) {
      showToast('无法使用所选文件：' + (err && err.message ? err.message : friendlyError(err)), 'error', 5200);
      return;
    }

    var pickedHas = Persistence.hasContent(pickedState);
    var currentHas = Persistence.hasContent(state);
    if (pickedHas && currentHas && !Persistence.sameContent(pickedState, state)) {
      var choice = await dialogFileConflict(state, pickedState, handle.name || 'writing-data.js');
      if (!choice) return;
      if (choice === 'load') {
        adoptIncomingState(pickedState, currentArticleId || prefs.lastArticleId || null);
      }
    } else if (pickedHas && !currentHas) {
      adoptIncomingState(pickedState, currentArticleId || prefs.lastArticleId || null);
    }

    currentHandle = handle;
    fileName = handle.name || 'writing-data.js';
    filePermission = 'granted';
    fileReadError = null;
    fileWriteError = null;
    fileSyncedRevision = -1;
    localSyncedRevision = -1;
    lastFileSavedAt = null;
    updateSaveIndicator();

    try {
      var savedDir = await Persistence.getDirHandle();
      if (savedDir) {
        var savedDirPerm = await Persistence.queryDirPermission(savedDir);
        if (savedDirPerm === 'granted' && !(await Persistence.directoryContainsSameFile(savedDir, fileName, handle))) {
          await Persistence.forgetDirHandle();
        }
      }
    } catch (err) { /* 忽略文件夹句柄校验失败 */ }

    var remembered = await Persistence.rememberFileHandle(handle);
    await flushSave();
    if (remembered) {
      showToast('已连接 ' + fileName + '，之后的修改会自动保存到这个文件。', 'success', 3600);
    } else {
      showToast('已连接 ' + fileName + '。但浏览器未能记住这个文件，下次打开时需要重新选择。', 'info', 4200);
    }
  }

  async function disconnectDataFile() {
    if (!currentHandle) return;
    var ok = await dialogConfirm({
      eyebrow: '连接设置',
      title: '断开这个数据文件？',
      message: '断开后，拾简不再自动写入 ' + fileName + '。当前文章和文件里的内容都不会被删除。',
      note: '之后文稿会先保存在浏览器缓存里，你仍然可以重新连接文件，或导出 JS 备份。',
      confirmLabel: '断开连接',
      cancelLabel: '保持连接',
      danger: true
    });
    if (!ok) return;
    currentHandle = null;
    fileName = '';
    filePermission = 'none';
    fileReadError = null;
    fileWriteError = null;
    fileSyncedRevision = -1;
    lastFileSavedAt = null;
    await Persistence.forgetFileHandle();
    updateSaveIndicator();
    showToast('已断开本地数据文件，内容仍保存在浏览器中。', 'info');
  }

  async function repairDataFile() {
    if (!currentHandle) return;
    var fileState;
    try {
      var info = await Persistence.readFile(currentHandle);
      fileState = prepareState(Persistence.parseDataFile(info.text));
      lastFileSavedAt = new Date(info.lastModified || Date.now());
    } catch (err) {
      fileReadError = errorSentence(err);
      updateSaveIndicator();
      showToast('数据文件仍然无法读取：' + fileReadError, 'error', 4600);
      return;
    }

    if (Persistence.hasContent(fileState) && Persistence.hasContent(state) && !Persistence.sameContent(fileState, state)) {
      var choice = await dialogFileConflict(state, fileState, fileName);
      if (!choice) return;
      fileReadError = null;
      fileWriteError = null;
      if (choice === 'load') {
        await adoptStateFromFile(fileState);
        showToast('已载入数据文件中的文稿，自动保存已恢复。', 'success');
        return;
      }
      fileSyncedRevision = -1;
      updateSaveIndicator();
      await flushSave();
      showToast('已用当前浏览器的文稿覆盖数据文件，自动保存已恢复。', 'success');
      return;
    }

    if (Persistence.hasContent(fileState) && !Persistence.hasContent(state)) {
      await adoptStateFromFile(fileState);
      showToast('已载入数据文件中的文稿，自动保存已恢复。', 'success');
      return;
    }

    fileReadError = null;
    fileWriteError = null;
    fileSyncedRevision = Persistence.sameContent(fileState, state) ? state.revision : -1;
    updateSaveIndicator();
    await flushSave();
    showToast('数据文件已恢复自动保存。', 'success');
  }

  function exportBackup() {
    if (!state) return;
    var text = Persistence.serializeState(state);
    var now = new Date();
    var stamp = now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) + '-' + pad2(now.getHours()) + pad2(now.getMinutes());
    var filename = '拾简备份-' + stamp + '.js';
    var blob = new Blob([text], { type: 'text/javascript;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    showToast('已导出 JS 备份「' + filename + '」，请把它和文章一起妥善保存。', 'success', 3600);
  }

  async function importBackupFile(file) {
    if (!file) return;
    if (file.size > MAX_CONTENT_BYTES) {
      await dialogConfirm({
        eyebrow: '导入失败', title: '这个文件太大了', hideCancel: true, confirmLabel: '知道了',
        message: '备份文件超过 30 MB，无法在浏览器里安全载入。'
      });
      return;
    }

    var text;
    try { text = await file.text(); }
    catch (err) { text = null; }

    if (text === null) {
      await dialogConfirm({
        eyebrow: '导入失败', title: '无法读取这个文件', hideCancel: true, confirmLabel: '知道了',
        message: '浏览器没能读取所选文件，请确认它仍然存在并且可以访问。'
      });
      return;
    }

    var incoming;
    try { incoming = prepareState(Persistence.parseDataFile(text)); }
    catch (err) {
      await dialogConfirm({
        eyebrow: '导入失败', title: '无法导入这个文件', hideCancel: true, confirmLabel: '知道了',
        message: err && err.message ? err.message : '所选文件不是有效的拾简备份。'
      });
      return;
    }

    var currentCount = state.articles.length + ' 篇 · ' + state.folders.length + ' 个文件夹';
    var incomingCount = incoming.articles.length + ' 篇 · ' + incoming.folders.length + ' 个文件夹';
    var ok = await dialogConfirm({
      eyebrow: '导入状态',
      title: '用这份备份替换当前内容？',
      bodyHtml: '<p class="modal-desc">备份文件：<span class="file-chip">' + esc(file.name) + '</span></p>' +
        '<div class="compare-grid">' +
          '<div class="compare-item"><span>当前浏览器</span><strong>' + esc(currentCount) + '</strong></div>' +
          '<div class="compare-item is-import"><span>将导入的备份</span><strong>' + esc(incomingCount) + '</strong></div>' +
        '</div>' +
        '<p class="modal-desc" style="margin-bottom:0">导入后，当前的全部文章和文件夹会被这份备份替换。此操作无法在应用内撤销，建议先导出一份当前备份。</p>',
      confirmLabel: '导入并替换',
      cancelLabel: '取消',
      danger: true
    });
    if (!ok) return;

    incoming.revision = Math.max(state.revision || 0, incoming.revision || 0) + 1;
    incoming.updatedAt = nowIso();
    adoptIncomingState(incoming, null);
    localSyncedRevision = -1;
    fileSyncedRevision = -1;
    fileWriteError = null;
    updateSaveIndicator();
    await flushSave();
    showToast('已导入备份，共 ' + incoming.articles.length + ' 篇文章、' + incoming.folders.length + ' 个文件夹。', 'success', 3600);
  }

  /* ======================================================================
     7. 对话框与轻提示
     ====================================================================== */

  function showModal(options) {
    if (activeModal) activeModal.close(null);
    return new Promise(function (resolve) {
      var dialog = els.modal;
      var settled = false;
      var allowDismiss = options.dismissible !== false;
      var dismissValue = options.dismissValue !== undefined ? options.dismissValue : null;
      var ctrl = {
        close: function (value) {
          if (settled) return;
          settled = true;
          if (activeModal === ctrl) activeModal = null;
          try { if (dialog.open) dialog.close(); } catch (err) { /* 忽略 */ }
          resolve(value);
        }
      };
      activeModal = ctrl;
      dialog.className = 'modal' + (options.className ? ' ' + options.className : '');
      dialog.innerHTML = options.html;
      dialog.oncancel = function (e) {
        e.preventDefault();
        if (allowDismiss) ctrl.close(dismissValue);
      };
      dialog.onclick = function (e) {
        if (e.target === dialog && allowDismiss) ctrl.close(dismissValue);
      };
      try { dialog.showModal(); } catch (err) { /* 浏览器不支持时仍保留内容 */ }
      Array.prototype.forEach.call(dialog.querySelectorAll('[data-modal-close]'), function (btn) {
        btn.addEventListener('click', function () { ctrl.close(dismissValue); });
      });
      if (typeof options.onMount === 'function') options.onMount(ctrl, dialog);
    });
  }

  function dialogConfirm(options) {
    var bodyHtml = options.bodyHtml || ('<p class="modal-desc">' + esc(options.message || '') + '</p>');
    var noteHtml = options.note
      ? '<div class="modal-note' + (options.danger ? ' is-warning' : '') + '"><svg class="icon" aria-hidden="true"><use href="#i-info"></use></svg><span>' + esc(options.note) + '</span></div>'
      : '';
    var cancelHtml = options.hideCancel
      ? ''
      : '<button class="btn btn-ghost" type="button" data-modal-close>' + esc(options.cancelLabel || '取消') + '</button>';
    var confirmClass = options.danger && !options.hideCancel ? 'btn-danger' : 'btn-primary';
    return showModal({
      html: '<div class="modal-card" role="document">' +
        '<button class="modal-x" type="button" data-modal-close aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg></button>' +
        '<p class="modal-eyebrow">' + esc(options.eyebrow || '请确认') + '</p>' +
        '<h2 class="modal-title" id="modalTitle">' + esc(options.title || '') + '</h2>' +
        bodyHtml + noteHtml +
        '<div class="modal-actions">' + cancelHtml +
          '<button class="btn ' + confirmClass + '" type="button" data-act="confirm">' + esc(options.confirmLabel || '确定') + '</button>' +
        '</div>' +
      '</div>',
      dismissValue: false,
      onMount: function (ctrl, root) {
        var confirmBtn = root.querySelector('[data-act="confirm"]');
        confirmBtn.addEventListener('click', function () { ctrl.close(true); });
        if (!options.hideCancel && options.danger) {
          var cancelBtn = root.querySelector('.modal-actions [data-modal-close]');
          if (cancelBtn) cancelBtn.focus();
        } else {
          confirmBtn.focus();
        }
      }
    });
  }

  function dialogInput(options) {
    return showModal({
      html: '<form class="modal-card" id="modalForm" novalidate role="document">' +
        '<button class="modal-x" type="button" data-modal-close aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg></button>' +
        '<p class="modal-eyebrow">' + esc(options.eyebrow || '') + '</p>' +
        '<h2 class="modal-title" id="modalTitle">' + esc(options.title || '') + '</h2>' +
        (options.message ? '<p class="modal-desc">' + esc(options.message) + '</p>' : '') +
        '<label class="field-label" for="folderNameInput">' + esc(options.label || '名称') + '</label>' +
        '<input class="text-input" id="folderNameInput" name="name" type="text" maxlength="' + (options.maxlength || 24) + '" placeholder="' + esc(options.placeholder || '') + '" autocomplete="off" spellcheck="false">' +
        '<p class="field-error" id="modalFieldError" role="alert" hidden></p>' +
        '<div class="modal-actions">' +
          '<button class="btn btn-ghost" type="button" data-modal-close>' + esc(options.cancelLabel || '取消') + '</button>' +
          '<button class="btn btn-primary" type="submit">' + esc(options.confirmLabel || '保存') + '</button>' +
        '</div>' +
      '</form>',
      dismissValue: null,
      onMount: function (ctrl, root) {
        var form = root.querySelector('#modalForm');
        var input = root.querySelector('#folderNameInput');
        var error = root.querySelector('#modalFieldError');
        input.value = options.value || '';
        input.focus();
        input.select();
        input.addEventListener('input', function () {
          if (!error.hidden) { error.hidden = true; error.textContent = ''; }
        });
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var value = input.value.trim().replace(/\s+/g, ' ');
          var message = typeof options.validate === 'function' ? options.validate(value) : '';
          if (message) {
            error.textContent = message;
            error.hidden = false;
            input.focus();
            return;
          }
          ctrl.close(value);
        });
      }
    });
  }

  function dialogOnboarding(pathHint) {
    return showModal({
      html: '<div class="modal-card onboarding" role="document">' +
        '<button class="modal-x" type="button" data-modal-close aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg></button>' +
        '<div class="onboarding-hero">' +
          '<div class="onboarding-art"><img src="assets/icon.svg" width="80" height="80" alt=""></div>' +
          '<p class="modal-eyebrow">本地优先 · 无需账号 · 无需联网</p>' +
          '<h2 class="modal-title" id="modalTitle">让写下的每个字，<br>都稳稳落在本地。</h2>' +
          '<p class="modal-desc">拾简不会上传你的文稿。连接一次工作目录里的 JS 数据文件，之后每次停笔，内容都会自动写回这个文件。</p>' +
        '</div>' +
        '<div class="onboarding-body">' +
          '<div class="path-card">' +
            '<div class="path-card-info"><span>要连接的数据文件</span><code>' + esc(pathHint) + '</code></div>' +
            '<button class="path-copy-btn" id="copyDataPath" type="button" title="复制完整路径"><svg class="icon" aria-hidden="true"><use href="#i-copy"></use></svg><span>复制路径</span></button>' +
          '</div>' +
          '<ol class="onboarding-steps">' +
            '<li><span class="step-num">1</span><span>点击下方「选择数据文件」</span></li>' +
            '<li><span class="step-num">2</span><span>在文件窗口里选中 <code>writing-data.js</code>（可粘贴上方路径）</span></li>' +
            '<li><span class="step-num">3</span><span>浏览器询问时，选择「保存更改」或「允许」</span></li>' +
          '</ol>' +
          '<div class="modal-actions onboarding-actions">' +
            '<button class="btn btn-secondary" type="button" data-act="later">先在浏览器里写</button>' +
            '<button class="btn btn-primary" type="button" data-act="choose"><svg class="icon" aria-hidden="true"><use href="#i-folder"></use></svg><span>选择数据文件</span></button>' +
          '</div>' +
          '<p class="onboarding-footnote">自动写回文件需要桌面版 Edge 或 Chrome；其他浏览器仍可本地写作并导出 JS 备份。</p>' +
        '</div>' +
      '</div>',
      dismissValue: 'later',
      onMount: function (ctrl, root) {
        var copyBtn = root.querySelector('#copyDataPath');
        root.querySelector('[data-act="later"]').addEventListener('click', function () { ctrl.close('later'); });
        root.querySelector('[data-act="choose"]').addEventListener('click', function () { ctrl.close('choose'); });
        root.querySelector('[data-act="choose"]').focus();
        copyBtn.addEventListener('click', async function () {
          var label = copyBtn.querySelector('span');
          var ok = await copyText(pathHint);
          if (!copyBtn.isConnected) return;
          copyBtn.classList.toggle('is-copied', ok);
          if (label) label.textContent = ok ? '已复制' : '复制失败';
          if (!ok) showToast('复制失败，请在文件窗口里手动进入应用目录的 data 文件夹。', 'error');
        });
      }
    });
  }

  async function dialogFileConflict(currentState, pickedState, pickedName) {
    var cur = currentState.articles.length + ' 篇 · ' + currentState.folders.length + ' 个文件夹';
    var pick = pickedState.articles.length + ' 篇 · ' + pickedState.folders.length + ' 个文件夹';
    return showModal({
      html: '<div class="modal-card" role="document">' +
        '<button class="modal-x" type="button" data-modal-close aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg></button>' +
        '<p class="modal-eyebrow">连接数据文件</p>' +
        '<h2 class="modal-title" id="modalTitle">这个数据文件里已有文稿</h2>' +
        '<p class="modal-desc">所选的 <span class="file-chip">' + esc(pickedName || 'writing-data.js') + '</span> 和当前浏览器里的文稿都有内容，但彼此不同。请选择保留哪一边，另一边会被覆盖。</p>' +
        '<div class="compare-grid">' +
          '<div class="compare-item"><span>当前浏览器</span><strong>' + esc(cur) + '</strong></div>' +
          '<div class="compare-item is-import"><span>所选数据文件</span><strong>' + esc(pick) + '</strong></div>' +
        '</div>' +
        '<p class="modal-desc" style="margin-bottom:0">如果两边都有想留下的内容，请先取消并导出当前备份，再决定如何合并。</p>' +
        '<div class="modal-actions">' +
          '<button class="btn btn-ghost" type="button" data-modal-close>取消</button>' +
          '<button class="btn btn-secondary" type="button" data-act="overwrite">保留当前，覆盖文件</button>' +
          '<button class="btn btn-primary" type="button" data-act="load">载入文件文稿</button>' +
        '</div>' +
      '</div>',
      dismissValue: null,
      onMount: function (ctrl, root) {
        root.querySelector('[data-act="load"]').addEventListener('click', function () { ctrl.close('load'); });
        root.querySelector('[data-act="overwrite"]').addEventListener('click', function () { ctrl.close('overwrite'); });
        var cancel = root.querySelector('.modal-actions [data-modal-close]');
        if (cancel) cancel.focus();
      }
    });
  }

  async function openDataManager() {
    if (!state) return;
    var status = computeSaveStatus();
    var statusClass = 'disconnected';
    var title = '仅保存在浏览器';
    var desc = '还没有连接数据文件。浏览器缓存可以自动保存，但清理浏览器数据后可能丢失，建议连接工作目录里的 JS 文件并定期导出备份。';
    var primaryAction = 'connect';
    var primaryLabel = '连接数据文件';

    if (currentHandle && filePermission === 'granted') {
      if (fileReadError) {
        statusClass = 'error';
        title = '数据文件需要处理';
        desc = '无法读取 ' + fileName + '：' + fileReadError + '。自动写入已暂停，当前显示浏览器中的文稿。';
        primaryAction = 'repair';
        primaryLabel = '处理文件问题';
      } else if (fileWriteError) {
        statusClass = 'error';
        title = '本地文件写入遇到问题';
        desc = '写入 ' + fileName + ' 失败：' + friendlyError(fileWriteError) + '。最新内容已保存在浏览器，可以重试。';
        primaryAction = 'save';
        primaryLabel = '重试保存';
      } else {
        statusClass = 'connected';
        title = '本地自动保存已开启';
        desc = '修改会先存入浏览器缓存，再自动写回 ' + fileName + '。只需在首次打开时允许一次编辑权限。';
        primaryAction = 'save';
        primaryLabel = '立即保存一次';
      }
    } else if (currentHandle) {
      statusClass = 'error';
      title = filePermission === 'denied' ? '尚未获得文件权限' : '等待重新连接';
      desc = '找到上次连接的 ' + fileName + '。内容会先保存在浏览器里，恢复连接后可以重新读取并按较新的版本同步。';
      primaryAction = 'resume';
      primaryLabel = '恢复自动保存';
    } else if (localError) {
      statusClass = 'error';
      title = '浏览器缓存不可用';
      desc = '浏览器缓存写入失败。请连接本地数据文件，或立即导出备份，避免内容丢失。';
    }

    var autoState = !currentHandle ? '未连接' : (filePermission === 'granted' ? (fileReadError ? '已暂停' : (fileWriteError ? '写入失败' : '已开启')) : '需要重新授权');
    var cacheState = localError ? '不可用' : '已开启';
    var html = '<div class="modal-card" role="document">' +
      '<button class="modal-x" type="button" data-modal-close aria-label="关闭"><svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg></button>' +
      '<p class="modal-eyebrow">数据与备份</p>' +
      '<h2 class="modal-title" id="modalTitle">文稿安放在哪里</h2>' +
      '<div class="manager-status" data-state="' + statusClass + '">' +
        '<span class="data-dot" aria-hidden="true"></span>' +
        '<div class="manager-status-copy"><strong>' + esc(title) + '</strong><span>' + esc(desc) + '</span></div>' +
      '</div>' +
      '<dl class="detail-list">' +
        '<div class="detail-row"><dt>当前数据文件</dt><dd>' + (currentHandle ? '<span class="file-chip">' + esc(fileName) + '</span>' : '尚未连接') + '</dd></div>' +
        '<div class="detail-row"><dt>自动写入文件</dt><dd>' + esc(autoState) + '</dd></div>' +
        '<div class="detail-row"><dt>浏览器缓存</dt><dd>' + esc(cacheState) + '</dd></div>' +
        '<div class="detail-row"><dt>当前内容</dt><dd>' + state.articles.length + ' 篇文章 · ' + state.folders.length + ' 个文件夹</dd></div>' +
        '<div class="detail-row"><dt>最近更改</dt><dd>' + esc(formatDateTime(state.updatedAt)) + '</dd></div>' +
      '</dl>' +
      '<p class="manager-hint">应用目录里默认的数据文件是 <span class="file-chip">data/writing-data.js</span>，插入的图片按文章保存在旁边的 <span class="file-chip">data/images/&lt;文章ID&gt;/</span> 文件夹。导出备份会生成一个完整的 JS 文件；导入时会替换当前全部文章与文件夹。数据文件本身不会离开你的电脑。</p>' +
      '<div class="modal-actions">' +
        (currentHandle ? '<button class="btn btn-ghost" type="button" data-mgr="disconnect">断开连接</button><span class="spacer"></span>' : '') +
        (currentHandle ? '<button class="btn btn-secondary" type="button" data-mgr="change">更换数据文件</button>' : '') +
        '<button class="btn btn-primary" type="button" data-mgr="' + primaryAction + '">' + esc(primaryLabel) + '</button>' +
      '</div>' +
    '</div>';

    var action = await showModal({
      html: html,
      dismissValue: null,
      onMount: function (ctrl, root) {
        Array.prototype.forEach.call(root.querySelectorAll('[data-mgr]'), function (btn) {
          btn.addEventListener('click', function () { ctrl.close(btn.dataset.mgr); });
        });
        var primary = root.querySelector('.modal-actions .btn-primary');
        if (primary) primary.focus();
      }
    });

    if (action === 'connect' || action === 'change') {
      await connectDataFile();
    } else if (action === 'resume') {
      await resumeFileConnection();
    } else if (action === 'save') {
      await handleSaveRequest();
    } else if (action === 'repair') {
      await repairDataFile();
    } else if (action === 'disconnect') {
      await disconnectDataFile();
    }
    void status;
  }

  function showToast(message, type, duration) {
    var region = els.toastRegion;
    if (!region) return;
    region.innerHTML = '';
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    var toast = document.createElement('div');
    toast.className = 'toast' + (type === 'success' ? ' is-success' : (type === 'error' ? ' is-error' : ''));
    toast.textContent = message;
    region.appendChild(toast);
    var ms = duration || (type === 'error' ? 4300 : 2800);
    toastTimer = setTimeout(function () {
      toastTimer = null;
      if (!toast.isConnected) return;
      toast.classList.add('is-leaving');
      setTimeout(function () { if (toast.isConnected) toast.remove(); }, 230);
    }, ms);
  }

  function focusSearch() {
    if (activeModal) return;
    els.app.classList.remove('is-editing');
    closeSidebar();
    els.searchInput.focus();
    els.searchInput.select();
  }

  function openSidebar() {
    els.app.classList.add('sidebar-open');
    els.btnOpenSidebar.setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    els.app.classList.remove('sidebar-open');
    els.btnOpenSidebar.setAttribute('aria-expanded', 'false');
    closeFolderMenu();
  }

  /* ======================================================================
     8. 事件绑定与启动
     ====================================================================== */

  function bindEvents() {
    /* 全局按钮（文章列表和欢迎页里的新建 / 清空搜索） */
    document.addEventListener('click', function (e) {
      var actionBtn = e.target.closest ? e.target.closest('[data-action]') : null;
      if (actionBtn) {
        var action = actionBtn.dataset.action;
        if (action === 'new-article') { createArticle(); return; }
        if (action === 'clear-search') {
          clearSearchState();
          renderList({ reveal: true });
          els.searchInput.focus();
          return;
        }
      }
      if (!els.folderMenu.hidden && !els.folderMenu.contains(e.target) && !(e.target.closest && e.target.closest('[data-folder-menu]'))) {
        closeFolderMenu();
      }
    });

    /* 侧栏导航与文件夹列表 */
    els.sidebar.addEventListener('click', function (e) {
      var more = e.target.closest ? e.target.closest('[data-folder-menu]') : null;
      if (more) {
        e.preventDefault();
        e.stopPropagation();
        toggleFolderMenu(more.dataset.folderMenu, more);
        return;
      }
      var viewBtn = e.target.closest ? e.target.closest('[data-view]') : null;
      if (viewBtn && els.sidebar.contains(viewBtn)) {
        switchView(viewBtn.dataset.view, { fromUi: true });
      }
    });
    els.folderList.addEventListener('scroll', closeFolderMenu, true);
    els.folderMenu.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-folder-action]');
      if (!btn || !menuFolderId) return;
      e.stopPropagation();
      var id = menuFolderId;
      var action = btn.dataset.folderAction;
      closeFolderMenu();
      if (action === 'rename') renameFolder(id);
      else if (action === 'delete') deleteFolder(id);
    });
    els.folderMenu.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    if (els.imageResizeHandle) {
      els.imageResizeHandle.addEventListener('pointerdown', handleImageResizePointerDown);
    }
    document.addEventListener('pointerdown', function (e) {
      if (!selectedImage) return;
      if (e.target === els.imageResizeHandle) return;
      var img = e.target && e.target.closest ? e.target.closest('img') : null;
      if (img && els.editorBody.contains(img)) return;
      selectImage(null);
    }, true);
    document.addEventListener('pointerdown', function (e) {
      if (!immersive) return;
      if (els.editorToolbar && els.editorToolbar.contains(e.target)) return;
      window.setTimeout(updateFloatingToolbar, 0);
    }, true);
    els.editorScroll.addEventListener('scroll', function () {
      positionImageResizeHandle();
      if (immersive) updateFloatingToolbar();
    }, { passive: true });
    els.btnAddFolder.addEventListener('click', createFolder);
    els.btnNewSidebar.addEventListener('click', createArticle);
    els.btnOpenSidebar.addEventListener('click', openSidebar);
    els.sidebarClose.addEventListener('click', closeSidebar);
    els.sidebarScrim.addEventListener('click', closeSidebar);
    els.btnMobileBack.addEventListener('click', function () { els.app.classList.remove('is-editing'); });
    window.addEventListener('resize', function () {
      closeFolderMenu();
      if (window.innerWidth > 1120) els.app.classList.remove('sidebar-open');
      positionImageResizeHandle();
      if (immersive) updateFloatingToolbar();
    });

    /* 搜索 */
    els.searchInput.addEventListener('input', function () {
      searchQuery = els.searchInput.value;
      var has = searchQuery.length > 0;
      els.searchClear.hidden = !has;
      els.searchBox.classList.toggle('has-query', has);
      renderList({ reveal: false });
    });
    els.searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) {
        var list = getVisibleArticles();
        if (list.length) {
          e.preventDefault();
          selectArticle(list[0].id);
        }
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        if (els.searchInput.value) {
          clearSearchState();
          renderList({ reveal: true });
        }
      }
    });
    els.searchClear.addEventListener('click', function () {
      clearSearchState();
      renderList({ reveal: true });
      els.searchInput.focus();
    });

    /* 文章列表 */
    els.articleList.addEventListener('click', function (e) {
      var card = e.target.closest ? e.target.closest('.article-card') : null;
      if (card) selectArticle(card.dataset.articleId);
    });

    /* 数据与备份 */
    els.dataSummaryBtn.addEventListener('click', openDataManager);
    els.btnDataPrimary.addEventListener('click', async function () {
      var action = els.btnDataPrimary.dataset.dataAction;
      if (action === 'connect') await connectDataFile();
      else if (action === 'resume') await resumeFileConnection();
      else if (action === 'retry') await handleSaveRequest();
      else if (action === 'manage') await openDataManager();
    });
    els.btnExport.addEventListener('click', exportBackup);
    els.btnImport.addEventListener('click', function () {
      if (!state) return;
      els.importFileInput.value = '';
      els.importFileInput.click();
    });
    els.importFileInput.addEventListener('change', async function () {
      var file = els.importFileInput.files && els.importFileInput.files[0];
      els.importFileInput.value = '';
      if (file) await importBackupFile(file);
    });
    els.fileBannerBtn.addEventListener('click', async function () {
      var action = els.fileBannerBtn.dataset.fileAction;
      if (action === 'resume') await resumeFileConnection();
      else if (action === 'retry') await handleSaveRequest();
      else if (action === 'export') exportBackup();
      else if (action === 'manage') await openDataManager();
    });
    els.savePill.addEventListener('click', handleSaveRequest);

    /* 编辑器：标题、日期、文件夹、删除 */
    els.articleTitle.addEventListener('input', function () {
      if (!getCurrentArticle()) return;
      syncArticleFromEditor();
      refreshEditorIndicators();
      queueListRefresh();
    });
    els.articleTitle.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        placeCaretAtEnd();
      }
    });
    els.articleTitle.addEventListener('blur', function () {
      var article = getCurrentArticle();
      if (!article) return;
      var trimmed = els.articleTitle.value.trim();
      if (trimmed !== els.articleTitle.value) {
        els.articleTitle.value = trimmed;
        syncArticleFromEditor();
        refreshEditorIndicators();
        queueListRefresh();
      }
    });
    els.articleDate.addEventListener('change', function () {
      var article = getCurrentArticle();
      if (!article) return;
      var value = els.articleDate.value;
      if (!isValidDateKey(value)) {
        els.articleDate.value = article.date;
        return;
      }
      if (article.date === value) return;
      article.date = value;
      markDirty(article);
      renderList({ reveal: true });
    });
    els.articleFolder.addEventListener('change', function () {
      var article = getCurrentArticle();
      if (!article) return;
      var value = els.articleFolder.value;
      var newFolderId = value && folderById(value) ? value : null;
      if (article.folderId === newFolderId) return;
      article.folderId = newFolderId;
      markDirty(article);
      var view = getView();
      if (!searchActive()) {
        if ((view.type === 'folder' && view.folderId !== newFolderId) || (view.type === 'unfiled' && newFolderId)) {
          prefs.view = newFolderId ? 'folder:' + newFolderId : 'unfiled';
          savePrefs();
        }
      }
      renderSidebar();
      renderList({ reveal: true });
      els.articleFolder.blur();
    });
    els.btnDeleteArticle.addEventListener('click', deleteCurrentArticle);
    if (els.btnImmersive) {
      els.btnImmersive.addEventListener('click', function () { setImmersive(true); });
    }
    if (els.btnExitImmersive) {
      els.btnExitImmersive.addEventListener('click', function () { setImmersive(false); });
    }
    if (els.btnTheme) els.btnTheme.addEventListener('click', toggleTheme);
    if (els.btnThemeImmersive) els.btnThemeImmersive.addEventListener('click', toggleTheme);

    /* 富文本工具栏 */
    els.editorToolbar.addEventListener('mousedown', function (e) {
      if (e.target.closest && e.target.closest('button')) e.preventDefault();
    });
    els.btnUndo.addEventListener('click', function () { runFormatCommand('undo'); });
    els.btnRedo.addEventListener('click', function () { runFormatCommand('redo'); });
    els.btnBold.addEventListener('click', function () { runFormatCommand('bold'); });
    els.btnItalic.addEventListener('click', function () { runFormatCommand('italic'); });
    els.btnUnderline.addEventListener('click', function () { runFormatCommand('underline'); });
    els.btnStrike.addEventListener('click', function () { runFormatCommand('strikeThrough'); });
    els.btnAlignLeft.addEventListener('click', function () { runFormatCommand('justifyLeft'); });
    els.btnAlignCenter.addEventListener('click', function () { runFormatCommand('justifyCenter'); });
    els.btnAlignRight.addEventListener('click', function () { runFormatCommand('justifyRight'); });
    els.btnBulletList.addEventListener('click', function () { runFormatCommand('insertUnorderedList'); });
    els.btnNumberedList.addEventListener('click', function () { runFormatCommand('insertOrderedList'); });
    els.btnClearFormat.addEventListener('click', function () { runFormatCommand('removeFormat'); });
    els.btnInsertImage.addEventListener('click', async function () {
      if (!getCurrentArticle() || imageInsertBusy) return;
      captureSelectionFromDom();
      imageInsertBusy = true;
      var dir = null;
      try {
        dir = await ensureImageDirectory();
      } catch (err) {
        showToast('无法准备图片文件夹：' + friendlyError(err), 'error', 4600);
      } finally {
        imageInsertBusy = false;
      }
      if (!dir) return;
      pendingImageDir = dir;
      els.imageFileInput.value = '';
      els.imageFileInput.click();
    });
    els.imageFileInput.addEventListener('change', function () {
      var files = els.imageFileInput.files ? Array.prototype.slice.call(els.imageFileInput.files) : [];
      var dir = pendingImageDir;
      pendingImageDir = null;
      els.imageFileInput.value = '';
      if (files.length) insertImageFiles(files, dir);
    });

    els.blockFormat.addEventListener('change', function () {
      var tag = els.blockFormat.value;
      if (tag !== 'p' && tag !== 'h1' && tag !== 'h2' && tag !== 'h3' && tag !== 'blockquote') tag = 'p';
      restoreSelection();
      var ok = false;
      try {
        document.execCommand('styleWithCSS', false, true);
        ok = document.execCommand('formatBlock', false, '<' + tag + '>');
      } catch (err) { ok = false; }
      if (ok) afterEditorCommand();
      else { els.editorBody.focus({ preventScroll: true }); updateToolbarState(); }
    });
    els.fontFamily.addEventListener('change', function () {
      var family = els.fontFamily.value;
      if (FONT_VALUES.indexOf(family) === -1) family = 'Microsoft YaHei';
      runFormatCommand('fontName', family);
    });
    els.fontSize.addEventListener('change', function () {
      var size = els.fontSize.value;
      if (SIZE_VALUES.indexOf(size) === -1) size = '3';
      runFormatCommand('fontSize', size);
    });
    els.foreColorInput.addEventListener('change', function () {
      var color = safeHex(els.foreColorInput.value, DEFAULT_COLORS.fore);
      prefs.colors.fore = color;
      els.foreColorInput.value = color;
      els.foreColorBar.style.background = color;
      savePrefs();
      runFormatCommand('foreColor', color);
    });
    els.hiliteColorInput.addEventListener('change', function () {
      var color = safeHex(els.hiliteColorInput.value, DEFAULT_COLORS.hilite);
      prefs.colors.hilite = color;
      els.hiliteColorInput.value = color;
      els.hiliteColorBar.style.background = color;
      savePrefs();
      var ok = runFormatCommand('hiliteColor', color);
      if (!ok) runFormatCommand('backColor', color);
    });
    ['input', 'keyup', 'mouseup'].forEach(function (name) {
      document.addEventListener(name, function () {
        if (state && getCurrentArticle()) {
          scheduleToolbarUpdate();
          if (immersive) updateFloatingToolbar();
        }
      }, true);
    });
    document.addEventListener('selectionchange', function () {
      if (!state || !getCurrentArticle()) return;
      var range = getLiveEditorRange();
      if (range) {
        savedRange = range.cloneRange();
      }
      scheduleToolbarUpdate();
      if (immersive) updateFloatingToolbar();
    });

    /* 全局快捷键 */
    document.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && !e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        if (!activeModal) setImmersive(!immersive);
      } else if (mod && !e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        if (!activeModal) handleSaveRequest();
      } else if (mod && !e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        if (!activeModal) createArticle();
      } else if (mod && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        focusSearch();
      } else if (e.key === 'Escape') {
        if (activeModal) return;
        if (immersive) {
          e.preventDefault();
          setImmersive(false);
          return;
        }
        if (!els.folderMenu.hidden) { closeFolderMenu(); return; }
        if (els.app.classList.contains('sidebar-open')) closeSidebar();
      }
    });

    window.addEventListener('beforeunload', function (e) {
      if (!state) return;
      var pendingLocal = state.revision > localSyncedRevision || saveInProgress || !!saveTimer;
      var pendingFile = !!(currentHandle && filePermission === 'granted' && !fileReadError && state.revision > fileSyncedRevision);
      if (pendingLocal || pendingFile) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && state) {
        savePrefs();
        if (saveTimer || state.revision > localSyncedRevision || (currentHandle && filePermission === 'granted' && !fileReadError && state.revision > fileSyncedRevision)) {
          flushSave();
        }
      }
    });
  }

  async function init() {
    var rawPrefs = null;
    try { rawPrefs = await Persistence.readLocal('prefs'); } catch (err) { rawPrefs = null; }
    prefs = normalizePrefs(rawPrefs);
    applyTheme(prefs.theme);
    syncColorControls();

    var rawMirror = null;
    try { rawMirror = await Persistence.readLocal('mirror'); } catch (err) { rawMirror = null; }
    var mirrorState = null;
    if (rawMirror) {
      try { mirrorState = prepareState(rawMirror); } catch (err) { mirrorState = null; }
    }

    var seedState = null;
    var seedError = null;
    if (typeof window.FREEEEWRITING_DATA !== 'undefined') {
      try { seedState = prepareState(window.FREEEEWRITING_DATA); }
      catch (err) { seedError = err && err.message ? err.message : '数据文件格式不正确'; }
    }

    var candidate = null;
    var source = 'empty';
    if (mirrorState) { candidate = mirrorState; source = 'mirror'; }
    if (seedState && (!candidate || Persistence.compareRecency(seedState, candidate) > 0)) {
      candidate = seedState;
      source = 'seed';
    }

    try { currentHandle = await Persistence.getFileHandle(); } catch (err) { currentHandle = null; }
    if (currentHandle) {
      fileName = currentHandle.name || 'writing-data.js';
      try { filePermission = await Persistence.queryPermission(currentHandle); } catch (err) { filePermission = 'prompt'; }
      if (filePermission === 'granted') {
        try {
          var fileInfo = await Persistence.readFile(currentHandle);
          var fileState = prepareState(Persistence.parseDataFile(fileInfo.text));
          lastFileSavedAt = new Date(fileInfo.lastModified || Date.now());
          var cmp = candidate ? Persistence.compareRecency(fileState, candidate) : 1;
          if (!candidate || cmp > 0 || (cmp === 0 && !Persistence.sameContent(fileState, candidate))) {
            candidate = fileState;
            source = 'file';
            fileSyncedRevision = fileState.revision;
          } else if (cmp === 0 && Persistence.sameContent(fileState, candidate)) {
            fileSyncedRevision = fileState.revision;
          } else {
            fileSyncedRevision = -1;
          }
        } catch (err) {
          fileReadError = errorSentence(err);
        }
      }
    }

    state = candidate || Persistence.createEmptyState();
    state.articles.forEach(function (a) { a.content = Rich.sanitizeContent(a.content || ''); });

    if (mirrorState && mirrorState.revision === state.revision && Persistence.sameContent(mirrorState, state)) {
      localSyncedRevision = state.revision;
    } else {
      localSyncedRevision = -1;
    }
    if (fileReadError) fileSyncedRevision = -1;

    normalizeViewPreference();
    currentArticleId = null;
    reconcileSelection(prefs.lastArticleId || null);
    initialized = true;
    renderAll();
    updateSaveIndicator();

    await flushSave();
    scheduleImageCleanup(1200);

    if (source === 'seed' && seedState && mirrorState && Persistence.compareRecency(seedState, mirrorState) > 0) {
      // 外部更新过 data/writing-data.js 时，使用较新的内容并同步到浏览器缓存（已在上面的 flushSave 中完成）。
    }
    if (seedError && source === 'empty') {
      showToast('data/writing-data.js 无法载入：' + seedError, 'error', 5200);
    }

    if (!currentHandle && !prefs.onboardingSeen && Persistence.isFileApiSupported()) {
      var result = await dialogOnboarding(getDataPathHint());
      // 只有用户真正看完了引导（选择连接，或选择稍后）才记住；直接关闭窗口时下次仍会看到。
      prefs.onboardingSeen = true;
      savePrefs();
      if (result === 'choose') await connectDataFile();
    } else if (!currentHandle && !prefs.onboardingSeen && !Persistence.isFileApiSupported()) {
      prefs.onboardingSeen = true;
      savePrefs();
    }
  }

  bindEvents();
  init().catch(function (err) {
    console.error('[拾简] 启动失败', err);
    if (!state) {
      state = Persistence.createEmptyState();
      prefs = normalizePrefs(null);
      initialized = true;
      syncColorControls();
      normalizeViewPreference();
      currentArticleId = null;
      reconcileSelection(null);
      renderAll();
      updateSaveIndicator();
    }
    showToast('启动时遇到问题：' + friendlyError(err) + '。可以先导出备份或刷新页面重试。', 'error', 6000);
  });
})();
