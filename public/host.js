const $ = (id) => document.getElementById(id);
const KEY = 'quizzo-host';
const STARTED = 'quizzo-host-started';
let playerCount = 0;
let ws;
let timerId = null;

function clearTimer() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

function hideTimer() {
  clearTimer();
  $('timer').classList.add('hidden');
}

function startTimer(endsAt, seconds) {
  hideTimer();
  const maxMs = Math.max(1, seconds * 1000);
  const render = () => {
    const left = Math.min(maxMs, Math.max(0, endsAt - Date.now()));
    $('countdown').textContent = Math.ceil(left / 1000);
    $('timer-fill').style.width = (left / maxMs) * 100 + '%';
    if (left <= 0) clearTimer();
  };
  render();
  $('timer').classList.remove('hidden');
  timerId = setInterval(render, 100);
}

function show(section) {
  for (const id of ['lobby', 'game', 'results']) $(id).classList.toggle('hidden', id !== section);
}

function renderBoard(list) {
  $('podium').classList.add('hidden');
  $('podium').innerHTML = '';
  $('leaderboard').start = 1;
  $('leaderboard').innerHTML = '';
  for (const p of list) {
    const li = document.createElement('li');
    li.textContent = p.nickname + ': ' + p.score;
    $('leaderboard').appendChild(li);
  }
}

function renderPodium(list) {
  const podium = $('podium');
  podium.innerHTML = '';
  const top = list.slice(0, 3);
  // Visual order: second on the left, first in the centre, third on the right.
  for (const idx of [1, 0, 2]) {
    if (idx >= top.length) continue;
    const p = top[idx];
    const step = document.createElement('div');
    step.className = 'podium-step place-' + (idx + 1);
    const name = document.createElement('div');
    name.className = 'podium-name';
    name.textContent = p.nickname;
    const score = document.createElement('div');
    score.className = 'podium-score';
    score.textContent = p.score + ' puntos';
    const block = document.createElement('div');
    block.className = 'podium-block';
    block.textContent = String(idx + 1);
    step.append(name, score, block);
    podium.appendChild(step);
  }
  podium.classList.remove('hidden');
  $('leaderboard').start = 4;
  $('leaderboard').innerHTML = '';
  for (const p of list.slice(3)) {
    const li = document.createElement('li');
    li.textContent = p.nickname + ': ' + p.score;
    $('leaderboard').appendChild(li);
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(proto + '://' + location.host + '/ws');
  ws.onopen = () => {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    ws.send(JSON.stringify(saved ? { t: 'host', roomCode: saved.roomCode, hostToken: saved.hostToken } : { t: 'host' }));
  };
  ws.onmessage = (ev) => handle(JSON.parse(ev.data));
  ws.onclose = () => {
    $('error').textContent = 'Conexión perdida. Reconectando...';
    setTimeout(connect, 1500);
  };
}

function handle(m) {
  switch (m.t) {
    case 'room':
      sessionStorage.setItem(KEY, JSON.stringify({ roomCode: m.roomCode, hostToken: m.hostToken }));
      $('error').textContent = '';
      $('room-code').textContent = m.roomCode;
      $('qr').src = '/qr.svg?room=' + encodeURIComponent(m.roomCode);
      // after a reload mid-game the server only resends the question if it is still open
      if (sessionStorage.getItem(STARTED)) {
        show('game');
        if (!$('question').textContent) $('progress').textContent = 'Partida en curso';
      }
      break;
    case 'players':
      playerCount = m.players.length;
      $('player-count').textContent = playerCount;
      $('btn-start').disabled = playerCount === 0;
      $('players').innerHTML = '';
      for (const p of m.players) {
        const s = document.createElement('span');
        s.textContent = p.nickname;
        s.title = 'Expulsar a ' + p.nickname;
        s.onclick = () => kick(p.nickname);
        $('players').appendChild(s);
      }
      break;
    case 'question':
      sessionStorage.setItem(STARTED, '1');
      show('game');
      $('progress').textContent = 'Pregunta ' + (m.index + 1) + ' de ' + m.total;
      $('question').textContent = m.question.text;
      $('options').innerHTML = '';
      m.question.options.forEach((text, i) => {
        const d = document.createElement('div');
        d.className = 'option c' + (i % 4);
        d.textContent = text;
        $('options').appendChild(d);
      });
      $('answer-count').textContent = 'Respuestas: 0 de ' + playerCount;
      $('btn-next').textContent = 'Mostrar respuesta';
      startTimer(m.endsAt, m.question.seconds);
      break;
    case 'answers':
      $('answer-count').textContent = 'Respuestas: ' + m.count + ' de ' + playerCount;
      break;
    case 'reveal':
      hideTimer();
      [...$('options').children].forEach((d, i) => d.classList.toggle('dim', i !== m.correct));
      $('btn-next').textContent = 'Siguiente';
      show('game');
      $('results').classList.remove('hidden');
      $('results-title').textContent = 'Clasificación';
      renderBoard(m.leaderboard);
      break;
    case 'end':
      hideTimer();
      sessionStorage.removeItem(STARTED);
      show('results');
      $('results-title').textContent = 'Resultado final';
      renderPodium(m.leaderboard);
      break;
    case 'error':
      if (m.message === 'Sala no encontrada' || m.message === 'No autorizado') {
        sessionStorage.removeItem(KEY);
        sessionStorage.removeItem(STARTED);
        ws.onclose = null;
        ws.close();
        connect();
        return;
      }
      $('error').textContent = m.message;
      break;
  }
}

function kick(nickname) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (!confirm('¿Expulsar a ' + nickname + '? No podrá volver a entrar con ese nombre.')) return;
  ws.send(JSON.stringify({ t: 'kick', nickname }));
}

$('btn-start').onclick = () => ws.send(JSON.stringify({ t: 'start' }));
$('btn-next').onclick = () => ws.send(JSON.stringify({ t: 'next' }));
connect();
