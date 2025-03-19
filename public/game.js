const socket = io();
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const scoreboard = document.getElementById('scoreboard');

let players = [];
let gameState = {};
let playerMovement = { x: 0, y: 0 };
let localPlayer = null;
let gameLoopStarted = false;
let lastUpdate = Date.now();
const MOVEMENT_SPEED = 300;
let previousPositions = new Map(); // Store previous positions for interpolation
const INTERPOLATION_FACTOR = 0.15; // Lower value for smoother interpolation
let lastFrameTime = performance.now();

function joinGame() {
  const username = document.getElementById('username').value.trim();
  if (username) {
    document.getElementById('login').style.display = 'none';
    socket.emit('join', username);
    console.log('Joining game as:', username);
  }
}

// Initialize game state when socket connects
socket.on('connect', () => {
  console.log('Connected to server with ID:', socket.id);
});

function announceGameStatus(message) {
  const announcement = document.createElement('div');
  announcement.setAttribute('role', 'alert');
  announcement.setAttribute('aria-live', 'assertive');
  announcement.className = 'visually-hidden';
  announcement.textContent = message;
  document.body.appendChild(announcement);
  setTimeout(() => announcement.remove(), 1000);
}

function drawPlayer(player) {
  const prevPos = previousPositions.get(player.id) || { x: player.x, y: player.y };
  const interpolatedX = prevPos.x + (player.x - prevPos.x) * INTERPOLATION_FACTOR;
  const interpolatedY = prevPos.y + (player.y - prevPos.y) * INTERPOLATION_FACTOR;
  
  previousPositions.set(player.id, { x: interpolatedX, y: interpolatedY });

  ctx.beginPath();
  ctx.arc(interpolatedX, interpolatedY, 20, 0, Math.PI * 2);
  ctx.fillStyle = player.id === gameState.it ? 'red' : player.color;
  ctx.fill();
  ctx.strokeStyle = 'black';
  ctx.stroke();
  ctx.closePath();

  ctx.font = '14px Arial';
  ctx.fillStyle = 'black';
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 3;
  ctx.strokeText(player.username, interpolatedX, interpolatedY - 30);
  ctx.fillText(player.username, interpolatedX, interpolatedY - 30);
}

function updateScoreboard() {
  const playerList = document.getElementById('playerList');
  console.log("Current gameState:", gameState);
  console.log("Current players:", players);
  const playerListHTML = players.map(player => {
    const score = Math.floor(gameState.scores[player.id] || 0);
    const isIt = player.id === gameState.it;
    return `<div class="player-entry" style="color: ${isIt ? '#ffffff' : player.color}; background: ${isIt ? '#ff4444' : 'transparent'}; padding: 5px;">
      ${player.username} ${isIt ? '(IT)' : ''} - ${score}s
    </div>`;
  }).join('');
  playerList.innerHTML = `<strong>Scoreboard</strong><br>${playerListHTML}`;
}

function keepPlayerInBounds(player) {
  player.x = Math.max(20, Math.min(canvas.width - 20, player.x));
  player.y = Math.max(20, Math.min(canvas.height - 20, player.y));
  return player;
}

// Add game over screen
const gameOverScreen = document.createElement('div');
gameOverScreen.style.cssText = `
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: rgba(255, 255, 255, 0.98);
  padding: 30px 40px;
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.15);
  text-align: center;
  display: none;
  z-index: 100;
  box-shadow: 0 0 20px rgba(0,0,0,0.3);
`;
document.body.appendChild(gameOverScreen);

socket.on('gameOver', (data) => {
  gameState.gameOver = true;
  gameState.loser = data.loser;
  
  // Only show game over screen if player has already joined
  if (localPlayer && document.getElementById('login').style.display === 'none') {
    const playAgainButton = document.createElement('button');
    playAgainButton.id = 'playAgainButton';
    playAgainButton.style.cssText = 'padding: 10px 20px; margin-top: 10px; cursor: pointer;';
    playAgainButton.textContent = 'Play Again';
    playAgainButton.setAttribute('role', 'button');
    playAgainButton.setAttribute('aria-label', 'Start a new game');
    playAgainButton.onclick = () => {
      console.log('Play Again button clicked - direct handler');
      resetGame();
    };

    gameOverScreen.innerHTML = `
      <h2>Game Over!</h2>
      <p>${data.loser} loses! They were "it" for 15 seconds!</p>
    `;
    gameOverScreen.appendChild(playAgainButton);
    gameOverScreen.style.display = 'block';
    console.log('Game over screen displayed with button');
  }
});

function resetGame() {
  console.log('Client: Reset game clicked');
  gameOverScreen.style.display = 'none';
  console.log('Client: Emitting reset game event to server');
  socket.emit('resetGame');
  console.log('Client: Resetting game loop state');
  playerMovement = { x: 0, y: 0 }; // Reset movement
  previousPositions.clear(); // Reset position history
  lastUpdate = Date.now();
  requestAnimationFrame(gameLoop); // Restart game loop
}

