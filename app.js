/**
 * アラームアプリ - メインロジック
 * - アラームの追加・削除・トグル
 * - 毎秒の時刻チェックとカウントダウン表示
 * - Web Notifications API による通知
 * - Web Audio API によるアラーム音生成
 * - localStorage による永続化
 */

// ===== DOM References =====
const currentTimeEl = document.getElementById('currentTime');
const currentDateEl = document.getElementById('currentDate');
const alarmTimeInput = document.getElementById('alarmTimeInput');
const alarmLabelInput = document.getElementById('alarmLabelInput');
const addAlarmBtn = document.getElementById('addAlarmBtn');
const alarmListEl = document.getElementById('alarmList');
const emptyState = document.getElementById('emptyState');
const notificationBanner = document.getElementById('notificationBanner');
const enableNotifBtn = document.getElementById('enableNotifBtn');
const alarmOverlay = document.getElementById('alarmOverlay');
const alarmModalTime = document.getElementById('alarmModalTime');
const alarmModalLabel = document.getElementById('alarmModalLabel');
const dismissAlarmBtn = document.getElementById('dismissAlarmBtn');

// ===== State =====
let alarms = JSON.parse(localStorage.getItem('alarms') || '[]');
let audioCtx = null;
let alarmOscillator = null;
let alarmGain = null;
let isRinging = false;

// ===== Initialization =====
function init() {
  setDefaultTime();
  renderAlarms();
  updateClock();
  setInterval(tick, 1000);
  checkNotificationPermission();
  
  addAlarmBtn.addEventListener('click', addAlarm);
  enableNotifBtn.addEventListener('click', requestNotificationPermission);
  dismissAlarmBtn.addEventListener('click', dismissAlarm);

  // フォームのEnterキー対応
  alarmLabelInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addAlarm();
  });

  // Service Worker 登録
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// ===== Clock & Tick =====
function updateClock() {
  const now = new Date();
  currentTimeEl.textContent = now.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  
  const options = { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' };
  currentDateEl.textContent = now.toLocaleDateString('ja-JP', options);
}

function tick() {
  updateClock();
  checkAlarms();
  updateCountdowns();
}

function setDefaultTime() {
  const now = new Date();
  now.setMinutes(now.getMinutes() + 5);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  alarmTimeInput.value = `${hh}:${mm}`;
}

// ===== Alarm CRUD =====
function addAlarm() {
  const timeVal = alarmTimeInput.value;
  if (!timeVal) {
    shakeElement(alarmTimeInput);
    return;
  }
  
  const alarm = {
    id: Date.now().toString(),
    time: timeVal,
    label: alarmLabelInput.value.trim() || '',
    enabled: true,
    fired: false
  };
  
  alarms.push(alarm);
  alarms.sort((a, b) => a.time.localeCompare(b.time));
  saveAlarms();
  renderAlarms();
  
  // Reset form
  alarmLabelInput.value = '';
  setDefaultTime();
}

function deleteAlarm(id) {
  alarms = alarms.filter(a => a.id !== id);
  saveAlarms();
  renderAlarms();
}

function toggleAlarm(id) {
  const alarm = alarms.find(a => a.id === id);
  if (alarm) {
    alarm.enabled = !alarm.enabled;
    // 再有効化時にfiredをリセット（次の日にもう一度鳴るようにする）
    if (alarm.enabled) alarm.fired = false;
    saveAlarms();
    renderAlarms();
  }
}

function saveAlarms() {
  localStorage.setItem('alarms', JSON.stringify(alarms));
}

// ===== Render =====
function renderAlarms() {
  const activeAlarms = alarms;
  
  if (activeAlarms.length === 0) {
    alarmListEl.innerHTML = '';
    alarmListEl.appendChild(createEmptyState());
    return;
  }
  
  alarmListEl.innerHTML = '';
  activeAlarms.forEach(alarm => {
    alarmListEl.appendChild(createAlarmItem(alarm));
  });
}

function createEmptyState() {
  const div = document.createElement('div');
  div.className = 'empty-state';
  div.innerHTML = `
    <div class="empty-icon">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
        <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
      </svg>
    </div>
    <p>アラームがありません</p>
    <p class="empty-sub">上のフォームからアラームを追加してください</p>
  `;
  return div;
}

function createAlarmItem(alarm) {
  const div = document.createElement('div');
  div.className = `alarm-item${alarm.enabled ? '' : ' off'}`;
  div.dataset.id = alarm.id;
  
  const countdown = alarm.enabled ? getCountdownText(alarm.time) : '';
  
  div.innerHTML = `
    <div class="alarm-item-info">
      <div class="alarm-item-time">${alarm.time}</div>
      ${alarm.label ? `<div class="alarm-item-label">${escapeHtml(alarm.label)}</div>` : ''}
      ${countdown ? `<div class="alarm-item-countdown">${countdown}</div>` : ''}
    </div>
    <label class="toggle-switch">
      <input type="checkbox" ${alarm.enabled ? 'checked' : ''}>
      <span class="toggle-slider"></span>
    </label>
    <button class="delete-btn" aria-label="削除">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <polyline points="3 6 5 6 21 6"></polyline>
        <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"></path>
        <path d="M10 11v6"></path>
        <path d="M14 11v6"></path>
      </svg>
    </button>
  `;
  
  // Events
  div.querySelector('.toggle-switch input').addEventListener('change', () => toggleAlarm(alarm.id));
  div.querySelector('.delete-btn').addEventListener('click', () => deleteAlarm(alarm.id));
  
  return div;
}

// ===== Countdown =====
function getCountdownText(timeStr) {
  const now = new Date();
  const [h, m] = timeStr.split(':').map(Number);
  
  const target = new Date();
  target.setHours(h, m, 0, 0);
  
  // アラームが過去の場合は翌日として計算
  if (target <= now) {
    target.setDate(target.getDate() + 1);
  }
  
  const diffMs = target - now;
  const totalMin = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  
  if (hours > 0) {
    return `あと ${hours}時間${mins}分`;
  }
  return `あと ${mins}分`;
}

function updateCountdowns() {
  document.querySelectorAll('.alarm-item').forEach(item => {
    const id = item.dataset.id;
    const alarm = alarms.find(a => a.id === id);
    if (!alarm || !alarm.enabled) return;
    
    const countdownEl = item.querySelector('.alarm-item-countdown');
    if (countdownEl) {
      countdownEl.textContent = getCountdownText(alarm.time);
    }
  });
}

// ===== Alarm Check =====
function checkAlarms() {
  if (isRinging) return;
  
  const now = new Date();
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  
  for (const alarm of alarms) {
    if (alarm.enabled && !alarm.fired && alarm.time === currentTime) {
      fireAlarm(alarm);
      break;
    }
  }
}

function fireAlarm(alarm) {
  alarm.fired = true;
  saveAlarms();
  isRinging = true;
  
  // Show overlay
  alarmModalTime.textContent = alarm.time;
  alarmModalLabel.textContent = alarm.label || '';
  alarmOverlay.classList.add('active');
  
  // Play sound
  startAlarmSound();
  
  // Send notification
  sendNotification(alarm);
}

function dismissAlarm() {
  isRinging = false;
  alarmOverlay.classList.remove('active');
  stopAlarmSound();
  
  // 午前0時にfiredフラグをリセット（翌日のため）
  // ここでは単純にリセットしてアラームを無効にする
  renderAlarms();
}

// ===== Audio =====
function getAudioContext() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  return audioCtx;
}

