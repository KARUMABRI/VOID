/* Closing the window leaves VOID running by the clock, still online and in the
   call. Only "Fechar", with the right button on its icon there, really quits. */
const { app, Menu, Tray } = require('electron');
const fs = require('fs');
const path = require('path');

const TOLD = () => path.join(app.getPath('userData'), 'segundo-plano'); // the first time was explained
const testCopy = app.commandLine.hasSwitch('user-data-dir');

module.exports = function tray({ window, show, isBusy }) {
  if (testCopy && !process.env.VOID_TRAY) return; // the other tests close it for good
  let quitting = false;
  const icon = new Tray(path.join(__dirname, 'tray.png'));
  const menu = Menu.buildFromTemplate([
    { id: 'open', label: 'Abrir o VOID', click: () => show(window) },
    { type: 'separator' },
    { id: 'quit', label: 'Fechar', click: () => app.quit() },
  ]);
  icon.setToolTip('VOID');
  icon.setContextMenu(menu);
  icon.on('click', () => show(window));
  icon.on('balloon-click', () => show(window));
  app.inTray = { icon, menu }; // or it would be thrown away; the tests use it too

  app.on('before-quit', () => { quitting = true; });
  for (const event of ['query-session-end', 'session-end']) window.on(event, () => { quitting = true; }); // Windows is shutting down
  app.on('will-quit', () => icon.destroy());
  window.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    window.hide();
    const inCall = isBusy();
    if (!inCall && fs.existsSync(TOLD())) return;
    try { fs.writeFileSync(TOLD(), ''); } catch { /* told again next time */ }
    if (testCopy) return;
    icon.displayBalloon({
      title: inCall ? 'Você continua na call' : 'O VOID continua aberto aqui', iconType: 'none', noSound: true,
      content: 'Para fechar de vez, clique com o botão direito no ícone do VOID, perto do relógio, e escolha Fechar.',
    });
  });
};
