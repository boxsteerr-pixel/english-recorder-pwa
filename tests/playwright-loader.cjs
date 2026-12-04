const Module = require('node:module');
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function(request, ...args) {
  if (request === 'C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright') {
    request = process.env.PLAYWRIGHT_MODULE || 'E:/WorkBuddy_Workspace/english-studio-v0.2.1/node_modules/playwright';
  }
  return resolveFilename.call(this, request, ...args);
};