function startAlarmSound() {
  try {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    
    alarmGain = ctx.createGain();
    alarmGain.gain.value = 0.3;
    alarmGain.connect(ctx.destination);
    
    // 繰り返しベル音を生成
    playAlarmPattern(ctx);
  } catch (e) {
    console.warn('Audio not available:', e);
  }
}

function playAlarmPattern(ctx) {
  if (!isRinging) return;
  
  const now = ctx.currentTime;
  
  // ベル音パターン: 2つの周波数を交互に鳴らす
  const frequencies = [880, 1100];
  
  frequencies.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.type = 'sine';
    osc.frequency.value = freq;
    
    const startTime = now + i * 0.15;
    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(0.25, startTime + 0.02);
    gain.gain.linearRampToValueAtTime(0, startTime + 0.12);
    
    osc.connect(gain);
    gain.connect(alarmGain);
    
    osc.start(startTime);
    osc.stop(startTime + 0.15);
  });
  
  // 0.8秒後にパターンを繰り返す
  setTimeout(() => playAlarmPattern(ctx), 800);
}

function stopAlarmSound() {
  if (alarmGain) {
    try {
      alarmGain.disconnect();
    } catch (e) {}
    alarmGain = null;
  }
}

// ===== Notifications =====
function checkNotificationPermission() {
  if (!('Notification' in window)) {
    notificationBanner.style.display = 'none';
    return;
  }
  
  if (Notification.permission === 'default') {
    notificationBanner.style.display = 'block';
  } else {
    notificationBanner.style.display = 'none';
  }
}

function requestNotificationPermission() {
  if (!('Notification' in window)) return;
  
  Notification.requestPermission().then(permission => {
    if (permission === 'granted') {
      notificationBanner.style.display = 'none';
    }
  });
}

function sendNotification(alarm) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  
  const title = 'アラーム';
  const body = alarm.label ? `${alarm.time} - ${alarm.label}` : `${alarm.time} のアラームです`;
  const options = {
    body,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: `alarm-${alarm.id}`,
    requireInteraction: true,
    vibrate: [200, 100, 200, 100, 200],
    renotify: true
  };
  
  // Service Workerベースの通知を優先（モバイルで確実に動作）
  if (navigator.serviceWorker && navigator.serviceWorker.controller) {
    navigator.serviceWorker.ready.then(reg => {
      reg.showNotification(title, options);
    }).catch(() => {
      try { new Notification(title, options); } catch (e) { /* ignore */ }
    });
  } else {
    try {
      new Notification(title, options);
    } catch (e) {
      // Fallback: Service Worker ready
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        navigator.serviceWorker.ready.then(reg => {
          reg.showNotification(title, options);
        });
      }
    }
  }
}

// ===== Utilities =====
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function shakeElement(el) {
  el.style.animation = 'none';
  el.offsetHeight; // force reflow
  el.style.animation = 'shake 0.4s ease';
  setTimeout(() => { el.style.animation = ''; }, 400);
}

// ===== Midnight Reset =====
// 毎日0時にfiredフラグをリセット
function checkMidnightReset() {
  const now = new Date();
  if (now.getHours() === 0 && now.getMinutes() === 0) {
    alarms.forEach(a => { a.fired = false; });
    saveAlarms();
  }
}

setInterval(checkMidnightReset, 60000);

// ===== Start =====
init();
