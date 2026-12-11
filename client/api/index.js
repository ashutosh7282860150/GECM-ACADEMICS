const path = require('path');
const Module = require('module');

// Ensure client/node_modules is resolvable by ../../server/* when Vercel Root Directory is 'client'
const clientNodeModules = path.resolve(__dirname, '../node_modules');
const origNodeModulePaths = Module._nodeModulePaths;
Module._nodeModulePaths = function (from) {
  const paths = origNodeModulePaths.call(this, from);
  if (!paths.includes(clientNodeModules)) {
    paths.push(clientNodeModules);
  }
  return paths;
};

// Help @vercel/nft trace backend dependencies from client/node_modules if needed
try {
  require.resolve('express');
  require.resolve('cors');
  require.resolve('helmet');
  require.resolve('morgan');
  require.resolve('compression');
  require.resolve('express-rate-limit');
  require.resolve('dotenv');
  require.resolve('pg');
  require.resolve('bcryptjs');
  require.resolve('jsonwebtoken');
  require.resolve('multer');
  require.resolve('qrcode');
} catch (_) {}

let app = null;
let loadError = null;

try {
  app = require('../../server/index');
} catch (err) {
  loadError = err;
  console.error('Failed to load server/index:', err);
}

module.exports = (req, res) => {
  if (loadError) {
    return res.status(500).json({
      success: false,
      message: 'Backend initialization failed',
      error: loadError.message,
      code: loadError.code || null,
    });
  }
  return app(req, res);
};
