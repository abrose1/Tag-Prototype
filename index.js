const express = require("express");
const app = express();
const http = require("http").createServer(app);
const io = require("socket.io")(http);

app.use(express.static("public"));

const players = new Map();
let gameState = {
  it: null,
  scores: {},
};

function getRandomPosition() {
  return {
    x: Math.random() * 760 + 20,
    y: Math.random() * 560 + 20,
  };
}

function getRandomColor() {
  return "#" + Math.floor(Math.random() * 16777215).toString(16);
}

const collisionStates = new Map(); // Track who is colliding with whom
const lastTaggedBy = new Map(); // Track who last tagged each player

function checkCollision(p1, p2) {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const collisionKey = [p1.id, p2.id].sort().join('-');
  const wasColliding = collisionStates.get(collisionKey);
  const COLLISION_DISTANCE = 40;
  const BUFFER = 2; // Increased buffer for more stable transitions
  const isColliding = distance < COLLISION_DISTANCE;
  const isFullyExited = distance > COLLISION_DISTANCE + BUFFER;

  if (isColliding && !wasColliding) {
    // Only register collision on first contact if not already in collision state
    collisionStates.set(collisionKey, true);
    return true;
  } else if (isFullyExited) {
    // Only reset collision state when players are well separated
    collisionStates.set(collisionKey, false);
  }
  return false;
}

io.on("connection", (socket) => {
  const PLAYER_COLORS = [
    "#2ECC40", // Green
    "#0074D9", // Blue
    "#B10DC9", // Purple
    "#FF851B", // Orange
    "#39CCCC", // Teal
    "#FFDC00", // Yellow
    "#F012BE", // Magenta
    "#01FF70", // Lime
    "#7FDBFF", // Aqua
    "#E4E4E4", // Silver
  ];

  const usedColors = new Set();

  function getAvailableColor() {
    const availableColors = PLAYER_COLORS.filter(
      (color) => !usedColors.has(color),
    );
    if (availableColors.length > 0) {
      const color =
        availableColors[Math.floor(Math.random() * availableColors.length)];
      usedColors.add(color);
      return color;
    } else {
      // If all colors are used, reuse a color
      return PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];
    }
  }

  socket.on("join", (username) => {
    console.log('[Join] New player attempting to join:', username);
    console.log('[Join] Current game state:', { gameOver: gameState.gameOver, playersCount: players.size });
    
    // Even if game is over, we should still add the player
    const color = getAvailableColor();
    const player = {
      id: socket.id,
      username,
      x: getRandomPosition().x,
      y: getRandomPosition().y,
      color: color,
      originalColor: color,
    };

    players.set(socket.id, player);
    gameState.scores[socket.id] = 0;

    // Send updated state to all clients
    io.emit('players', Array.from(players.values()));
    io.emit('gameState', gameState);

    const color = getAvailableColor();
    const player = {
      id: socket.id,
      username,
      x: getRandomPosition().x,
      y: getRandomPosition().y,
      color: color,
      originalColor: color,
    };

    // Set up initial game state for first player
    if (players.size === 0) {
      gameState = {
        it: socket.id,
        scores: {},
        gameOver: false,
        loser: null
      };
      collisionStates.clear();
      lastTaggedBy.clear();
    }

    players.set(socket.id, player);
    gameState.scores[socket.id] = 0;

    // Ensure there's always someone "it"
    if (!gameState.it) {
      gameState.it = socket.id;
    }

    io.emit("players", Array.from(players.values()));
    io.emit("gameState", gameState);
  });

  socket.on("move", (data) => {
    const player = players.get(socket.id);
    if (!player) return;

    player.x = data.x;
    player.y = data.y;

    // Check collision between players
    const itPlayer = Array.from(players.values()).find(
      (p) => p.id === gameState.it,
    );
    const movingPlayer = players.get(socket.id);
    
    if (itPlayer && movingPlayer) {
      if (movingPlayer.id === gameState.it) {
        // If the moving player is "it", check collision with all other players
        Array.from(players.values()).forEach((otherPlayer) => {
          if (otherPlayer.id !== gameState.it && 
              checkCollision(movingPlayer, otherPlayer) && 
              lastTaggedBy.get(movingPlayer.id) !== otherPlayer.id) {
            gameState.it = otherPlayer.id;
            lastTaggedBy.set(otherPlayer.id, movingPlayer.id);
            io.emit("gameState", gameState);
          }
        });
      } else if (checkCollision(movingPlayer, itPlayer) && 
                 lastTaggedBy.get(itPlayer.id) !== movingPlayer.id) {
        // If a non-"it" player collides with "it"
        gameState.it = movingPlayer.id;
        lastTaggedBy.set(movingPlayer.id, itPlayer.id);
        io.emit("gameState", gameState);
      }
    }

    io.emit("players", Array.from(players.values()));
  });

  socket.on("disconnect", () => {
    players.delete(socket.id);
    delete gameState.scores[socket.id];

    if (gameState.it === socket.id && players.size > 0) {
      gameState.it = Array.from(players.keys())[0];
    }

    io.emit("players", Array.from(players.values()));
    io.emit("gameState", gameState);
  });

  socket.on("resetGame", () => {
    console.log('Server: Reset game received');
    resetGame();
    console.log('Server: Reset game complete', { gameState, players: Array.from(players.values()) });
    io.emit('resetGameResponse', { 
      gameState, 
      players: Array.from(players.values()) 
    });
  });
});

