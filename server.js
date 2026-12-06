const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const rooms = new Map();

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const requested = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(ROOT, requested);
  if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT, 'index.html')) {
    res.writeHead(403).end('Forbidden'); return;
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    const type = file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/live', maxPayload: 256 * 1024 });
function send(ws, message) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
function privateRoomFor(data, viewer) {
  const copy = structuredClone(data);
  copy.teams = copy.teams.map(team => team.name === viewer ? team : {
    name: team.name,
    members: team.members,
    spentLakh: null,
    squad: []
  });
  copy.players = copy.players.map(player => {
    if (player.boughtBy && player.boughtBy !== viewer) {
      delete player.boughtBy;
      delete player.priceLakh;
    }
    return player;
  });
  copy.history = copy.history.filter(item => item.kind === 'unsold' || item.team === viewer);
  return copy;
}
function broadcast(code) {
  const room = rooms.get(code);
  if (!room) return;
  for (const client of room.clients) {
    send(client, { type: 'room', room: privateRoomFor(room.data, client.playerName), revision: room.revision });
  }
}
function error(ws, message) { send(ws, { type: 'error', message }); }
function addRoomHistory(data, text, details = {}) {
  data.history.push({ text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), ...details });
}
function startAuctionClock(code) {
  const state = rooms.get(code);
  if (!state) return;
  clearTimeout(state.timer);
  const data = state.data;
  const player = data.players[data.active];
  if (data.status !== 'live' || !player || player.status !== 'upcoming') {
    data.bidDeadline = 0;
    return;
  }
  data.bidDeadline = Date.now() + 30000;
  state.timer = setTimeout(() => settlePlayer(code), 30000);
}
function settlePlayer(code, forceUnsold = false) {
  const state = rooms.get(code);
  if (!state) return;
  const data = state.data;
  const player = data.players[data.active];
  if (data.status !== 'live' || !player || player.status !== 'upcoming') return;
  const team = data.teams.find(t => t.name === data.bidder);
  clearTimeout(state.timer);
  if (!forceUnsold && team && Number.isSafeInteger(data.currentBidLakh) && data.currentBidLakh > 0 && data.currentBidLakh <= data.budgetLakh - team.spentLakh) {
    player.status = 'sold';
    player.boughtBy = team.name;
    player.priceLakh = data.currentBidLakh;
    team.spentLakh += data.currentBidLakh;
    team.squad.push(player.name);
    addRoomHistory(data, player.name + ' sold to ' + team.name + ' for ₹' + (data.currentBidLakh / 100).toFixed(2) + ' Cr', { kind: 'sale', team: team.name, player: player.name });
  } else {
    player.status = 'unsold';
    addRoomHistory(data, player.name + ' went unsold', { kind: 'unsold', player: player.name });
  }
  data.active = data.players.findIndex(p => p.status === 'upcoming');
  data.currentBidLakh = 0;
  data.bidder = null;
  state.revision++;
  startAuctionClock(code);
  broadcast(code);
}

