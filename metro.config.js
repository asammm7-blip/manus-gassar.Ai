const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);

// The Webdev workspace keeps a source-check repository under .git. It is not
// application input and watching its node_modules exhausts Linux file watchers.
config.resolver.blockList = [/\/\.git\/.*$/];

module.exports = withNativeWind(config, {
  input: "./global.css",
  // Force write CSS to file system instead of virtual modules
  // This fixes iOS styling issues in development mode
  forceWriteFileSystem: true,
});