socket.on('resetGameResponse', (data) => {
  console.log('Client: Received reset game response', data);
  console.log('Client: Updating game state:', data.gameState);
  console.log('Client: Updating players:', data.players);
  gameState = data.gameState;
  players = data.players;
  gameOverScreen.style.display = 'none';  // Ensure game over screen is hidden
  
  // Always restart game loop for all players
  if (localPlayer) {
    gameLoopStarted = true;
    requestAnimationFrame(gameLoop);
  }
  
  console.log('Client: Game state after reset:', { gameState, players });
});

function gameLoop() {
  if (!localPlayer) return;
  
  if (gameState.gameOver) {
    if (gameOverScreen.style.display === 'none') {
      gameOverScreen.style.display = 'block';
      updateScoreboard();
    }
    return;
  }

  const now = performance.now();
  const delta = Math.min((now - lastFrameTime) / 1000, 0.1); // Cap delta at 100ms
  lastFrameTime = now;

  if (playerMovement.x || playerMovement.y) {
    const speedMultiplier = (localPlayer.id === gameState.it) ? 1.5 : 1;
    const moveX = playerMovement.x * MOVEMENT_SPEED * delta * speedMultiplier;
    const moveY = playerMovement.y * MOVEMENT_SPEED * delta * speedMultiplier;
    
    localPlayer.x = Math.max(20, Math.min(canvas.width - 20,
      localPlayer.x + moveX));
    localPlayer.y = Math.max(20, Math.min(canvas.height - 20,
      localPlayer.y + moveY));
    socket.emit('move', { x: localPlayer.x, y: localPlayer.y });
  }

  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  players.forEach(drawPlayer);
  updateScoreboard();
  requestAnimationFrame(gameLoop);
}

document.addEventListener('keydown', (e) => {
  if (!e || !e.key) return;
  const key = e.key.toLowerCase();
  if (key === 'w' || key === 'arrowup') playerMovement.y = -1;
  else if (key === 's' || key === 'arrowdown') playerMovement.y = 1;
  else if (key === 'a' || key === 'arrowleft') playerMovement.x = -1;
  else if (key === 'd' || key === 'arrowright') playerMovement.x = 1;
});

document.addEventListener('keyup', (e) => {
  if (!e || !e.key) return;
  const key = e.key.toLowerCase();
  if ((key === 'w' || key === 'arrowup' || key === 's' || key === 'arrowdown')) playerMovement.y = 0;
  if ((key === 'a' || key === 'arrowleft' || key === 'd' || key === 'arrowright')) playerMovement.x = 0;
});

function joinGameHandler() {
  const username = document.getElementById('username').value.trim();
  if (username) {
    document.getElementById('login').style.display = 'none';
    socket.emit('join', username);
    console.log('Joining game as:', username);
    
    // If game is already over when joining, show game over screen
    if (gameState.gameOver && gameState.loser) {
      const playAgainButton = document.createElement('button');
      playAgainButton.id = 'playAgainButton';
      playAgainButton.style.cssText = 'padding: 10px 20px; margin-top: 10px; cursor: pointer;';
      playAgainButton.textContent = 'Play Again';
      playAgainButton.onclick = resetGame;
      
      gameOverScreen.innerHTML = `
        <h2>Game Over!</h2>
        <p>${gameState.loser} loses! They were "it" for 15 seconds!</p>
      `;
      gameOverScreen.appendChild(playAgainButton);
      gameOverScreen.style.display = 'block';
    }
  }
}

socket.on('players', (serverPlayers) => {
  console.log('[GameState] Player update received');
  console.log('[GameState] Game over:', gameState.gameOver);
  console.log('[GameState] Local player found:', !!serverPlayers.find(p => p.id === socket.id));
  
  players = serverPlayers;
  localPlayer = players.find(p => p.id === socket.id);
  
  if (gameState.gameOver) {
    gameLoopStarted = false;
    
    if (gameState.loser) {
      document.getElementById('login').style.display = 'none';
      gameOverScreen.innerHTML = `
        <h2>Game Over!</h2>
        <p>${gameState.loser} loses! They were "it" for 15 seconds!</p>
        <button id="playAgainButton" style="padding: 10px 20px; margin-top: 10px; cursor: pointer;">Play Again</button>
      `;
      document.getElementById('playAgainButton').onclick = resetGame;
      gameOverScreen.style.display = 'block';
    }
  }
  console.log('Local player:', localPlayer);

  // Start the game loop when we first receive players
  if (!gameLoopStarted) {
    gameLoopStarted = true;
    function startGame() {
      gameLoop();
    }
    startGame();
  }
});

socket.on('gameState', (state) => {
  gameState = state;
});