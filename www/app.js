(() => {
  const recBtn = document.getElementById('recBtn');
  const timerEl = document.getElementById('timer');
  const hintEl = document.getElementById('hint');
  const listEl = document.getElementById('list');
  const countEl = document.getElementById('count');
  const player = document.getElementById('player');

  const DB_NAME = 'voice-memo-db';
  const STORE = 'recordings';
  let db;

  let mediaRecorder = null;
  let chunks = [];
  let stream = null;
  let isRecording = false;
  let startedAt = 0;
  let timerHandle = null;
  let playingId = null;
  let playingBtn = null;

  // ---------- IndexedDB ----------
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) {
          const store = d.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          store.createIndex('createdAt', 'createdAt');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function addRecording(blob, duration) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const createdAt = Date.now();
      const req = store.add({ blob, duration, createdAt });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function getAllRecordings() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = req.result.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  function deleteRecording(id) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  // ---------- Helpers ----------
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function fmtDate(ts) {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function pickMimeType() {
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    for (const c of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c)) {
        return c;
      }
    }
    return '';
  }

  // ---------- Recording ----------
  async function startRecording() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      hintEl.textContent = '마이크 권한이 필요합니다';
      return;
    }

    const mimeType = pickMimeType();
    chunks = [];
    try {
      mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch (err) {
      mediaRecorder = new MediaRecorder(stream);
    }

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      const duration = (Date.now() - startedAt) / 1000;
      const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' });
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
      if (blob.size > 0 && duration >= 0.3) {
        await addRecording(blob, duration);
        await renderList();
      }
    };

    mediaRecorder.start();
    isRecording = true;
    startedAt = Date.now();
    recBtn.classList.add('recording');
    hintEl.textContent = '녹음 중 · 눌러서 정지';
    tickTimer();
    timerHandle = setInterval(tickTimer, 1000);
  }

  function stopRecording() {
    if (!mediaRecorder) return;
    isRecording = false;
    recBtn.classList.remove('recording');
    hintEl.textContent = '버튼을 눌러 녹음을 시작하세요';
    clearInterval(timerHandle);
    timerHandle = null;
    mediaRecorder.stop();
    timerEl.textContent = '00:00';
  }

  function tickTimer() {
    const elapsed = (Date.now() - startedAt) / 1000;
    timerEl.textContent = fmtTime(elapsed);
  }

  recBtn.addEventListener('click', () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  });

  // ---------- List rendering ----------
  async function renderList() {
    const items = await getAllRecordings();
    countEl.textContent = items.length;
    listEl.innerHTML = '';

    items.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'item';

      const playBtn = document.createElement('button');
      playBtn.className = 'item-play';
      playBtn.textContent = '▶';
      playBtn.addEventListener('click', () => togglePlay(item, playBtn));

      const info = document.createElement('div');
      info.className = 'item-info';
      const name = document.createElement('div');
      name.className = 'item-name';
      name.textContent = fmtDate(item.createdAt);
      const meta = document.createElement('div');
      meta.className = 'item-meta';
      meta.textContent = fmtTime(item.duration);
      info.appendChild(name);
      info.appendChild(meta);

      const delBtn = document.createElement('button');
      delBtn.className = 'item-del';
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (playingId === item.id) {
          player.pause();
          player.src = '';
          playingId = null;
        }
        await deleteRecording(item.id);
        renderList();
      });

      li.appendChild(playBtn);
      li.appendChild(info);
      li.appendChild(delBtn);
      listEl.appendChild(li);
    });
  }

  function togglePlay(item, btn) {
    if (playingId === item.id) {
      player.pause();
      player.currentTime = 0;
      playingId = null;
      btn.textContent = '▶';
      btn.classList.remove('playing');
      return;
    }

    if (playingBtn) {
      playingBtn.textContent = '▶';
      playingBtn.classList.remove('playing');
    }

    const url = URL.createObjectURL(item.blob);
    player.src = url;
    player.play();
    playingId = item.id;
    playingBtn = btn;
    btn.textContent = '❚❚';
    btn.classList.add('playing');

    player.onended = () => {
      btn.textContent = '▶';
      btn.classList.remove('playing');
      playingId = null;
      URL.revokeObjectURL(url);
    };
  }

  // ---------- Init ----------
  (async function init() {
    db = await openDB();
    await renderList();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  })();
})();
