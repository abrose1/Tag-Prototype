const express = require("express");
const app = express();
const http = require("http").createServer(app);
const io = require("socket.io")(http);

app.use(express.static("public"));

const players = new Map();
const gameState = {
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
const tagCooldowns = new Map(); // Track recent tags to prevent back-and-forth

function checkCollision(p1, p2) {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const collisionKey = [p1.id, p2.id].sort().join('-');
  const wasColliding = collisionStates.get(collisionKey);
  const isColliding = distance < 40;
  
  // Check if this pair is in cooldown
  if (tagCooldowns.has(collisionKey)) {
    return false;
  }
  
  // Only return true when players first collide
  if (isColliding && !wasColliding) {
    collisionStates.set(collisionKey, true);
    // Set a cooldown for this pair
    tagCooldowns.set(collisionKey, true);
    // Remove cooldown when players separate
    setTimeout(() => tagCooldowns.delete(collisionKey), 1000);
    return true;
  } else if (!isColliding && wasColliding) {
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

    if (players.size === 1 || !gameState.it) {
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
          if (otherPlayer.id !== gameState.it && checkCollision(movingPlayer, otherPlayer)) {
            gameState.it = otherPlayer.id;
            io.emit("gameState", gameState);
          }
        });
      } else if (checkCollision(movingPlayer, itPlayer)) {
        // If a non-"it" player collides with "it"
        gameState.it = movingPlayer.id;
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
});

const gameLoop = setInterval(() => {
  // Increment score ONLY for the current "it" player
  Object.keys(gameState.scores).forEach((playerId) => {
    if (playerId == gameState.it) {
      gameState.scores[playerId] += 1 / 60;
    }
  });
  io.emit("gameState", gameState);
}, 1000 / 60);

http.listen(3000, "0.0.0.0", () => {
  console.log("Server running on port 3000");
});
