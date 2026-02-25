#!/usr/bin/env node

import { promises as fs } from 'fs';
import { createReadStream } from 'fs';
import { access, stat, readFile, writeFile, copyFile, mkdir, unlink, readdir } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { execSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m'
};

function printInfo(msg) { console.log(`${colors.blue}[INFO]${colors.reset} ${msg}`); }
function printSuccess(msg) { console.log(`${colors.green}[OK]${colors.reset} ${msg}`); }
function printError(msg) { console.error(`${colors.red}[ERROR]${colors.reset} ${msg}`); }
function printWarning(msg) { console.log(`${colors.yellow}[WARN]${colors.reset} ${msg}`); }

function parseArgs() {
  const args = process.argv.slice(2);
  const options = { device: null, version: null, channel: null };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--device' && args[i + 1]) options.device = args[++i];
    else if (args[i] === '--version' && args[i + 1]) options.version = args[++i];
    else if (args[i] === '--channel' && args[i + 1]) options.channel = args[++i];
  }
  return options;
}

async function calculateSHA256(filePath) {
  const hash = createHash('sha256');
  const stream = createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}M`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}G`;
}

function extractTimestampFromOTA(otaFilePath) {
  try {
    const output = execSync(`unzip -p "${otaFilePath}" META-INF/com/android/metadata`, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe']
    });
    const match = output.match(/post-timestamp=(\d+)/);
    return match ? parseInt(match[1], 10) : null;
  } catch {
    return null;
  }
}

async function findReleaseDir(device, version) {
  const baseDir = path.join(__dirname, '..');
  try {
    const allDirs = await fs.readdir(baseDir);
    for (const dir of allDirs) {
      const releasesDir = path.join(baseDir, dir, 'releases');
      try {
        const versionDirs = await fs.readdir(releasesDir);
        for (const versionDir of versionDirs) {
          const releaseDir = path.join(releasesDir, versionDir, `release-${device}-${version}`);
          try {
            await access(releaseDir);
            return releaseDir;
          } catch { continue; }
        }
      } catch { continue; }
    }
  } catch (error) {
    printError(`Failed to search: ${error.message}`);
  }
  return null;
}

// Deploy: register device+channel with OTA files and metadata
async function deploy(options) {
  const { device, version, channel } = options;

  if (!device || !version || !channel) {
    printError('Missing required parameters');
    console.log('\nUsage: npm run deploy -- --device <device> --version <version> --channel <channel>');
    console.log('\nExample: npm run deploy -- --device cheetah --version 2025110800 --channel alpha');
    process.exit(1);
  }

  const validChannels = ['stable', 'beta', 'alpha', 'testing'];
  if (!validChannels.includes(channel)) {
    printError(`Invalid channel: ${channel}. Valid: ${validChannels.join(', ')}`);
    process.exit(1);
  }

  console.log('\n' + '='.repeat(60));
  printInfo(`Deploy OTA: ${device} ${version} ${channel}`);
  console.log('='.repeat(60) + '\n');

  const releaseDir = await findReleaseDir(device, version);
  if (!releaseDir) {
    printError(`Release directory not found for ${device}-${version}`);
    process.exit(1);
  }
  printSuccess(`Found: ${releaseDir}`);

  const filesDir = path.join(__dirname, 'files');
  const metadataDir = path.join(__dirname, 'metadata');
  await mkdir(filesDir, { recursive: true });
  await mkdir(metadataDir, { recursive: true });

  // Required OTA files
  const filesToCopy = [
    `${device}-ota_update-${version}.zip`,
    `${device}-install-${version}.zip`,
    `${device}-install-${version}.zip.sig`
  ];

  // Copy files and calculate checksums
  for (const filename of filesToCopy) {
    const src = path.join(releaseDir, filename);
    const dest = path.join(filesDir, filename);
    try {
      await access(src);
      const stats = await stat(src);
      await copyFile(src, dest);
      printSuccess(`Copied: ${filename} (${formatSize(stats.size)})`);
    } catch {
      printError(`Required file not found: ${filename}`);
      process.exit(1);
    }
  }

  // Extract timestamp from OTA
  const otaPath = path.join(filesDir, `${device}-ota_update-${version}.zip`);
  const buildDate = version.slice(0, 4) + '-' + version.slice(4, 6) + '-' + version.slice(6, 8);
  const otaTimestamp = extractTimestampFromOTA(otaPath);
  const timestamp = otaTimestamp || Math.floor(new Date(buildDate).getTime() / 1000);

  if (otaTimestamp) {
    printSuccess(`Timestamp from OTA: ${otaTimestamp}`);
  } else {
    printWarning('Using fallback timestamp from version date');
  }

  // Generate metadata
  const metadataContent = `${version} ${timestamp} ${device} ${channel}`;
  await writeFile(path.join(metadataDir, `${device}-${channel}`), metadataContent);
  printSuccess(`Metadata: ${device}-${channel}`);

  const spContent = `${version} ${timestamp} ${device} ${channel}-security-preview`;
  await writeFile(path.join(metadataDir, `${device}-${channel}-security-preview`), spContent);
  printSuccess(`Metadata: ${device}-${channel}-security-preview`);

  console.log('\n' + '='.repeat(60));
  printSuccess('Deploy completed');
  console.log('='.repeat(60) + '\n');
}

