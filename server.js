import express from 'express';
import cors from 'cors';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 80;

const FILES_DIR = path.join(__dirname, 'files');
const METADATA_DIR = path.join(__dirname, 'metadata');

app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  console.log(`[OTA] ${req.method} ${req.url}`);
  next();
});

// Health check
app.get(['/health', '/api/health'], (req, res) => {
  res.json({ status: 'ok', server: 'OTA', port: PORT });
});

// Device name mapping
const DEVICE_NAMES = {
  frankel: 'Pixel 10',
  blazer: 'Pixel 10 Pro',
  mustang: 'Pixel 10 Pro XL',
  rango: 'Pixel 10 Pro Fold',
  tokay: 'Pixel 9',
  caiman: 'Pixel 9 Pro',
  komodo: 'Pixel 9 Pro XL',
  comet: 'Pixel 9 Pro Fold',
  tegu: 'Pixel 9a',
  shiba: 'Pixel 8',
  husky: 'Pixel 8 Pro',
  akita: 'Pixel 8a',
  panther: 'Pixel 7',
  cheetah: 'Pixel 7 Pro',
  lynx: 'Pixel 7a',
  oriole: 'Pixel 6',
  raven: 'Pixel 6 Pro',
  bluejay: 'Pixel 6a',
  felix: 'Pixel Fold',
  tangorpro: 'Pixel Tablet'
};

// GET /api/devices - list registered devices from metadata
app.get(['/devices', '/api/devices'], async (req, res) => {
  try {
    const files = await fs.readdir(METADATA_DIR);
    const deviceSet = new Set();
    files.forEach(file => {
      const match = file.match(/^(.+)-(?:stable|beta|alpha|testing)(?:-security-preview)?$/);
      if (match) {
        deviceSet.add(match[1]);
      }
    });

    const devices = Array.from(deviceSet).map(codename => ({
      id: codename,
      codename,
      name: DEVICE_NAMES[codename] || codename,
      supported: true
    }));
    devices.sort((a, b) => a.name.localeCompare(b.name));

    res.json({ devices });
  } catch (error) {
    console.error('Error reading devices:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/ota/:filename - serve OTA files (.zip, .sig)
app.get(['/ota/:filename', '/api/ota/:filename'], async (req, res, next) => {
  const { filename } = req.params;

  if (filename.includes('..') || filename.includes('/')) {
    return res.status(400).send('Invalid filename');
  }

  const isFileRequest = filename.includes('.zip') || filename.includes('.sig');
  if (!isFileRequest) {
    return next();
  }

  const filePath = path.join(FILES_DIR, filename);

  try {
    await fs.access(filePath);
    const contentType = filename.endsWith('.sig') ? 'application/octet-stream' : 'application/zip';
    res.set({
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'public, max-age=31536000'
    });

    const fileStream = (await import('fs')).createReadStream(filePath);
    fileStream.pipe(res);
    fileStream.on('error', (error) => {
      console.error('Error streaming file:', error);
      if (!res.headersSent) {
        res.status(500).send('Error streaming file');
      }
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      res.status(404).send('File not found');
    } else {
      console.error('Error accessing file:', error);
      res.status(500).send('Internal server error');
    }
  }
});

// GET /api/ota/:metadata - serve metadata for Updater app
app.get(['/ota/:metadata', '/api/ota/:metadata'], async (req, res) => {
  const { metadata } = req.params;

  const validChannels = ['stable', 'beta', 'alpha', 'testing', 'stable-security-preview', 'beta-security-preview', 'alpha-security-preview', 'testing-security-preview'];
  const parts = metadata.split('-');

  let channel;
  if (parts.length >= 4 && parts[parts.length - 2] === 'security' && parts[parts.length - 1] === 'preview') {
    channel = parts[parts.length - 3] + '-security-preview';
  } else {
    channel = parts[parts.length - 1];
  }

  if (!validChannels.includes(channel)) {
    return res.status(404).send('Metadata not found');
  }

  const metadataFile = path.join(METADATA_DIR, metadata);

  try {
    const content = await fs.readFile(metadataFile, 'utf-8');
    res.set('Content-Type', 'text/plain');
    res.send(content.trim());
  } catch (error) {
    if (error.code === 'ENOENT') {
      res.status(404).send('Metadata not found');
    } else {
      console.error('Error reading metadata:', error);
      res.status(500).send('Internal server error');
    }
  }
});

// Start server
function startServer() {
  return new Promise((resolve) => {
    const server = app.listen(PORT, () => {
      console.log(`
OTA Server started on port ${PORT}

Endpoints:
  GET /api/devices
  GET /api/ota/:device-:channel    (metadata)
  GET /api/ota/:filename           (file download)
  GET /api/health
`);
      resolve(server);
    });
  });
}

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('\nSIGINT received, shutting down...');
  process.exit(0);
});

startServer().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
