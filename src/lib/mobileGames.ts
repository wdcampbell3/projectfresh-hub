// Games designed for phones. They're also playable with a mouse or trackpad,
// so the desktop-only splash and badges skip them.
export const mobileGames = [
  {
    name: "🎅 Chimney Drop",
    path: "/chimney-drop",
    description:
      "Tap to drop presents from Santa's sleigh into chimneys—chain perfect landings for huge combos",
    image: "/game-thumbs/chimney-drop.jpg",
  },
  {
    name: "🪐 Orbit Hop",
    path: "/orbit-hop",
    description:
      "Tap to slingshot your ship from planet to planet—time it wrong and drift into the void",
    image: "/game-thumbs/orbit-hop.jpg",
  },
  {
    name: "🎨 Marble Paint",
    path: "/marble-paint",
    description:
      "Draw lines to roll each marble into its matching cup, but your lines fade fast!",
    image: "/game-thumbs/marble-paint.jpg",
  },
]

export const mobileGamePaths = mobileGames.map((game) => game.path)