wss.on('connection', ws => {
  ws.roomCode = null;
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return error(ws, 'Could not read that request.'); }

    if (msg.type === 'create') {
      const room = msg.room;
      if (!room || !/^[A-Z0-9]{6}$/.test(room.code) || rooms.has(room.code)) return error(ws, 'That room code is already in use. Try creating the room again.');
      if (!room.host || !Number.isSafeInteger(room.budgetLakh) || room.budgetLakh < 25 || !Array.isArray(room.players) || !Array.isArray(room.teams)) return error(ws, 'Room setup is incomplete or the budget is invalid.');
      room.bidDeadline = 0;
      rooms.set(room.code, { data: room, revision: 1, clients: new Set([ws]), timer: null });
      ws.roomCode = room.code;
      ws.isHost = true;
      ws.playerName = room.host;
      send(ws, { type: 'joined', room: privateRoomFor(room, ws.playerName), revision: 1 });
      return;
    }

    if (msg.type === 'join') {
      const room = rooms.get(String(msg.code || '').toUpperCase());
      const name = String(msg.name || '').trim().slice(0, 22);
      if (!room) return error(ws, 'Room code not found. Check the code with your host.');
      if (!name) return error(ws, 'Enter your name first.');
      if (name.toLowerCase() === room.data.host.toLowerCase()) return error(ws, 'That name belongs to the host. Choose another name.');
      if (!room.data.teams.some(t => t.name.toLowerCase() === name.toLowerCase())) room.data.teams.push({ name, members: [name], spentLakh: 0, squad: [] });
      room.clients.add(ws);
      ws.roomCode = room.data.code;
      ws.isHost = false;
      ws.playerName = name;
      room.revision++;
      send(ws, { type: 'joined', room: privateRoomFor(room.data, ws.playerName), revision: room.revision });
      broadcast(room.data.code);
      return;
    }

    if (msg.type === 'resume') {
      const room = rooms.get(String(msg.code || '').toUpperCase());
      const name = String(msg.name || '').trim();
      if (!room || !room.data.teams.some(t => t.name.toLowerCase() === name.toLowerCase())) return error(ws, 'That room is no longer active. Create a new room with your friends.');
      ws.roomCode = room.data.code;
      ws.playerName = room.data.teams.find(t => t.name.toLowerCase() === name.toLowerCase()).name;
      ws.isHost = ws.playerName.toLowerCase() === room.data.host.toLowerCase();
      room.clients.add(ws);
      send(ws, { type: 'joined', room: privateRoomFor(room.data, ws.playerName), revision: room.revision });
      return;
    }

    if (msg.type === 'leave') {
      const room = rooms.get(ws.roomCode);
      if (room && !ws.isHost) room.clients.delete(ws);
      ws.roomCode = null;
      ws.isHost = false;
      return;
    }

    if (msg.type === 'sell' || msg.type === 'skip') {
      const room = rooms.get(ws.roomCode);
      if (!room || !ws.isHost) return error(ws, 'Only the host can close the current player.');
      if (msg.revision !== room.revision) {
        send(ws, { type: 'room', room: privateRoomFor(room.data, ws.playerName), revision: room.revision });
        return error(ws, 'The room just changed. Your screen has been refreshed; try again.');
      }
      settlePlayer(ws.roomCode, msg.type === 'skip');
      return;
    }

    if (msg.type === 'update') {
      const room = rooms.get(ws.roomCode);
      if (!room || !msg.room || msg.room.code !== ws.roomCode) return error(ws, 'You are no longer connected to that room.');
      if (msg.revision !== room.revision) {
        send(ws, { type: 'room', room: privateRoomFor(room.data, ws.playerName), revision: room.revision });
        return error(ws, 'The room just changed. Your screen has been refreshed; try again.');
      }
      const wasLive = room.data.status === 'live';
      const previousActive = room.data.active;
      const previousBid = room.data.currentBidLakh;
      if (msg.room.host !== room.data.host || msg.room.budgetLakh !== room.data.budgetLakh || !Array.isArray(msg.room.players)) return error(ws, 'That room update was not accepted.');
      if (!ws.isHost) {
        const ownTeam = room.data.teams.find(t => t.name === ws.playerName);
        const amount = Number(msg.room.currentBidLakh);
        if (msg.room.status !== room.data.status || msg.room.active !== room.data.active ||
            JSON.stringify(msg.room.players) !== JSON.stringify(privateRoomFor(room.data, ws.playerName).players) ||
            JSON.stringify(msg.room.teams) !== JSON.stringify(privateRoomFor(room.data, ws.playerName).teams) ||
            JSON.stringify(msg.room.history) !== JSON.stringify(privateRoomFor(room.data, ws.playerName).history) ||
            amount <= room.data.currentBidLakh || !Number.isSafeInteger(amount) || msg.room.bidder !== ws.playerName ||
            !ownTeam || amount > room.data.budgetLakh - ownTeam.spentLakh ||
            !Array.isArray(msg.room.history)) {
          return error(ws, 'Only a higher bid for your own team can be placed here.');
        }
        room.data.currentBidLakh = amount;
        room.data.bidder = ws.playerName;
      } else {
        const before = room.data.players, after = msg.room.players;
        if (before.length !== after.length || before.some((p, i) => p.name !== after[i]?.name || p.category !== after[i]?.category)) return error(ws, 'The player list cannot be changed after the room is created.');
        const incomingTeam = msg.room.teams.find(t => t.name === ws.playerName);
        if (!incomingTeam) return error(ws, 'Your team is missing from this room update.');
        const mergedTeams = room.data.teams.map(team => team.name === ws.playerName ? incomingTeam : team);
        const mergedPlayers = room.data.players.map((player, index) => {
          if (player.boughtBy && player.boughtBy !== ws.playerName) return player;
          return { ...player, ...msg.room.players[index] };
        });
        room.data = { ...room.data, ...msg.room, teams: mergedTeams, players: mergedPlayers, history: room.data.history };
      }
      if (room.data.currentBidLakh > previousBid) {
        addRoomHistory(room.data, room.data.bidder + ' bid ₹' + (room.data.currentBidLakh / 100).toFixed(2) + ' Cr', { kind: 'bid', team: room.data.bidder });
      }
      if (room.data.status === 'live' && (!wasLive || room.data.active !== previousActive || room.data.currentBidLakh > previousBid)) {
        startAuctionClock(room.data.code);
      } else if (room.data.status !== 'live') {
        clearTimeout(room.timer);
        room.data.bidDeadline = 0;
      }
      room.revision++;
      broadcast(room.data.code);
      return;
    }

    if (msg.type === 'close') {
      const room = rooms.get(ws.roomCode);
      if (!room || !ws.isHost) return error(ws, 'Only the host can close this room.');
      for (const client of room.clients) {
        send(client, { type: 'closed', code: room.data.code });
        client.roomCode = null;
        client.isHost = false;
      }
      clearTimeout(room.timer);
      rooms.delete(room.data.code);
    }
  });
  ws.on('close', () => {
    const room = rooms.get(ws.roomCode);
    if (room) room.clients.delete(ws);
  });
});

server.listen(PORT, '0.0.0.0', () => console.log(`Gully Auction ready on port ${PORT}`));
