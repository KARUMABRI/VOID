// How hard this PC is working, for the report people can copy in the settings.
const { app, ipcMain, screen } = require('electron');
const { execFile } = require('child_process');
const os = require('os');

const WINDOW = 1500;
const times = () => os.cpus().reduce((t, { times: c }) => ({ idle: t.idle + c.idle, all: t.all + c.user + c.nice + c.sys + c.irq + c.idle }), { idle: 0, all: 0 });

module.exports = function usage({ tool }) {
  const card = () => new Promise((resolve) => {
    execFile(tool('gpuload.exe'), { windowsHide: true, timeout: 8000 }, (e, text) => {
      const [threeD, encode, decode] = String(text).trim().split('\t').map(Number);
      resolve(e || !Number.isFinite(threeD) ? null : { threeD, encode, decode });
    });
  });

  ipcMain.handle('usage', async () => {
    const before = times();
    app.getAppMetrics(); // starts the count
    const [load, info] = await Promise.all([card(), app.getGPUInfo('complete').catch(() => null), new Promise((r) => { setTimeout(r, WINDOW); })]);
    const parts = app.getAppMetrics(), after = times();
    const { size, displayFrequency, scaleFactor } = screen.getPrimaryDisplay();
    return {
      windows: os.release(),
      cpu: { name: os.cpus()[0].model.trim(), cores: os.cpus().length, load: 100 * (1 - (after.idle - before.idle) / Math.max(1, after.all - before.all)) },
      memory: { total: os.totalmem(), free: os.freemem() },
      card: { name: /ANGLE \([^,]*, ([^,(]*)/.exec(info?.auxAttributes?.glRenderer ?? '')?.[1].trim() ?? null, ...load, encoder: app.getGPUFeatureStatus().video_encode },
      screen: { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor), hz: Math.round(displayFrequency) },
      app: { load: parts.reduce((s, p) => s + p.cpu.percentCPUUsage, 0), memory: parts.reduce((s, p) => s + p.memory.privateBytes, 0) * 1024, parts: parts.length, up: process.uptime() },
    };
  });
};
