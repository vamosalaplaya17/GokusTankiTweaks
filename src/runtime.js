'use strict';

const { app } = require('electron');

// On Windows Electron also reports isPackaged for a named executable.
// defaultApp identifies a source directory passed to Electron (npm start).
const fromSource = !app.isPackaged || process.defaultApp === true;
const buildType = fromSource ? 'source' : process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'installed';
module.exports = { fromSource, buildType };
