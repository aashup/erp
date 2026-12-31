/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'com.erp.desktop',
  productName: 'ERP X',
  copyright: `Copyright © ${new Date().getFullYear()} XTROX`,
  directories: { output: 'release', buildResources: 'build' },
  artifactName: 'ERP-X-${version}-${os}-${arch}.${ext}',
  // Vite has already bundled every library, and the main process uses only Electron and Node
  files: ['dist/**', 'dist-electron/**', 'package.json', '!node_modules/**', '!**/*.map', '!dist/sw.js', '!dist/workbox-*.js'],
  npmRebuild: false,
  publish: null,
  icon: 'build/icon.png',
  mac: {
    target: [{ target: 'dmg', arch: ['arm64', 'x64'] }],
    category: 'public.app-category.business',
    identity: '-', // signed for this app only, until there is an Apple Developer certificate
    hardenedRuntime: false,
  },
  win: { icon: 'build/icon.ico', target: [{ target: 'nsis', arch: ['x64'] }] },
  linux: { target: [{ target: 'AppImage', arch: ['x64'] }], category: 'Office' },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    deleteAppDataOnUninstall: false, // unsent bills live there
  },
};
