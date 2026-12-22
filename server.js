import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const app = express();

app.disable('x-powered-by');

// Serve the static suite directories with trailing-slash redirects so relative paths resolve properly.
const staticDirs = ['grod', 'gsdyno', 'css', 'js', 'db', 'newIcon'];
for (const dir of staticDirs) {
  app.use(
    `/${dir}`,
    express.static(path.join(__dirname, dir), {
      dotfiles: 'ignore',
      index: 'index.html',
      redirect: true,
    })
  );
}

app.get(['/', '/index.html'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((_req, res) => {
  res.status(404).sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`GRoD Suite listening at http://${HOST}:${PORT}`);
});
