// main.js builds the whole scene synchronously, which freezes painting: show the splash picture first.
const splash = new Image();
splash.src = '/splash.jpg';
splash.decode().catch(() => {})
  .then(() => new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted))))
  .then(() => import('./main.js'));
