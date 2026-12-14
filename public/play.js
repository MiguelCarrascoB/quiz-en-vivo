const $ = (id) => document.getElementById(id);
const KEY = 'quizzo-player';
let ws;
let joined = false;
let question = null;
let chosen = null;
let nickname = '';
let pending = null;
let stopped = false;
let timerId = null;
let timerEnded = false;
// Close codes from the server (src/server/rooms.ts): replaced by another tab, kicked by the host.
const CLOSE_REPLACED = 4001;
const CLOSE_KICKED = 4002;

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
  timerEnded = false;
  const maxMs = Math.max(1, seconds * 1000);
  const render = () => {
    const left = Math.min(maxMs, Math.max(0, endsAt - Date.now()));
    $('countdown').textContent = Math.ceil(left / 1000);
    $('timer-fill').style.width = (left / maxMs) * 100 + '%';
    if (left <= 0) {
      clearTimer();
      timerEnded = true;
      [...$('options').children].forEach((b) => (b.disabled = true));
      if (chosen === null) {
        $('status').textContent = 'Se acabó el tiempo';
      }
    }
  };
  render();
  $('timer').classList.remove('hidden');
  if (!timerEnded) timerId = setInterval(render, 100);
}

function saved() {
  return JSON.parse(localStorage.getItem(KEY) || 'null');
}

function setScore(n) {
  $('score').textContent = nickname + ' - Puntos: ' + n;
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(proto + '://' + location.host + '/ws');
  ws.onopen = () => {
    if ($('status').textContent === 'Conectando…') $('status').textContent = '';
    const s = pending || saved();
    if (s) ws.send(JSON.stringify({ t: 'join', roomCode: s.roomCode, nickname: s.nickname, playerToken: s.playerToken }));
  };
  ws.onmessage = (ev) => handle(JSON.parse(ev.data));
  ws.onclose = (ev) => {
    if (ev.code === CLOSE_REPLACED) return stop('Has entrado desde otra pestaña. Recarga para jugar aquí.');
    if (stopped || ev.code === CLOSE_KICKED) return;
    if (joined) $('status').textContent = 'Conexión perdida. Reconectando...';
    joined = false;
    setTimeout(connect, 1500);
  };
}

// Stops reconnecting for good (kicked, or the session moved to another tab).
function stop(message) {
  stopped = true;
  joined = false;
  question = null;
  hideTimer();
  $('options').innerHTML = '';
  $('game').classList.add('hidden');
  $('join-form').classList.add('hidden');
  $('error').textContent = '';
  $('status').textContent = message;
}

function handle(m) {
  switch (m.t) {
    case 'joined':
      joined = true;
      nickname = m.nickname;
      localStorage.setItem(
        KEY,
        JSON.stringify({ roomCode: (pending || saved()).roomCode, nickname: m.nickname, playerToken: m.playerToken }),
      );
      pending = null;
      $('error').textContent = '';
      $('join-form').classList.add('hidden');
      $('game').classList.remove('hidden');
      setScore(m.score);
      $('status').textContent = 'Esperando a que empiece...';
      break;
    case 'question':
      question = m.question;
      chosen = null;
      $('status').classList.remove('ok', 'bad');
      $('status').textContent = 'Pregunta ' + (m.index + 1) + ' de ' + m.total + ': elige una respuesta';
      $('options').innerHTML = '';
      m.question.options.forEach((text, i) => {
        const b = document.createElement('button');
        b.className = 'c' + (i % 4);
        b.textContent = text;
        b.onclick = () => answer(i);
        $('options').appendChild(b);
      });
      startTimer(m.endsAt, m.question.seconds);
      break;
    case 'reveal': {
      hideTimer();
      const you = m.you || { answered: chosen !== null, correct: chosen === m.correct, points: 0 };
      const me = m.leaderboard.find((p) => p.nickname === nickname);
      if (me) setScore(me.score);
      $('status').classList.remove('ok', 'bad');
      if (!you.answered) {
        $('status').textContent = 'No has respondido';
      } else if (you.correct) {
        $('status').textContent = '¡Correcto! +' + you.points + ' puntos';
        $('status').classList.add('ok');
      } else {
        $('status').textContent = 'Incorrecto';
        $('status').classList.add('bad');
      }
      [...$('options').children].forEach((b, i) => {
        b.disabled = true;
        b.classList.toggle('correct', i === m.correct);
        b.classList.toggle('wrong', chosen === i && i !== m.correct);
        b.classList.toggle('dim', i !== m.correct && i !== chosen);
      });
      break;
    }
    case 'end': {
      hideTimer();
      $('status').classList.remove('ok', 'bad');
      const me = m.leaderboard.find((p) => p.nickname === nickname);
      const pos = m.leaderboard.indexOf(me) + 1;
      $('options').innerHTML = '';
      if (me) setScore(me.score);
      $('status').textContent = 'Fin del juego' + (me ? '. Has quedado en el puesto ' + pos + ' de ' + m.leaderboard.length : '');
      break;
    }
    case 'kicked':
      localStorage.removeItem(KEY);
      pending = null;
      stop('Has sido expulsado');
      break;
    case 'error':
      $('error').textContent = m.message;
      if (!joined) {
        pending = null;
        localStorage.removeItem(KEY);
        $('join-form').classList.remove('hidden');
        $('game').classList.add('hidden');
      }
      break;
  }
}

function answer(i) {
  if (chosen !== null || !question || timerEnded) return;
  if (ws.readyState !== WebSocket.OPEN) {
    $('status').textContent = 'Conectando…';
    return;
  }
  chosen = i;
  ws.send(JSON.stringify({ t: 'answer', questionId: question.id, option: i }));
  [...$('options').children].forEach((b, j) => {
    b.disabled = true;
    b.classList.toggle('chosen', j === i);
  });
  $('status').textContent = 'Respuesta enviada. Esperando al resto...';
}

$('join-form').onsubmit = (e) => {
  e.preventDefault();
  const roomCode = $('room').value.trim();
  const nick = $('nickname').value.trim();
  if (!roomCode || !nick) {
    $('error').textContent = 'Escribe el código y tu nombre';
    return;
  }
  // Same browser and room: send the saved token so the server can hand us back our player.
  const s = saved();
  const playerToken = s && s.roomCode === roomCode ? s.playerToken : undefined;
  // Set before the readyState check: if still connecting, onopen sends it.
  pending = { roomCode, nickname: nick, playerToken };
  if (ws.readyState !== WebSocket.OPEN) {
    $('error').textContent = '';
    $('status').textContent = 'Conectando…';
    return;
  }
  ws.send(JSON.stringify({ t: 'join', roomCode, nickname: nick, playerToken }));
};

const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('room').value = urlRoom;
const s = saved();
if (s && (!urlRoom || urlRoom === s.roomCode)) {
  $('room').value = s.roomCode;
  $('nickname').value = s.nickname;
}
connect();
