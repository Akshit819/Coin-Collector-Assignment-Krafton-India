# Coin Collector - Multiplayer State Sync

A real-time multiplayer game built with Node.js and WebSockets, demonstrating server-authoritative architecture and entity interpolation under high-latency conditions.

## Architecture
* **Server Authority:** The server holds the true state of players and coins. Clients send only inputs (`WASD` state), not positions.
* **Latency Simulation:** A forced 200ms delay is applied to all incoming and outgoing packets to simulate poor network conditions.
* **Entity Interpolation:** Clients buffer server snapshots and render the game state ~100ms in the past to ensure smooth motion despite packet jitter and latency.

## How to Run
1.  Install dependencies:
    ```bash
    npm install
    ```
2.  Start the Server:
    ```bash
    node server/index.js
    ```
3.  Open the Client:
    * Open `client/index.html` in a web browser.
    * Open a second tab/window to test multiplayer sync.

## Controls
* **W, A, S, D:** Move the player.
* **Goal:** Collect gold coins to increase your score.

## Note on "Lag"
Because the game respects the authoritative server model with a simulated 400ms Round Trip Time (RTT), the local player controls will feel "heavy" or delayed. This is expected behavior as we are not using Client-Side Prediction, ensuring strict server validation for security.