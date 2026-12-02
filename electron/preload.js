const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getAutoLaunch: () => ipcRenderer.invoke('app:get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('app:set-auto-launch', enabled),
  getUpdateStatus: () => ipcRenderer.invoke('updater:get-status'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  onUpdateStatus: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('updater:status', handler);
    return () => ipcRenderer.removeListener('updater:status', handler);
  },
  runPython: (args = [], input = null) => ipcRenderer.invoke('python:run', { args, input }),
  chooseFolder: (options = {}) => ipcRenderer.invoke('workspace:choose-folder', options),
  validateFolder: (folderPath) => ipcRenderer.invoke('workspace:validate-folder', folderPath),
  openInVSCode: (folderPath) => ipcRenderer.invoke('workspace:open-vscode', folderPath),
  getGitPeriodLog: (payload) => ipcRenderer.invoke('git:period-log', payload),
  getProjectGitPeriodLog: (payload) => ipcRenderer.invoke('git:project-period-log', payload),
  discoverGitRepos: (projectPath) => ipcRenderer.invoke('git:discover-repos', projectPath),
  getGitStatus: (folderPath) => ipcRenderer.invoke('git:is-repo', folderPath),
  getGitFileMeta: (payload) => ipcRenderer.invoke('git:file-meta', payload),
  readMarkdownFolder: (folderPath) => ipcRenderer.invoke('workspace:read-markdown-folder', folderPath),
  saveWorkspaceState: (serialized) => ipcRenderer.invoke('workspace:save-state', serialized),
  writeMarkdown: (payload) => ipcRenderer.invoke('workspace:write-markdown', payload),
  createMarkdown: (payload) => ipcRenderer.invoke('workspace:create-markdown', payload),
  deleteMarkdown: (payload) => ipcRenderer.invoke('workspace:delete-markdown', payload),
  noteRelativePath: (payload) => ipcRenderer.invoke('notes:path-for', payload),
  readNote: (payload) => ipcRenderer.invoke('notes:read', payload),
  writeNote: (payload) => ipcRenderer.invoke('notes:write', payload),
  deleteNote: (payload) => ipcRenderer.invoke('notes:delete', payload),
  listNotes: (payload) => ipcRenderer.invoke('notes:list', payload),
  openInObsidian: (payload) => ipcRenderer.invoke('notes:open-obsidian', payload),
  watchNote: (payload) => ipcRenderer.invoke('notes:watch', payload),
  unwatchNote: () => ipcRenderer.invoke('notes:unwatch'),
  onNoteChanged: (callback) => {
    const handler = (_event, change) => callback(change);
    ipcRenderer.on('notes:changed', handler);
    return () => ipcRenderer.removeListener('notes:changed', handler);
  }
});
