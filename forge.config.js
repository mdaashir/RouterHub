module.exports = {
  packagerConfig: {
    asar: true,
    ignore: [
      /^\/node_modules\/.+\.md$/,
      /^\/node_modules\/.+\.d\.ts$/,
      /^\/\.github$/,
      /^\/docs$/,
      /^\/scripts$/,
      /^\/packaging\/$/,
      /^\/shell\/.+\.ts$/,
      /^\/out\/shell\/.+\.test\.js$/,
    ],
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {},
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin'],
    },
    {
      name: '@electron-forge/maker-deb',
      config: {},
    },
    {
      name: '@electron-forge/maker-dmg',
      config: {},
    },
  ],
};
