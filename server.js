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

app.get('/GRoD-2.0-Technical-Handbook.pdf', (_req, res) => {
  res.type('application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="GRoD-2.0-Technical-Handbook.pdf"');
  res.sendFile(path.join(__dirname, 'GRoD-2.0-Technical-Handbook.pdf'));
});

app.get('/manifest.json', (_req, res) => {
  res.type('application/manifest+json');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'manifest.json'));
});

app.get('/sw.js', (_req, res) => {
  res.type('application/javascript');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(__dirname, 'sw.js'));
});

app.get(['/', '/index.html'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((_req, res) => {
  res.status(404).sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`GRoD Suite listening at http://${HOST}:${PORT}`);
});