const LOSE_THRESHOLD = 15; // 15 seconds

const gameLoop = setInterval(() => {
  // Increment score ONLY for the current "it" player
  // Only update scores and check for game over if the game is not already over
  if (!gameState.gameOver) {
    Object.keys(gameState.scores).forEach((playerId) => {
      if (playerId == gameState.it) {
        gameState.scores[playerId] += 1 / 60;
        if (gameState.scores[playerId] >= LOSE_THRESHOLD) {
          gameState.gameOver = true;
          gameState.loser = players.get(playerId).username;
          io.emit("gameOver", { loser: gameState.loser });
        }
      }
    });
    io.emit("gameState", gameState);
  }
}, 1000 / 60);

// Add reset game functionality
function resetGame() {
  console.log('Server: Starting game reset');
  
  // Reset game state but keep existing players
  console.log('Server: Resetting game state flags');
  // Explicitly reset game over state
  delete gameState.gameOver;  // Completely remove the property
  gameState.loser = null;
  gameState.scores = {};
  gameState.it = null;
  
  console.log('Server: Current players before reset:', Array.from(players.values()));
  
  // Regenerate positions for all existing players and reset their scores
  console.log('Server: Regenerating player positions and resetting scores');
  players.forEach(player => {
    const newPos = getRandomPosition();
    console.log(`Server: New position for ${player.username}:`, newPos);
    player.x = newPos.x;
    player.y = newPos.y;
    gameState.scores[player.id] = 0;
    // Restore original color in case it was changed
    player.color = player.originalColor;
  });
  
  // Clear collision and tag history
  console.log('Server: Clearing collision and tag history');
  collisionStates.clear();
  lastTaggedBy.clear();
  
  // Pick a random player to be "it"
  if (players.size > 0) {
    gameState.it = Array.from(players.keys())[Math.floor(Math.random() * players.size)];
    console.log(`Server: Selected new 'it' player: ${players.get(gameState.it).username}`);
  }
  
  console.log('Server: Final game state:', gameState);
  console.log('Server: Final players state:', Array.from(players.values()));
  
  // Send updates to all clients
  console.log('Server: Emitting updated game state and players to clients');
  io.emit("gameState", gameState);
  io.emit("players", Array.from(players.values()));
}

http.listen(3000, "0.0.0.0", () => {
  console.log("Server running on port 3000");
});
