// Відбиток вихідників ролика: з нього видно, чи mp4 зібрано саме з поточної сцени.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const FILES = ['index.html', 'promo.css', 'promo.js', 'timeline.js', 'audio.py', 'render.cjs', 'scenehash.cjs'];
exports.sceneHash = () => {
  const h = crypto.createHash('sha1');
  for (const f of FILES) h.update(f + '\n').update(fs.readFileSync(path.join(__dirname, f)));
  for (const f of fs.readdirSync(path.join(__dirname, 'fonts')).sort()) h.update(f + '\n').update(fs.readFileSync(path.join(__dirname, 'fonts', f)));
  return h.digest('hex').slice(0, 16);
};
