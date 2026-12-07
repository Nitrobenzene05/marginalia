import { access } from 'node:fs/promises';

export function createWindowsUpdater({ closeServer, reopenServer, onInstallError,
  loadUpdater = async () => (await import('electron-updater')).default.autoUpdater }) {
  let native;
  let autoDownload = true;
  let checkingManifest = false;
  let ready = false;
  let reportInstallError = false;

  function setAutoDownload(on) {
    autoDownload = on;
    if (native && !checkingManifest) native.autoDownload = on;
  }

  function setReady(on) {
    ready = on;
    if (native) native.autoInstallOnAppQuit = on;
  }

  async function download({ asset, version, signal, onProgress }) {
    if (!native) {
      native = await loadUpdater();
      native.allowPrerelease = false;
      native.allowDowngrade = false;
      native.verifyUpdateCodeSignature = async () => null;
      native.on('error', error => {
        if (reportInstallError) onInstallError(error);
        // The check/download promises handle errors during those operations.
      });
    }
    signal.throwIfAborted();
    // GitHub's latest release could have changed since the shared check. Confirm the
    // manifest before allowing electron-updater to start transferring a different version.
    checkingManifest = true;
    native.autoDownload = false;
    let result;
    try {
      result = await native.checkForUpdates();
    } finally {
      checkingManifest = false;
      native.autoDownload = autoDownload;
    }
    signal.throwIfAborted();
    const info = result?.updateInfo;
    const files = info?.files?.length ? info.files : [{ url: info?.path, sha512: info?.sha512 }];
    const installer = files.find(file => file.url?.endsWith('.exe'));
    if (!result?.isUpdateAvailable || info.version !== version || installer?.url !== asset.name || !installer.sha512) {
      throw new Error(`Missing or mismatched Windows update manifest for ${version}`);
    }

    const token = result.cancellationToken;
    const abort = () => token.cancel();
    native.on('download-progress', onProgress);
    signal.addEventListener('abort', abort, { once: true });
    try {
      // BaseUpdater registers its quit hook only if this flag is set at download completion.
      native.autoInstallOnAppQuit = true;
      await native.downloadUpdate(token);
      signal.throwIfAborted();
      setReady(true);
    } catch (error) {
      setReady(false);
      throw error;
    } finally {
      native.removeListener('download-progress', onProgress);
      signal.removeEventListener('abort', abort);
    }
  }

  async function installNow() {
    if (!ready) throw new Error('Windows update is not ready');
    await access(native.installerPath);
    await closeServer();
    let installError;
    const captureError = error => { installError = error; };
    native.on('error', captureError);
    try {
      native.quitAndInstall(true, true);
      if (installError) throw installError;
      reportInstallError = true;
    } catch (error) {
      await reopenServer();
      throw error;
    } finally {
      native.removeListener('error', captureError);
    }
  }

  return { download, installNow, setReady, setAutoDownload };
}
