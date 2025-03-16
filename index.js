
const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

app.use(express.static('public'));

const players = new Map();
const gameState = {
  it: null,
  scores: {}
};

function getRandomPosition() {
  return {
    x: Math.random() * (760) + 20,
    y: Math.random() * (560) + 20
  };
}

function getRandomColor() {
  return '#' + Math.floor(Math.random()*16777215).toString(16);
}

function checkCollision(p1, p2) {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  return Math.sqrt(dx * dx + dy * dy) < 40;
}

io.on('connection', (socket) => {
  const PLAYER_COLORS = [
    '#2E86AB', // Blue
    '#37886D', // Green
    '#AA4465', // Pink
    '#7E5EA8', // Purple
    '#C3933F'  // Gold
  ];
  
  let colorIndex = 0;
  
  socket.on('join', (username) => {
    const originalColor = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length];
    colorIndex++;
    const player = {
      id: socket.id,
      username,
      x: getRandomPosition().x,
      y: getRandomPosition().y,
      color: originalColor,
      originalColor: originalColor
    };
    
    players.set(socket.id, player);
    gameState.scores[socket.id] = 0;

    if (players.size === 1 || !gameState.it) {
      gameState.it = socket.id;
    }

    io.emit('players', Array.from(players.values()));
    io.emit('gameState', gameState);
  });

  socket.on('move', (data) => {
    const player = players.get(socket.id);
    if (!player) return;

    player.x = data.x;
    player.y = data.y;

    // Check collision for both "it" and non-"it" players
    for (const [id, otherPlayer] of players) {
      if (id !== socket.id && checkCollision(player, otherPlayer)) {
        if (gameState.it === socket.id || gameState.it === id) {
          // Transfer "it" status to the non-"it" player
          gameState.it = (gameState.it === id) ? socket.id : id;
          io.emit('gameState', gameState);
          break;
        }
      }
    }

    io.emit('players', Array.from(players.values()));
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    delete gameState.scores[socket.id];
    
    if (gameState.it === socket.id && players.size > 0) {
      gameState.it = Array.from(players.keys())[0];
    }
    
    io.emit('players', Array.from(players.values()));
    io.emit('gameState', gameState);
  });
});

const gameLoop = setInterval(() => {
  for (const [id, _] of players) {
    if (id !== gameState.it) {
      gameState.scores[id] += 1/60;
    }
  }
  io.emit('gameState', gameState);
}, 1000/60);

http.listen(3000, '0.0.0.0', () => {
  console.log('Server running on port 3000');
});
