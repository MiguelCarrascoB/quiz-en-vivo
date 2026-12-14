const $ = (id) => document.getElementById(id);
const KEY = 'quizzo-host';
const STARTED = 'quizzo-host-started';
let playerCount = 0;
let ws;

function show(section) {
  for (const id of ['lobby', 'game', 'results']) $(id).classList.toggle('hidden', id !== section);
}

function renderBoard(list) {
  $('leaderboard').innerHTML = '';
  for (const p of list) {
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
      break;
    case 'answers':
      $('answer-count').textContent = 'Respuestas: ' + m.count + ' de ' + playerCount;
      break;
    case 'reveal':
      [...$('options').children].forEach((d, i) => d.classList.toggle('dim', i !== m.correct));
      $('btn-next').textContent = 'Siguiente';
      show('game');
      $('results').classList.remove('hidden');
      $('results-title').textContent = 'Clasificación';
      renderBoard(m.leaderboard);
      break;
    case 'end':
      sessionStorage.removeItem(STARTED);
      show('results');
      $('results-title').textContent = 'Resultado final';
      renderBoard(m.leaderboard);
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
