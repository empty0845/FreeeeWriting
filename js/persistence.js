/* ==========================================================================
   拾简 · 数据与持久化
   --------------------------------------------------------------------------
   1. 浏览器内：用 IndexedDB 自动保存一份镜像（无法使用时退回 localStorage）。
   2. 本地文件：在桌面版 Edge / Chrome 中，通过 File System Access API
      让用户选择 data/writing-data.js；之后用文件句柄直接把当前状态写回该 JS。
   3. 备份：导出的 .js 与数据文件格式完全相同，导入时只解析 JSON，不执行脚本。
   ========================================================================== */
(function (global) {
  'use strict';

  var APP_ID = 'shijian';
  var SCHEMA_VERSION = 1;
  var DB_NAME = 'shijian-writing-local';
  var DB_STORE = 'records';
  var HANDLE_KEY = 'dataFileHandle';
  var DIR_HANDLE_KEY = 'dataDirHandle';
  var IMAGE_DIR_NAME = 'images';
  var LOCAL_PREFIX = 'shijian-writing-v1:';
  var MAX_FILE_BYTES = 30 * 1024 * 1024;
  var ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
  var DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  var FILE_HEADER = [
    '/*',
    ' * 拾简 · 本地文稿数据',
    ' * 这个文件由拾简自动维护，请尽量在应用里修改文稿。',
    ' * 它既是数据文件，也可以直接作为 JS 备份重新导入拾简。',
    ' */'
  ].join('\n');

  var dbPromise = null;

  /* ----------------------------- 小工具 ----------------------------- */

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function localDateKey(date) {
    var d = date instanceof Date ? date : new Date(date);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function makeId(prefix) {
    var bytes = new Uint8Array(5);
    try {
      if (global.crypto && global.crypto.getRandomValues) {
        global.crypto.getRandomValues(bytes);
      } else {
        throw new Error('no crypto');
      }
    } catch (err) {
      for (var i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    var tail = '';
    for (var j = 0; j < bytes.length; j++) {
      tail += bytes[j].toString(16).padStart(2, '0');
    }
    return prefix + '_' + Date.now().toString(36) + '_' + tail;
  }

  function isValidDateKey(value) {
    if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false;
    var parts = value.split('-').map(Number);
    var d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.getFullYear() === parts[0] && d.getMonth() === parts[1] - 1 && d.getDate() === parts[2];
  }

  function toIso(value) {
    if (typeof value !== 'string' && !(value instanceof Date)) return null;
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  }

  /* ----------------------------- IndexedDB ----------------------------- */

  function openDatabase() {
    if (!global.indexedDB) {
      return Promise.reject(new Error('IndexedDB 不可用'));
    }
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var request;
      try {
        request = global.indexedDB.open(DB_NAME, 1);
      } catch (err) {
        reject(err);
        return;
      }
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      request.onsuccess = function () {
        var db = request.result;
        db.onversionchange = function () {
          try { db.close(); } catch (err) { /* 忽略 */ }
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = function () {
        reject(request.error || new Error('无法打开浏览器本地存储'));
      };
      request.onblocked = function () {
        reject(new Error('浏览器本地存储暂时被占用'));
      };
    });
    dbPromise.then(null, function () { dbPromise = null; });
    return dbPromise;
  }

  function idbGet(key) {
    return openDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var request;
        try {
          request = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
        } catch (err) {
          reject(err);
          return;
        }
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error || new Error('读取本地缓存失败')); };
      });
    });
  }

  function idbSet(key, value) {
    return openDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try {
          tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).put(value, key);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('写入本地缓存失败')); };
        tx.onabort = function () { reject(tx.error || new Error('写入本地缓存被中止')); };
      });
    });
  }

  function idbDelete(key) {
    return openDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try {
          tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).delete(key);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('删除本地记录失败')); };
        tx.onabort = function () { reject(tx.error || new Error('删除本地记录被中止')); };
      });
    });
  }

  /* ----------------------------- localStorage 降级 ----------------------------- */

  function lsGet(key) {
    try {
      var raw = global.localStorage.getItem(LOCAL_PREFIX + key);
      return raw === null ? undefined : JSON.parse(raw);
    } catch (err) {
      return undefined;
    }
  }

  function lsSet(key, value) {
    try {
      global.localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function lsRemove(key) {
    try { global.localStorage.removeItem(LOCAL_PREFIX + key); } catch (err) { /* 忽略 */ }
  }

  /* 普通记录（本地镜像、界面偏好）优先写 IndexedDB；不可用时退回 localStorage。 */
  async function readLocal(key) {
    try {
      var value = await idbGet(key);
      if (value !== undefined) return value;
    } catch (err) { /* 尝试降级 */ }
    return lsGet(key);
  }

  async function writeLocal(key, value) {
    try {
      await idbSet(key, value);
      lsRemove(key);
      return true;
    } catch (err) {
      return lsSet(key, value);
    }
  }

  async function removeLocal(key) {
    try { await idbDelete(key); } catch (err) { /* 忽略 */ }
    lsRemove(key);
  }

  /* ----------------------------- 文件句柄 ----------------------------- */

  async function getFileHandle() {
    try {
      var handle = await idbGet(HANDLE_KEY);
      if (handle && typeof handle.getFile === 'function' && typeof handle.createWritable === 'function') {
        return handle;
      }
    } catch (err) { /* 忽略损坏的记录 */ }
    return null;
  }

  async function rememberFileHandle(handle) {
    try {
      await idbSet(HANDLE_KEY, handle);
      return true;
    } catch (err) {
      return false;
    }
  }

  async function forgetFileHandle() {
    try { await idbDelete(HANDLE_KEY); } catch (err) { /* 忽略 */ }
    lsRemove(HANDLE_KEY);
  }

  /* 图片保存在数据文件旁的 images 子文件夹，需要记住数据所在文件夹的句柄。 */

  async function getDirHandle() {
    try {
      var handle = await idbGet(DIR_HANDLE_KEY);
      if (handle && typeof handle.getDirectoryHandle === 'function' && typeof handle.getFileHandle === 'function') {
        return handle;
      }
    } catch (err) { /* 忽略损坏的记录 */ }
    return null;
  }

  async function rememberDirHandle(handle) {
    try {
      await idbSet(DIR_HANDLE_KEY, handle);
      return true;
    } catch (err) {
      return false;
    }
  }

  async function forgetDirHandle() {
    try { await idbDelete(DIR_HANDLE_KEY); } catch (err) { /* 忽略 */ }
    lsRemove(DIR_HANDLE_KEY);
  }

  function isFileApiSupported() {
    return typeof global.showOpenFilePicker === 'function';
  }

  function isDirectoryApiSupported() {
    return typeof global.showDirectoryPicker === 'function';
  }

  async function chooseDataDirectory() {
    if (!isDirectoryApiSupported()) {
      throw new Error('当前浏览器不支持选择本地文件夹，请使用桌面版 Edge 或 Chrome。');
    }
    return global.showDirectoryPicker({
      id: 'shijian-data-folder',
      mode: 'readwrite'
    });
  }

  async function queryDirPermission(handle) {
    if (!handle || typeof handle.queryPermission !== 'function') return 'none';
    try {
      return (await handle.queryPermission({ mode: 'readwrite' })) || 'prompt';
    } catch (err) {
      return 'prompt';
    }
  }

  async function requestDirPermission(handle) {
    if (!handle) return 'none';
    try {
      if (typeof handle.requestPermission === 'function') {
        return (await handle.requestPermission({ mode: 'readwrite' })) || 'prompt';
      }
      return await queryDirPermission(handle);
    } catch (err) {
      return 'prompt';
    }
  }

  async function directoryHasFile(dirHandle, name) {
    if (!dirHandle || !name) return false;
    try {
      await dirHandle.getFileHandle(name);
      return true;
    } catch (err) {
      return false;
    }
  }

  async function directoryContainsSameFile(dirHandle, name, fileHandle) {
    if (!dirHandle || !name || !fileHandle) return false;
    try {
      var found = await dirHandle.getFileHandle(name);
      if (typeof found.isSameEntry === 'function' && typeof fileHandle.isSameEntry === 'function') {
        return await found.isSameEntry(fileHandle);
      }
      return true;
    } catch (err) {
      return false;
    }
  }

  /* 图片按文章分文件夹存放：data/images/<文章ID>/图片文件。 */

  function isValidImageFolderName(name) {
    return typeof name === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(name);
  }

  async function getImagesDirectory(dirHandle, create) {
    if (!dirHandle) return null;
    if (create) return dirHandle.getDirectoryHandle(IMAGE_DIR_NAME, { create: true });
    try {
      return await dirHandle.getDirectoryHandle(IMAGE_DIR_NAME, { create: false });
    } catch (err) {
      return null;
    }
  }

  async function writeImageFileAt(dirHandle, folderName, fileName, blob) {
    if (folderName && !isValidImageFolderName(folderName)) {
      throw new Error('图片文件夹名称不正确。');
    }
    var imagesDir = await getImagesDirectory(dirHandle, true);
    var targetDir = folderName ? await imagesDir.getDirectoryHandle(folderName, { create: true }) : imagesDir;
    var handle = await targetDir.getFileHandle(fileName, { create: true });
    var writable = await handle.createWritable();
    try {
      await writable.write(blob);
      await writable.close();
    } catch (err) {
      try { await writable.abort(); } catch (abortErr) { /* 忽略 */ }
      throw err;
    }
  }

  async function writeImageFile(dirHandle, articleId, fileName, blob) {
    if (!isValidImageFolderName(articleId)) {
      throw new Error('文章编号无效，无法保存图片。');
    }
    return writeImageFileAt(dirHandle, articleId, fileName, blob);
  }

  async function readImageFile(dirHandle, folderName, fileName) {
    var imagesDir = await getImagesDirectory(dirHandle, false);
    if (!imagesDir) throw new Error('找不到 images 文件夹');
    var folder = imagesDir;
    if (folderName) {
      if (!isValidImageFolderName(folderName)) throw new Error('图片文件夹名称不正确。');
      folder = await imagesDir.getDirectoryHandle(folderName, { create: false });
    }
    var handle = await folder.getFileHandle(fileName, { create: false });
    return handle.getFile();
  }

  async function listImagesTree(dirHandle) {
    var imagesDir = await getImagesDirectory(dirHandle, false);
    if (!imagesDir) return { files: [], folders: [] };
    var files = [];
    var folders = [];
    var entries = imagesDir.entries();
    var step = await entries.next();
    while (!step.done) {
      var name = step.value[0];
      var handle = step.value[1];
      if (handle && handle.kind === 'file') {
        files.push(name);
      } else if (handle && handle.kind === 'directory') {
        var folderFiles = [];
        var subEntries = handle.entries();
        var subStep = await subEntries.next();
        while (!subStep.done) {
          var subHandle = subStep.value[1];
          if (subHandle && subHandle.kind === 'file') folderFiles.push(subStep.value[0]);
          subStep = await subEntries.next();
        }
        folders.push({ name: name, files: folderFiles });
      }
      step = await entries.next();
    }
    return { files: files, folders: folders };
  }

  async function removeImageFile(dirHandle, folderName, fileName) {
    var imagesDir = await getImagesDirectory(dirHandle, false);
    if (!imagesDir) return false;
    try {
      if (folderName) {
        if (!isValidImageFolderName(folderName)) return false;
        var folder = await imagesDir.getDirectoryHandle(folderName, { create: false });
        await folder.removeEntry(fileName);
      } else {
        await imagesDir.removeEntry(fileName);
      }
      return true;
    } catch (err) {
      return false;
    }
  }

  async function removeImageFolder(dirHandle, folderName) {
    if (!isValidImageFolderName(folderName)) return false;
    var imagesDir = await getImagesDirectory(dirHandle, false);
    if (!imagesDir) return false;
    try {
      await imagesDir.removeEntry(folderName, { recursive: true });
      return true;
    } catch (err) {
      return false;
    }
  }

  async function chooseDataFile() {
    if (!isFileApiSupported()) {
      throw new Error('当前浏览器不支持直接写入本地文件，请使用桌面版 Edge 或 Chrome。');
    }
    var handles = await global.showOpenFilePicker({
      id: 'shijian-data-file',
      multiple: false,
      types: [
        {
          description: '拾简数据文件（*.js）',
          accept: { 'text/javascript': ['.js'] }
        }
      ]
    });
    return handles && handles[0] ? handles[0] : null;
  }

  async function queryPermission(handle) {
    if (!handle || typeof handle.queryPermission !== 'function') return 'none';
    try {
      return (await handle.queryPermission({ mode: 'readwrite' })) || 'prompt';
    } catch (err) {
      return 'prompt';
    }
  }

  async function requestPermission(handle) {
    if (!handle) return 'none';
    try {
      if (typeof handle.requestPermission === 'function') {
        return (await handle.requestPermission({ mode: 'readwrite' })) || 'prompt';
      }
      return await queryPermission(handle);
    } catch (err) {
      return 'prompt';
    }
  }

  async function readFile(handle) {
    var file = await handle.getFile();
    if (file.size > MAX_FILE_BYTES) {
      throw new Error('数据文件超过 30 MB，无法载入。');
    }
    return {
      text: await file.text(),
      name: file.name,
      size: file.size,
      lastModified: file.lastModified
    };
  }

  async function writeFile(handle, text) {
    var writable = await handle.createWritable();
    try {
      await writable.write(text);
      await writable.close();
    } catch (err) {
      try { await writable.abort(); } catch (abortErr) { /* 忽略 */ }
      throw err;
    }
  }

  /* ----------------------------- 数据校验与规范化 ----------------------------- */

  function createEmptyState(now) {
    var d = now instanceof Date ? now : new Date();
    return {
      app: APP_ID,
      version: SCHEMA_VERSION,
      revision: 0,
      updatedAt: d.toISOString(),
      folders: [],
      articles: []
    };
  }

  function normalizeState(raw, now) {
    var d = now instanceof Date ? now : new Date();
    var nowIso = d.toISOString();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('数据格式不正确，需要是一个对象。');
    }
    if (raw.app !== APP_ID) {
      throw new Error('这不是拾简的数据文件。请选择由拾简导出的 .js 备份，或应用目录里的 data/writing-data.js。');
    }
    if (raw.version !== undefined && Number(raw.version) > SCHEMA_VERSION) {
      throw new Error('这份备份来自更新版本的拾简，请更新应用后再打开。');
    }
    if (!Array.isArray(raw.folders) || !Array.isArray(raw.articles)) {
      throw new Error('数据文件缺少文章或文件夹列表，可能不完整。');
    }

    var usedFolderIds = Object.create(null);
    var folders = [];
    raw.folders.forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var name = typeof item.name === 'string' ? item.name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
      if (!name) return;
      var id = typeof item.id === 'string' && ID_PATTERN.test(item.id) && !usedFolderIds[item.id]
        ? item.id
        : makeId('f');
      while (usedFolderIds[id]) id = makeId('f');
      usedFolderIds[id] = true;
      folders.push({
        id: id,
        name: name,
        createdAt: toIso(item.createdAt) || nowIso
      });
    });

    var usedArticleIds = Object.create(null);
    var articles = [];
    raw.articles.forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var id = typeof item.id === 'string' && ID_PATTERN.test(item.id) && !usedArticleIds[item.id]
        ? item.id
        : makeId('a');
      while (usedArticleIds[id]) id = makeId('a');
      usedArticleIds[id] = true;
      var createdAt = toIso(item.createdAt) || nowIso;
      var updatedAt = toIso(item.updatedAt) || createdAt;
      var dateKey = isValidDateKey(item.date) ? item.date : localDateKey(new Date(createdAt));
      articles.push({
        id: id,
        title: typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '',
        content: typeof item.content === 'string' ? item.content : '',
        folderId: typeof item.folderId === 'string' && usedFolderIds[item.folderId] ? item.folderId : null,
        date: dateKey,
        createdAt: createdAt,
        updatedAt: updatedAt
      });
    });

    var revision = Number(raw.revision);
    return {
      app: APP_ID,
      version: SCHEMA_VERSION,
      revision: Number.isFinite(revision) ? Math.max(0, Math.floor(revision)) : 0,
      updatedAt: toIso(raw.updatedAt) || nowIso,
      folders: folders,
      articles: articles
    };
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function hasContent(state) {
    return !!state && ((state.articles && state.articles.length > 0) || (state.folders && state.folders.length > 0));
  }

  function sameContent(a, b) {
    if (!a || !b) return false;
    return JSON.stringify({ folders: a.folders || [], articles: a.articles || [] }) ===
      JSON.stringify({ folders: b.folders || [], articles: b.articles || [] });
  }

  /* 正数表示 a 比 b 新；先比较 revision，再比较时间。 */
  function compareRecency(a, b) {
    if (!a && !b) return 0;
    if (!a) return -1;
    if (!b) return 1;
    var ra = Number(a.revision) || 0;
    var rb = Number(b.revision) || 0;
    if (ra !== rb) return ra - rb;
    var ta = Date.parse(a.updatedAt) || 0;
    var tb = Date.parse(b.updatedAt) || 0;
    if (ta !== tb) return ta - tb;
    return 0;
  }

  /* ----------------------------- 与 JS 数据文件互转 ----------------------------- */

  function serializeState(state) {
    var exportedAt = new Date().toISOString();
    var snapshot = {
      app: APP_ID,
      version: SCHEMA_VERSION,
      exportedAt: exportedAt,
      updatedAt: state.updatedAt,
      revision: state.revision,
      folders: state.folders,
      articles: state.articles
    };
    var json = JSON.stringify(snapshot, null, 2)
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    return FILE_HEADER + '\nwindow.FREEEEWRITING_DATA = ' + json + ';\n';
  }

  /*
   * 只把赋值号右侧的 JSON 对象截出来做 JSON.parse，绝不执行导入文件里的脚本。
   * 支持拾简导出的 JS 文件与纯 JSON。JSON 字符串里的括号、引号会正确跳过。
   */
  function parseDataFile(text) {
    if (typeof text !== 'string') throw new Error('无法读取文件内容。');
    var src = text.replace(/^\uFEFF/, '').trim();
    if (!src) throw new Error('这个文件是空的，还不是拾简的数据文件。');
    var rawText;
    if (src.charAt(0) === '{') {
      rawText = src;
    } else {
      var marker = /window\.FREEEEWRITING_DATA\s*=\s*/.exec(src);
      if (!marker) {
        throw new Error('没有找到拾简数据。请选择由拾简导出的 .js 备份，或应用目录中的 data/writing-data.js。');
      }
      var i = marker.index + marker[0].length;
      while (i < src.length && /\s/.test(src.charAt(i))) i++;
      if (src.charAt(i) !== '{') {
        throw new Error('数据文件格式不正确：赋值号后面应当是一个数据对象。');
      }
      var start = i;
      var depth = 0;
      var inString = false;
      var escaped = false;
      var end = -1;
      for (; i < src.length; i++) {
        var ch = src.charAt(i);
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') { inString = true; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) { end = i; break; }
        }
      }
      if (end < 0) throw new Error('数据文件不完整，找不到数据对象的结尾。');
      rawText = src.slice(start, end + 1);
    }

    var raw;
    try {
      raw = JSON.parse(rawText);
    } catch (err) {
      throw new Error('数据文件无法解析，可能已被改动或损坏。');
    }
    return normalizeState(raw);
  }

  global.ShijianPersistence = Object.freeze({
    APP_ID: APP_ID,
    SCHEMA_VERSION: SCHEMA_VERSION,
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    IMAGE_DIR_NAME: IMAGE_DIR_NAME,
    localDateKey: localDateKey,
    makeId: makeId,
    readLocal: readLocal,
    writeLocal: writeLocal,
    removeLocal: removeLocal,
    getFileHandle: getFileHandle,
    rememberFileHandle: rememberFileHandle,
    forgetFileHandle: forgetFileHandle,
    getDirHandle: getDirHandle,
    rememberDirHandle: rememberDirHandle,
    forgetDirHandle: forgetDirHandle,
    isFileApiSupported: isFileApiSupported,
    isDirectoryApiSupported: isDirectoryApiSupported,
    chooseDataDirectory: chooseDataDirectory,
    queryDirPermission: queryDirPermission,
    requestDirPermission: requestDirPermission,
    directoryHasFile: directoryHasFile,
    directoryContainsSameFile: directoryContainsSameFile,
    writeImageFile: writeImageFile,
    writeImageFileAt: writeImageFileAt,
    readImageFile: readImageFile,
    listImagesTree: listImagesTree,
    removeImageFile: removeImageFile,
    removeImageFolder: removeImageFolder,
    chooseDataFile: chooseDataFile,
    queryPermission: queryPermission,
    requestPermission: requestPermission,
    readFile: readFile,
    writeFile: writeFile,
    createEmptyState: createEmptyState,
    normalizeState: normalizeState,
    cloneState: cloneState,
    hasContent: hasContent,
    sameContent: sameContent,
    compareRecency: compareRecency,
    serializeState: serializeState,
    parseDataFile: parseDataFile
  });
})(window);