// Delete: unregister device+channel
async function deleteChannel(device, channel) {
  const validChannels = ['stable', 'beta', 'alpha', 'testing'];
  if (!device || !channel) {
    printError('Usage: npm run deploy -- delete <device> <channel>');
    process.exit(1);
  }
  if (!validChannels.includes(channel)) {
    printError(`Invalid channel: ${channel}`);
    process.exit(1);
  }

  const filesDir = path.join(__dirname, 'files');
  const metadataDir = path.join(__dirname, 'metadata');

  console.log('\n' + '='.repeat(60));
  printInfo(`Delete: ${device} ${channel}`);
  console.log('='.repeat(60) + '\n');

  // Read metadata to find version
  let version = null;
  try {
    const content = await readFile(path.join(metadataDir, `${device}-${channel}`), 'utf-8');
    version = content.trim().split(' ')[0];
    printInfo(`Version: ${version}`);
  } catch {
    printWarning('Metadata not found');
  }

  // Delete metadata
  for (const file of [`${device}-${channel}`, `${device}-${channel}-security-preview`]) {
    try {
      await unlink(path.join(metadataDir, file));
      printSuccess(`Deleted metadata: ${file}`);
    } catch { /* not found */ }
  }

  // Delete binary files if version found and not used by other channels
  if (version) {
    let versionInUse = false;
    try {
      const allMetadata = await readdir(metadataDir);
      for (const file of allMetadata) {
        if (file.includes('-security-preview')) continue;
        if (file === `${device}-${channel}`) continue;
        if (!file.startsWith(`${device}-`)) continue;
        try {
          const content = await readFile(path.join(metadataDir, file), 'utf-8');
          if (content.trim().startsWith(version)) {
            versionInUse = true;
            printInfo(`Version ${version} still used by ${file}, keeping files`);
            break;
          }
        } catch { /* skip */ }
      }
    } catch { /* no metadata dir */ }

    if (!versionInUse) {
      for (const file of [
        `${device}-ota_update-${version}.zip`,
        `${device}-install-${version}.zip`,
        `${device}-install-${version}.zip.sig`
      ]) {
        try {
          await unlink(path.join(filesDir, file));
          printSuccess(`Deleted: ${file}`);
        } catch { /* not found */ }
      }
    }
  }

  console.log('\n' + '='.repeat(60));
  printSuccess(`Delete completed: ${device} ${channel}`);
  console.log('='.repeat(60) + '\n');
}

// Move: promote channel (e.g., alpha -> stable)
async function moveChannel(fromChannel, toChannel) {
  const validChannels = ['stable', 'beta', 'alpha', 'testing'];
  if (!fromChannel || !toChannel) {
    printError('Usage: npm run deploy -- move <fromChannel> <toChannel>');
    process.exit(1);
  }
  if (!validChannels.includes(fromChannel) || !validChannels.includes(toChannel)) {
    printError(`Invalid channel`);
    process.exit(1);
  }
  if (fromChannel === toChannel) {
    printError('Same channel');
    process.exit(1);
  }

  const metadataDir = path.join(__dirname, 'metadata');

  console.log('\n' + '='.repeat(60));
  printInfo(`Move: ${fromChannel} -> ${toChannel}`);
  console.log('='.repeat(60) + '\n');

  const allFiles = await readdir(metadataDir);
  const sourceFiles = allFiles.filter(f =>
    f.endsWith(`-${fromChannel}`) && !f.includes('-security-preview')
  );

  if (sourceFiles.length === 0) {
    printWarning(`No devices found for channel: ${fromChannel}`);
    return;
  }

  for (const sourceFile of sourceFiles) {
    const device = sourceFile.replace(`-${fromChannel}`, '');
    const content = await readFile(path.join(metadataDir, sourceFile), 'utf-8');
    const parts = content.trim().split(' ');
    const version = parts[0];
    const timestamp = parts[1];

    // Create new metadata
    await writeFile(path.join(metadataDir, `${device}-${toChannel}`), `${version} ${timestamp} ${device} ${toChannel}`);
    await writeFile(path.join(metadataDir, `${device}-${toChannel}-security-preview`), `${version} ${timestamp} ${device} ${toChannel}-security-preview`);
    printSuccess(`${device}: ${fromChannel} -> ${toChannel}`);

    // Delete old metadata
    for (const file of [`${device}-${fromChannel}`, `${device}-${fromChannel}-security-preview`]) {
      try { await unlink(path.join(metadataDir, file)); } catch { /* */ }
    }
  }

  console.log('\n' + '='.repeat(60));
  printSuccess(`Move completed (${sourceFiles.length} device(s))`);
  console.log('='.repeat(60) + '\n');
}

// Main
const args = process.argv.slice(2);
const command = args[0];

if (command === 'delete') {
  deleteChannel(args[1], args[2]).catch(e => { printError(e.message); process.exit(1); });
} else if (command === 'move') {
  moveChannel(args[1], args[2]).catch(e => { printError(e.message); process.exit(1); });
} else {
  deploy(parseArgs()).catch(e => { printError(e.message); process.exit(1); });
}
