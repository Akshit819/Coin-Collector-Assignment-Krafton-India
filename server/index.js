const WebSocket = require('ws');

// Create the WebSocket Server directly (No HTTP server needed)
const wss = new WebSocket.Server({ port: 8080 });
console.log("Combat Server Started on port 8080");

// --- CONFIG ---
const SPEED = 5;
const DASH_SPEED = 15;
const DASH_DURATION = 10; 
const DASH_COOLDOWN = 90; 
const BULLET_SPEED = 12;
const MAX_BULLETS = 6;
const MAP_SIZE = { width: 800, height: 600 };
const WIN_SCORE = 25; // Target score
const METEOR_SPEED = 4;

// --- STATE ---
let players = {}; 
let coins = [];
let meteors = [];
let projectiles = []; // [ {x, y, vx, vy, ownerId, life} ]
let gameEnded = false;

// STATIC OBSTACLES (Asteroids)
const OBSTACLES = [
    { x: 150, y: 150, w: 100, h: 100 },
    { x: 550, y: 150, w: 100, h: 100 },
    { x: 350, y: 350, w: 100, h: 100 },
    { x: 100, y: 450, w: 50, h: 50 },
    { x: 650, y: 450, w: 50, h: 50 }
];

function checkCollision(p) {
    // Boundary Check
    if (p.x < 0 || p.x > MAP_SIZE.width - 20 || p.y < 0 || p.y > MAP_SIZE.height - 20) return true;
    // Obstacle Check
    for (const obs of OBSTACLES) {
        if (p.x < obs.x + obs.w && p.x + 20 > obs.x &&
            p.y < obs.y + obs.h && p.y + 20 > obs.y) return true;
    }
    return false;
}

function spawnCoin() {
    let valid = false, x, y;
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

// Initial Setup
for(let i=0; i<5; i++) spawnCoin();

function resetGame() {
    console.log("Resetting Game...");
    gameEnded = false;
    coins = []; meteors = []; projectiles = [];
    for(let i=0; i<5; i++) spawnCoin();
    
    for (const id in players) {
        players[id].score = 0;
        players[id].x = 50; 
        players[id].y = 50;
        players[id].dashTimer = 0;
        players[id].cooldown = 0;
        players[id].bullets = MAX_BULLETS;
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
        inputs: { up: false, down: false, left: false, right: false, shift: false, space: false },
        dashTimer: 0, cooldown: 0,
        angle: 0, // Facing direction
        bullets: MAX_BULLETS,
        shootCooldown: 0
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

        // Update Meteors
        for (let i = meteors.length - 1; i >= 0; i--) {
            meteors[i].y += METEOR_SPEED; 
            if (meteors[i].y > MAP_SIZE.height) meteors.splice(i, 1);
        }

        // Update Projectiles
        for (let i = projectiles.length - 1; i >= 0; i--) {
            const p = projectiles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.life--;
            
            // Wall Hit or Dead
            if (checkCollision({x: p.x, y: p.y}) || p.life <= 0) {
                projectiles.splice(i, 1);
                continue;
            }

            // Player Hit
            for (const pid in players) {
                if (pid == p.ownerId) continue;
                const target = players[pid];
                const dx = p.x - (target.x + 10);
                const dy = p.y - (target.y + 10);
                if (Math.sqrt(dx*dx + dy*dy) < 15) { // HIT!
                    target.score = Math.floor(target.score / 2); // Penalty
                    target.x = 50 + Math.random() * 100;
                    target.y = 50 + Math.random() * 100;
                    if (players[p.ownerId]) players[p.ownerId].score += 5; // Reward
                    projectiles.splice(i, 1);
                    break; 
                }
            }
        }

        for (const id in players) {
            const p = players[id];
            
            // --- ANGLE CALCULATION ---
            let dx = 0, dy = 0;
            if (p.inputs.up) dy = -1;
            if (p.inputs.down) dy = 1;
            if (p.inputs.left) dx = -1;
            if (p.inputs.right) dx = 1;
            if (dx !== 0 || dy !== 0) p.angle = Math.atan2(dy, dx);

            // --- SHOOTING ---
            if (p.shootCooldown > 0) p.shootCooldown--;
            if (p.inputs.space && p.bullets > 0 && p.shootCooldown <= 0) {
                projectiles.push({
                    x: p.x + 10, 
                    y: p.y + 10,
                    vx: Math.cos(p.angle) * BULLET_SPEED,
                    vy: Math.sin(p.angle) * BULLET_SPEED,
                    ownerId: id,
                    life: 60
                });
                p.bullets--;
                p.shootCooldown = 15;
            }

            // --- MOVEMENT & DASH ---
            let currentSpeed = SPEED;
            if (p.dashTimer > 0) { currentSpeed = DASH_SPEED; p.dashTimer--; } 
            else if (p.inputs.shift && p.cooldown <= 0) { p.dashTimer = DASH_DURATION; p.cooldown = DASH_COOLDOWN; }
            if (p.cooldown > 0) p.cooldown--;

            // Move X
            let nextX = p.x;
            if (p.inputs.left) nextX -= currentSpeed;
            if (p.inputs.right) nextX += currentSpeed;
            if (!checkCollision({ x: nextX, y: p.y })) p.x = nextX; // Horizontal Slide

            // Move Y
            let nextY = p.y;
            if (p.inputs.up) nextY -= currentSpeed;
            if (p.inputs.down) nextY += currentSpeed;
            if (!checkCollision({ x: p.x, y: nextY })) p.y = nextY; // Vertical Slide

            // Meteor Hit
            for (const m of meteors) {
                if (p.x < m.x + m.w && p.x + 20 > m.x && p.y < m.y + m.h && p.y + 20 > m.y) {
                    p.score = 0; p.x = 50; p.y = 50;
                }
            }

            // Coin Collection
            for (let i = coins.length - 1; i >= 0; i--) {
                const c = coins[i];
                if (Math.sqrt(Math.pow((p.x+10)-(c.x+10),2) + Math.pow((p.y+10)-(c.y+10),2)) < 25) { 
                    p.score++;
                    p.bullets = Math.min(MAX_BULLETS, p.bullets + 2); // Reload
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

    const packet = JSON.stringify({ type: 'update', players, coins, meteors, projectiles, t: Date.now() });
    
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            setTimeout(() => { if (client.readyState === WebSocket.OPEN) client.send(packet); }, 200);
        }
    });

}, 33);