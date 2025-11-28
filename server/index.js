const WebSocket = require('ws');

const wss = new WebSocket.Server({ port: 8080 });
console.log("Server started on port 8080");

// --- GAME STATE ---
const players = {}; // Object to hold all players: { id: { x, y, score, color } }
const coins = [];   // Array to hold coins: { x, y, id }
const SPEED = 5;
const MAP_SIZE = { width: 800, height: 600 };

// Helper: Generate a random coin
function spawnCoin() {
    const x = Math.floor(Math.random() * (MAP_SIZE.width - 20));
    const y = Math.floor(Math.random() * (MAP_SIZE.height - 20));
    coins.push({ x, y, id: Date.now() });
}

// Initial coins
spawnCoin(); spawnCoin(); spawnCoin();

// --- CONNECTION HANDLING ---
wss.on('connection', (ws) => {
    // 1. Assign ID and random Color
    const id = Date.now();
    const color = `hsl(${Math.random() * 360}, 100%, 50%)`;
    console.log(`Player ${id} connected`);

    // 2. Initialize Player Position (Server Authority)
    players[id] = { 
        x: Math.random() * 400, 
        y: Math.random() * 400, 
        score: 0, 
        color: color, 
        inputs: { w: false, a: false, s: false, d: false } // Current input state
    };

    // 3. Send Init Data
    ws.send(JSON.stringify({ type: 'init', id: id, players: players, coins: coins }));

    // 4. Handle Client Input (Intents only!)
    ws.on('message', (message) => {
        const data = JSON.parse(message);
        
        if (data.type === 'input') {
            // Update the player's input state based on what they pressed
            // We do NOT update position here. We just record "Player wants to go Left"
            if (players[id]) {
                players[id].inputs = data.state;
            }
        }
    });

    // 5. Handle Disconnect
    ws.on('close', () => {
        delete players[id];
    });
});

// --- THE GAME LOOP ---
// Runs 30 times per second (approx every 33ms)
setInterval(() => {
    // 1. Update Positions based on Inputs
    for (const id in players) {
        const p = players[id];
        if (p.inputs.w) p.y -= SPEED;
        if (p.inputs.s) p.y += SPEED;
        if (p.inputs.a) p.x -= SPEED;
        if (p.inputs.d) p.x += SPEED;

        // Boundary checks
        p.x = Math.max(0, Math.min(MAP_SIZE.width - 20, p.x));
        p.y = Math.max(0, Math.min(MAP_SIZE.height - 20, p.y));

        // 2. Check Coin Collisions
        for (let i = coins.length - 1; i >= 0; i--) {
            const c = coins[i];
            const dx = p.x - c.x;
            const dy = p.y - c.y;
            const dist = Math.sqrt(dx*dx + dy*dy);
            
            if (dist < 30) { // Collision radius
                p.score++;
                coins.splice(i, 1); // Remove coin
                spawnCoin();        // Spawn new one
            }
        }
    }

    // 3. Broadcast State to ALL clients
    // 3. Broadcast State to ALL clients
    // Add 't' (timestamp) so client knows when this state occurred
    const packet = JSON.stringify({ type: 'update', players, coins, t: Date.now() });
    
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            // REQUIREMENT: Simulate 200ms Network Latency 
            setTimeout(() => {
                // Check if client is STILL open after the wait
                if (client.readyState === WebSocket.OPEN) {
                    client.send(packet);
                }
            }, 200);
        }
    });

}, 33);