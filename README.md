# Gully Auction

The site and live room server are in this folder. Players can join the same auction from different devices once this app is hosted online. Budgets are entered in crore (Cr); bid raises include ₹0.25 Cr (₹25 L), ₹0.50 Cr (₹50 L), ₹1 Cr, ₹2 Cr, ₹5 Cr, and a custom raise.

Each player gets a shared 30-second bidding clock. Every accepted bid resets the clock; when it reaches zero, the server sells the player to the highest bidder. If there were no bids, the player is marked unsold.

During the auction, each participant sees only their own team's roster, spending, remaining budget, and private bid history. Other teams' roster and balance details are filtered by the server.

When a player comes up for bidding, the site looks for a free-use thumbnail on English Wikipedia and links to its source page. If it cannot find a suitable image, it shows the player's initials. The search uses the player name, so use public player names in the roster.

## Put it online

1. Put this project in a GitHub repository.
2. In Render, create a new **Blueprint** and select that repository. Render reads `render.yaml` and builds the site.
3. Open the website address Render gives you and share it with your friends. Create a room and share its six-character code.

Rooms are held in server memory. They stay available while the server is running and reset if the server restarts or goes to sleep. This first online version is intended for a casual friends' game, not private or permanent records.

To run it on a computer with Node.js 20 or newer, run `npm install` and then `npm start`, then open `http://localhost:3000`.
