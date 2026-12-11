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
