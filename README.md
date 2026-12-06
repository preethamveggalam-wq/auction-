# Gully Auction

The site and live room server are in this folder. Players can join the same auction from different devices once this app is hosted online. Budgets are entered in crore (Cr); bid raises include ₹0.25 Cr (₹25 L), ₹0.50 Cr (₹50 L), ₹1 Cr, ₹2 Cr, ₹5 Cr, and a custom raise.

## Put it online

1. Put this project in a GitHub repository.
2. In Render, create a new **Blueprint** and select that repository. Render reads `render.yaml` and builds the site.
3. Open the website address Render gives you and share it with your friends. Create a room and share its six-character code.

Rooms are held in server memory. They stay available while the server is running and reset if the server restarts or goes to sleep. This first online version is intended for a casual friends' game, not private or permanent records.

To run it on a computer with Node.js 20 or newer, run `npm install` and then `npm start`, then open `http://localhost:3000`.
