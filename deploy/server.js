const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

// 1. Create the HTTP Server (Serves the HTML file)
const server = http.createServer((req, res) => {
    // Read the client file from the 'client' folder
    const filePath = path.join(__dirname, '../client/index.html');
    
    fs.readFile(filePath, (err, content) => {
        if (err) {
            res.writeHead(500);
            res.end(`Error loading file: ${err}`);
        } else {
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(content);
        }
    });
});

// 2. Create WebSocket Server attached to the HTTP server
const wss = new WebSocket.Server({ server });

// --- GAME CONFIG ---
const SPEED = 5;
const DASH_SPEED = 15;
const DASH_DURATION = 10; 
const DASH_COOLDOWN = 90; 
const MAP_SIZE = { width: 800, height: 600 };
const WIN_SCORE = 10;
const METEOR_SPEED = 4;

// --- STATE ---
let players = {}; 
let coins = [];
let meteors = [];
let gameEnded = false;

// STATIC OBSTACLES
const OBSTACLES = [
    { x: 150, y: 150, w: 100, h: 100 },
    { x: 550, y: 150, w: 100, h: 100 },
    { x: 350, y: 350, w: 100, h: 100 },
    { x: 100, y: 450, w: 50, h: 50 },
    { x: 650, y: 450, w: 50, h: 50 }
];

function checkCollision(p) {
    if (p.x < 0 || p.x > MAP_SIZE.width - 20 || p.y < 0 || p.y > MAP_SIZE.height - 20) return true;
    for (const obs of OBSTACLES) {
        if (p.x < obs.x + obs.w && p.x + 20 > obs.x &&
            p.y < obs.y + obs.h && p.y + 20 > obs.y) {
            return true;
        }
    }
    return false;
}

function spawnCoin() {
    let valid = false;
    let x, y;
    while (!valid) {
        x = Math.floor(Math.random() * (MAP_SIZE.width - 40));
        y = Math.floor(Math.random() * (MAP_SIZE.height - 40));
        valid = !checkCollision({ x, y });
    }
    coins.push({ x, y, id: Date.now() + Math.random() });
}

function spawnMeteor() {
    const x = Math.random() * MAP_SIZE.width;
    const size = 20 + Math.random() * 30; 
    meteors.push({ x, y: -50, w: size, h: size, id: Date.now() + Math.random() });
}

for(let i=0; i<5; i++) spawnCoin();

function resetGame() {
    console.log("Resetting Game...");
    gameEnded = false;
    coins = [];
    meteors = [];
    for(let i=0; i<5; i++) spawnCoin();
    
    for (const id in players) {
        players[id].score = 0;
        players[id].x = 50; 
        players[id].y = 50;
        players[id].dashTimer = 0;
        players[id].cooldown = 0;
    }
    
    const resetPacket = JSON.stringify({ type: 'gameRestart' });
    wss.clients.forEach(c => c.send(resetPacket));
}

wss.on('connection', (ws) => {
    const id = Date.now();
    const hue = [180, 300, 120, 30][Math.floor(Math.random()*4)];
    const color = `hsl(${hue}, 100%, 50%)`;

    players[id] = { 
        x: 50 + Math.random() * 100, 
        y: 50 + Math.random() * 100, 
        score: 0, 
        color: color, 
        name: `P-${id.toString().slice(-4)}`,
        inputs: { up: false, down: false, left: false, right: false, shift: false },
        dashTimer: 0,   
        cooldown: 0     
    };

    ws.send(JSON.stringify({ type: 'init', id: id, obstacles: OBSTACLES }));

    ws.on('message', (message) => {
        const data = JSON.parse(message);
        if (data.type === 'setName' && players[id]) players[id].name = data.name.slice(0, 10);
        if (data.type === 'input' && players[id]) players[id].inputs = data.state;
        if (data.type === 'requestRestart' && gameEnded) resetGame();
    });

    ws.on('close', () => { delete players[id]; });
});

setInterval(() => {
    if (Object.keys(players).length === 0) return;
    
    if (!gameEnded) {
        if (Math.random() < 0.05) spawnMeteor();

        for (let i = meteors.length - 1; i >= 0; i--) {
            const m = meteors[i];
            m.y += METEOR_SPEED; 
            if (m.y > MAP_SIZE.height) meteors.splice(i, 1);
        }

        for (const id in players) {
            const p = players[id];
            
            let currentSpeed = SPEED;
            if (p.dashTimer > 0) { currentSpeed = DASH_SPEED; p.dashTimer--; } 
            else if (p.inputs.shift && p.cooldown <= 0) { p.dashTimer = DASH_DURATION; p.cooldown = DASH_COOLDOWN; }
            if (p.cooldown > 0) p.cooldown--;

            let nextX = p.x, nextY = p.y;
            if (p.inputs.up) nextY -= currentSpeed;
            if (p.inputs.down) nextY += currentSpeed;
            if (p.inputs.left) nextX -= currentSpeed;
            if (p.inputs.right) nextX += currentSpeed;

            if (!checkCollision({ x: nextX, y: nextY })) { p.x = nextX; p.y = nextY; } 
            else if (!checkCollision({ x: nextX, y: p.y })) { p.x = nextX; } 
            else if (!checkCollision({ x: p.x, y: nextY })) { p.y = nextY; }

            for (const m of meteors) {
                if (p.x < m.x + m.w && p.x + 20 > m.x && p.y < m.y + m.h && p.y + 20 > m.y) {
                    p.score = 0; p.x = 50; p.y = 50;
                }
            }

            for (let i = coins.length - 1; i >= 0; i--) {
                const c = coins[i];
                const dx = (p.x + 10) - (c.x + 10); 
                const dy = (p.y + 10) - (c.y + 10);
                const dist = Math.sqrt(dx*dx + dy*dy);
                
                if (dist < 25) { 
                    p.score++;
                    coins.splice(i, 1);
                    spawnCoin();
                    if (p.score >= WIN_SCORE) {
                        gameEnded = true;
                        const winPacket = JSON.stringify({ type: 'gameOver', winner: id, winnerName: p.name });
                        wss.clients.forEach(c => c.send(winPacket));
                    }
                }
            }
        }
    }

    const packet = JSON.stringify({ type: 'update', players, coins, meteors, t: Date.now() });
    
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            setTimeout(() => { if (client.readyState === WebSocket.OPEN) client.send(packet); }, 200);
        }
    });

}, 33);

// 3. LISTEN on the port provided by the hosting service
const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});